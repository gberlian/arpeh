/** @jsxImportSource tradjs/client */
import { mountWelcome } from "./welcome";
import { mountSubscriptions } from "./subscriptions";
import { mountNewWorkspaceInline, openNewWorkspace } from "./new-workspace";
import { render as tradRender } from "tradjs/client";
import { esc, ago, post } from "./page-shared.js";
const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
type Folders = { raysRoot: string; codeRoot: string; activeRaysRoot: string };
type BoardList = {
  projects: { ray: string; vision: string; lastActivity: string }[];
  editEnabled?: boolean;
  fleetLimit?: number | null;
};
type Defaults = {
  models?: { id: string; name: string }[];
  roles?: Record<string, { provider?: string; model?: string }>;
};

export function mountHome({ token }: { token: string }) {
  const list = byId("list");
  const agent = byId<HTMLIFrameElement>("home-agent"),
    setup = byId("home-setup"),
    bar = document.querySelector<HTMLElement>(".board-wide nav.top")!;
  // Do not replace a conversation when work moves a different workspace to the top.
  let latest = "";
  function showAgent() {
    if (!agent) return;
    const show = !!latest && (!setup || setup.hidden);
    byId("home-manage").hidden = agent.hidden = !show;
    if (!show || agent.hasAttribute("src")) return;
    new ResizeObserver(() =>
      agent.style.setProperty("--home-nav", bar.offsetHeight + "px"),
    ).observe(bar);
    agent.src =
      "/board/p/" + encodeURIComponent(latest) + "?personal=1&beside=1&home=1";
  }
  if (setup)
    new MutationObserver(showAgent).observe(setup, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
  // Owner 10 Dec: this page draws its lists with the TradJS renderer too.

  async function load() {
    const d: BoardList = await (
      await fetch("/api/board/projects", { cache: "no-store" })
    ).json();
    d.projects.sort((a, b) => Number(b.lastActivity) - Number(a.lastActivity));
    latest = d.projects[0]?.ray || "";
    showAgent();
    byId("new").hidden = !d.editEnabled;
    homeBoard(d);
    document.querySelector<HTMLElement>("[data-nav-personal]")!.hidden =
      !d.projects.length;
    // Owner 2 Dec: a board with no projects opens on the new-project screen itself.
    if (!d.projects.length && d.editEnabled) {
      tradRender(null, list);
      if (onb.hidden) {
        onb.hidden = false;
        mountNewWorkspaceInline(onb, withPageToken);
      }
      return;
    }
    onb.hidden = true;
    tradRender(
      <>
        {d.projects.map((p) => (
          <a
            class="prow"
            key={p.ray}
            href={"/board/w/" + encodeURIComponent(p.ray)}
          >
            <span class="name">{p.ray}</span>
            <span class="vision" title={p.vision}>
              {p.vision}
            </span>
            <span class="ago">{ago(p.lastActivity)}</span>
          </a>
        ))}
      </>,
      list,
    );
  }
  const onb = byId("onb");
  list.after(onb);
  byId("new").onclick = () => {
    if (onb.hidden) openNewWorkspace(withPageToken);
    else onb.querySelector("textarea")?.focus();
  };
  // Owner 10 Dec: a real home page: the workspaces, the board-wide settings and the default subscriptions on the page itself.
  const HOME_TOKEN = token;
  async function withPageToken(
    url: string,
    body: string,
    signal?: AbortSignal,
  ) {
    return fetch(url, {
      method: "POST",
      signal: signal ?? null,
      body,
      headers: {
        "content-type": "application/json",
        "x-decision-token": HOME_TOKEN,
      },
    });
  }

  mountWelcome(withPageToken);
  const subscriptionManager = mountSubscriptions({ withPageToken });

  const floorForm = byId<HTMLFormElement>("floor-form"),
    workspaceFolderStatus = byId("workspace-folder-status");
  const field = (name: string) =>
    floorForm.elements.namedItem(name) as HTMLInputElement;
  const HOME_FIELDS = ["fleet", "raysRoot", "codeRoot"];
  const folderStatus = (f: Folders) =>
    f.raysRoot === f.activeRaysRoot
      ? ""
      : "Restart to use this folder. The board is using " +
        f.activeRaysRoot +
        ".";
  let homeEdit = false,
    homeStarted = false,
    DEFAULTS: Defaults | null = null;
  // Theme and language controls are added by their own scripts; they sit first under Board.
  function placeHomeControls() {
    const board = byId("settings-board");
    for (const el of [
      floorForm.querySelector(".theme-controls"),
      floorForm.querySelector("[data-language]"),
    ])
      if (el && el.parentElement !== board) board.prepend(el);
  }
  placeHomeControls();
  addEventListener("load", placeHomeControls);
  setTimeout(placeHomeControls, 600);
  function homeBoard(d: BoardList) {
    homeEdit = !!d.editEnabled;
    const fleet = field("fleet");
    if (document.activeElement !== fleet)
      fleet.value = String(d.fleetLimit ?? "");
    fleet.closest("label")!.hidden = d.fleetLimit == null;
    for (const name of HOME_FIELDS) field(name).disabled = !homeEdit;
    for (const select of floorForm.querySelectorAll<HTMLSelectElement>(
      "select[data-def-role]",
    ))
      select.disabled = !homeEdit;
    placeHomeControls();
    if (homeStarted) return;
    homeStarted = true;
    fetch("/api/board/folders", { cache: "no-store" })
      .then((r) => r.json())
      .then((f) => {
        if (!f || !f.raysRoot) return;
        field("raysRoot").value = f.raysRoot;
        field("codeRoot").value = f.codeRoot;
        workspaceFolderStatus.textContent = folderStatus(f);
        field("raysRoot").closest("label")!.hidden = false;
        field("codeRoot").closest("label")!.hidden = false;
      })
      .catch(() => {});
    loadDefaults();
    subscriptionManager.load();
  }
  async function loadDefaults() {
    const box = byId("settings-defaults");
    try {
      const r = await fetch("/api/board/defaults", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Defaults unavailable");
      DEFAULTS = d;
    } catch (e) {
      tradRender(<p class="err">{(e as Error).message}</p>, box);
      return;
    }
    const models = DEFAULTS!.models || [];
    const chosen = (r: { provider?: string; model?: string }) =>
      r.provider === "chatgpt"
        ? "chatgpt"
        : r.provider === "codex" && !String(r.model).startsWith("codex:")
          ? "codex:" + r.model
          : r.model;
    tradRender(
      <div>
        <h4 key="title">Roles</h4>
        {Object.entries(DEFAULTS!.roles || {}).map(([role, r]) => {
          const sel = chosen(r) || "";
          return (
            <div key={"role:" + role} class="lrow">
              <span class="t">{role}</span>
              <select
                data-def-role={role}
                data-picked={sel}
                aria-label={"Default model for " + role}
                disabled={homeEdit ? undefined : true}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
                {models.some((m) => m.id === sel) || !sel ? null : (
                  <option key={"own:" + sel} value={sel}>
                    {sel}
                  </option>
                )}
              </select>
            </div>
          );
        })}
        <p key="err" class="err" id="defaults-err" />
      </div>,
      box,
    );
    for (const select of box.querySelectorAll<HTMLSelectElement>(
      "select[data-def-role]",
    ))
      select.value = select.dataset.picked ?? "";
  }
  async function saveDefault(select: HTMLSelectElement) {
    const err = byId("defaults-err");
    if (err) err.textContent = "";
    const before = select.dataset.picked ?? "";
    try {
      const r = await fetch("/api/board/defaults", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roles: { [select.dataset.defRole!]: { model: select.value } },
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Not saved");
      DEFAULTS = d;
      select.dataset.picked = select.value;
    } catch (e) {
      select.value = before;
      if (err) err.textContent = (e as Error).message;
    }
  }
  floorForm.addEventListener("submit", (e) => e.preventDefault());
  floorForm.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement | HTMLSelectElement;
    if (input.matches("select[data-def-role]")) {
      void saveDefault(input as HTMLSelectElement);
      return;
    }
    if (!HOME_FIELDS.includes(input.name) || input.disabled) return;
    let output = input.parentElement!.querySelector("output");
    if (!output) {
      output = document.createElement("output");
      output.setAttribute("aria-live", "polite");
      input.parentElement!.append(output);
    }
    if (!input.reportValidity()) return;
    input.disabled = true;
    output.textContent = "Saving…";
    try {
      if (input.name === "fleet")
        await post("/api/board/fleet/jobs", { limit: Number(input.value) });
      else {
        const response = await withPageToken(
          "/api/board/folders",
          JSON.stringify({ [input.name]: input.value.trim() }),
        );
        const saved = await response.json();
        if (!response.ok)
          throw new Error(saved.error || "Could not save folder.");
        input.value = saved[input.name];
        workspaceFolderStatus.textContent = folderStatus(saved);
        if (input.name === "raysRoot" && workspaceFolderStatus.textContent)
          return;
      }
      output.textContent = "Saved";
    } catch (err) {
      output.textContent = "Save failed: " + (err as Error).message;
    } finally {
      input.disabled = false;
    }
  });
  async function loadConnections() {
    try {
      const r = await fetch("/api/companies/connections", {
        cache: "no-store",
      });
      if (!r.ok) return;
      const d = await r.json();
      const parent = byId("connected-companies");
      parent.replaceChildren();
      for (const c of d.cards) {
        const row = document.createElement("div");
        row.className = "result";
        const a = document.createElement("a");
        a.href =
          "/api/companies/connections/" + encodeURIComponent(c.id) + "/open";
        a.textContent = c.name + " · connected";
        row.append(a);
        const p = document.createElement("p");
        p.textContent = c.error || c.vision;
        row.append(p);
        parent.append(row);
      }
    } catch {}
  }
  loadConnections();
  setInterval(loadConnections, 30000);
  load().then(() => {
    const here = new URL(location.href);
    if (!here.searchParams.get("new")) return;
    here.searchParams.delete("new");
    history.replaceState(history.state, "", here);
    if (!byId("new").hidden && onb.hidden) openNewWorkspace(withPageToken);
  });
  setInterval(() => {
    if (document.visibilityState !== "hidden") load();
  }, 15000);
}
