/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type {
  TreeCard,
  TreeChat,
  TreeProject,
  TreeWorkspace,
} from "../board-tree-types.ts";
import { productParts } from "../product-parts.ts";

/** Owner 26 Dec: one tree on the left: workspaces, their projects and their requirement cards. A row opens its own chat. */
export type Place = {
  ray: string;
  project: string;
  card: string;
  /** Only for a chat that has its own row: the chat's id. */
  topic?: string;
};
type Row = {
  key: string;
  level: number;
  label: string;
  /** All of a requirement's words, shown over its short name. */
  full?: string;
  place?: Place;
  open?: boolean;
  lane?: TreeCard["lane"];
  working?: boolean;
  failing?: number;
  /** Of a part of the product: how many of its requirements work. */
  count?: string;
  /** Replies the person has not seen: those of the row's own chat and of the rows hidden inside it. */
  unread?: number;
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
const LANE = {
  failing: "Does not work",
  unbuilt: "Not built yet",
  unknown: "Not known",
  passing: "Works",
};
const OPEN = "arpeh-tree-open";
/** A longer list of passing cards is folded into one row, so the cards that need work stay in sight. */
const FOLD = 10;
const partKey = (project: string, part: string) =>
  project + "/part:" + encodeURIComponent(part);

export function placeUrl(place: Place, extra: Record<string, string> = {}) {
  const query = new URLSearchParams();
  if (place.project) query.set("project", place.project);
  if (place.project && place.card) query.set("card", place.card);
  if (place.project && place.topic) query.set("topic", place.topic);
  for (const [key, value] of Object.entries(extra))
    if (value) query.set(key, value);
  const text = query.toString();
  return "/board/p/" + encodeURIComponent(place.ray) + (text ? "?" + text : "");
}
export function placeOf(url: URL): Place | null {
  const ray = /^\/board\/[pw]\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!ray) return null;
  const project = url.searchParams.get("project") || "";
  return {
    ray: decodeURIComponent(ray),
    project,
    card: project ? url.searchParams.get("card") || "" : "",
    topic: project ? url.searchParams.get("topic") || "" : "",
  };
}
const keyOf = (place: Place) =>
  [place.ray, place.project, place.topic || place.card]
    .filter(Boolean)
    .join("/");

/** The rows in sight. A search shows every match with the project and workspace it is in. `reading` is the row whose
 * chat is on screen: its replies are being read, so they are not new. */
export function treeRows(
  list: TreeWorkspace[],
  open: Set<string>,
  find = "",
  reading = "",
): Row[] {
  const words = find.trim().toLowerCase(),
    hit = (text: string) => text.toLowerCase().includes(words);
  const rows: Row[] = [],
    fresh = (key: string, item: { unread?: number }) =>
      key === reading ? 0 : (item.unread ?? 0);
  for (const { ray, name, working, unread, projects } of list) {
    const within = (project: string, items: (TreeCard | TreeChat)[]) =>
        sum(
          items.map((item) => fresh([ray, project, item.id].join("/"), item)),
        ),
      whole = (project: TreeProject) =>
        fresh(ray + "/" + project.id, project) +
        within(project.id, [...project.cards, ...(project.chats ?? [])]);
    const inside = projects
      .map((project) => ({
        project,
        cards: words
          ? project.cards.filter(
              (card) => hit(card.name ?? "") || hit(card.text),
            )
          : project.cards,
        chats: words
          ? (project.chats ?? []).filter((chat) => hit(chat.title))
          : (project.chats ?? []),
      }))
      .filter(
        ({ project, cards, chats }) =>
          !words ||
          cards.length ||
          chats.length ||
          hit(project.title) ||
          hit(name),
      );
    if (words && !hit(name) && !inside.length) continue;
    const wide = words ? inside.length > 0 : open.has(ray);
    rows.push({
      key: ray,
      level: 1,
      label: name,
      place: { ray, project: "", card: "" },
      open: projects.length ? wide : undefined,
      working,
      unread:
        fresh(ray, { unread }) +
        sum(projects.map(whole)) -
        (wide ? sum(inside.map(({ project }) => whole(project))) : 0),
    });
    if (!wide) continue;
    for (const { project, cards, chats } of inside) {
      const key = ray + "/" + project.id,
        shown = words ? cards.length + chats.length > 0 : open.has(key);
      rows.push({
        key,
        level: 2,
        label: project.title,
        place: { ray, project: project.id, card: "" },
        open:
          project.cards.length + (project.chats?.length ?? 0)
            ? shown
            : undefined,
        working: project.working,
        failing: project.cards.filter((card) => card.lane === "failing").length,
        unread:
          whole(project) -
          (shown ? within(project.id, [...cards, ...chats]) : 0),
      });
      if (!shown) continue;
      rows.push(
        ...chats.map((chat) => ({
          key: key + "/" + chat.id,
          level: 3,
          label: chat.title,
          place: { ray, project: project.id, card: "", topic: chat.id },
          working: chat.working,
          unread: fresh(key + "/" + chat.id, chat),
        })),
      );
      const row = (card: TreeCard): Row => ({
        key: key + "/" + card.id,
        level: 3,
        label: card.name || card.text,
        full: card.text,
        place: { ray, project: project.id, card: card.id },
        lane: card.lane,
        working: card.working,
        unread: fresh(key + "/" + card.id, card),
      });
      const parts = words ? [] : productParts(cards);
      if (parts.length) {
        for (const part of parts) {
          const at = partKey(key, part.name),
            shown = open.has(at),
            some = (lane: TreeCard["lane"]) =>
              part.cards.filter((card) => card.lane === lane);
          rows.push({
            key: at,
            level: 3,
            label: part.name,
            count: some("passing").length + " of " + part.cards.length,
            open: shown,
            working: !shown && part.cards.some((card) => card.working),
            unread: shown ? 0 : within(project.id, part.cards),
          });
          if (shown)
            rows.push(
              ...(["failing", "unbuilt", "unknown", "passing"] as const)
                .flatMap(some)
                .map((card) => ({ ...row(card), level: 4 })),
            );
        }
        continue;
      }
      const lane = (name: TreeCard["lane"]) =>
        cards.filter((card) => card.lane === name);
      rows.push(
        ...[...lane("failing"), ...lane("unbuilt"), ...lane("unknown")].map(
          row,
        ),
      );
      const passing = lane("passing"),
        fold = key + "/passing";
      if (words || passing.length <= FOLD) rows.push(...passing.map(row));
      else {
        rows.push({
          key: fold,
          level: 3,
          label: passing.length + " work",
          open: open.has(fold),
          working: passing.some((card) => card.working),
          unread: open.has(fold) ? 0 : within(project.id, passing),
        });
        if (open.has(fold)) rows.push(...passing.map(row));
      }
    }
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
  go: (place: Place) => void;
  near: (place: Place) => void;
  /** Whether the chat of the open item is on screen. */
  reading: () => boolean;
}) {
  const { host, shell, toggle, place } = options;
  const phone = matchMedia("(max-width:900px)"),
    open = new Set(saved(OPEN).split(" ").filter(Boolean)),
    rank = new Map<string, number>();
  let list: TreeWorkspace[] = [],
    find = "",
    drawn = "",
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
    if (open.has(key)) open.delete(key);
    else open.add(key);
    save(OPEN, [...open].join(" "));
    paint();
  }
  function rowNode(row: Row, at: string) {
    const on = row.key === at;
    return (
      <div
        key={row.key}
        class={
          "tree-row tree-level-" +
          row.level +
          (on ? " on" : "") +
          (row.unread ? " has-new" : "")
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
          >
            {row.open ? "▾" : "▸"}
          </button>
        )}
        {row.place ? (
          <a
            href={placeUrl(row.place)}
            data-tree={row.key}
            title={row.full ?? row.label}
            aria-current={on ? "page" : undefined}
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
        ) : (
          <button type="button" class="tree-fold" data-tree-toggle={row.key}>
            {row.count ? <span class="tree-name">{row.label}</span> : row.label}
            {row.count ? (
              <small class="tree-count" title={row.count + " work"}>
                {row.count}
              </small>
            ) : null}
            {newMark(row.unread)}
            {row.working ? (
              <span class="dot running" role="img" aria-label="Agent working" />
            ) : null}
          </button>
        )}
      </div>
    );
  }
  function paint() {
    const at = keyOf(place()),
      reading = options.reading() ? at : "",
      rows = treeRows(list, open, find, reading),
      total = sum(
        treeRows(list, new Set(), "", reading).map((row) => row.unread ?? 0),
      ),
      needs = options.needs?.() ?? 0,
      personal = options.personal?.() ?? null,
      sign = JSON.stringify([
        rows,
        at,
        find,
        total,
        options.canCreate(),
        needs,
        personal,
      ]);
    if (sign === drawn) return;
    drawn = sign;
    // While the tree is out of sight its button carries the total.
    if (total) toggle.dataset.unread = short(total);
    else delete toggle.dataset.unread;
    toggle.setAttribute(
      "aria-label",
      "Workspaces and projects" + (total ? ", " + newText(total) : ""),
    );
    render(
      <>
        {personal !== null ? (
          <button
            key="personal"
            type="button"
            class="tree-personal"
            data-tree-personal=""
            aria-pressed={String(personal)}
          >
            Personal agent
          </button>
        ) : null}
        <input
          key="find"
          type="search"
          class="tree-find"
          placeholder="Find"
          aria-label="Find a workspace, project or requirement"
        />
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
        <nav key="list" class="tree-list" aria-label="Workspaces">
          {rows.map((row) => rowNode(row, at))}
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
  }
  /** Opens the branches of the selected item and brings its row into sight. */
  function reveal() {
    const at = place(),
      cards = list
        .find((item) => item.ray === at.ray)
        ?.projects.find((item) => item.id === at.project)?.cards;
    open.add(at.ray);
    if (at.project) open.add(at.ray + "/" + at.project);
    const card = cards?.find((item) => item.id === at.card),
      part = card && productParts(cards!).find((p) => p.cards.includes(card));
    if (part) open.add(partKey(at.ray + "/" + at.project, part.name));
    else if (card?.lane === "passing")
      open.add(at.ray + "/" + at.project + "/passing");
    save(OPEN, [...open].join(" "));
    paint();
    host.querySelector(".tree-row.on")?.scrollIntoView({ block: "nearest" });
  }
  const placeAt = (target: EventTarget | null) => {
    const link = (target as Element | null)?.closest?.<HTMLAnchorElement>(
      "a[data-tree]",
    );
    return link ? placeOf(new URL(link.href)) : null;
  };
  host.addEventListener("click", (e) => {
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
    if (phone.matches) show(false);
    options.go(next);
  });
  // Resting on a row fetches what it opens, so the click itself has nothing to wait for.
  host.addEventListener("pointerover", (e) => {
    clearTimeout(nearTimer);
    const next = placeAt(e.target);
    if (next) nearTimer = setTimeout(() => options.near(next), 70);
  });
  host.addEventListener("input", (e) => {
    find = (e.target as HTMLInputElement).value;
    paint();
  });
  host.addEventListener("keydown", (e) => {
    const rows = [
        ...host.querySelectorAll<HTMLElement>("a[data-tree],.tree-fold"),
      ],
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
      list = settle(next, (item) => item.ray).map((item) => ({
        ...item,
        projects: settle(
          item.projects,
          (project) => item.ray + "/" + project.id,
        ),
      }));
      if (waiting) {
        waiting = false;
        reveal();
      } else paint();
    },
  };
}
