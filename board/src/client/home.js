import { mountSubscriptions } from "./subscriptions.js";
import { mountNewWorkspaceInline, openNewWorkspace } from './new-workspace';
import { h, render as tradRender, Fragment } from "tradjs/client";
import { esc, ago, post } from "./page-shared.js";
export function mountHome({token}) {

const list = document.getElementById("list");
// Owner 10 Dec: this page draws its lists with the TradJS renderer too.

async function load() {
  const d = await (await fetch("/api/board/projects", { cache: "no-store" })).json();
  document.getElementById("new").hidden = !d.editEnabled;
  homeBoard(d);
  // Owner 2 Dec: a board with no projects opens on the new-project screen itself.
  if (!d.projects.length && d.editEnabled) { tradRender(null, list); if (onb.hidden) { onb.hidden = false; mountNewWorkspaceInline(onb, withPageToken); } return; }
  onb.hidden = true;
  tradRender(h(Fragment, null, d.projects.map(p => h("a", { class: "prow", key: p.ray, href: "/board/w/" + encodeURIComponent(p.ray) },
    h("span", { class: "name" }, p.ray),
    h("span", { class: "vision", title: p.vision }, p.vision),
    h("span", { class: "ago" }, ago(p.lastActivity))))), list);
}
const onb = document.getElementById('onb');
list.after(onb);
document.getElementById('new').onclick = () => { if (onb.hidden) openNewWorkspace(withPageToken); else onb.querySelector('textarea').focus(); };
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
load().then(() => {
  const here = new URL(location.href); if (!here.searchParams.get('new')) return;
  here.searchParams.delete('new'); history.replaceState(history.state, '', here);
  if (!document.getElementById('new').hidden && onb.hidden) openNewWorkspace(withPageToken);
}); setInterval(() => { if (document.visibilityState !== "hidden") load(); }, 15000);

}
