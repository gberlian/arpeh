export async function copyDocumentReference(href, button) {
  try {
    await navigator.clipboard.writeText(href);
  } catch {
    const field = document.createElement("input");
    field.setAttribute("aria-label", "Document reference");
    field.value = href;
    field.readOnly = true;
    button.parentElement.querySelector("input")?.remove();
    button.after(field);
    field.select();
    if (!document.execCommand("copy")) {
      field.focus();
      return;
    }
    field.remove();
    button.focus();
  }
  button.textContent = "Copied";
}
// The one place that puts ready-made HTML on a page: Markdown the board has rendered and code it has coloured.
export function markdownInto(el, html) {
  el.innerHTML = html;
}
export async function documentMarkdown() {
  const { default: MarkdownIt } = await import(
    new URL("/board/vendor/markdown-it.js", location.href).href
  );
  const md = new MarkdownIt({ html: false, linkify: true, typographer: true });
  md.block.ruler.before(
    "paragraph",
    "doc_embed",
    (state, line, end, silent) => {
      if (state.sCount[line] - state.blkIndent > 3) return false;
      const raw = state.src.slice(
        state.bMarks[line] + state.tShift[line],
        state.eMarks[line],
      );
      const match = /^!\[\[([^\]\n]{1,500})\]\]\s*$/.exec(raw);
      const include = /^\{\{include[ \t]+(.{1,500}?)\}\}\s*$/.exec(raw);
      if (!match && !include) return false;
      if (silent) return true;
      const token = state.push("doc_embed", "", 0);
      token.content = (match || include)[1].trim();
      token.meta = { include: !!include };
      state.line = line + 1;
      return true;
    },
    { alt: ["paragraph"] },
  );
  md.renderer.rules.doc_embed = (tokens, index) =>
    '<div data-doc-embed="' +
    md.utils.escapeHtml(tokens[index].content) +
    '"' +
    (tokens[index].meta.include ? " data-doc-include" : "") +
    "></div>";
  return md;
}
export async function renderBoardDocument(doc, parts, ray) {
  let md = null;
  try {
    md = await documentMarkdown();
  } catch {}
  const docHref = (p, asset) =>
    ray
      ? "/api/board/project/" +
        encodeURIComponent(ray) +
        (asset ? "/doc-asset?path=" : "/doc?view=1&path=") +
        encodeURIComponent(p)
      : (asset ? "/board/doc-asset?path=" : "/board/doc?path=") +
        encodeURIComponent(p);
  const dirOf = (p) => p.split("/").slice(0, -1).join("/");
  const join = (base, rel) => {
    const out = base.split("/");
    for (const s of rel.split("/")) {
      if (s === "..") out.pop();
      else if (s && s !== ".") out.push(s);
    }
    return out.join("/");
  };
  for (const p of parts) {
    const div = document.createElement("div");
    div.className = "part";
    if (md) markdownInto(div, md.render(p.text));
    else {
      div.className += " raw";
      div.textContent = p.text;
    }
    // Relative images and links resolve inside the rays root.
    for (const img of div.querySelectorAll("img[src]")) {
      const s = img.getAttribute("src");
      if (!/^(https?:|data:|\/)/.test(s))
        img.src = docHref(join(dirOf(p.rel), s), true);
    }
    for (const a of div.querySelectorAll("a[href]")) {
      const h = a.getAttribute("href");
      if (/\.md(#.*)?$/i.test(h) && !/^(https?:|\/)/.test(h)) {
        a.dataset.ref = h;
        a.href = docHref(join(dirOf(p.rel), h.replace(/#.*$/, "")), false);
      }
    }
    doc.appendChild(div);
    if (ray && p.rel)
      await finishDocumentMarkdown(div, "rays:" + p.rel, ray, md);
    else wireDocumentLinks(div);
  }
}
// Embeds (owner 6 Dec): a paragraph that is only ![[path#Heading]], ![[path#"phrase"]] or ![[path#L10-L20]] shows the
// live text of its source, read now through the board (doc-embeds.ts); its header folds it and holds the link that opens the source.
export async function finishDocumentMarkdown(container, from, ray, md) {
  wireDocumentLinks(container, from, ray);
  await renderEmbeds(container, from, ray, md);
}
async function renderEmbeds(container, from, ray, md, depth = 0) {
  if (!md) return;
  const jobs = [...container.querySelectorAll("[data-doc-embed]")].map(
    async (p) => {
      const ref = p.dataset.docEmbed;
      const figure = document.createElement("details");
      // A whole document is a spoiler, folded until its header is clicked; a quoted section, phrase or line range starts open.
      figure.open = depth === 0 && /#/.test(ref);
      figure.className = "doc-embed";
      figure.append(
        Object.assign(document.createElement("a"), {
          className: "doc-embed-source",
          href: "#",
        }),
        Object.assign(document.createElement("div"), {
          className: "doc-embed-body",
          textContent: "…",
        }),
      );
      p.replaceWith(figure);
      const link = figure.firstChild,
        body = figure.lastChild,
        head = document.createElement("summary"),
        name = Object.assign(document.createElement("span"), {
          className: "doc-embed-name",
        });
      head.append(name, link);
      figure.prepend(head);
      name.textContent = ref;
      link.textContent = "Open";
      try {
        const r = await fetch(
          "/api/rays/" +
            encodeURIComponent(ray) +
            "/embed?" +
            new URLSearchParams({
              from,
              ref,
              ...(p.hasAttribute("data-doc-include") ? { include: "1" } : {}),
            }),
          { cache: "no-store" },
        );
        const e = await r.json();
        if (!r.ok || e.error) throw Error(e.error || "Embed unavailable");
        name.textContent = e.title + (e.label ? " · " + e.label : "");
        link.dataset.source = e.source;
        link.dataset.start = e.start;
        link.title = "Open " + e.source.replace(/^\w+:/, "");
        link.href =
          "/board/p/" +
          encodeURIComponent(ray) +
          "?" +
          new URLSearchParams({
            doc: e.source,
            ...(e.start ? { line: e.start } : {}),
          });
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        if (e.kind === "md") {
          markdownInto(body, md.render(e.text));
          wireDocumentLinks(body, e.source, ray);
          if (depth < 2) await renderEmbeds(body, e.source, ray, md, depth + 1);
          else
            for (const nested of body.querySelectorAll("[data-doc-embed]"))
              nested.textContent = "![[" + nested.dataset.docEmbed + "]]";
        } else if (e.kind === "page") {
          const frame = Object.assign(document.createElement("iframe"), {
            src: e.page,
            title: e.title,
          });
          frame.setAttribute("sandbox", "allow-scripts");
          frame.style.cssText =
            "display:block;width:100%;aspect-ratio:16/9;border:0";
          body.replaceChildren(frame);
        } else {
          const pre = document.createElement("pre"),
            code = document.createElement("code");
          code.textContent = e.text;
          pre.append(code);
          body.replaceChildren(pre);
        }
        link.onclick = (event) => {
          if (
            event.button ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          openEmbedSource(ray, e.source, e.start);
        };
      } catch (error) {
        figure.classList.add("broken");
        body.textContent = "![[" + ref + "]]: " + error.message;
      }
    },
  );
  await Promise.all(jobs);
}
export function wireDocumentLinks(container, from, ray) {
  for (const a of container.querySelectorAll("a[href]")) {
    const href = a.dataset.ref || a.getAttribute("href");
    if (!href || href.startsWith("#")) continue;
    if (
      from &&
      ray &&
      /\.(md|markdown|txt)(#.*)?$/i.test(href) &&
      !/^([a-z][\w+.-]*:|\/)/i.test(href)
    ) {
      let ref = href;
      try {
        ref = decodeURI(ref);
      } catch {}
      a.href =
        "/api/rays/" +
        encodeURIComponent(ray) +
        "/embed?" +
        new URLSearchParams({ from, ref, open: "1" });
    }
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
}
let openInPanel;
export function setDocumentLinkOpener(open) {
  openInPanel = open;
}
function openEmbedSource(ray, source, start) {
  if (openInPanel) return openInPanel(source, start);
  location.href =
    "/board/p/" +
    encodeURIComponent(ray) +
    "?" +
    new URLSearchParams({ doc: source, ...(start ? { line: start } : {}) });
}
