/** Details scoped to the selected project's sidebar. */
export const DELIVERY_SIDEBAR_CLIENT = `
const detailTabs = document.getElementById("project-detail-tabs");
const projectDetails = document.getElementById("project-details");
let projectDetail = "chat";
const detailCache = new Map();
const detailRequests = new Set();
const documentPreviews = new Map();
async function inspectArtifact(id) {
  const project = deliveryData?.projects.find(p => p.artifacts.some(a => a.id === id));
  const artifact = project?.artifacts.find(a => a.id === id);
  if (!artifact) return;
  if (artifact.kind === "note" || /\\.(md|markdown|txt|csv)$/i.test(artifact.filename || "")) {
    return openSourceInPanel("artifact:" + project.id + "/" + artifact.id);
  }
  const panelKey = { artifact: id };
  beginPanel(panelKey);
  const card = document.createElement("div");
  card.className = "pcard";
  const title = document.createElement("h2");
  title.textContent = artifact.title;
  card.append(title);
  pbody.replaceChildren(card);
  showPanel();
  const url = deliveryUrl + "/" + project.id + "/artifacts/" + artifact.id;
  if (/\\.(png|jpe?g|gif|webp)$/i.test(artifact.filename)) {
    const image = document.createElement("img");
    image.className = "delivery-artifact-image";
    image.alt = artifact.title;
    image.src = url;
    card.append(image);
  } else {
    const content = document.createElement("div");
    content.className = "msg delivery-artifact-note";
    content.textContent = "Loading…";
    card.append(content);
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error("Could not open this file.");
      const text = await response.text();
      if (panelCard === panelKey && /\\.md$/i.test(artifact.filename)) {
        content.classList.add("board-document");
        await renderProjectMarkdown(content, text);
      }
      else if (panelCard === panelKey) content.replaceChildren(Object.assign(document.createElement("pre"), { textContent: text }));
    } catch (error) { content.textContent = error.message; }
  }
  if (panelCard !== panelKey) return;
  const download = document.createElement("a");
  download.href = url;
  download.download = artifact.filename;
  download.textContent = "Download " + artifact.filename;
  card.append(download);
}
function projectDecisions(project) {
  return (P?.decisionInbox || []).filter(item => (item.decision?.project || item.card?.result) === project.id);
}
function projectDecisionsNodes(project) {
  const choice = item => {
    if (decisionOpen(item)) return "Needs your answer";
    const answer = item.answer;
    if (answer?.key === "dismissed") return "Dismissed";
    return item.decision?.options.find(option => option.key === answer?.key)?.label || (answer?.answers ? (item.decision?.questions || []).map(question => {
      const value = answer.answers[question.key];
      return question.options?.find(option => option.key === value?.key)?.label || value?.note;
    }).filter(Boolean).join(" · ") : answer?.note) || "Answered";
  };
  const rows = projectDecisions(project).sort((a,b) => Number(decisionOpen(b)) - Number(decisionOpen(a))).map(item =>
    h('div', { class:'decision-entry' }, h('button', { type:'button', class:'decision-row', 'data-project-decision':item.id },
        h('span', { class:'decision-title' }, String(item.decision?.title || 'Unavailable decision')),
        h('span', { class:'decision-choice', 'data-pending':decisionOpen(item) ? '1' : undefined }, String(choice(item)))),
      P?.editEnabled && decisionOpen(item) && !item.answer ? h('button', { type:'button', class:'quiet', 'data-project-share':item.id, 'aria-label':'Share ' + item.decision.title }, 'Share') : null));
  return [projectDetailActionNode('decision', 'New decision'), rows.length ? h('div', { class:'project-records' }, rows) : P?.editEnabled ? null : h('p', { class:'mute' }, 'No decisions yet.')];
}
function projectDocuments(project) {
  const documents = previewOptions(project).filter(file => /\\.(md|markdown|txt|csv)$/i.test(file.name) && !file.repeat);
  for (const note of project.artifacts.filter(artifact => artifact.kind === "note").reverse()) {
    documents.push({ key:"note:" + note.id, title:note.title, name:"note.md", text:note.text });
  }
  const cards = P?.results?.find(result => result.id === project.id)?.cards || [];
  for (const card of cards) for (const proof of card.proofLinks || []) {
    const relative = new URL(proof.href, location.href).searchParams.get("path");
    if (!relative || documents.some(doc => doc.name === relative)) continue;
    documents.push({ key:"doc:" + relative, title:relative.split("/").at(-1), name:relative, href:API + "/doc?path=" + encodeURIComponent(relative) });
  }
  return documents;
}
function projectDetailActionNode(kind, title) {
  return P?.editEnabled ? h('div', { class:'project-detail-actions' }, h('button', { type:'button', 'data-project-create':kind }, title)) : null;
}
function projectDocumentsNodes(project) {
  const documents = projectDocuments(project);
  const files = project.artifacts.filter(item => item.kind !== "note" && !documents.some(doc => doc.name === item.source));
  const rows = documents.map(doc => h('button', { type:'button', class:'project-document-row', 'data-project-document':doc.key, 'data-document-source':String(doc.href ?? '') },
    h('strong', null, String(documentTitle(doc))), h('span', { class:'project-document-excerpt' }, doc.text === undefined ? '' : excerpt(doc.text))));
  return [projectDetailActionNode('note', 'Add note'), ...rows,
    files.length ? h('ul', { class:'delivery-artifacts' }, files.map(file => artifactNode(project, file))) : null,
    !documents.length && !files.length && !P?.editEnabled ? h('p', { class:'mute' }, 'No documents yet.') : null];
}
// A document row is titled by its own H1, else its file name without folders or extension (never a path).
function documentTitle(doc) {
  const h1 = doc.text?.split(String.fromCharCode(10)).find(line => /^#\\s+\\S/.test(line));
  return h1 ? h1.replace(/^#\\s+/, "").trim() : String(doc.title || doc.name || "").split("/").at(-1).replace(/\\.(md|txt|csv)$/i, "");
}
function excerpt(text) {
  // HTML in Markdown (a centred logo) and the H1 are not preview text.
  const lines = text.trim().split(String.fromCharCode(10)).map(line => line.replace(/<[^>]*>/g, "")).filter(line => !/^#\\s/.test(line));
  return lines.filter(line => line.trim()).slice(0, 3).map(line => line
    .replace(/^\\s*(?:>+|#{1,6})\\s*/, "").replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1"))
    .join(String.fromCharCode(10)).slice(0, 280);
}
async function readSidebarDocument(doc) {
  if (doc.text !== undefined) return { text:doc.text };
  const response = await fetch(doc.href, { cache:"no-store", signal:AbortSignal.timeout(8000) });
  if (!response.ok) throw Error("Could not open this file.");
  const text = await response.text();
  if (!doc.key.startsWith("doc:")) return { text };
  const html = new DOMParser().parseFromString(text, "text/html");
  const parts = JSON.parse(html.getElementById("doc-data").textContent);
  return { text:parts[0]?.text || "", parts };
}
function loadSidebarDocuments(project) {
  const documents = projectDocuments(project);
  for (const row of projectDetails.querySelectorAll("[data-project-document]")) {
    if (row.dataset.loaded) continue;
    row.dataset.loaded = "1";
    const doc = documents.find(item => item.key === row.dataset.projectDocument);
    if (!doc || doc.text !== undefined) continue;
    if (!documentPreviews.has(doc.href)) {
      if (documentPreviews.size >= 100) documentPreviews.delete(documentPreviews.keys().next().value);
      documentPreviews.set(doc.href, readSidebarDocument(doc).then(({ text }) => ({ title:documentTitle({ ...doc, text }), text:excerpt(text) })).catch(() => {
        documentPreviews.delete(doc.href);
        return null;
      }));
    }
    void documentPreviews.get(doc.href).then(preview => {
      if (!preview) return;
      // The row takes the document's own H1 once its text has loaded.
      row.querySelector("strong").textContent = preview.title;
      row.querySelector(".project-document-excerpt").textContent = preview.text;
    });
  }
}
async function openSidebarDocument(doc) {
  if (doc.key.startsWith("doc:")) return openDocument(doc.name);
  const project = deliveryData?.projects.find(item => item.id === selectedProject);
  if (!project) return;
  const isRepository = doc.repository || doc.key.startsWith("repo:");
  const ref = doc.source || (isRepository ? "repo:" + project.id + "/" + doc.name :
    "artifact:" + project.id + "/" + doc.key.split(":")[1]);
  return openSourceInPanel(ref);
}
function documentReference(ref) {
  const url = new URL("/board/p/" + encodeURIComponent(RAY), location.origin);
  url.searchParams.set("doc", ref);
  if (TASK_BOARD) url.searchParams.set("tasks", "1");
  return url;
}
function openChatDocument(event, link) {
  // Owner 10 Dec: a reply's link to a file of the project (docs/launch.md) opens in the document window, not a new tab.
  const raw = link.getAttribute("href") || "", bare = raw.split("#")[0].split("?")[0], lower = bare.toLowerCase();
  if (bare && !raw.includes(":") && !raw.startsWith("/") && !bare.startsWith("..") && selectedProject &&
      [".md", ".markdown", ".txt", ".csv"].some(end => lower.endsWith(end))) {
    event.preventDefault();
    void openSourceInPanel("repo:" + selectedProject + "/" + (bare.startsWith("./") ? bare.slice(2) : bare));
    return true;
  }
  const url = new URL(link.href, location.href);
  const local = host => ["localhost", "127.0.0.1", "[::1]"].includes(host);
  if (url.origin !== location.origin && !(local(url.hostname) && local(location.hostname) &&
      ["http:", "https:"].includes(url.protocol))) return false;
  const m = /^\\/api\\/rays\\/([^/]+)\\/projects\\/([a-z0-9-]+)\\/preview\\/(.+)$/.exec(url.pathname);
  if (m && m[1] === encodeURIComponent(RAY)) {
    let name;
    try { name = decodeURIComponent(m[3]); } catch { return false; }
    if (!/\\.(md|markdown|txt|csv)$/i.test(name)) return false;
    const project = deliveryData?.projects.find(item => item.id === m[2]);
    const source = project?.previews.find(file => file.name === name)?.source;
    event.preventDefault();
    void openSourceInPanel(source || "repo:" + m[2] + "/" + name);
    return true;
  }
  if ((url.pathname === "/board/doc" || url.pathname === API + "/doc") && url.searchParams.get("path")?.startsWith(RAY + "/")) {
    event.preventDefault();
    void openDocument(url.searchParams.get("path"));
    return true;
  }
  const ref = url.searchParams.get("doc");
  if (url.pathname === "/board/p/" + encodeURIComponent(RAY) && ref) {
    event.preventDefault();
    if (ref.startsWith("doc:")) void openDocument(ref.slice(4));
    else void openSourceInPanel(ref);
    return true;
  }
  return false;
}
function historyNode(commit, i) {
  const facts = [new Date(commit.at).toLocaleString([], { dateStyle:"medium", timeStyle:"short" }), commit.author, commit.part, commit.hash.length === 40 ? commit.hash.slice(0, 7) : "", commit.diff ? "+" + commit.added + " −" + commit.removed : ""];
  return h("section", { key:"change:" + i, class:"doc-change" },
    h("header", { key:"head" }, h("b", { key:"subject" }, commit.subject), h("span", { key:"facts", class:"mute" }, facts.filter(Boolean).join(" · "))),
    commit.diff ? h("pre", { key:"diff" }, commit.diff.split(String.fromCharCode(10)).map((line, n) =>
      h("span", { key:"line:" + n, class:line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : line.startsWith("@@") ? "hunk" : "same" }, line || " "))) : null);
}
function addDocumentControls(session, area, ref, reopen, { parts = [], edit = false } = {}) {
  if (panelCard !== session) return;
  const card = pbody.querySelector(".pcard"), actions = document.createElement("div");
  actions.className = "document-actions";
  const editable = parts.length > 0 && P?.editEnabled !== false;
  actions.append(...tradNodes(
    parts.length ? h("div", { key:"tabs", class:"document-tabs", role:"tablist" },
      h("button", { key:"read", type:"button", role:"tab", "data-doc-tab":"read", "aria-selected":"true" }, "Document"),
      h("button", { key:"book", type:"button", role:"tab", "data-doc-tab":"book", "aria-selected":"false" }, "Book"),
      h("button", { key:"pdf", type:"button", role:"tab", "data-doc-tab":"pdf", "aria-selected":"false" }, "PDF"),
      h("button", { key:"history", type:"button", role:"tab", "data-doc-tab":"history", "aria-selected":"false" }, "History"),
      editable ? h("button", { key:"source", type:"button", role:"tab", "data-doc-tab":"source", "aria-selected":"false" }, "Markdown source") : null) : null,
    h("button", { key:"copy", type:"button", class:"quiet", "data-copy-document":"1" }, "Copy reference")));
  card.querySelector("h2").after(actions);
  const copy = actions.querySelector("[data-copy-document]");
  copy.onclick = () => copyDocumentReference(documentReference(ref).href, copy);
  // Owner 11 Dec: tabs. Document (as rendered), Book (md-aio's book mode) and, for the owner, the Markdown source.
  const tabButtons = Array.from(actions.querySelectorAll("[data-doc-tab]"));
  const editArea = document.createElement("div"), bookArea = document.createElement("div"), pdfArea = document.createElement("div"), historyArea = Object.assign(document.createElement("div"), { className:"doc-history" });
  editArea.hidden = bookArea.hidden = pdfArea.hidden = historyArea.hidden = true;
  area.after(editArea, bookArea, pdfArea, historyArea);
  let form, loading = false, openSource = () => {};
  // Owner 11 Dec: every change of the document on one page, newest first (a book: of all its chapters).
  async function loadHistory() {
    historyArea.append(...tradNodes(h("p", { key:"loading", class:"mute" }, "Loading…")));
    try {
      const refs = parts.slice(0, 20), all = [];
      for (const part of refs) {
        const response = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/history?" + new URLSearchParams({ ref:part.ref }), { cache:"no-store" });
        const data = await response.json();
        if (!response.ok) throw Error(data.error || "Could not read the history.");
        for (const commit of data.commits || []) all.push({ ...commit, part:refs.length > 1 ? part.title || "" : "" });
      }
      all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      historyArea.replaceChildren(...tradNodes(...(all.length ? all.map(historyNode) : [h("p", { key:"none", class:"mute" }, "No recorded changes.")])));
    } catch (error) { historyArea.replaceChildren(...tradNodes(h("p", { key:"error" }, error.message))); }
  }
  function showDocTab(tab) {
    area.hidden = tab !== "read"; editArea.hidden = tab !== "source"; bookArea.hidden = tab !== "book"; pdfArea.hidden = tab !== "pdf"; historyArea.hidden = tab !== "history";
    session.editing = tab === "source";
    for (const b of tabButtons) b.setAttribute("aria-selected", String(b.dataset.docTab === tab));
    if (tab === "book" && !bookArea.firstChild) {
      const query = new URLSearchParams();
      for (const part of parts) query.append("ref", part.ref);
      bookArea.append(...tradNodes(h("iframe", { key:"book", title:"Book", class:"document-book-frame", src:"/api/rays/" + encodeURIComponent(RAY) + "/book?" + query.toString() })));
    }
    if (tab === "pdf" && !pdfArea.firstChild) {
      const query = new URLSearchParams();
      for (const part of parts) query.append("ref", part.ref);
      const src = "/api/rays/" + encodeURIComponent(RAY) + "/pdf?" + query.toString();
      pdfArea.append(...tradNodes(
        h("p", { key:"get", class:"document-pdf-get" }, h("a", { href:src + "&download=1", download:"" }, "Download PDF")),
        h("iframe", { key:"pdf", title:"PDF", class:"document-book-frame", src })));
    }
    if (tab === "history" && !historyArea.firstChild) void loadHistory();
    if (tab === "source") void openSource();
  }
  for (const b of tabButtons) b.onclick = () => showDocTab(b.dataset.docTab);
  if (!editable) return;
  const url = "/api/rays/" + encodeURIComponent(RAY) + "/source";
  openSource = async () => {
    if (form || loading) { form?.elements.text?.focus(); return; }
    if (parts.length > 1) {
      const chapters = document.createElement("ul");
      for (const part of parts) {
        const link = document.createElement("a");
        link.href = documentReference(part.ref).href;
        link.textContent = part.title;
        link.onclick = e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); void openSourceInPanel(part.ref, 0, true); };
        const li = document.createElement("li");
        li.append(link); chapters.append(li);
      }
      editArea.replaceChildren(chapters);
      return;
    }
    loading = true;
    editArea.textContent = "Loading source…";
    const ref = parts[0].ref;
    try {
      const response = await fetch(url + "?" + new URLSearchParams({ ref }), { cache:"no-store", signal:AbortSignal.timeout(8000) });
      const doc = await response.json();
      if (!response.ok) throw Error(doc.error || "Could not open the document source.");
      if (panelCard !== session) return;
      form = document.createElement("form");
      form.className = "task-edit document-edit";
      form.append(...tradNodes(
        h("textarea", { key:"text", name:"text", rows:"24", wrap:"soft", spellcheck:"false", "aria-label":"Markdown source", class:"check-editor" }),
        h("div", { key:"actions", class:"task-detail-actions" }, h("button", { key:"save", type:"submit" }, "Save")),
        h("output", { key:"out", class:"bad", role:"status" })));
      form.elements.text.value = doc.text;
      editArea.replaceChildren(form);
      if (!editArea.hidden) form.elements.text.focus();
      if (!doc.editable) {
        form.elements.text.readOnly = true;
        form.querySelector('[type="submit"]').remove();
        return;
      }
      form.onsubmit = async e => {
        e.preventDefault();
        for (const control of form.elements) control.disabled = true;
        const text = form.elements.text.value;
        try {
          await projectAction(url, { ref, text, before:doc.version });
          session.editing = false;
          documentPreviews.clear();
          if (panelCard === session) await reopen();
          void loadDeliveryBoard();
        } catch (error) {
          form.querySelector("output").textContent = error.message;
          for (const control of form.elements) control.disabled = false;
        }
      };
    } catch (error) { if (panelCard === session) editArea.textContent = error.message; }
    finally { loading = false; }
  };
  if (edit) showDocTab("source");
}
async function openSummaryEditor(projectId, session, area, showPreview) {
  if (!P?.editEnabled) return;
  const url = deliveryUrl + "/" + encodeURIComponent(projectId) + "/summary";
  tradRender(h("p", { class:"mute" }, "Loading source…"), area);
  try {
    const read = async source => {
      const response = await fetch(url + "?" + new URLSearchParams({ source }), { cache:"no-store" });
      const page = await response.json();
      if (!response.ok) throw Error(page.error || "Could not open the Result source.");
      return page;
    };
    const page = await read("auto");
    if (panelCard !== session || area.getAttribute("aria-labelledby") !== "result-edit-tab") return;
    session.editing = true;
    const form = document.createElement("form");
    form.className = "task-edit document-edit";
    form.append(...tradNodes(
      h("label", { key:"source" }, "Source ", h("select", { key:"select", name:"source" }, h("option", { key:"tsx", value:"tsx" }, "index.tsx"), h("option", { key:"html", value:"html" }, "index.html"))),
      h("textarea", { key:"text", name:"text", rows:"24", wrap:"soft", spellcheck:"false", "aria-label":"Result source", class:"check-editor" }),
      h("div", { key:"actions", class:"task-detail-actions" }, h("button", { key:"save", type:"submit" }, "Save"), h("button", { key:"cancel", type:"button", class:"quiet", "data-cancel":"1" }, "Cancel")),
      h("output", { key:"out", class:"bad", role:"status" })));
    const input = form.elements.text, select = form.elements.source, out = form.querySelector("output");
    const drafts = new Map([[page.source, page.text]]);
    let selected = page.source;
    input.value = drafts.get(selected);
    select.value = selected;
    area.replaceChildren(form);
    input.focus();
    select.onchange = async () => {
      const next = select.value;
      drafts.set(selected, input.value);
      for (const control of form.elements) control.disabled = true;
      out.textContent = "";
      try {
        if (!drafts.has(next)) drafts.set(next, (await read(next)).text);
        selected = next;
        input.value = drafts.get(selected);
      } catch (error) { out.textContent = error.message; select.value = selected; }
      finally { for (const control of form.elements) control.disabled = false; }
    };
    form.querySelector("[data-cancel]").onclick = () => { session.editing = false; showPreview(); };
    form.onsubmit = async e => {
      e.preventDefault();
      for (const control of form.elements) control.disabled = true;
      try {
        await projectAction(url, { source:selected, text:input.value });
        session.editing = false;
        const frame = rpm.querySelector('.delivery-preview[data-summary] iframe');
        if (frame) { const url = new URL(frame.src); url.searchParams.set("v", Date.now()); frame.src = url.href; }
        if (panelCard === session) showPreview();
        void loadDeliveryBoard();
      } catch (error) {
        out.textContent = error.message;
        for (const control of form.elements) control.disabled = false;
      }
    };
  } catch (error) { if (panelCard === session) area.textContent = error.message; }
}
// The summary page in the reader (owner 7 Dec: "it can be opened in modal"): the same page at full size, live, with
// Edit as its one action.
function openSummaryReader(projectId) {
  const frame = rpm.querySelector('.delivery-preview[data-summary] iframe');
  if (!frame) return;
  const session = { summaryView:projectId };
  beginPanel(session);
  panel.classList.add("wide");
  const title = deliveryData?.projects.find(item => item.id === projectId)?.title || "Result";
  panelRender(h("div", { class:"pcard summary-reader" }, h("h2", { key:"title" }, title),
    h("div", { key:"actions", class:"workspace-folder-tabs summary-tabs", role:"tablist", "aria-label":"Result" },
      h("button", { key:"preview", id:"result-preview-tab", type:"button", role:"tab", "aria-controls":"result-panel-content", "aria-selected":"true" }, "Preview"),
      P?.editEnabled ? h("button", { key:"edit", id:"result-edit-tab", type:"button", role:"tab", "aria-controls":"result-panel-content", "aria-selected":"false", tabindex:"-1" }, "Edit") : null,
      h("a", { key:"open", href:frame.src, target:"_blank", rel:"noopener noreferrer" }, "Open in new tab")),
    h("div", { key:"content", id:"result-panel-content", role:"tabpanel", "aria-labelledby":"result-preview-tab" })));
  const area = pbody.querySelector("#result-panel-content"), preview = pbody.querySelector("#result-preview-tab"), edit = pbody.querySelector("#result-edit-tab");
  function selectTab(tab) {
    for (const item of [preview, edit].filter(Boolean)) { item.setAttribute("aria-selected", String(item === tab)); item.tabIndex = item === tab ? 0 : -1; }
    area.setAttribute("aria-labelledby", tab.id);
  }
  function showPreview() {
    selectTab(preview);
    area.replaceChildren(...tradNodes(h("iframe", { title, src:frame.src, sandbox:frame.getAttribute("sandbox") || "" })));
  }
  preview.onclick = () => { session.editing = false; showPreview(); };
  if (edit) {
    edit.onclick = () => { if (edit.getAttribute("aria-selected") === "true") return; selectTab(edit); void openSummaryEditor(projectId, session, area, showPreview); };
    for (const tab of [preview, edit]) tab.onkeydown = e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); const next = tab === edit ? preview : edit; next.click(); next.focus(); }
    };
  }
  showPreview();
  showPanel();
}
// The Open link in an embed's header opens its source in the same reader, at the quoted lines.
async function openSourceInPanel(source, start, edit = false) {
  const session = { source };
  beginPanel(session);
  panel.classList.add("wide");
  panelRender(panelDocNode(source.replace(/^\\w+:/, "").split("/").at(-1)));
  showPanel();
  const area = pbody.querySelector(".board-document");
  try {
    const response = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/source?" + new URLSearchParams({ ref:source }), { cache:"no-store" });
    const doc = await response.json();
    if (!response.ok) throw Error(doc.error || "Could not open the source.");
    if (panelCard !== session) return;
    pbody.querySelector("h2").textContent = doc.title;
    if (source.startsWith("artifact:") || /\\.(md|markdown)$/i.test(source)) await renderProjectMarkdown(area, doc.text, source);
    else {
      const pre = document.createElement("pre");
      pre.className = "source-lines";
      doc.text.split(String.fromCharCode(10)).forEach((line, i) => {
        const row = document.createElement("span");
        row.dataset.line = i + 1;
        row.textContent = line + String.fromCharCode(10);
        pre.append(row);
      });
      area.replaceChildren(pre);
    }
    const line = Number(start);
    const target = line > 1 && area.querySelector('[data-line="' + line + '"]');
    if (target) { target.classList.add("hit"); target.scrollIntoView({ block:"center" }); }
    addDocumentControls(session, area, source, () => openSourceInPanel(source, start), { edit, parts:doc.editable ? [{ ref:source }] : [] });
  } catch (error) { if (panelCard === session) area.textContent = error.message; }
}
function projectCodeNodes(project, repo) {
  if (!repo) return [h('p', { class:'mute' }, 'No repository for this project.')];
  // The Repo tab (owner 6 Dec): where the repository is, its remote, branch, last commit and uncommitted changes.
  const last = repo.commits[0];
  const fact = (label, value) => h('div', { class:'repo-fact' }, h('span', null, label), h('code', { title:String(value) }, String(value)));
  return [h('div', { class:'repo-facts' }, fact('Folder', repo.path), repo.remote ? fact('Remote', repo.remote) : null, h('div', { class:'repo-fact' }, h('span', null, 'Branch'), h('div', { class:'repo-branch' },
        h('code', { title:String(repo.mainBranch || repo.branch || '') }, String(repo.mainBranch || repo.branch || 'None')),
        repo.mainBranch && repo.branch && repo.mainBranch !== repo.branch ? h('small', { class:'mute' }, 'the folder is on ' + repo.branch) : null,
        // Owner 11 Dec: the branch and its switch share one row; the choice is made in a window.
        P?.editEnabled && (repo.branches?.length || repo.remoteBranches?.length) ? h('button', { type:'button', class:'quiet', 'data-project-branch-switch':project.id, title:'Switch branch', 'aria-label':'Switch branch' }, '⇄') : null)),
      last ? fact('Last commit', last.subject + ' · ' + shortDate(last.at)) : null,
      fact('Changes', repo.dirty ? repo.dirty + ' uncommitted file' + (repo.dirty === 1 ? '' : 's') : 'None uncommitted')),
    repo.error ? h('p', { class:'bad' }, String(repo.error)) : null,
    repo.commits.length ? h('ul', { class:'detail-list' }, repo.commits.map(commit => h('li', { class:'detail-row' },
      h('a', { 'data-project-commit':'1', title:commit.hash, href:'/board/diff?' + new URLSearchParams({ ray:RAY, project:project.id, hash:commit.hash }).toString() }, String(commit.subject)),
      h('small', { title:commit.hash }, String(shortDate(commit.at)))))) : h('p', { class:'mute' }, 'No commits yet.'),
    // Owner 7 Dec: the whole history, 50 commits at a time.
    repo.commits.length && repo.more ? h('button', { type:'button', class:'quiet', 'data-more-commits':'1' }, repo.loading ? 'Loading…' : 'Load more') : null];
}
function projectSkillsNodes(skills) {
  // Every installed skill, switched off unless switched on for this project (owner 6 Dec). One switch and one ⋯ menu
  // (Archive, Delete) per row; the row itself opens the skill. Flipping a switch changes only that switch.
  const edit = !!P?.editEnabled;
  return [edit ? projectDetailActionNode('skill', 'Add skill') : null, h('div', { class:'skill-rows' }, (skills || []).map(skill =>
    h('div', { class:'lrow sk skill-row', 'data-skill-row':skill.name },
      h('button', { type:'button', class:'t', 'data-project-skill':skill.name }, String(skill.name), h('small', null, String(skill.description ?? ''))),
      h('input', { type:'checkbox', 'data-skill-switch':skill.name, checked:skill.on ? true : undefined, disabled:edit && !skill.local ? undefined : true, 'aria-label':skill.name + ' for this project' }),
      edit ? h('details', { class:'row-menu' }, h('summary', { 'aria-label':'Actions for ' + skill.name }, '⋯'), h('div', null,
        h('button', { type:'button', 'data-skill-archive':skill.name }, 'Archive'), h('button', { type:'button', 'data-skill-delete':skill.name }, 'Delete'), h('output', null))) : null))),
    h('p', { class:'bad', id:'project-skills-error', role:'status' })];
}
function renderProjectDetails() {
  if (TASK_BOARD) return;
  const project = deliveryData?.projects.find(item => item.id === selectedProject);
  detailTabs.hidden = !project;
  sidebarProjectHeading.hidden = !project;
  document.getElementById("sidebar-project-title").textContent = project?.title || "";
  if (project) detailTabs.setAttribute("aria-label", project.title + " sidebar");
  const count = document.getElementById("project-decision-count");
  const pending = project ? projectDecisions(project).filter(decisionOpen).length : 0;
  count.textContent = pending || "";
  count.hidden = !pending;
  for (const button of detailTabs.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.projectDetail === projectDetail));
  const show = !!project && projectDetail !== "chat";
  projectDetails.hidden = !show;
  projectDetails.closest(".chat").classList.toggle("has-project-details", show);
  if (!show) return;
  const data = detailCache.get(project.id + ":" + projectDetail);
  const nodes = tradNodes(...(projectDetail === 'decisions' ? projectDecisionsNodes(project)
    : projectDetail === 'documents' ? projectDocumentsNodes(project)
    : !data ? [h('p', { class:'mute' }, 'Loading…')]
    : data.error ? [h('p', { class:'bad', role:'status' }, String(data.error))]
    : projectDetail === 'code' ? projectCodeNodes(project, data.repo) : projectSkillsNodes(data.skills)));
  const drawn = nodesSignature(nodes);
  if (projectDetails.rendered !== drawn) {
    projectDetails.replaceChildren(...nodes);
    projectDetails.rendered = drawn;
  }
  if (projectDetail === "documents") loadSidebarDocuments(project);
}
async function loadProjectDetail(force = false) {
  const kind = projectDetail, project = selectedProject;
  if (!project) return;
  if (kind !== "code" && kind !== "skills") return;
  const key = project + ":" + kind;
  if (detailRequests.has(key) || (!force && Date.now() - (detailCache.get(key)?.at || 0) < 15000)) return;
  detailRequests.add(key);
  try {
    const response = await fetch(deliveryUrl + "/" + project + "/" + kind, { cache:"no-store", signal:AbortSignal.timeout(8000) });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Could not load this view.");
    // A refresh keeps the commits already paged in while the newest one is unchanged.
    const before = detailCache.get(key)?.repo;
    if (kind === "code" && data.repo && before?.mainBranch === data.repo.mainBranch && before?.commits?.length > data.repo.commits.length && before.commits[0]?.hash === data.repo.commits[0]?.hash) {
      data.repo.commits = before.commits;
      data.repo.more = before.more;
    }
    detailCache.set(key, { ...data, at:Date.now() });
  } catch (error) { detailCache.set(key, { error:error.message, at:Date.now() }); }
  finally { detailRequests.delete(key); renderProjectDetails(); }
}
function showProjectDetails(kind) {
  if (kind !== "chat") cancelChatDictation();
  if (TASK_BOARD) return;
  projectDetail = kind;
  projectDetails.scrollTop = 0;
  renderProjectDetails();
  setMobilePane("agents");
  void loadProjectDetail(true);
}
detailTabs.onclick = e => {
  const kind = e.target.closest("[data-project-detail]")?.dataset.projectDetail;
  if (kind) showProjectDetails(kind);
};
async function openProjectText(title, url, read) {
  const session = { projectText:url };
  beginPanel(session);
  panel.classList.add("wide");
  panelRender(panelDocNode(title));
  showPanel();
  const area = pbody.querySelector(".board-document");
  try {
    const response = await fetch(url, { cache:"no-store", signal:AbortSignal.timeout(8000) });
    if (!response.ok) throw Error("This file could not be opened.");
    const text = await read(response);
    if (panelCard === session) await renderProjectMarkdown(area, text);
  } catch (error) { if (panelCard === session) area.textContent = error.message; }
}
projectDetails.onclick = e => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const target = e.target.closest("button,a");
  const project = deliveryData?.projects.find(item => item.id === selectedProject);
  if (!target || !project) return;
  const { projectDecision, projectShare, projectCreate, projectDocument, openArtifact, projectSkill } = target.dataset;
  if (target.dataset.skillArchive || target.dataset.skillDelete) { void skillAction(project, target); return; }
  if (target.hasAttribute("data-more-commits")) { void loadMoreCommits(project); return; }
  if (projectShare) void openDecision(RAY, projectShare, true);
  else if (projectDecision) void openDecision(RAY, projectDecision);
  else if (projectCreate === "note") openNoteForm(project.id);
  else if (projectCreate) openProjectRecordForm(project.id, projectCreate);
  else if (projectDocument) {
    const doc = projectDocuments(project).find(item => item.key === projectDocument);
    if (doc) void openSidebarDocument(doc);
  }
  else if (openArtifact) void inspectArtifact(openArtifact);
  else if (projectSkill) void openProjectText(projectSkill, deliveryUrl + "/" + project.id + "/skills/" + encodeURIComponent(projectSkill), async response => (await response.json()).text);
  else if (target.hasAttribute("data-project-commit")) { e.preventDefault(); openCommitDiff(target); }
};
// Repo tab: the next 50 commits are appended to the cached list; the list never jumps back to the top.
async function loadMoreCommits(project) {
  const data = detailCache.get(project.id + ":code"), repo = data?.repo;
  if (!repo || repo.loading) return;
  repo.loading = true;
  renderProjectDetails();
  try {
    const response = await fetch(deliveryUrl + "/" + project.id + "/code/commits?skip=" + repo.commits.length, { cache:"no-store", signal:AbortSignal.timeout(15000) });
    const page = await response.json();
    if (!response.ok) throw Error(page.error || "Could not load more commits.");
    const seen = new Set(repo.commits.map(commit => commit.hash));
    repo.commits = repo.commits.concat(page.commits.filter(commit => !seen.has(commit.hash)));
    repo.more = page.more;
    repo.error = "";
  } catch (error) { repo.error = error.message; }
  finally { repo.loading = false; renderProjectDetails(); }
}
// Skills tab: the cached list is updated with each change and marked as rendered, so nothing redraws or moves.
function updateSkillCache(project, change) {
  const key = project + ":skills", data = detailCache.get(key);
  if (!data?.skills) return;
  data.skills = change(data.skills);
  if (projectDetail === "skills" && selectedProject === project) projectDetails.rendered = projectSkillsHtml(data.skills);
}
projectDetails.addEventListener("click", e => {
  const button = e.target.closest?.("[data-project-branch-switch]");
  const id = button?.dataset.projectBranchSwitch, repo = id && detailCache.get(id + ":code")?.repo;
  if (repo) openBranchDialog(id, repo);
});
/** The window where the owner picks the branch a project's work and comparisons use. */
function openBranchDialog(id, repo) {
  let dialog = document.getElementById("project-branch-dialog");
  if (!dialog) {
    dialog = Object.assign(document.createElement("dialog"), { id:"project-branch-dialog" });
    dialog.setAttribute("aria-label", "Switch branch");
    dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
    document.body.append(dialog);
  }
  const current = repo.mainBranch || "";
  const lock = on => { for (const b of dialog.querySelectorAll("button")) b.disabled = on; };
  const pick = async value => {
    lock(true);
    try {
      await projectAction(deliveryUrl + "/" + id + "/code", { mainBranch:value });
      dialog.close();
      detailCache.delete(id + ":code");
      if (selectedProject === id && projectDetail === "code") await loadProjectDetail(true);
    } catch (error) { dialog.querySelector("output").textContent = error.message; lock(false); }
  };
  const option = (value, label, note) => h("button", { key:"branch:" + note + ":" + value, type:"button", class:"branch-option", "data-branch":value, "aria-pressed":String(value === current), onClick:() => pick(value) },
    h("span", null, label), note ? h("small", { class:"mute" }, note) : null);
  tradRender(h("div", { class:"branch-dialog" }, h("h2", { key:"title" }, "Switch branch"),
    h("p", { key:"hint", class:"mute" }, "The project's work and comparisons use this branch. The branch checked out in the folder stays as it is."),
    h("div", { key:"options", class:"branch-options" }, option("", "Follow the folder", repo.branch ? "now " + repo.branch : ""),
      (repo.branches || []).map(branch => option(branch, branch, branch === repo.branch ? "checked out" : "")),
      (repo.remoteBranches || []).map(branch => option(branch, branch, "only on the remote"))),
    h("output", { key:"note", class:"bad", role:"status" }),
    h("p", { key:"actions" }, h("button", { type:"button", class:"quiet", onClick:() => dialog.close() }, "Cancel"))), dialog);
  dialog.showModal();
}
projectDetails.addEventListener("change", async e => {
  const input = e.target.closest?.("[data-skill-switch]");
  const project = deliveryData?.projects.find(item => item.id === selectedProject);
  if (!input || !project) return;
  const name = input.dataset.skillSwitch, on = input.checked, error = document.getElementById("project-skills-error");
  input.disabled = true;
  if (error) error.textContent = "";
  try {
    await projectAction(deliveryUrl + "/" + project.id + "/skills", { name, on });
    updateSkillCache(project.id, list => list.map(skill => skill.name === name ? { ...skill, on } : skill));
  } catch (failure) {
    input.checked = !on;
    if (error) error.textContent = failure.message;
  } finally { input.disabled = false; }
});
async function skillAction(project, button) {
  const name = button.dataset.skillArchive || button.dataset.skillDelete, remove = !!button.dataset.skillDelete;
  const output = button.parentElement.querySelector("output");
  // Owner 8 Dec: Delete acts at once, no confirmation (the same rule as cards).
  button.disabled = true;
  try {
    await projectAction(deliveryUrl + "/" + project.id + "/skills", remove ? { name, delete:true } : { name, archive:true });
    projectDetails.querySelector('[data-skill-row="' + CSS.escape(name) + '"]')?.remove();
    updateSkillCache(project.id, list => list.filter(skill => skill.name !== name));
  } catch (failure) {
    button.disabled = false;
    if (output) { output.textContent = failure.message; rowMenu.open(button.closest(".row-menu")); }
  }
}
const projectRecordForms = {
  decision: { title:"New decision", action:"decisions",
    fields:[["title","Title",160],["question","Question",2000,3],["choices","Choices, one per line",2000,4]] },
  skill: { title:"Add skill", action:"skills", fields:[["name","Name (lowercase and hyphens)",64],["description","When to use it",240],["text","Instructions",16000,7]] },
};
// Owner 11 Dec: the note window is a title, a large text field and file import: one file fills the fields for
// editing, several files are saved as one note each. Files can also be dropped onto the window.
const NOTE_MAX = 200000;
function noteFromFile(name, text) {
  if (text.length > NOTE_MAX) throw Error(name + " is over " + NOTE_MAX.toLocaleString() + " characters.");
  const heading = text.split(String.fromCharCode(10)).find(line => line.startsWith("# "));
  return { title:(heading ? heading.slice(2).trim() : name.replace(/[.][^.]+$/, "").replace(/[-_]+/g, " ")).slice(0, 160), text };
}
function openNoteForm(project) {
  const session = { project, kind:"note" };
  beginPanel(session);
  panel.classList.add("wide");
  panelRender(h("div", { class:"pcard" }, h("form", { key:"form", class:"note-form" },
    h("input", { key:"title", name:"title", class:"note-title", maxlength:"160", required:true, placeholder:"Title", "aria-label":"Title" }),
    h("textarea", { key:"text", name:"text", rows:"16", maxlength:String(NOTE_MAX), required:true, placeholder:"Markdown", "aria-label":"Note" }),
    h("div", { key:"actions", class:"note-actions" },
      h("label", { key:"import", class:"note-import" }, "Import files", h("input", { type:"file", accept:".md,.markdown,.txt,text/markdown,text/plain", multiple:true, hidden:true, "data-note-import":"1" })),
      h("output", { key:"out", role:"status" }),
      h("button", { key:"save", type:"submit" }, "Save")))));
  showPanel();
  const form = pbody.querySelector("form"), out = form.querySelector("output"), save = form.querySelector("button[type=submit]");
  const title = form.querySelector("[name=title]"), text = form.querySelector("[name=text]");
  title.focus();
  const post = note => projectAction(deliveryUrl + "/" + project + "/artifacts", note);
  const done = async () => { if (panelCard === session) closePanel(); await loadDeliveryBoard(); };
  const fail = error => { out.className = "bad"; out.textContent = error.message; save.disabled = false; };
  const importFiles = async files => {
    const list = [...files].filter(file => /[.](md|markdown|txt)$/i.test(file.name));
    out.className = ""; out.textContent = "";
    if (!list.length) return fail(Error("Choose Markdown or text files."));
    try {
      const notes = [];
      for (const file of list) notes.push(noteFromFile(file.name, await file.text()));
      if (notes.length === 1) { title.value = notes[0].title; text.value = notes[0].text; text.focus(); text.setSelectionRange(0, 0); text.scrollTop = 0; return; }
      save.disabled = true;
      for (let i = 0; i < notes.length; i++) { out.textContent = "Saving " + (i + 1) + " of " + notes.length; await post(notes[i]); }
      await done();
    } catch (error) { fail(error); }
  };
  form.querySelector("[data-note-import]").onchange = e => { void importFiles(e.target.files); e.target.value = ""; };
  form.ondragover = e => { e.preventDefault(); form.classList.add("drop"); };
  form.ondragleave = () => form.classList.remove("drop");
  form.ondrop = e => { e.preventDefault(); form.classList.remove("drop"); void importFiles(e.dataTransfer.files); };
  form.onsubmit = async e => {
    e.preventDefault();
    save.disabled = true;
    try {
      const saved = await post({ title:title.value, text:text.value });
      await done();
      if (saved && saved.path) void openDocument(RAY + "/" + saved.path);
    } catch (error) { fail(error); }
  };
}
function openProjectRecordForm(project, kind) {
  const spec = projectRecordForms[kind];
  if (!spec) return;
  const session = { project, kind };
  beginPanel(session);
  panelRender(h("div", { class:"pcard" }, h("h2", { key:"title" }, spec.title), h("form", { key:"form", class:"task-edit" },
    spec.fields.flatMap(([name,label,max,rows]) => [h("label", { key:"label:" + name, for:"record-" + name }, label),
      rows ? h("textarea", { key:"field:" + name, id:"record-" + name, name, rows:String(rows), maxlength:String(max), required:true }) :
        h("input", { key:"field:" + name, id:"record-" + name, name, maxlength:String(max), required:true })]),
    h("div", { key:"actions", class:"task-detail-actions" }, h("button", { key:"save", type:"submit" }, "Save")),
    h("output", { key:"out", class:"bad", role:"status" }))));
  showPanel();
  const form = pbody.querySelector("form");
  form.elements[0].focus();
  form.onsubmit = async e => {
    e.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await projectAction(deliveryUrl + "/" + project + "/" + spec.action, Object.fromEntries(new FormData(form)));
      if (panelCard === session) closePanel();
      if (kind === "decision") await load(true);
      else if (kind === "skill") { detailCache.delete(project + ":skills"); await loadProjectDetail(true); }
      else await loadDeliveryBoard();
    } catch (error) {
      form.querySelector("output").textContent = error.message;
      button.disabled = false;
    }
  };
}
`;
