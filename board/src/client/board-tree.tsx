/** @jsxImportSource tradjs/client */
import { mountSearch } from "./global-search.tsx";
import { render } from "tradjs/client";
import type { TreeCard, TreeWorkspace } from "../board-tree-types.ts";

/** Owner 26 Dec: one tree on the left: workspaces, their projects and their requirement cards. A row opens its own chat. */
export type Place = {
  ray: string;
  project: string;
  card: string;
  /** Only for a chat that has its own row: the chat's id. */
  topic?: string;
  /** A document, by its path (document:docs/plan.md). */
  item?: string;
  /** The message that is open as a page of its own. */
  turn?: string;
};
import { groupRequirements, resultType } from "../project-page";
const partKey = (key: string, part: string) =>
  key + "/part:" + encodeURIComponent(part);
type Row = {
  counts?: string;
  key: string;
  level: number;
  label: string;
  /** All of a requirement's words, shown over its short name. */
  full?: string;
  place: Place;
  open?: boolean;
  lane?: TreeCard["lane"];
  working?: boolean;
  failing?: number;
  /** Replies the person has not seen: those of the row's own chat and of the rows hidden inside it. */
  unread: number;
};
const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
const newText = (count: number) =>
  count + (count === 1 ? " new message" : " new messages");
const short = (count: number) => (count > 99 ? "99+" : String(count));
const newMark = (count?: number) =>
  count ? (
    <small
      class="tree-unread"
      role="img"
      aria-label={newText(count)}
      title={newText(count)}
    >
      {short(count)}
    </small>
  ) : null;
export const LANE = {
  failing: "Does not work",
  unbuilt: "Not built yet",
  unknown: "Not known",
  passing: "Works",
};
// URLs carry names. Selection, history state, permissions and API calls still use IDs.
type Named = { id: string; slug?: string; aliases?: string[] };
type Entry = Named & { cards?: Named[]; tasks?: Named[] };
const directories = new Map<string, Entry[]>();
const lookup = (rows: Named[] | undefined, key: string) =>
  rows?.find(
    (row) => row.id === key || row.slug === key || row.aliases?.includes(key),
  );
export function rememberAddresses(ray: string, projects: Entry[]) {
  directories.set(ray, projects);
}
export function addresses(ray: string, project: string, card: string) {
  const p = lookup(directories.get(ray), project) as Entry | undefined;
  const c = lookup(p?.cards ?? p?.tasks, card);
  return {
    project: p?.id || project,
    card: c?.id || card,
    slug: p?.slug || project,
    branch: c?.slug || card,
  };
}
export function refreshAddress(ray: string, project: string, card: string) {
  const url = new URL(location.href),
    here = placeOf(url);
  if (
    !project ||
    !here ||
    here.ray !== ray ||
    here.project !== project ||
    here.card !== (card || "")
  )
    return;
  const { slug, branch } = addresses(ray, project, card);
  url.searchParams.set("project", slug);
  if (branch) url.searchParams.set("card", branch);
  if (url.href !== location.href) history.replaceState(history.state, "", url);
}
export function placeUrl(place: Place, extra: Record<string, string> = {}) {
  const query = new URLSearchParams();
  const { slug, branch } = addresses(place.ray, place.project, place.card);
  if (place.project) query.set("project", slug);
  if (place.project && place.card) query.set("card", branch);
  if (place.project && place.topic) query.set("topic", place.topic);
  if (place.project && place.item) query.set("item", place.item);
  for (const [key, value] of Object.entries(extra))
    if (value) query.set(key, value);
  const text = query.toString();
  return (
    "/board/p/" +
    encodeURIComponent(place.ray) +
    (text ? "?" + text : "") +
    (place.turn ? "#turn-" + place.turn : "")
  );
}
export function placeOf(url: URL): Place | null {
  const ray = /^\/board\/[pw]\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!ray) return null;
  const { project, card } = addresses(
      decodeURIComponent(ray),
      url.searchParams.get("project") || "",
      url.searchParams.get("card") || "",
    ),
    turn = /^#turn-([a-f0-9-]{36})$/.exec(url.hash)?.[1];
  return {
    ray: decodeURIComponent(ray),
    project,
    card: project ? card : "",
    topic: project ? url.searchParams.get("topic") || "" : "",
    // An address of a project's artifact, from before 31 Dec, opens the project.
    item:
      (project &&
        /^document:.+/.exec(url.searchParams.get("item") || "")?.[0]) ||
      "",
    ...(turn ? { turn } : {}),
  };
}
const keyOf = (place: Place) =>
  [
    place.ray,
    place.project,
    place.turn || place.topic || place.item || place.card,
  ]
    .filter(Boolean)
    .join("/");

/** The server omits archived branches. Reading changes badges, never membership. */
export function treeRows(
  list: TreeWorkspace[],
  collapsed: Set<string>,
  find = "",
  reading = "",
): Row[] {
  const words = find.trim().toLowerCase(),
    hit = (text: string) => text.toLowerCase().includes(words),
    expanded = (key: string) => !!words || !collapsed.has(key),
    fresh = (key: string, count = 0) => (key === reading ? 0 : count);
  const rows: Row[] = [];
  for (const { ray, name, projects, working, unread } of list) {
    const workspace: Row = {
      key: ray,
      level: 1,
      label: name,
      place: { ray, project: "", card: "" },
      open: projects.length ? expanded(ray) : undefined,
      working,
      unread: fresh(ray, unread),
    };
    const children: Row[] = [];
    for (const project of projects) {
      const key = ray + "/" + project.id,
        place = { ray, project: project.id, card: "" },
        showAll = !words || hit(name) || hit(project.title);
      const branches: Row[] = [];
      let failing = 0;
      const grouped = project.cards.some((c) => c.part);
      const visible = project.cards.filter((card) => {
        if (card.lane === "failing") failing++;
        return (
          showAll ||
          hit(card.name ?? "") ||
          hit(card.text) ||
          (grouped && hit(card.part || "Other branches"))
        );
      });
      for (const group of groupRequirements(visible)) {
        if (grouped) {
          const id = partKey(key, group.part),
            open = expanded(id);
          branches.push({
            key: id,
            level: 3,
            label: group.part,
            place,
            open,
            counts:
              `${group.passing} work · ${group.failing} fail` +
              (group.unbuilt ? ` · ${group.unbuilt} unbuilt` : "") +
              (group.unknown ? ` · ${group.unknown} unknown` : ""),
            working: !open && group.cards.some((c) => c.working),
            unread: open
              ? 0
              : sum(group.cards.map((c) => fresh(key + "/" + c.id, c.unread))),
          });
          if (!open) continue;
        }
        for (const card of group.cards) {
          const id = key + "/" + card.id;
          branches.push({
            key: id,
            level: 3,
            label: card.name || card.text,
            full: card.text + " · " + resultType(card.target),
            place: { ...place, card: card.id },
            lane: card.lane,
            working: card.working,
            unread: fresh(id, card.unread),
          });
        }
      }
      if (!showAll && !branches.length) continue;
      const own = fresh(key, project.unread),
        inside = sum(branches.map((row) => row.unread));
      if (!workspace.open) {
        workspace.unread += own + inside;
        continue;
      }
      const open = branches.length ? expanded(key) : undefined;
      children.push({
        key,
        level: 2,
        label: project.title,
        place,
        open,
        working: project.working,
        failing,
        unread: own + (open ? 0 : inside),
      });
      if (open) children.push(...branches);
    }
    if (!words || hit(name) || children.length)
      rows.push(workspace, ...children);
  }
  return rows;
}

function saved(key: string) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
const CLOSED = "arpeh-tree-closed";

export function mountTree(options: {
  host: HTMLElement;
  shell: HTMLElement;
  toggle: HTMLElement;
  place: () => Place;
  canCreate: () => boolean;
  /** Questions waiting in every workspace, and what opens them. */
  needs?: () => number;
  openNeeds?: () => void;
  /** Whether the personal agent is open; null where the person has none. */
  personal?: () => boolean | null;
  openPersonal?: () => void;
  /** Notifications the person has not seen. */
  notices?: () => number;
  go: (place: Place) => void;
  near: (place: Place) => void;
  /** Whether the chat of the open item is on screen. */
  reading: () => boolean;
}) {
  const { host, shell, toggle, place } = options;
  const search = mountSearch();
  const phone = matchMedia("(max-width:900px)"),
    me = (window as Window & { __arpehMe?: { author?: string } }).__arpehMe,
    folds = "arpeh-tree-folds:" + (me?.author || "owner"),
    readFolds = () => new Set(saved(folds).split(" ").filter(Boolean)),
    collapsed = readFolds(),
    rank = new Map<string, number>();
  let list: TreeWorkspace[] = [],
    find = "",
    drawn = "",
    selected = "",
    top = 0,
    waiting = true,
    nearTimer: ReturnType<typeof setTimeout> | undefined;

  /** Rows keep their place while the page is open, so nothing moves under the cursor; something new comes first. */
  function settle<T>(items: T[], id: (item: T) => string) {
    const first = !items.some((item) => rank.has(id(item)));
    items.forEach((item, i) => {
      if (!rank.has(id(item))) rank.set(id(item), first ? i : --top);
    });
    return [...items].sort((a, b) => rank.get(id(a))! - rank.get(id(b))!);
  }
  const isOpen = () =>
    phone.matches
      ? shell.classList.contains("tree-open")
      : !shell.classList.contains("tree-closed");
  const paintToggle = () =>
    toggle.setAttribute("aria-expanded", String(isOpen()));
  function show(on: boolean) {
    if (phone.matches) shell.classList.toggle("tree-open", on);
    else {
      shell.classList.toggle("tree-closed", !on);
      save(CLOSED, on ? "" : "1");
    }
    paintToggle();
  }
  function flip(key: string) {
    if (!collapsed.delete(key)) collapsed.add(key);
    // Save only the workspace or project the person toggled. Search and navigation
    // can reveal rows temporarily, and other tabs may have changed others.
    const keys = readFolds();
    if (collapsed.has(key)) keys.add(key);
    else keys.delete(key);
    save(folds, [...keys].join(" "));
    paint();
  }
  function foldAll(close: boolean) {
    // Find reveals matching rows even in closed workspaces. Leave the filter
    // before folding, and include projects hidden by an existing fold.
    find = "";
    host.querySelector<HTMLInputElement>(".tree-find")!.value = "";
    const keys = readFolds();
    function set(key: string) {
      for (const group of [collapsed, keys]) {
        if (close) group.add(key);
        else group.delete(key);
      }
    }
    for (const { ray, projects } of list) {
      if (projects.length) set(ray);
      for (const project of projects) {
        const key = ray + "/" + project.id;
        if (project.cards.length) set(key);
        if (!close && project.cards.some((c) => c.part))
          for (const group of groupRequirements(project.cards))
            set(partKey(key, group.part));
      }
    }
    save(folds, [...keys].join(" "));
    paint();
    host.querySelector<HTMLElement>(".tree-list")!.scrollTop = 0;
  }
  function rowNode(row: Row) {
    if (row.counts)
      return (
        <button
          key={row.key}
          class="tree-part"
          data-tree-toggle={row.key}
          aria-expanded={String(row.open)}
        >
          <span>
            {row.label}
            <small>{row.counts}</small>
          </span>
          {newMark(row.unread)}
          {row.working ? (
            <span class="dot running" role="img" aria-label="Agent working" />
          ) : null}
        </button>
      );
    return (
      <div
        key={row.key}
        class={
          "tree-row tree-level-" + row.level + (row.unread ? " has-new" : "")
        }
      >
        {row.open === undefined ? (
          <span class="tree-gap" />
        ) : (
          <button
            type="button"
            class="tree-arrow"
            data-tree-toggle={row.key}
            aria-expanded={String(row.open)}
            aria-label={(row.open ? "Close " : "Open ") + row.label}
          />
        )}
        <a
          href={placeUrl(row.place)}
          data-tree={row.key}
          title={row.full ?? row.label}
        >
          {row.lane ? (
            <span
              class={"tree-lane " + row.lane}
              role="img"
              aria-label={LANE[row.lane]}
            />
          ) : null}
          <span class="tree-name">{row.label}</span>
          {row.failing ? (
            <small class="bad" title={row.failing + " not working"}>
              {String(row.failing)}
            </small>
          ) : null}
          {newMark(row.unread)}
          {row.working ? (
            <span class="dot running" role="img" aria-label="Agent working" />
          ) : null}
        </a>
      </div>
    );
  }
  function paint() {
    const here = place(),
      home = keyOf({ ...here, turn: "" }),
      reading = options.reading() ? home : "",
      rows = treeRows(list, collapsed, find, reading),
      // A collapsed parent or a search may hide the selected branch.
      parent = here.ray + "/" + here.project,
      at = rows.some((row) => row.key === home)
        ? home
        : rows.some((row) => row.key === parent)
          ? parent
          : here.ray,
      all = find.trim() ? treeRows(list, collapsed, "", reading) : rows,
      canFold = all.some((row) => row.open !== undefined),
      close = !!find.trim() || all.some((row) => row.open),
      total = sum(all.map((row) => row.unread)),
      needs = options.needs?.() ?? 0,
      personal = options.personal?.() ?? null,
      notices = options.notices?.() ?? 0,
      sign = JSON.stringify([
        rows,
        find,
        canFold,
        total,
        options.canCreate(),
        needs,
        personal,
        notices,
      ]);
    // The selection is independent of the rows. A switch normally changes
    // just two highlights, not the contents of hundreds of tree rows.
    if (sign === drawn) {
      if (selected !== at) highlight(at);
      return;
    }
    drawn = sign;
    // While the tree is out of sight its button carries the total.
    if (total + notices) toggle.dataset.unread = short(total + notices);
    else delete toggle.dataset.unread;
    toggle.setAttribute(
      "aria-label",
      "Workspaces and projects" +
        (total ? ", " + newText(total) : "") +
        (notices ? ", " + notices + " notifications" : ""),
    );
    render(
      <>
        <div class="tree-tools" key="tools">
          <div class="tree-actions">
            {personal !== null ? (
              <button
                key="personal"
                type="button"
                class="tree-personal"
                data-tree-personal=""
                aria-pressed={String(personal)}
              >
                Personal agent
                {notices ? (
                  <small
                    data-notices=""
                    aria-label={notices + " new notifications"}
                  >
                    {short(notices)}
                  </small>
                ) : null}
              </button>
            ) : null}
            {personal !== null &&
            options.openNeeds &&
            !(window as Window & { __arpehMe?: { guest?: boolean } }).__arpehMe
              ?.guest ? (
              <a class="tree-home" href="/board/projects">
                Home
              </a>
            ) : null}
            {needs ? (
              <button
                key="needs"
                type="button"
                class="tree-needs"
                data-tree-needs=""
              >
                <span>Needs you</span>
                <small>{String(needs)}</small>
              </button>
            ) : null}
          </div>
          <div class="tree-search" key="find">
            <input
              type="search"
              class="tree-find"
              placeholder="Find"
              aria-label="Find a workspace, project or branch"
              title="Filter the tree, or press Enter to search all workspaces"
            />
            <button
              type="button"
              data-search-all=""
              title="Search all workspaces (⌘ K / Ctrl K)"
              aria-label="Search all workspaces"
            >
              Search all
            </button>
          </div>
          <div class="tree-heading">
            <a
              href="/board/workspaces"
              title="Open all workspaces, projects and tasks"
              aria-current={
                location.pathname === "/board/workspaces" ? "page" : undefined
              }
            >
              Workspaces
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M9 2h5v5M14 2 9 7M7 14H2V9m0 5 5-5" />
              </svg>
            </a>
            {canFold ? (
              <button
                type="button"
                data-fold-all={close ? "collapse" : "expand"}
                title={
                  close
                    ? "Collapse all workspaces and projects"
                    : "Expand all workspaces and projects"
                }
              >
                {close ? "Collapse all" : "Expand all"}
              </button>
            ) : null}
          </div>
        </div>
        <nav key="list" class="tree-list" aria-label="Workspaces">
          {rows.map(rowNode)}
          {find && !rows.length ? <p class="mute">Nothing found</p> : null}
        </nav>
        {options.canCreate() ? (
          <a
            key="new"
            class="tree-new"
            href="/board/projects?new=1"
            data-new-workspace=""
          >
            + New workspace
          </a>
        ) : null}
      </>,
      host,
    );
    highlight(at);
  }
  function highlight(at: string) {
    const old = host.querySelector("a[data-tree][aria-current=page]");
    old?.parentElement?.classList.remove("on");
    old?.removeAttribute("aria-current");
    const link = host.querySelector(`a[data-tree="${CSS.escape(at)}"]`);
    link?.parentElement?.classList.add("on");
    link?.setAttribute("aria-current", "page");
    selected = at;
  }
  /** Navigation reveals its destination. Refresh respects even a folded current workspace or project. */
  function reveal(expand = true) {
    const at = place();
    if (!at.ray) return paint();
    if (expand) {
      collapsed.delete(at.ray);
      if (at.project) {
        const key = at.ray + "/" + at.project;
        collapsed.delete(key);
        const card = list
          .find((w) => w.ray === at.ray)
          ?.projects.find((p) => p.id === at.project)
          ?.cards.find((c) => c.id === at.card);
        if (card) collapsed.delete(partKey(key, card.part || "Other branches"));
      }
    }
    paint();
    // Scroll only this list. scrollIntoView can move the whole page or an outer frame.
    const row = host.querySelector(".tree-row.on"),
      listBox = row?.parentElement;
    if (!listBox || !row || !isOpen()) return;
    const view = listBox.getBoundingClientRect(),
      box = row.getBoundingClientRect();
    if (box.top < view.top) listBox.scrollTop += box.top - view.top;
    else if (box.bottom > view.bottom)
      listBox.scrollTop += box.bottom - view.bottom;
  }
  const placeAt = (target: EventTarget | null) => {
    const link = (target as Element | null)?.closest?.<HTMLAnchorElement>(
      "a[data-tree]",
    );
    return link ? placeOf(new URL(link.href)) : null;
  };
  host.addEventListener("click", (e) => {
    if ((e.target as Element).closest("[data-search-all]")) return search(find);
    const bulk = (e.target as Element).closest<HTMLElement>("[data-fold-all]");
    if (bulk) return foldAll(bulk.dataset.foldAll === "collapse");
    const key = (e.target as Element).closest<HTMLElement>("[data-tree-toggle]")
      ?.dataset.treeToggle;
    if (key) return flip(key);
    if ((e.target as Element).closest("[data-tree-personal]")) {
      if (phone.matches) show(false);
      return options.openPersonal?.();
    }
    if ((e.target as Element).closest("[data-tree-needs]")) {
      if (phone.matches) show(false);
      return options.openNeeds?.();
    }
    const next = placeAt(e.target);
    if (!next || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button)
      return;
    e.preventDefault();
    clearTimeout(nearTimer);
    if (phone.matches) show(false);
    options.go(next);
  });
  // Resting on a row fetches what it opens, so the click itself has nothing to wait for.
  host.addEventListener("pointerover", (e) => {
    clearTimeout(nearTimer);
    const next = placeAt(e.target);
    if (next) nearTimer = setTimeout(() => options.near(next), 70);
  });
  host.addEventListener("pointerleave", () => clearTimeout(nearTimer));
  host.addEventListener("input", (e) => {
    find = (e.target as HTMLInputElement).value;
    paint();
  });
  host.addEventListener("keydown", (e) => {
    if (
      e.key === "Enter" &&
      !e.isComposing &&
      (e.target as Element).matches(".tree-find")
    ) {
      e.preventDefault();
      search(find);
      return;
    }
    const rows = [...host.querySelectorAll<HTMLElement>("a[data-tree]")],
      i = rows.indexOf(e.target as HTMLElement),
      step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      rows[i + step]?.focus();
      return;
    }
    const arrow =
        rows[i]?.parentElement?.querySelector<HTMLElement>(".tree-arrow"),
      wide = arrow?.getAttribute("aria-expanded") === "true";
    if (
      arrow &&
      (e.key === "ArrowRight" ? !wide : e.key === "ArrowLeft" && wide)
    ) {
      e.preventDefault();
      flip(arrow.dataset.treeToggle!);
    }
  });
  toggle.addEventListener("click", () => show(!isOpen()));
  shell
    .querySelector(".tree-veil")
    ?.addEventListener("click", () => show(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && phone.matches && isOpen()) show(false);
  });
  phone.addEventListener("change", paintToggle);
  shell.classList.toggle("tree-closed", saved(CLOSED) === "1");
  paintToggle();
  return {
    paint,
    reveal,
    data(next: TreeWorkspace[]) {
      for (const ws of next) rememberAddresses(ws.ray, ws.projects);
      list = settle(next, (item) => item.ray).map((item) => ({
        ...item,
        projects: settle(
          item.projects,
          (project) => item.ray + "/" + project.id,
        ),
      }));
      if (waiting) {
        waiting = false;
        const navigation = performance.getEntriesByType("navigation")[0] as
          PerformanceNavigationTiming | undefined;
        reveal(!!place().project && navigation?.type === "navigate");
      } else paint();
    },
  };
}
