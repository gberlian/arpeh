/** Workspace chat controls share the planner's composer and tool inspector. */
export const PROJECT_CHAT_CLIENT = `
// 6 Dec idle CPU: a poll sends back the ETag of the answer it holds; 304 means unchanged (no body to send or parse),
// and the held answer is given again with changed: false.
async function pollJson(url, init = {}) {
  const held = (pollJson.held ??= new Map()), last = held.get(url);
  const headers = new Headers(init.headers || {});
  if (last) headers.set("if-none-match", last.tag);
  const response = await fetch(url, { cache: "no-store", ...init, headers });
  if (response.status === 304 && last) return { ok: true, status: 200, data: last.data, changed: false };
  if (response.status === 304) { held.delete(url); return pollJson(url, init); }
  const data = await response.json().catch(() => null), tag = response.headers.get("etag");
  if (response.ok && tag) held.set(url, { tag, data }); else held.delete(url);
  return { ok: response.ok, status: response.status, data, changed: true };
}
const chatListUrl = "/api/rays/" + encodeURIComponent(RAY) + "/chats";
const chatPicker = document.getElementById("workspace-chats");
const agentTabs = document.getElementById("agent-tabs");
const workspaceLayout = document.getElementById("project-layout");
const mobilePanes = document.getElementById("mobile-panes");
const newChatButton = document.getElementById("new-chat");
const newChatDialog = document.getElementById("new-chat-dialog");
const newChatForm = newChatDialog.querySelector("form");
const parallelLog = document.getElementById("parallel-log");
const parallelMeta = document.getElementById("parallel-meta");
const parallelModel = document.getElementById("parallel-model");
const parallelEffort = document.getElementById("parallel-effort");
const parallelModelLabel = document.getElementById("parallel-model-label");
const contextButton = document.getElementById("parallel-context");
// Owner 10 Dec: the Claude subscription's 5-hour and weekly usage sits next to Context; a click opens the details.
const quotaButton = Object.assign(document.createElement("button"), { type: "button", className: "chat-usage", id: "subscription-quota", hidden: true, title: "Subscription usage" });
let quotaData = null, quotaProvider = "";
// A window whose reset time has passed starts again from zero.
const quotaNow = w => !w ? null : w.resetsAt && w.resetsAt <= Date.now() ? 0 : w.percent;
const quotaPct = w => w ? Math.round(quotaNow(w)) + "%" : "–";
function quotaReset(ms) {
  if (!ms) return "";
  const mins = Math.round((ms - Date.now()) / 60000);
  if (mins <= 0) return "has reset";
  const d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
  const left = d ? d + " d " + h + " h" : h ? h + " h " + m + " min" : m + " min";
  return "resets in " + left + " · " + new Date(ms).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
}
function drawQuotaButton() {
  // Owner 11 Dec: a chat running on ChatGPT shows the ChatGPT subscription's limits (one weekly window on most plans).
  if (quotaData && quotaData.pending) { quotaButton.hidden = false; quotaButton.textContent = "5h … · week …"; quotaButton.classList.remove("warn"); return; }
  const q = quotaData, ok = !!q && !q.error && !!(q.fiveHour || q.weekly);
  quotaButton.hidden = !ok;
  if (!ok) return;
  const label = quotaProvider === "codex" ? [q.fiveHour && "5h " + quotaPct(q.fiveHour), q.weekly && "week " + quotaPct(q.weekly)].filter(Boolean).join(" · ") : "5h " + quotaPct(q.fiveHour) + " · week " + quotaPct(q.weekly);
  if (quotaButton.textContent !== label) quotaButton.textContent = label;
  quotaButton.classList.toggle("warn", Math.max(quotaNow(q.fiveHour) ?? 0, quotaNow(q.weekly) ?? 0) >= 80);
}
async function loadQuota(refresh) {
  try {
    const asked = quotaProvider;
    const response = await fetch("/api/board/subscription-usage?workspace=" + encodeURIComponent(RAY) + (asked === "codex" ? "&provider=codex" : "") + (refresh ? "&refresh=1" : ""), { cache: "no-store" });
    const data = await response.json();
    if (asked !== quotaProvider) return quotaData;
    quotaData = data;
  } catch { if (quotaData && quotaData.pending) { quotaData = null; drawQuotaButton(); } return quotaData; }
  drawQuotaButton();
  return quotaData;
}
// Owner 10 Dec: after a subscription switch the label is cleared at once, then shows the new subscription's usage.
function refreshSubscriptionQuota() { quotaData = { pending:true }; drawQuotaButton(); return loadQuota(true); }
function quotaNode(q, loading, busy, refresh) {
  const title = h("h2", { key:"title" }, "Subscription usage");
  if (loading && (!q || q.pending)) return h("div", { class:"pcard usage" }, title, h("p", { key:"loading", class:"mute" }, "Loading…"));
  if (!q || q.error || q.pending) return h("div", { class:"pcard usage" }, title, h("p", { key:"error" }, q?.error || "Could not read the subscription usage."));
  const rows = (q.windows || []).flatMap((w, i) => {
    const p = quotaNow(w);
    return [h("h3", { key:"name:" + i }, w.label), h("div", { key:"used:" + i, class:"big" }, p + "% used"),
      h("div", { key:"bar:" + i, class:"ctxbar" }, h("i", { key:"fill", style:"width:" + Math.min(100, p) + "%;background:var(" + (p >= 80 ? "--busy" : "--done") + ")" })),
      h("p", { key:"reset:" + i, class:"mute" }, quotaReset(w.resetsAt) + (w.status && w.status !== "allowed" ? " · " + w.status.replace(/_/g, " ") : ""))];
  });
  const extra = q.extraUsage?.inUse ? "Extra usage beyond the plan is being used."
    : q.extraUsage?.status === "allowed" ? "Extra usage beyond the plan is available."
    : "Extra usage beyond the plan is off" + (q.extraUsage?.reason === "org_level_disabled" ? " (disabled for the organisation)." : ".");
  const at = new Date(q.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return h("div", { class:"pcard usage" }, title,
    h("p", { key:"about", class:"mute" }, q.provider === "codex" ? "The ChatGPT subscription this chat uses" + (q.plan ? " (" + q.plan + " plan)." : ".") : "The Claude subscription the agents use now. Every workspace and agent on this board shares these limits."), rows,
    q.provider === "codex" ? null : h("p", { key:"extra" }, extra), h("p", { key:"at", class:"mute" }, q.provider === "codex" ? "Reported by ChatGPT at " + at + "." : "Reported by Claude at " + at + ". It updates with every agent reply."),
    h("p", { key:"refresh" }, h("button", { key:"button", type:"button", "data-quota-refresh":"1", disabled:busy, onClick:refresh }, busy ? "Refreshing…" : "Refresh")));
}
quotaButton.onclick = async () => {
  const request = { quota: true };
  beginPanel(request);
  let busy = false;
  const draw = (q, loading) => {
    if (panelCard !== request) return;
    panelRender(quotaNode(q, loading, busy, async () => { busy = true; draw(q); const next = await loadQuota(true); busy = false; draw(next); }));
  };
  draw(quotaData, true);
  showPanel();
  draw(await loadQuota(true));
};
setInterval(() => { if (document.visibilityState === "visible") loadQuota(); }, 60000);
loadQuota();
// Owner 8 Dec: while a turn runs the chat follows its newest step like a terminal. Scrolling up stops following and
// shows Jump to latest; scrolling back to the bottom (or Jump to latest) follows again.
let followLog = true, logBusy = false;
const jumpLatest = Object.assign(document.createElement("button"), { type: "button", className: "quiet jump-latest", textContent: "Jump to latest", hidden: true });
parallelLog.after(jumpLatest);
const followLatest = () => { followLog = true; jumpLatest.hidden = true; parallelLog.scrollTop = parallelLog.scrollHeight; };
jumpLatest.onclick = followLatest;
// Owner 10 Dec: new tool output must never move the chat the owner is reading. Only the owner's own scrolling changes
// whether the chat follows its newest line; scroll events caused by a redraw (content that shrank or grew) are ignored.
let drawGuard = 0;
for (const type of ["wheel", "touchmove", "pointerdown", "keydown"]) parallelLog.addEventListener(type, () => { drawGuard = 0; }, { passive: true });
parallelLog.addEventListener("scroll", () => {
  if (performance.now() < drawGuard) return;
  followLog = parallelLog.scrollHeight - parallelLog.scrollTop - parallelLog.clientHeight < 60;
  jumpLatest.hidden = followLog || !logBusy || parallelLog.hidden;
}, { passive: true });
// Owner 7 Dec: Stop ends the running turn: its model call and commands end, the turn is recorded as stopped by the
// owner, and what it changed is merged as at the end of any turn.
const stopTurnButton = Object.assign(document.createElement("button"), { type: "button", id: "stop-turn", className: "quiet", textContent: "Stop", hidden: true });
stopTurnButton.onclick = async () => {
  const id = activeChat;
  if (!id || stopTurnButton.dataset.chat) return;
  stopTurnButton.dataset.chat = id;
  stopTurnButton.disabled = true;
  stopTurnButton.textContent = "Stopping…";
  const state = composerState(id);
  try {
    const response = await withPageToken(thisChatUrl(id) + "/stop", "{}", AbortSignal.timeout(6 * 60_000));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || "Could not stop this turn.");
    state.status = ""; state.error = false;
  } catch (error) {
    state.status = error.name === "TimeoutError" ? "Still stopping; it ends within a few minutes." : error.message;
    state.error = true;
  } finally {
    delete stopTurnButton.dataset.chat;
    paintComposer();
    void loadParallelChat();
    void loadParallelChats();
  }
};
const resetProjectChat = document.getElementById("reset-project-chat");
const noProjectAgent = document.getElementById("no-project-agent");
const chatTitle = workspaceLayout.querySelector(".chat-title");
const sidebarProjectHeading = document.getElementById("project-sidebar-heading");
const projectConnect = document.getElementById("project-connect");
const agentMenuTrigger = document.getElementById("agent-menu-trigger");
const composerStates = new Map();
// Owner 10 Dec: the message box is as tall as its text, also when the text is put back after switching project or chat.
let grownText = null;
function growChatText() {
  chatText.style.height = "auto";
  if (!chatText.scrollHeight) return;
  chatText.style.height = chatText.scrollHeight + "px";
  grownText = chatText.value;
}
const parallelTools = new Map();
let parallelChats = [], activeChat = "", activeChatData = null, chatSignature = "";
let cardForNewChat = null, chatPickerSignature = "", parallelRequest = 0;
let focusedAgentTurn = "";
let scopedChatProject = "";
let workspaceModels, workspaceCatalog, inheritedModel = "";
const chatModelValue = model => model && model !== "default" ? model : inheritedModel;
const modelPlaceholder = () => new Option("Model…", "");
const pendingModelKey = () => "apetown-model:" + RAY + ":" + selectedProject;
const thisChatUrl = id => chatListUrl + "/" + encodeURIComponent(id);
if (TASK_BOARD) {
  workspaceLayout.classList.remove("delivery-layout");
  document.getElementById("workspace-services").hidden = true;
}
else {
  sidebarProjectHeading.append(agentMenuTrigger);
  // Owner 7 Dec: the agent's state and Context (with its size) sit in a small bar right above the message box, and
  // stay when another tab is open.
  const agentBar = document.createElement("div");
  agentBar.id = "agent-bar";
  agentBar.className = "agent-bar";
  const stateEl = document.createElement("small");
  stateEl.id = "sidebar-agent-state";
  stateEl.hidden = true;
  agentBar.append(stateEl, stopTurnButton, quotaButton, contextButton);
  compose.before(agentBar);
}
// Phone width: Project or Chat fills the screen; the last one chosen comes back on the next visit.
const MOBILE_PANE_KEY = "apetown-pane:" + RAY;
function setMobilePane(pane) {
  if (TASK_BOARD) return;
  if (pane !== "agents") cancelChatDictation();
  workspaceLayout.classList.toggle("agents-view", pane === "agents");
  for (const button of mobilePanes.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.mobilePane === pane));
  try { localStorage.setItem(MOBILE_PANE_KEY, pane); } catch {}
}
mobilePanes.onclick = e => {
  const pane = e.target.closest("[data-mobile-pane]")?.dataset.mobilePane;
  if (pane) setMobilePane(pane);
  if (pane === "agents" && matchMedia("(max-width:900px)").matches) requestAnimationFrame(followLatest);
};
try { if (localStorage.getItem(MOBILE_PANE_KEY) === "agents") setMobilePane("agents"); } catch {}
function renderAgentTabs() {
  if (TASK_BOARD) return;
  const scroll = agentTabs.scrollLeft, focused = agentTabs.contains(document.activeElement) ? document.activeElement.dataset.agentChat : "";
  const scoped = projectChatOptionsForBoard();
  agentTabs.hidden = scoped.length < 2 || scoped.some(chat => chat.projectId === selectedProject);
  tradRender(h(Fragment, null, scoped.map(chat => h("button", { key:chat.id, type:"button", "data-agent-chat":chat.id, "aria-pressed":String(chat.id === activeChat),
    title:chat.title + (chat.busy ? " · Working" : "") },
    chat.busy ? h("span", { key:"busy", class:"agent-tab-indicator", "aria-label":"Working" }, "●") : null, chat.title))), agentTabs);
  agentTabs.scrollLeft = scroll;
  [...agentTabs.children].find(button => button.dataset.agentChat === focused)?.focus({ preventScroll:true });
}
function projectChatOptionsForBoard() {
  return parallelChats.filter(chat => selectedProject && chat.projectId === selectedProject);
}
function syncProjectChat() {
  if (TASK_BOARD) return;
  const project = deliveryData?.projects.find(item => item.id === selectedProject);
  const choices = projectChatOptionsForBoard();
  const primary = choices.find(chat => chat.projectId === selectedProject);
  const changed = scopedChatProject !== selectedProject;
  const retained = !changed && choices.find(chat => chat.id === activeChat);
  const selected = retained || primary || choices[0];
  scopedChatProject = selectedProject;
  chatTitle.textContent = primary && selected !== primary ? selected.title : "Agent";
  noProjectAgent.querySelector("p").textContent = project ? "This workspace needs an AI connection." : "Select a project to start a chat.";
  projectConnect.hidden = !project || !P?.editEnabled;
  if (changed && !activeChat) {
    chatText.value = composerState().text;
    chatText.placeholder = "Message";
    chatText.setAttribute("aria-label", chatText.placeholder);
    if (!selected) showPendingModel();
  }
  if ((selected?.id || "") !== activeChat) selectWorkspaceChat(selected?.id || "");
  else { paintComposer(); renderAgentTabs(); }
}
agentTabs.onclick = e => {
  const id = e.target.closest("[data-agent-chat]")?.dataset.agentChat;
  if (id) openBoardAgent(id);
};
function loadWorkspaceModels() {
  workspaceModels ??= fetch("/api/rays/" + encodeURIComponent(RAY) + "/model", { cache:"no-store", signal:AbortSignal.timeout(7000) })
    .then(async response => {
      if (!response.ok) throw Error("Could not load models.");
      return response.json();
    }).catch(error => { workspaceModels = undefined; throw error; });
  return workspaceModels;
}
function populateEfforts(select, model, saved) {
  const labels = { none:"None", minimal:"Minimal", low:"Low", medium:"Medium", high:"High", xhigh:"Extra high", max:"Maximum", ultra:"Ultra" };
  const efforts = model?.efforts || [];
  select.replaceChildren(...efforts.map(level => new Option(labels[level] || level, level)));
  select.parentElement.hidden = !efforts.length;
  select.value = efforts.includes(saved) ? saved : efforts.includes("low") ? "low" : efforts[0] || "";
}
function modelEfforts(select, model, effort) {
  populateEfforts(select, workspaceCatalog?.models?.find(entry => entry.id === chatModelValue(model)), effort);
}
function pendingChatChoice(state) {
  const entry = workspaceCatalog?.models?.find(item => item.id === (state.model || inheritedModel));
  if (!entry) return {};
  const model = entry.id !== inheritedModel ? entry.id : "";
  const effort = entry.efforts?.includes(state.effort) ? state.effort : "";
  return model || effort ? { model:model || "default", effort } : {};
}
function clearPendingChoice(state, project) {
  state.model = state.effort = undefined;
  try { sessionStorage.removeItem("apetown-model:" + RAY + ":" + project); sessionStorage.removeItem("apetown-model:" + RAY + ":" + project + ":effort"); } catch {}
}
async function populateChatModels(select, model, isCurrent = () => true) {
  const catalog = await loadWorkspaceModels();
  if (!isCurrent()) return;
  workspaceCatalog = catalog;
  const models = [...(catalog.models || [])];
  if (model && model !== "default" && catalog.provider === (/^claude/i.test(model) ? "claude" : "codex") && !models.some(m => m.id === model))
    models.push({ id:model, name:model, provider:catalog.provider });
  // Owner 7 Dec: no "Workspace default" entry; the workspace's model is selected until the chat picks its own.
  inheritedModel = catalog.saved && catalog.saved !== "default" ? catalog.saved : catalog.defaultModel || "";
  if (inheritedModel && !models.some(m => m.id === inheritedModel)) models.push({ id:inheritedModel, name:inheritedModel, provider:/^claude/i.test(inheritedModel) ? "claude" : "codex" });
  const label = m => m.name || m.id;
  const groups = [["claude", "Claude"], ["codex", catalog.auth === "chatgpt-plan" ? "ChatGPT" : "Codex"]].map(([key, name]) => {
    const items = models.filter(m => (m.provider || (/^claude/i.test(m.id) ? "claude" : "codex")) === key);
    if (!items.length) return null;
    const group = document.createElement("optgroup");
    group.label = name;
    group.append(...items.map(m => new Option(label(m), m.id)));
    return group;
  }).filter(Boolean);
  select.replaceChildren(...groups);
  select.value = models.some(entry => entry.id === model) ? model : inheritedModel;
}
async function changeChatModel() {
  const id = activeChat, data = activeChatData, state = composerState(), model = parallelModel.value;
  modelEfforts(parallelEffort, model, parallelEffort.value);
  const effort = parallelEffort.value;
  if (!id && !TASK_BOARD) {
    state.model = model; state.effort = effort;
    try { sessionStorage.setItem(pendingModelKey(), model); sessionStorage.setItem(pendingModelKey() + ":effort", effort); } catch {}
    return;
  }
  if (!id || !data || state.modelSaving) return;
  state.modelSaving = true;
  if (state.error) { state.error = false; state.status = ""; }
  parallelModel.disabled = parallelEffort.disabled = true;
  paintComposer();
  try {
    const response = await withPageToken(thisChatUrl(id) + "/model", JSON.stringify({ model, effort }), AbortSignal.timeout(15000));
    const body = await response.json();
    if (!response.ok) throw Error(body.error || "Could not save the model.");
    if (activeChat === id && activeChatData) { activeChatData.model = body.model; activeChatData.effort = body.effort; }
    state.status = "";
  } catch (error) {
    state.status = error.message;
    state.error = true;
  } finally {
    state.modelSaving = false;
    if (activeChat === id) {
      parallelModel.value = chatModelValue(activeChatData?.model);
      modelEfforts(parallelEffort, activeChatData?.model, activeChatData?.effort);
      parallelModel.disabled = parallelEffort.disabled = false;
      paintComposer();
    }
  }
}
parallelModel.onchange = () => changeChatModel();
parallelEffort.onchange = () => changeChatModel(true);

// Owner 10 Dec: an unsent message stays with its chat in this browser, so it is still there after switching workspace
// (a page load) and coming back. Sending or emptying the box removes it.
const draftKey = id => "apetown-draft:" + RAY + ":" + id;
function savedDraft(id) { try { return localStorage.getItem(draftKey(id)) || ""; } catch { return ""; } }
function keepDraft(id, text) { try { if (text) localStorage.setItem(draftKey(id), text); else localStorage.removeItem(draftKey(id)); } catch {} }
function composerState(id = activeChat || (!TASK_BOARD && selectedProject ? "project:" + selectedProject : "")) {
  if (!composerStates.has(id)) composerStates.set(id, { id, text: savedDraft(id), status: "", error: false, sending: false, retry: null });
  return composerStates.get(id);
}
function paintComposer() {
  const state = composerState();
  if (grownText !== chatText.value) requestAnimationFrame(growChatText);
  chatStatus.textContent = state.status || (TASK_BOARD && activeChatData?.busy ? "Working…" : "");
  chatStatus.classList.toggle("err", state.error);
  // Owner 7 Dec: one composer for a new chat and an existing one; the model select is always there.
  parallelModelLabel.hidden = TASK_BOARD && !activeChat;
  if (!TASK_BOARD) {
    const ready = !!activeChat || !!selectedProject && !!deliveryData?.connected;
    compose.hidden = !(P?.editEnabled || window.__arpehMe?.guest) || !ready;
    noProjectAgent.hidden = ready;
    // Owner 6 Dec: the message box stays at the bottom of an empty chat, and Context is there before the first message.
    parallelLog.hidden = !activeChat && !ready;
    contextButton.hidden = !activeChat && !ready;
    agentMenuTrigger.hidden = !activeChatData;
  }
  resetProjectChat.hidden = !activeChatData?.projectId || !P?.editEnabled;
  resetProjectChat.disabled = !!(activeChatData?.busy || state.sending || state.resetting);
  paintChatImages(state);
  paintChatDictation(state);
  sendBtn.disabled = (!chatText.value.trim() && !state.images?.length) || state.sending || state.resetting || (!TASK_BOARD && !activeChat && !(selectedProject && deliveryData?.connected)) ||
    (!!activeChat && (state.modelSaving || !activeChatData || activeChatData.busy));
}
async function loadParallelChats() {
  try {
    const response = await pollJson(chatListUrl);
    if (!response.ok) return;
    const data = response.data;
    legacyChatAttachments = !!data.enabled;
    const activeCards = chats => JSON.stringify(chats.filter(chat => chat.running && chat.card).map(chat => chat.id).sort());
    const before = activeCards(parallelChats);
    parallelChats = (data.chats || []).filter(chat => TASK_BOARD ? !chat.projectId : !!chat.projectId);
    if (!TASK_BOARD) parallelChats.sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    chatPicker.hidden = !TASK_BOARD || !(data.enabled || parallelChats.length);
    newChatButton.hidden = !TASK_BOARD || !data.enabled || P?.editEnabled === false || !!P?.deliveryWorkflow;
    syncProjectChat();
    const signature = JSON.stringify(parallelChats);
    if (signature === chatPickerSignature) return;
    chatPickerSignature = signature;
    const options = [...(TASK_BOARD ? [new Option("Planner", "")] : []),
      ...parallelChats.map(chat => new Option(chat.title + (chat.busy ? " · Working" : ""), chat.id))];
    chatPicker.replaceChildren(...options);
    chatPicker.value = activeChat;
    renderAgentTabs();
    if (before !== activeCards(parallelChats)) refreshBoardActivity();
    if (panelCard?.c && panelCard.id) drawCardChats();
  } catch {}
}
// Before a project's first message: the model it will use (the workspace's, or the one picked for it).
function showPendingModel() {
  const state = composerState(), project = selectedProject;
  try { state.model ??= sessionStorage.getItem(pendingModelKey()) || undefined; state.effort ??= sessionStorage.getItem(pendingModelKey() + ":effort") || undefined; } catch {}
  parallelModel.disabled = true;
  void populateChatModels(parallelModel, state.model, () => !activeChat && selectedProject === project)
    .then(() => { if (!activeChat && selectedProject === project) { parallelModel.disabled = false; modelEfforts(parallelEffort, parallelModel.value, state.effort); } }).catch(() => {});
}
function selectWorkspaceChat(id) {
  if (id && id === activeChat && activeChatData) return;
  cancelChatDictation();
  composerState().text = chatText.value;
  activeChat = id;
  activeChatData = null;
  drawAgentState(null);
  if (!TASK_BOARD) rowMenu.close(agentMenuTrigger);
  chatSignature = "";
  parallelRequest++;
  chatPicker.value = id;
  const isParallel = !!id;
  parallelLog.hidden = parallelMeta.hidden = contextButton.hidden = !isParallel;
  parallelModel.disabled = true;
  parallelModel.removeAttribute("data-chat");
  parallelModel.replaceChildren(modelPlaceholder());
  populateEfforts(parallelEffort, null);
  if (!isParallel && !TASK_BOARD) showPendingModel();
  document.querySelector(".chat").classList.toggle("parallel-active", isParallel || !TASK_BOARD);
  chatText.value = composerState().text;
  chatText.placeholder = TASK_BOARD && !isParallel ? "Message the planner" : "Message";
  chatText.setAttribute("aria-label", chatText.placeholder);
  tradRender(isParallel ? h("p", { class:"mute" }, "Loading chat…") : null, parallelLog);
  followLog = true; jumpLatest.hidden = true;
  tradRender(null, parallelMeta);
  parallelTools.clear();
  try { sessionStorage.setItem("workspace-chat-" + RAY, id); } catch {}
  paintComposer();
  renderAgentTabs();
  if (isParallel) void loadParallelChat();
}
chatPicker.onchange = () => selectWorkspaceChat(chatPicker.value);

function revealAgentTurn() {
  if (!focusedAgentTurn) return;
  const entry = parallelLog.querySelector('[data-agent-turn="' + CSS.escape(focusedAgentTurn) + '"]');
  if (entry) {
    entry.scrollIntoView({ block:"nearest" });
    entry.querySelector("button")?.focus({ preventScroll:true });
  }
  focusedAgentTurn = "";
}
function openBoardAgent(id, turn = "") {
  showProjectDetails("chat");
  focusedAgentTurn = turn;
  if (id === activeChat && activeChatData) revealAgentTurn();
  else selectWorkspaceChat(id);
  syncProjectChat();
}

async function loadParallelChat() {
  const id = activeChat;
  if (!id) return;
  const request = ++parallelRequest;
  try {
    const response = await pollJson(thisChatUrl(id), { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error("Could not load this chat.");
    const data = response.data;
    if (request !== parallelRequest) return;
    const completed = activeChatData?.busy && !data.busy;
    if (quotaProvider !== (data.provider || "")) {
      const was = quotaProvider;
      quotaProvider = data.provider || "";
      if (was === "codex" || quotaProvider === "codex") { quotaData = null; drawQuotaButton(); void loadQuota(); } else drawQuotaButton();
    }
    // A reply just ended: its quota reading is new.
    if (completed) void loadQuota();
    if (workspaceCatalog && (workspaceCatalog.provider !== data.provider || workspaceCatalog.auth !== data.auth)) {
      workspaceModels = workspaceCatalog = undefined;
      parallelModel.removeAttribute("data-chat");
    }
    activeChatData = data;
    const state = composerState(id);
    if (!state.modelSaving && parallelModel.dataset.chat !== id) {
      parallelModel.dataset.chat = id;
      void populateChatModels(parallelModel, data.model, () => activeChat === id).then(() => {
        if (activeChat === id) {
          parallelModel.value = chatModelValue(activeChatData?.model);
          modelEfforts(parallelEffort, activeChatData?.model, activeChatData?.effort);
          parallelModel.disabled = !!state.modelSaving;
        }
      }).catch(() => {
        if (activeChat === id) {
          parallelModel.removeAttribute("data-chat");
          parallelModel.replaceChildren(data.model && data.model !== "default" ? new Option(data.model, data.model) : modelPlaceholder());
        }
      });
    } else if (!state.modelSaving && !parallelModel.disabled) {
      parallelModel.value = chatModelValue(data.model);
    }
    paintComposer();
    drawAgentState(data);
    const signature = JSON.stringify(data);
    if (signature !== chatSignature) {
      chatSignature = signature;
      drawParallelChat(data);
    }
    if (completed && !TASK_BOARD) void load();
    revealAgentTurn();
  } catch (error) {
    if (request === parallelRequest && !activeChatData) {
      tradRender(h("p", { class:"mute", role:"status" }, error.message), parallelLog);
    }
  }
}
// The bar right above the message box (owner 7 Dec): the working copy being prepared, or the step running now with its
// time and Stop beside it; nothing when idle.
const agentStateEl = () => document.getElementById("sidebar-agent-state");
const kTokens = n => n >= 1000 ? Math.round(n / 1000) + "k" : String(n);
// Owner 7 Dec: while a working copy is made, the bar above the message box reads "Preparing working copy · 70%".
const preparingLine = p => "Preparing working copy" + (p && p.percent ? " · " + p.percent + "%" : "");
async function whilePreparing(project, work) {
  let done = false;
  void (async () => {
    while (!done) {
      await new Promise(resolve => setTimeout(resolve, 700));
      try {
        const data = await (await fetch(chatListUrl, { cache:"no-store" })).json();
        const el = agentStateEl(), p = data.preparing?.[project];
        if (!done && el && p && selectedProject === project) { el.hidden = false; tradRender(h("span", { class:"working" }, preparingLine(p)), el); }
      } catch {}
    }
  })();
  try { return await work(); } finally { done = true; }
}
// Owner 8 Dec ("status line above chat is missing like saying how long running step is going"): while a turn runs the
// bar reads the step that runs now and how long it has run, ticking: "Step 19 · 12 s", or "Thinking · 4 s" between
// steps. The command itself shows in the chat under its step, not here (owner 8 Dec: it doesn't fit). Idle, nothing.
function elapsedLabel(at) {
  const t = Date.parse(at || "");
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  return s < 60 ? s + " s" : Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s";
}
function runningStep(data) {
  const turn = data?.busy && !data.preparing ? data.turns?.at(-1) : null;
  if (!turn) return null;
  const events = turn.events || [], ended = new Set(events.filter(e => e.kind === "end").map(e => e.id));
  const open = events.filter(e => e.kind === "start" && !ended.has(e.id)).at(-1);
  if (open) return { label:"Step " + ((open.step ?? 0) + 1), since:open.at };
  const last = events.filter(e => e.kind === "end").at(-1);
  return { label:"Thinking", since:last?.at || turn.at, model:turn.live?.model };
}
function agentStateNode(data) {
  if (data.preparing) return h("span", { class:"working" }, preparingLine(data.preparing));
  const step = runningStep(data);
  if (!step) return null;
  const since = elapsedLabel(step.since);
  // Owner 10 Dec: while it thinks, the line shows the model is alive: the tokens it has produced so far keep growing. Plain text, no window.
  const m = step.model, count = n => n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);
  const tokens = m ? (m.thinking || 0) + Math.round((m.chars || 0) / 4) : 0;
  return h("span", { class:"working" }, step.label, since ? " \u00B7 " : null, since ? h("span", { "data-elapsed":step.since }, since) : null,
    tokens ? " \u00B7 " : null, tokens ? h("span", { key:"live-model", class:"live-model" }, count(tokens) + " tokens") : null);
}
setInterval(() => {
  for (const el of document.querySelectorAll("[data-elapsed]")) { const text = elapsedLabel(el.dataset.elapsed); if (el.textContent === text) continue;
    if (el.childNodes.length === 1 && el.firstChild.nodeType === 3) el.firstChild.nodeValue = text; else el.textContent = text; }
}, 1000);
function drawAgentState(data) {
  const el = agentStateEl();
  if (!el) return;
  const node = TASK_BOARD || !data ? null : agentStateNode(data);
  tradRender(node, el);
  el.hidden = !node;
  // Stop shows only while a turn runs (not while its working copy is prepared); it reads Stopping… until it ended.
  const stopping = !!data?.turns?.at(-1)?.stopping || stopTurnButton.dataset.chat === activeChat;
  stopTurnButton.hidden = TASK_BOARD || !data?.busy || !!data.preparing || !P?.editEnabled;
  stopTurnButton.disabled = stopping;
  stopTurnButton.textContent = stopping ? "Stopping…" : "Stop";
  const label =!TASK_BOARD && Number.isFinite(data?.contextTokens) ? "Context · " + kTokens(data.contextTokens) : "Context";
  if (contextButton.textContent !== label) contextButton.textContent = label;
}
// Owner 10 Dec: the chat log is drawn with the TradJS renderer. Each turn is a keyed row, so a refresh patches only what
// changed: rows, scroll positions, text selections and opened messages stay as they are.
// Markdown arrives as HTML; it is set on its element only when it changed.
function rawHtml(html) { return el => { if (el && el.__html !== html) { markdownInto(el, html); el.__html = html; } }; }
const chatHtmlCache = new Map();
function cachedChatHtml(key, source, make) {
  const held = chatHtmlCache.get(key);
  if (held && held.source === source) return held.html;
  if (chatHtmlCache.size > 600) chatHtmlCache.clear();
  const html = make();
  chatHtmlCache.set(key, { source, html });
  return html;
}
// A pane marked follow (the steps list, a running command's output) keeps to its newest line, like a terminal, unless
// the owner scrolled it up; a new one starts at its newest line. Every other pane keeps its place by itself.
function renderKeepingScroll(root, vnode) {
  const atEnd = pane => pane.scrollHeight - pane.scrollTop - pane.clientHeight < 8;
  const before = new Map([...root.querySelectorAll("[data-scroll-key].follow")].map(pane => [pane.dataset.scrollKey, atEnd(pane)]));
  tradRender(vnode, root);
  for (const pane of root.querySelectorAll("[data-scroll-key].follow")) {
    const was = before.get(pane.dataset.scrollKey);
    if (was === undefined || was) pane.scrollTop = pane.scrollHeight;
  }
}
function toolRowNode(x, registry) {
  const key = x.id ? "tool:" + x.id : "t" + (++chatToolSeq); registry.set(key, x);
  const label = rawCmd() && x.input && typeof x.input.command === "string" ? x.input.command.split(String.fromCharCode(10))[0].slice(0, 160) : x.name;
  const tool = x.tool || x.name, gist = toolGist(x);
  const status = x.ok === null ? runningLabel(x.startedAt) : x.ok === false ? "Failed" : spanMs(x.durationMs);
  return h("button", { key, type:"button", class:"trow" + (x.ok === false ? " bad" : ""), "data-read-tool":key, title:label },
    h("code", { key:"name" }, tool),
    label && label !== tool ? h("span", { key:"label", class:"tt" }, label) : gist ? h("span", { key:"gist", class:"tg" }, gist) : null,
    status ? h("span", { key:"status", class:"tm2", "data-since":x.ok === null && x.startedAt ? x.startedAt : undefined }, status) : null);
}
// Owner 10 Dec: a running turn shows the tree of its steps: what the agent said before each step, then that step's
// tools. No command or output inline (several tools run at once); a tool's row opens its details.
function toolActivityNode(t, registry) {
  const steps = (t.steps || [{ tools: t.tools }]).map(s => ({ ...s, tools:s.tools || [] })).filter(s => s.tools.length || s.say);
  const tools = steps.flatMap(s => s.tools);
  if (!steps.length) return null;
  const names = [...new Set(tools.map(x => x.tool || x.name))];
  const namesLabel = names.slice(0, 3).join(", ") + (names.length > 3 ? " +" + (names.length - 3) : "");
  const n = tools.length, bad = tools.filter(x => x.ok === false).length, id = t.activityId || "tools:" + (t.turnId || t.at);
  const rows = steps.map(s => {
    const list = s.tools.map(x => toolRowNode(x, registry));
    return steps.length === 1 && !s.say ? list :
      h("div", { key:"step:" + s.index, class:"tstep" }, h("span", { key:"step-label", class:"mute" }, s.label || "Step " + (s.index + 1)),
        s.say ? h("p", { key:"say", class:"tsay" }, s.say) : null, list);
  });
  return h("section", { key:"tools", class:"tool-activity" },
    h("div", { key:"summary" }, n + (n === 1 ? " tool" : " tools") + " · ", h("span", { key:"names", class:"tool-names" }, namesLabel),
      bad ? h("span", { key:"bad" }, " · ", h("span", { class:"bad" }, bad + " failed")) : null),
    h("div", { key:"steps", class:"tsteps scroll-pane follow", tabindex:"0", "aria-label":"Tool activity", "data-scroll-key":id }, rows));
}
function chatTurnNode(data, turn, isLast) {
  const live = data.busy && isLast;
  const canResume = isLast && !data.busy && (P?.editEnabled || window.__arpehMe?.guest);
  const direct = turn.auth === "chatgpt-plan";
  const starts = turn.events.filter(event => event.kind === "start" && !["context_fold", "no_progress"].includes(event.name));
  let tools = null;
  if (live || TASK_BOARD) {
    const ends = new Map(turn.events.filter(e => e.kind === "end").map(e => [e.id, e]));
    const steps = new Map();
    for (const e of starts) {
      const end = ends.get(e.id);
      const index = e.step ?? 0, list = steps.get(index) || [];
      list.push({ id:e.id, name: e.title || e.name, tool: e.name, input: e.input, result: end?.output, ok: end ? !end.failed : null,
        startedAt:e.at, endedAt:end?.at, tail:end ? undefined : turn.live?.[e.id]?.tail,
        durationMs:end?.durationMs ?? (end?.at && e.at ? Date.parse(end.at)-Date.parse(e.at) : null) });
      steps.set(index, list);
    }
    const says = new Map(turn.events.filter(e => e.kind === "say" && e.text).map(e => [e.step ?? 0, e.text]));
    for (const index of says.keys()) if (!steps.has(index)) steps.set(index, []);
    tools = toolActivityNode({ activityId:"chat:" + turn.id, steps:[...steps].sort((a,b)=>a[0]-b[0]).map(([index,tools]) => ({
      index, tools, say:says.get(index), label:direct ? "GPT response " + (index+1) :
        (turn.provider || data.provider) === "codex" ? (data.projectId ? "After Codex turn " : "Codex turn ") + (index+1) : "",
    })) }, parallelTools);
  }
  const at = turn.endedAt || turn.at;
  const stamp = new Date(at).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
  // Owner 6 Dec: the whole line (tools, time, duration, price) opens the turn's details, with or without tools.
  const toolLabel = starts.length ? starts.length + (starts.length === 1 ? " tool" : " tools") : "";
  const usd = turn.usd?.length ? "$" + turn.usd.map(v => v.toFixed(v < .01 ? 4 : 2)).join("–") : "";
  // Owner 11 Dec: the row shows the price (an API list-price estimate on a subscription); the tool count only when no price is known.
  // Owner 11 Dec: the row links to the commit this message merged; it opens in the commit window.
  const mergedTo = data.projectId ? [...turn.events].reverse().map(e => e.kind === "end" && typeof e.output === "string" ? /^Merged .*[.]{2}([0-9a-f]{7,40})[)]/.exec(e.output) : null).find(Boolean)?.[1] : "";
  const facts = live ? ["Working…"] : [usd || toolLabel, spanMs(turn.ms)].filter(Boolean);
  const message = (who, html) => {
    const key = "message:" + who + ":" + turn.id;
    return h("div", { key:who, class:"msg" + (openMessages.has(key) ? " open" : ""), "data-scroll-key":key, ref:rawHtml(html) });
  };
  const incoming = () => cachedChatHtml("owner:" + turn.id, (turn.source || "") + "|" + turn.text + "|" + (turn.images?.length || 0),
    () => (turn.source ? agentEventHtml(turn) : chatMd(turn.text)) + chatImagesHtml(turn.images));
  const reply = () => cachedChatHtml("reply:" + turn.id, turn.answer + "|" + (turn.events?.length || 0), () => linkAskedDecisions(chatMd(turn.answer), turn));
  const start = data.projectId && turn.id === data.projectId;
  const folds = (turn.events || []).filter(e => e.kind === "start" && e.name === "context_fold" && e.title);
  return h("div", { key:turn.id, class:"ex", id:"turn-" + turn.id, "data-agent-turn":turn.id },
    start ? null : h("div", { key:"asked", class:"turn " + (turn.source ? "board-event" : "owner") }, turn.by ? h("small", { key:"by", class:"turn-by", "data-no-translate":"" }, turn.by) : null, message("owner", incoming())),
    h("div", { key:"session", class:"turn session" },
      h("div", { key:"meta", class:"agent-turn-activity" }, h("button", { key:"open", type:"button", "data-chat-turn":turn.id },
        facts.join(" · ") + (facts.length ? " · " : ""), h("time", { datetime:at }, stamp)),
        mergedTo ? h("a", { key:"commit", "data-turn-commit":mergedTo, title:"Open the commit this message made", href:"/board/diff?" + new URLSearchParams({ ray:RAY, project:data.projectId, hash:mergedTo }).toString(),
          onClick:e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); openCommitDiff(e.currentTarget); } }, "commit " + mergedTo.slice(0, 7)) : null,
        // Owner 11 Dec: Delete sits in a three-dot menu that shows when the pointer is on this row.
        !live && P?.editEnabled ? h("details", { key:"menu", class:"row-menu turn-menu" }, h("summary", { key:"s", "aria-label":"Message actions" }, "⋯"),
          h("div", { key:"d" }, h("button", { type:"button", "data-delete-turn":turn.id }, "Delete message"))) : null),
      tools,
      // Owner 7 Dec: a fold in the middle of a turn shows as a line in that turn, in plain words.
      folds.map((e, i) => h("p", { key:"fold:" + i, class:"turn-fold" }, e.title)),
      turn.answer ? message("reply", reply()) : null,
      turn.error ? h("p", canResume ? { key:"error", class:"bad", role:"status" } : { key:"error", class:"mute" }, plainStop(turn.error)) : null,
      turn.error && canResume ? h("button", { key:"continue", type:"button", class:"quiet", "data-continue-turn":turn.id }, starts.length ? "Continue" : "Retry") : null,
      turn.error && canResume ? h("output", { key:"continue-out", class:"mute", "aria-live":"polite" }) : null,
      null));
}
function drawParallelChat(data) {
  parallelTools.clear();
  const card = linkedParallelCard(data.card);
  const brief = !data.card ? null : card ? h("button", { key:"card", type:"button", "data-open-chat-card":"", onClick:() => openCard(data.card.result, card.index) }, data.card.title)
    : h("span", { key:"card" }, data.card.title);
  // Owner 7 Dec: no Review changes link; the agent merges its own work and the Repo tab lists the commits.
  const where = data.projectId ? null : h("div", { key:"checkout", class:"checkout-location", tabindex:"0", "aria-label":"Checkout path", "data-scroll-key":"checkout:" + data.id },
    "Checkout ", h("code", null, data.checkout));
  tradRender(brief || where ? h(Fragment, null, brief, where) : null, parallelMeta);
  parallelMeta.hidden = !(brief || where);
  const keptTop = parallelLog.scrollTop, keptFollow = followLog;
  drawGuard = performance.now() + 250;
  const last = data.turns.at(-1);
  renderKeepingScroll(parallelLog, data.turns.length ? h(Fragment, null, data.turns.map(turn => chatTurnNode(data, turn, turn === last)))
    : h("p", { class:"mute" }, data.card ? "Tell the chat how you’d like it to work on this card." : "Send a message to start this chat."));
  const linked = location.hash.startsWith("#turn-") && document.getElementById(location.hash.slice(1));
  if (linked && linkedTurnShown !== location.hash) {
    linkedTurnShown = location.hash;
    if (!TASK_BOARD && matchMedia("(max-width:900px)").matches) setMobilePane("agents");
    const reply = linked.querySelector(".turn.session .msg");
    if (reply) { reply.classList.add("open"); openMessages.add(reply.dataset.scrollKey); }
    linked.scrollIntoView({ block:"start" });
  }
  else {
    if (keptFollow) parallelLog.scrollTop = parallelLog.scrollHeight;
    else parallelLog.scrollTop = keptTop;
    followLog = keptFollow; drawGuard = performance.now() + 250;
  }
  logBusy = !!data.busy;
  jumpLatest.hidden = followLog || !logBusy || parallelLog.hidden;
}
// Owner 7 Dec: a decision the agent asked in this turn and names in its reply opens when clicked. The ask_decision
// result says: Asked "<title>" (<id>).
function linkAskedDecisions(html, turn) {
  const ends = new Map((turn.events || []).filter(e => e.kind === "end").map(e => [e.id, e]));
  for (const start of (turn.events || []).filter(e => e.kind === "start" && e.name === "ask_decision")) {
    const out = String(ends.get(start.id)?.output || "");
    if (!out.startsWith('Asked "')) continue;
    const close = out.indexOf('" (', 7), end = out.indexOf(")", close + 3);
    if (close < 0 || end < 0) continue;
    const title = out.slice(7, close), id = out.slice(close + 3, end);
    if (!title || !id || html.includes('data-decision="' + esc(id) + '"')) continue;
    const link = '<a class="dec" data-decision="' + esc(id) + '" href="?decision=' + encodeURIComponent(id) + '">' + esc(title) + '</a>';
    // Only the first mention outside a tag; the rest stays plain text.
    const at = html.indexOf(esc(title));
    if (at >= 0 && html.lastIndexOf("<", at) <= html.lastIndexOf(">", at)) html = html.slice(0, at) + link + html.slice(at + esc(title).length);
  }
  return html;
}
parallelLog.addEventListener("click", event => {
  const link = event.target.closest("a[href]");
  if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (openChatDocument(event, link) || !link.dataset.decision) return;
  event.preventDefault();
  openDecision(RAY, link.dataset.decision);
});
// A copied reference is a link to the message (#turn-<id>); opening it scrolls the chat to that message once.
let linkedTurnShown = "";
// Owner 6 Dec: a reply that stopped early says plainly what happened (older turns kept the agent's own wording) and
// the last one offers one Continue, which sends the same request as typing it.
function plainStop(error) {
  const text = String(error || "");
  if (!/ended before (a final reply|it replied)|stopped before it replied/i.test(text)) return text;
  const reason = /\\((\\w+)\\)/.exec(text)?.[1] || "";
  return (reason === "max_duration" ? "It ran out of time before replying." : reason === "aborted" ? "It was stopped before it replied."
    : reason.startsWith("max_") ? "It reached its limit for one turn before replying." : "It stopped before replying.") + " What it changed so far is kept.";
}
parallelLog.addEventListener("click", async event => {
  const button = event.target.closest("[data-continue-turn]"); if (!button || !activeChat) return;
  const out = button.nextElementSibling;
  const label = button.textContent;
  button.disabled = true; button.textContent = label === "Retry" ? "Retrying…" : "Continuing…"; if (out) out.textContent = "";
  try { await sendParallelMessage(activeChat, "Continue", composerState(activeChat), undefined, { resumeTurnId:button.dataset.continueTurn }); }
  catch (error) { button.disabled = false; button.textContent = label; if (out) out.textContent = error.message; }
});
async function deleteChatTurn(turn) {
  if (!activeChat || !confirm("Delete this message and its reply? The agent will no longer see it.")) return false;
  try {
    const r = await withPageToken(thisChatUrl(activeChat) + "/turns/" + encodeURIComponent(turn), JSON.stringify({ delete:true }), AbortSignal.timeout(15000));
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Could not delete this message.");
    await loadParallelChat();
    return true;
  } catch (error) { alert(error.message); return false; }
}
parallelLog.addEventListener("click", async event => {
  const button = event.target.closest("[data-delete-turn]"); if (!button) return;
  button.disabled = true;
  if (!await deleteChatTurn(button.dataset.deleteTurn)) button.disabled = false;
});
function agentEventHtml(turn) {
  // Owner 7 Dec: a turn cut off by a board restart is continued by itself when the board is back.
  if (turn.source === "restart") return '<div class="agent-event"><small>Resumed after a board restart</small></div>';
  return '<div class="agent-event"><small>Board event</small>' +
    '<p>' + esc(turn.text.split(String.fromCharCode(10))[0]) + '</p></div>';
}

async function openChatInspection(title, url, draw) {
  const request = { inspection: url };
  beginPanel(request);
  panel.classList.add("wide");
  panelRender(panelNoteNode(title, "Loading…"));
  showPanel();
  try {
    const response = await withPageToken(url, "{}", AbortSignal.timeout(10000));
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Could not load details.");
    if (panelCard === request) draw(data);
  } catch (error) {
    if (panelCard === request) panelRender(panelNoteNode(title, error.message));
  }
}
parallelLog.onclick = e => {
  const button = e.target.closest("button[data-chat-turn]");
  if (!button) return;
  const id = activeChat, turn = button.dataset.chatTurn;
  openChatInspection("Turn details", thisChatUrl(id) + "/turns/" + encodeURIComponent(turn), data => {
    panelRender(turnTraceNode(data));
    wireCopyReference(location.origin + location.pathname + location.search + "#turn-" + turn);
    const del = pbody.querySelector("#delete-turn");
    if (del) del.onclick = async () => { del.disabled = true; if (await deleteChatTurn(turn)) closePanel(); else del.disabled = false; };
  });
};
// Owner 6 Dec: Context shows the chat's context file, the exact Markdown sent with every new message, for the owner
// to edit and save; the next turn uses the saved text. The last request as it was sent stays readable below.
async function contextChatId() {
  if (activeChat || TASK_BOARD || !selectedProject) return activeChat;
  // A project without its agent chat yet: create it (no message is sent) so its context file exists.
  const project = selectedProject, state = composerState(), choice = pendingChatChoice(state);
  const enabled = await whilePreparing(project, () => projectAction(deliveryUrl + "/" + project + "/enable", {}));
  // The model picked before the chat existed becomes the chat's own before it is shown.
  if (enabled?.id && choice.model) {
    await projectAction(thisChatUrl(enabled.id) + "/model", choice);
    clearPendingChoice(state, project);
  }
  await loadParallelChats();
  return activeChat || parallelChats.find(chat => chat.projectId === selectedProject)?.id;
}
// Owner 7 Dec: the context file shown rendered: its headings as headings and the quoted messages and replies ("> ") as
// quotes. Read-only; Source is the editor.
function contextMd(text) {
  const fence = String.fromCharCode(96).repeat(3), out = [];
  let run = [], quote = [], inFence = false;
  const flush = () => { const body = run.join("\\n").trim(); if (body) out.push(chatMd(body)); run = []; };
  const flushQuote = () => { if (quote.length) out.push("<blockquote>" + chatMd(quote.join("\\n")) + "</blockquote>"); quote = []; };
  for (const line of String(text || "").split("\\n")) {
    if (inFence || line.trimStart().startsWith(fence)) {
      flushQuote(); run.push(line);
      if (line.trimStart().startsWith(fence)) inFence = !inFence;
      continue;
    }
    const q = /^>\\s?(.*)$/.exec(line), h = /^(#{1,4})\\s+(.*)$/.exec(line);
    if (q) { flush(); quote.push(q[1]); continue; }
    flushQuote();
    if (h) { flush(); const n = Math.min(6, h[1].length + 2); out.push("<h" + n + ">" + esc(h[2]) + "</h" + n + ">"); continue; }
    run.push(line);
  }
  flush(); flushQuote();
  return out.join("");
}
// Owner 7 Dec: the Context window also shows the system instructions and the tools exactly as the next request sends
// them (the server builds them with the turn's own request builder), each tool with its parameters and token count.
function kTokens1(n) { return n >= 1000 && n < 10000 ? (n / 1000).toFixed(1).replace(/.0$/, "") + "k" : kTokens(n); }
function schemaType(schema) {
  if (!schema || typeof schema !== "object") return "";
  if (Array.isArray(schema.enum)) return schema.enum.map(v => JSON.stringify(v)).join(" | ");
  const type = [].concat(schema.type || (schema.properties ? "object" : "")).join(" | ");
  return type === "array" && schema.items ? "array of " + schemaType(schema.items) : type;
}
function toolParamsNode(schema, key) {
  const props = schema?.properties || {}, required = new Set(schema?.required || []), names = Object.keys(props);
  if (!names.length) return h("p", { key, class:"mute" }, "No parameters.");
  return h("ul", { key, class:"tool-params" }, names.map(name => {
    const prop = props[name] || {};
    return h("li", { key:"param:" + name }, h("code", { key:"name" }, name), " ",
      h("span", { key:"type", class:"mute" }, [schemaType(prop), required.has(name) ? "required" : ""].filter(Boolean).join(" · ")),
      prop.description ? h("div", { key:"about" }, String(prop.description)) : null, prop.properties ? toolParamsNode(prop, "props") : null);
  }));
}
function requestPartNodes(req) {
  // jsx-ai adds the Claude Code line itself for that login (never for an API key or Codex); the tab shows it as sent.
  // Owner 7 Dec: JSON swaps the readable list for the raw tool schemas, all of them at once.
  return [
    h("div", { key:"instructions", "data-request-part":"instructions", hidden:true },
      (req.added || []).map((a, i) => h("p", { key:"added:" + i, class:"mute" }, "Opening line added by jsx-ai for the " + a.reason + ": " + a.text)),
      h("pre", { key:"text", class:"request-text", tabindex:"0", "aria-label":"Instructions" }, String(req.system ?? ""))),
    h("div", { key:"tools", "data-request-part":"tools", hidden:true },
      h("label", { key:"switch", class:"sk trace-switch" }, "JSON ", h("input", { key:"input", type:"checkbox", role:"switch", "data-tools-json":"1", "aria-label":"Show each tool's JSON definition" })),
      h("div", { key:"read", class:"ctx-rows tool-defs", "data-tool-view":"read" },
        req.tools.map((tool, i) => h("details", { key:"tool:" + i },
          h("summary", { key:"summary" }, h("code", { key:"name" }, tool.name),
            h("span", { key:"line", class:"tool-line" }, String(tool.description || "").split(String.fromCharCode(10))[0]),
            h("span", { key:"n", class:"n" }, kTokens1(tool.tokens))),
          h("div", { key:"body" }, h("p", { key:"about" }, String(tool.description || "")), toolParamsNode(tool.schema, "params")))),
        h("p", { key:"total", class:"tool-total" }, h("span", { key:"count" }, req.tools.length + (req.tools.length === 1 ? " tool" : " tools")),
          h("span", { key:"n", class:"n" }, kTokens1(req.tokens.tools)))),
      h("pre", { key:"json", class:"request-text", "data-tool-view":"json", tabindex:"0", "aria-label":"Tool definitions as JSON", hidden:true },
        JSON.stringify(req.tools.map(tool => ({ name:tool.name, description:tool.description, input_schema:tool.schema })), null, 2)))];
}
function wireRequestTabs() {
  const tabs = pbody.querySelectorAll("[data-request-tab]");
  for (const tab of tabs) tab.onclick = () => {
    for (const other of tabs) other.setAttribute("aria-selected", String(other === tab));
    for (const part of pbody.querySelectorAll("[data-request-part]")) part.hidden = part.dataset.requestPart !== tab.dataset.requestTab;
  };
  const json = pbody.querySelector("[data-tools-json]");
  if (json) json.onchange = () => {
    for (const view of pbody.querySelectorAll("[data-tool-view]")) view.hidden = (view.dataset.toolView === "json") !== json.checked;
  };
}
contextButton.onclick = async () => {
  if (!TASK_BOARD) rowMenu.close(agentMenuTrigger);
  let id;
  try { id = await contextChatId(); } catch (error) { contextButton.textContent = error.message; return; }
  if (!id) return;
  openChatInspection("Context", thisChatUrl(id) + "/context", data => {
    const last = data.lastRequest;
    const when = last ? new Date(last.at).toLocaleString([], { day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" }) : "";
    const req = data.request, split = req?.tokens;
    panelRender(h("div", { class:"pcard trace" }, h("h2", { key:"title" }, "Context"),
      h("p", { key:"meta", class:"trace-meta" }, [data.model, ...(split ? ["context " + kTokens1(split.context), "instructions " + kTokens1(split.instructions), "tools " + kTokens1(split.tools),
        kTokens1(split.total) + " tokens"] : [data.turnRecords + (data.turnRecords === 1 ? " turn" : " turns"), Math.round(data.chars / 1000) + "k characters"])].join(" · ")),
      req ? h("div", { key:"tabs", class:"card-tabs", role:"tablist", "aria-label":"Request parts" }, [["context", "Context"], ["instructions", "Instructions"], ["tools", "Tools"]].map(([key, label], i) =>
        h("button", { key, type:"button", role:"tab", "data-request-tab":key, "aria-selected":String(i === 0) }, label))) : null,
      h("div", { key:"context", "data-request-part":"context" },
        h("label", { key:"switch", class:"sk trace-switch" }, "Source ", h("input", { key:"input", type:"checkbox", role:"switch", "data-context-switch":"1", "aria-label":"Show the context file's Markdown source" })),
        h("div", { key:"rendered", class:"trace-said msg context-rendered", "data-context-rendered":"1", ref:rawHtml(contextMd(data.context)) }),
        h("form", { key:"form", "data-context-form":"1", hidden:true },
          h("textarea", { key:"area", name:"context", "aria-label":"Context", spellcheck:"false", maxlength:"400000", readonly:!P?.editEnabled, value:String(data.context ?? ""),
            style:"display:block;width:100%;box-sizing:border-box;min-height:52vh;resize:vertical;background:var(--ink);color:var(--text);border:1px solid var(--rule);border-radius:8px;padding:10px 12px;font:13px/1.5 ui-monospace,Consolas,monospace" }),
          P?.editEnabled ? h("div", { key:"bar", class:"compose-bar" }, h("output", { key:"out", class:"mute", "aria-live":"polite" }), h("button", { key:"save", type:"submit", disabled:true }, "Save")) : null),
        h("details", { key:"last" }, h("summary", { key:"summary" }, last ? "Last request as sent · " + when : "Next request"),
          tracePayloadNode("json", "JSON", last ? last.json : JSON.stringify(data.raw, null, 2)))),
      req ? requestPartNodes(req) : null));
    wireRequestTabs();
    const form = pbody.querySelector("[data-context-form]");
    const area = form.elements.context, save = form.querySelector("button"), out = form.querySelector("output");
    const rendered = pbody.querySelector("[data-context-rendered]"), toggle = pbody.querySelector("[data-context-switch]");
    toggle.onchange = () => {
      form.hidden = !toggle.checked; rendered.hidden = toggle.checked;
      if (!toggle.checked) rawHtml(contextMd(area.value))(rendered);
    };
    if (!save) return;
    let saved = area.value;
    area.oninput = () => { save.disabled = area.value === saved; out.textContent = ""; };
    form.onsubmit = async event => {
      event.preventDefault();
      save.disabled = true; out.textContent = "Saving…";
      try {
        const result = await projectAction(thisChatUrl(id) + "/context", { text:area.value });
        saved = area.value;
        out.textContent = "Saved · the next message uses it (" + Math.round(result.chars / 1000) + "k characters)";
      } catch (error) { save.disabled = false; out.textContent = error.message; }
    };
  });
};
resetProjectChat.onclick = async () => {
  const id = activeChat, state = composerState(id);
  if (!id || !activeChatData?.projectId || resetProjectChat.disabled) return;
  if (!TASK_BOARD) rowMenu.close(agentMenuTrigger);
  if (!confirm("Reset this conversation? The project expectations and delivered artifacts stay.")) return;
  state.resetting = true;
  paintComposer();
  try {
    await projectAction(thisChatUrl(id) + "/reset", {});
    state.text = ""; state.status = ""; state.error = false; state.retry = null;
    if (activeChat === id) { chatText.value = ""; await loadParallelChat(); }
  } catch (error) {
    state.error = true;
    state.status = error.message;
  } finally {
    state.resetting = false;
    if (activeChat === id) paintComposer();
  }
};

function linkedParallelCard(link) {
  return link && P?.results.find(r => r.id === link.result)?.cards.find(c => c.text === link.title);
}
function drawCardChats() {
  const group = pbody.querySelector("[data-card-chats]");
  if (!group) return;
  group.replaceChildren(...parallelChats.filter(chat => chat.card?.result === panelCard.id && chat.card.title === panelCard.c.text).map(chat => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: chat.title + (chat.busy ? " · Working" : "") });
    button.onclick = () => { closePanel(); selectWorkspaceChat(chat.id); chatText.focus(); };
    return button;
  }));
}
function showNewChat(card) {
  cardForNewChat = card;
  newChatForm.reset();
  newChatForm.elements.title.value = card?.title.slice(0, 160) || "";
  const model = newChatForm.elements.model;
  model.replaceChildren(modelPlaceholder());
  newChatForm.querySelector("output").textContent = "";
  newChatDialog.showModal();
  const effort = newChatForm.elements.effort;
  populateEfforts(effort, null);
  model.onchange = () => modelEfforts(effort, model.value);
  void populateChatModels(model, "").then(() => modelEfforts(effort, model.value)).catch(() => {
    if (newChatDialog.open) newChatForm.querySelector("output").textContent = "Could not load other models.";
  });
}
newChatButton.onclick = () => showNewChat(null);
newChatForm.querySelector("[data-cancel]").onclick = () => newChatDialog.close();
newChatDialog.addEventListener("cancel", e => { if (newChatForm.elements.create.disabled) e.preventDefault(); });
newChatForm.onsubmit = async e => {
  e.preventDefault();
  const button = newChatForm.elements.create;
  const formOutput = newChatForm.querySelector("output");
  if (button.disabled) return;
  button.disabled = true;
  newChatForm.querySelector("[data-cancel]").disabled = true;
  formOutput.textContent = "";
  try {
    const body = { title: newChatForm.elements.title.value.trim(), model:newChatForm.elements.model.value || "default", effort:newChatForm.elements.effort.value, result: cardForNewChat?.result, index: cardForNewChat?.index };
    const response = await withPageToken(chatListUrl, JSON.stringify(body), AbortSignal.timeout(45000));
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Could not start the chat.");
    newChatDialog.close();
    if (cardForNewChat) closePanel();
    if (TASK_BOARD) chatPicker.add(new Option(data.title, data.id));
    else setMobilePane("agents");
    selectWorkspaceChat(data.id);
    chatText.focus();
    void loadParallelChats();
    void loadDeliveryBoard();
  } catch (error) { formOutput.textContent = error.message; }
  finally { button.disabled = false; newChatForm.querySelector("[data-cancel]").disabled = false; }
};
async function sendParallelMessage(id, text, state, images, settings) {
  const message = await chatMessageFor(state, text, images, settings);
  const response = await withPageToken(thisChatUrl(id), JSON.stringify(message), AbortSignal.timeout(15000));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || "Could not send this message.");
  state.retry = null;
  state.status = data.probe ? "Sent · probe recorded" : "";
  if (activeChat === id) {
    activeChatData = { ...activeChatData, busy: true };
    await loadParallelChat();
  }
  void loadParallelChats();
}
async function sendFirstProjectMessage(project, text, state, images) {
  const message = await chatMessageFor(state, text, images, pendingChatChoice(state));
  const sent = await whilePreparing(project, () => projectAction(deliveryUrl + "/" + project + "/chat", message));
  state.retry = null;
  clearPendingChoice(state, project);
  state.status = sent?.probe ? "Sent · probe recorded" : "";
  if (selectedProject === project && !activeChat && chatText.value === text) chatText.value = "";
  await loadParallelChats();
  void loadDeliveryBoard();
}
async function restoreWorkspaceChat() {
  await loadParallelChats();
  if (!TASK_BOARD) return;
  let saved = "";
  try { saved = sessionStorage.getItem("workspace-chat-" + RAY) || ""; } catch {}
  if (activeChat) return;
  if (parallelChats.some(chat => chat.id === saved)) selectWorkspaceChat(saved);
  else selectWorkspaceChat("");
}
`;
