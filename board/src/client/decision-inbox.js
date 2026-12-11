import { mountRowMenu } from "./row-menu.js";
export function mountDecisionInbox({token}) {

const rowMenu = mountRowMenu();
const DECISION_TOKEN = token;
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-dismiss]"); if (!button) return;
  const row = button.closest(".drow"), out = row.querySelector("output");
  button.disabled = true; button.textContent = "Dismissing…";
  try {
    const r = await fetch("/api/decisions/answer", { method:"POST", headers:{ "content-type":"application/json", "x-decision-token":DECISION_TOKEN },
      body: JSON.stringify({ ray: row.dataset.ray, id: row.dataset.id, key:"dismissed", note:"" }) });
    if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || "Could not dismiss");
    const group = row.parentElement; row.remove(); if (!group.querySelector(".drow")) group.remove();
  } catch (err) { out.textContent = err.message; button.disabled = false; button.textContent = "Dismiss"; rowMenu.open(row.querySelector(".row-menu")); }
});

}
