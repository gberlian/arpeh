import { mountSubscriptions } from "./subscriptions.js";
import { h, render as tradRender, Fragment } from "tradjs/client";
import { esc, ago, post } from "./page-shared.js";
export function mountHome({token}) {

const list = document.getElementById("list");
// Owner 10 Dec: this page draws its lists with the TradJS renderer too.

async function load() {
  const d = await (await fetch("/api/board/projects", { cache: "no-store" })).json();
  document.getElementById("new").hidden = !d.editEnabled;
  taken = new Set(d.projects.map((p) => p.ray));
  homeBoard(d);
  // Owner 2 Dec: a board with no projects opens on the new-project screen itself.
  if (!d.projects.length && d.editEnabled) { tradRender(null, list); if (onb.hidden || onb.classList.contains("in-dlg")) showOnboard(false); return; }
  if (!onb.classList.contains("in-dlg") && !onb.hidden) { onb.hidden = true; }
  tradRender(h(Fragment, null, d.projects.map(p => h("a", { class: "prow", key: p.ray, href: "/board/p/" + encodeURIComponent(p.ray) },
    h("span", { class: "name" }, p.ray),
    h("span", { class: "vision", title: p.vision }, p.vision),
    h("span", { class: "ago" }, ago(p.lastActivity))))), list);
}
const dlg = document.getElementById("dlg"), form = document.getElementById("form"), onb = document.getElementById("onb");
const create = document.getElementById("create"), err = document.getElementById("err"), provEl = document.getElementById("onb-prov"), fixEl = document.getElementById("onb-fix");
const missionEl = form.elements.mission, nameEl = form.elements.name;
let providers = null, pick = null, creating = false, nameTouched = false, taken = new Set(), probing = false;
const STOP = new Set("a an the to for of and or in on at with my our your we i me that this which build make create want app tool".split(" "));
// The folder name comes from the sentence: its first few meaningful words, lowercase, joined by dashes.
function slug(text) {
  const words = String(text).toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(Boolean);
  const keep = words.filter((w) => !STOP.has(w)); const pickW = (keep.length ? keep : words).slice(0, 3);
  let base = pickW.join("-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "";
  if (!base) return ""; let name = base, n = 2; while (taken.has(name)) name = base + "-" + n++; return name;
}
function ready() { create.disabled = creating || !pick || !missionEl.value.trim() || !nameEl.value || !nameEl.checkValidity(); }
missionEl.addEventListener("input", () => { if (!nameTouched) nameEl.value = slug(missionEl.value); err.textContent = ""; ready(); });
missionEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!create.disabled) form.requestSubmit(); } });
nameEl.addEventListener("input", () => { nameTouched = !!nameEl.value; err.textContent = ""; ready(); });
form.addEventListener("input", ready);
function drawProviders() {
  if (!providers) { tradRender(h(Fragment, null, h("span", { key: "claude" }, "Claude", h("i", null, "…")), h("span", { key: "codex" }, "Codex", h("i", null, "…"))), provEl); fixEl.hidden = true; return; }
  const shown = providers.length ? providers : [{ provider: "claude", ok: false, detail: err.textContent }, { provider: "codex", ok: false, detail: err.textContent }];
  tradRender(h(Fragment, null, shown.map((p, i) => h("button", { type: "button", key: p.provider, "data-pick": p.ok ? String(i) : undefined, "aria-pressed": p.ok ? String(pick === p) : undefined, disabled: p.ok ? undefined : true, title: (p.ok ? p.model : p.detail) || undefined }, p.provider === "claude" ? "Claude" : "Codex"))), provEl);
  fixEl.hidden = providers.some((p) => p.ok);
}
provEl.addEventListener("click", (e) => { const s = e.target.closest("[data-pick]"); if (!s) return; pick = providers[Number(s.dataset.pick)]; drawProviders(); provEl.querySelector('[data-pick="' + s.dataset.pick + '"]')?.focus(); ready(); });
async function probe() {
  if (probing) return; probing = true; providers = null; pick = null; drawProviders(); ready();
  try { const out = await projectPost("/api/projects/providers", {}); providers = out.providers || []; pick = providers.find((p) => p.ok) || null; }
  catch (e) { providers = []; err.textContent = e.message; } finally { probing = false; drawProviders(); ready(); }
}
fixEl.addEventListener("click", () => setTimeout(() => { addEventListener("focus", () => probe(), { once: true }); }, 0));
async function projectPost(url, body) {
  const r = await fetch(url, {method:"POST", headers:{"content-type":"application/json", "x-decision-token":token}, body:JSON.stringify(body)});
  const out = await r.json(); if (!r.ok) throw Error(out.error || "Request failed"); return out;
}
const initialReplyLanguage = navigator.language?.split("-")[0];
const replyLanguageSelect = document.getElementById("onb-language");
if ([...replyLanguageSelect.options].some(option => option.value === initialReplyLanguage)) replyLanguageSelect.value = initialReplyLanguage;
function showOnboard(inDialog) {
  onb.hidden = false; onb.classList.toggle("in-dlg", inDialog);
  if (inDialog) { dlg.append(onb); if (!dlg.open) dlg.showModal(); } else { list.after(onb); }
  if (!providers && !probing) probe(); ready(); missionEl.focus();
}
document.getElementById("new").onclick = () => showOnboard(true);
document.getElementById("cancel").onclick = () => { if (!creating) dlg.close(); };
dlg.addEventListener("cancel", e => { if (creating) e.preventDefault(); });
form.addEventListener("submit", async (e) => {
  e.preventDefault(); if (creating || create.disabled) return;
  const body = { name: nameEl.value, mission: missionEl.value.replace(/\s+/g, " ").trim(), purpose: form.elements.purpose.value.replace(/\s+/g, " ").trim(), provider: pick.provider, auth: pick.auth, replyLanguage: form.elements.replyLanguage.value };
  creating = true; onb.classList.add("busy"); ready(); err.textContent = "";
  for (const el of form.elements) el.disabled = true;
  try { const out = await projectPost("/api/projects/create", body); location.href = out.href; }
  catch (e2) { for (const el of form.elements) el.disabled = false; creating = false; onb.classList.remove("busy"); ready(); err.textContent = e2.message; }
});
// Owner 10 Dec: a real home page: the workspaces, the board-wide settings and the default subscriptions on the page itself.
const HOME_TOKEN = token;
async function withPageToken(url, body, signal) { return fetch(url, { method:"POST", signal, body, headers:{ "content-type":"application/json", "x-decision-token":HOME_TOKEN } }); }

const subscriptionManager = mountSubscriptions({ withPageToken });

const floorForm = document.getElementById("floor-form"), workspaceFolderStatus = document.getElementById("workspace-folder-status");
const HOME_FIELDS = ["fleet", "raysRoot", "codeRoot"];
const folderStatus = f => f.raysRoot === f.activeRaysRoot ? "" : "Restart to use this folder. The board is using " + f.activeRaysRoot + ".";
let homeEdit = false, homeStarted = false, DEFAULTS = null;
// Theme and language controls are added by their own scripts; they sit first under Board.
function placeHomeControls() {
  const board = document.getElementById("settings-board");
  for (const el of [floorForm.querySelector(".theme-controls"), floorForm.querySelector("[data-language]")]) if (el && el.parentElement !== board) board.prepend(el);
}
placeHomeControls(); addEventListener("load", placeHomeControls); setTimeout(placeHomeControls, 600);
function homeBoard(d) {
  homeEdit = !!d.editEnabled;
  const fleet = floorForm.elements.fleet;
  if (document.activeElement !== fleet) fleet.value = d.fleetLimit ?? "";
  fleet.closest("label").hidden = d.fleetLimit == null;
  for (const name of HOME_FIELDS) floorForm.elements[name].disabled = !homeEdit;
  for (const select of floorForm.querySelectorAll("select[data-def-role]")) select.disabled = !homeEdit;
  placeHomeControls();
  if (homeStarted) return;
  homeStarted = true;
  fetch("/api/board/folders", { cache:"no-store" }).then(r => r.json()).then(f => {
    if (!f || !f.raysRoot) return;
    floorForm.elements.raysRoot.value = f.raysRoot; floorForm.elements.codeRoot.value = f.codeRoot;
    workspaceFolderStatus.textContent = folderStatus(f);
    floorForm.elements.raysRoot.closest("label").hidden = false; floorForm.elements.codeRoot.closest("label").hidden = false;
  }).catch(() => {});
  loadDefaults(); subscriptionManager.load();
}
async function loadDefaults() {
  const box = document.getElementById("settings-defaults");
  try {
    const r = await fetch("/api/board/defaults", { cache:"no-store" });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Defaults unavailable");
    DEFAULTS = d;
  } catch (e) { tradRender(h("p", { class:"err" }, e.message), box); return; }
  const models = DEFAULTS.models || [];
  const chosen = r => r.provider === "chatgpt" ? "chatgpt" : r.provider === "codex" && !String(r.model).startsWith("codex:") ? "codex:" + r.model : r.model;
  tradRender(h("div", null, h("h4", { key:"title" }, "Roles"), Object.entries(DEFAULTS.roles || {}).map(([role, r]) => {
    const sel = chosen(r) || "";
    return h("div", { key:"role:" + role, class:"lrow" }, h("span", { class:"t" }, role),
      h("select", { "data-def-role":role, "data-picked":sel, "aria-label":"Default model for " + role, disabled:homeEdit ? undefined : true },
        models.map(m => h("option", { key:m.id, value:m.id }, m.name)),
        models.some(m => m.id === sel) || !sel ? null : h("option", { key:"own:" + sel, value:sel }, sel)));
  }), h("p", { key:"err", class:"err", id:"defaults-err" })), box);
  for (const select of box.querySelectorAll("select[data-def-role]")) select.value = select.dataset.picked;
}
async function saveDefault(select) {
  const err = document.getElementById("defaults-err"); if (err) err.textContent = "";
  const before = select.dataset.picked;
  try {
    const r = await fetch("/api/board/defaults", { method:"PUT", headers:{ "content-type":"application/json" }, body:JSON.stringify({ roles:{ [select.dataset.defRole]:{ model:select.value } } }) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Not saved");
    DEFAULTS = d; select.dataset.picked = select.value;
  } catch (e) { select.value = before; if (err) err.textContent = e.message; }
}
floorForm.addEventListener("submit", (e) => e.preventDefault());
floorForm.addEventListener("change", async (e) => {
  const input = e.target;
  if (input.matches && input.matches("select[data-def-role]")) { saveDefault(input); return; }
  if (!HOME_FIELDS.includes(input.name) || input.disabled) return;
  let output = input.parentElement.querySelector("output");
  if (!output) { output = document.createElement("output"); output.setAttribute("aria-live", "polite"); input.parentElement.append(output); }
  if (!input.reportValidity()) return;
  input.disabled = true; output.textContent = "Saving…";
  try {
    if (input.name === "fleet") await post("/api/board/fleet/jobs", { limit:Number(input.value) });
    else {
      const response = await withPageToken("/api/board/folders", JSON.stringify({ [input.name]:input.value.trim() }));
      const saved = await response.json();
      if (!response.ok) throw new Error(saved.error || "Could not save folder.");
      input.value = saved[input.name];
      workspaceFolderStatus.textContent = folderStatus(saved);
      if (input.name === "raysRoot" && workspaceFolderStatus.textContent) return;
    }
    output.textContent = "Saved";
  } catch (err) { output.textContent = "Save failed: " + err.message; }
  finally { input.disabled = false; }
});
async function loadConnections(){try{const r=await fetch('/api/companies/connections',{cache:'no-store'});if(!r.ok)return;const d=await r.json();const parent=document.getElementById('connected-companies');parent.replaceChildren();for(const c of d.cards){const row=document.createElement('div');row.className='result';const a=document.createElement('a');a.href='/api/companies/connections/'+encodeURIComponent(c.id)+'/open';a.textContent=c.name+' · connected';row.append(a);const p=document.createElement('p');p.textContent=c.error||c.vision;row.append(p);parent.append(row)}}catch{}}loadConnections();setInterval(loadConnections,30000);
load().then(() => { if (new URLSearchParams(location.search).get("new") && !document.getElementById("new").hidden) document.getElementById("new").click(); }); setInterval(() => { if (document.visibilityState !== "hidden") load(); }, 15000);

}
