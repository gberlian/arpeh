/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type {
  TreeCard,
  TreeChat,
  TreeItem,
  TreeMessage,
  TreeProject,
  TreeWorkspace,
} from "../board-tree-types.ts";

/** Owner 26 Dec: one tree on the left: workspaces, their projects and their requirement cards. A row opens its own chat. */
export type Place = {
  ray: string;
  project: string;
  card: string;
  /** Only for a chat that has its own row: the chat's id. */
  topic?: string;
  /** An artifact or document, by its kind and path. */
  item?: string;
  /** The message that is open as a page of its own. */
  turn?: string;
};
type Row = {
  key: string;
  level: number;
  label: string;
  /** All of a requirement's words, shown over its short name. */
  full?: string;
  place?: Place;
  /** A document of the workspace itself, which opens over the page. */
  doc?: string;
  open?: boolean;
  lane?: TreeCard["lane"];
  working?: boolean;
  failing?: number;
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
const LANES = [
  ["failing", "not working"],
  ["unbuilt", "not built yet"],
  ["unknown", "not known"],
  ["passing", "work"],
] as const;
/** More rows than this are folded into one, so what comes after them stays in sight. */
const FOLD = 10;

export function placeUrl(place: Place, extra: Record<string, string> = {}) {
  const query = new URLSearchParams();
  if (place.project) query.set("project", place.project);
  if (place.project && place.card) query.set("card", place.card);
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
  const project = url.searchParams.get("project") || "",
    turn = /^#turn-([a-f0-9-]{36})$/.exec(url.hash)?.[1];
  return {
    ray: decodeURIComponent(ray),
    project,
    card: project ? url.searchParams.get("card") || "" : "",
    topic: project ? url.searchParams.get("topic") || "" : "",
    item: project ? url.searchParams.get("item") || "" : "",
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

/** A short group stands open and a long one folded; the arrow turns either around. */
const groupOpen = (open: Set<string>, key: string, count: number) =>
  count <= FOLD !== open.has(key);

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
  for (const {
    ray,
    name,
    working,
    unread,
    projects,
    documents: written = [],
  } of list) {
    const within = (
        project: string,
        items: (TreeCard | TreeItem | TreeChat | TreeMessage)[],
      ) =>
        sum(
          items.map((item) => fresh([ray, project, item.id].join("/"), item)),
        ),
      artifacts = (project: TreeProject) =>
        (project.items ?? []).filter((item) => item.kind === "artifact"),
      whole = (project: TreeProject) =>
        fresh(ray + "/" + project.id, project) +
        within(project.id, [
          ...project.cards,
          ...artifacts(project),
          ...(project.chats ?? []),
        ]);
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
        items: artifacts(project).filter(
          (item) => !words || hit(item.name) || hit(item.id),
        ),
        messages: (project.messages ?? []).filter(
          (message) => !words || hit(message.name),
        ),
      }))
      .filter(
        ({ project, cards, chats, items, messages }) =>
          !words ||
          cards.length ||
          chats.length ||
          items.length ||
          messages.length ||
          hit(project.title) ||
          hit(name),
      );
    /** Owner 31 Dec: documents belong to the workspace, not to the project whose repository holds them. */
    const documents = projects.flatMap((project) =>
        (project.items ?? [])
          .filter(
            (item) =>
              item.kind === "document" &&
              (!words || hit(item.name) || hit(item.id)),
          )
          .map((item) => ({ project, item })),
      ),
      newDocuments = sum(
        documents.map(({ project, item }) =>
          fresh([ray, project.id, item.id].join("/"), item),
        ),
      );
    const ownDocuments = written.filter(
        (doc) => !words || hit(doc.name) || hit(doc.id),
      ),
      count = ownDocuments.length + documents.length;
    if (words && !hit(name) && !inside.length && !count) continue;
    const wide = words ? inside.length + count > 0 : open.has(ray);
    rows.push({
      key: ray,
      level: 1,
      label: name,
      place: { ray, project: "", card: "" },
      open: projects.length + count ? wide : undefined,
      working,
      unread:
        fresh(ray, { unread }) +
        sum(projects.map(whole)) -
        (wide ? sum(inside.map(({ project }) => whole(project))) : 0) +
        (wide ? 0 : newDocuments),
    });
    if (!wide) continue;
    if (count) {
      const at = ray + "/documents",
        shown = !!words || groupOpen(open, at, count);
      rows.push({
        key: at,
        level: 2,
        label: "Documents " + count,
        open: shown,
        working: documents.some(({ item }) => item.working),
        unread: shown ? 0 : newDocuments,
      });
      if (shown)
        rows.push(
          ...ownDocuments.map((doc) => ({
            key: ray + "/" + doc.id,
            level: 3,
            label: doc.name,
            full: doc.id.slice(doc.id.indexOf(":") + 1),
            place: { ray, project: "", card: "" },
            doc: doc.id,
          })),
          ...documents.map(({ project, item }) => ({
            key: [ray, project.id, item.id].join("/"),
            level: 3,
            label: item.name,
            full: project.title + ": " + item.id.slice("document:".length),
            place: { ray, project: project.id, card: "", item: item.id },
            working: item.working,
            unread: fresh([ray, project.id, item.id].join("/"), item),
          })),
        );
    }
    for (const { project, cards, chats, items, messages } of inside) {
      const key = ray + "/" + project.id,
        shown = words
          ? cards.length + chats.length + items.length + messages.length > 0
          : open.has(key);
      rows.push({
        key,
        level: 2,
        label: project.title,
        place: { ray, project: project.id, card: "" },
        open:
          project.cards.length +
          artifacts(project).length +
          (project.messages ?? []).length +
          (project.chats?.length ?? 0)
            ? shown
            : undefined,
        working: project.working,
        failing: project.cards.filter((card) => card.lane === "failing").length,
        unread:
          whole(project) -
          (shown ? within(project.id, [...cards, ...items, ...chats]) : 0),
      });
      if (!shown) continue;
      // Owner 31 Dec: the branches stand right under their project. A long state is one row until it is opened.
      const row = (card: TreeCard, level: number): Row => ({
        key: key + "/" + card.id,
        level,
        label: card.name || card.text,
        full: card.text,
        place: { ray, project: project.id, card: card.id },
        lane: card.lane,
        working: card.working,
        unread: fresh(key + "/" + card.id, card),
      });
      for (const [lane, says] of LANES) {
        const own = cards.filter((card) => card.lane === lane),
          fold = key + "/" + lane,
          wide = open.has(fold);
        if (words || own.length <= FOLD) {
          rows.push(...own.map((card) => row(card, 3)));
          continue;
        }
        rows.push({
          key: fold,
          level: 3,
          label: own.length + " " + says,
          open: wide,
          working: own.some((card) => card.working),
          unread: wide ? 0 : within(project.id, own),
        });
        if (wide) rows.push(...own.map((card) => row(card, 4)));
      }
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
      /** Under the branches: the project's own pages and conversations. Its documents stand under the workspace. */
      const group = (
        name: string,
        label: string,
        all: (TreeItem | TreeMessage)[],
      ) => {
        if (!all.length) return false;
        const at = key + "/" + name,
          wide = !!words || groupOpen(open, at, all.length);
        rows.push({
          key: at,
          level: 3,
          // Only the newest conversations stand here, so their number would say nothing.
          label: name === "messages" ? label : label + " " + all.length,
          open: wide,
          working: all.some((item) => item.working),
          unread: wide ? 0 : within(project.id, all),
        });
        return wide;
      };
      for (const [kind, name, label] of [
        ["artifact", "artifacts", "Artifacts"],
      ] as const) {
        const own = items.filter((item) => item.kind === kind);
        if (group(name, label, own))
          rows.push(
            ...own.map((item) => ({
              key: key + "/" + item.id,
              level: 4,
              label: item.name,
              full: item.id.slice(kind.length + 1),
              place: { ray, project: project.id, card: "", item: item.id },
              working: item.working,
              unread: fresh(key + "/" + item.id, item),
            })),
          );
      }
      if (group("messages", "Messages", messages))
        rows.push(
          ...messages.map(({ id, name, card = "", item, topic, working }) => ({
            key: key + "/" + id,
            level: 4,
            label: name,
            place: { ray, project: project.id, card, item, topic, turn: id },
            working,
          })),
        );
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
  /** Notifications the person has not seen. */
  notices?: () => number;
  go: (place: Place) => void;
  /** Opens a document of the workspace itself. */
  openDocument: (ray: string, ref: string) => void;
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
            href={placeUrl(row.place, row.doc ? { doc: row.doc } : {})}
            data-tree={row.key}
            data-tree-doc={row.doc}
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
            {row.label}
            {row.failing ? (
              <small class="bad" title={row.failing + " not working"}>
                {String(row.failing)}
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
    const here = place(),
      home = keyOf({ ...here, turn: "" }),
      reading = options.reading() ? home : "",
      rows = treeRows(list, open, find, reading),
      // An older message has no row; then the place it is in stays marked.
      message = keyOf(here),
      at = rows.some((row) => row.key === message) ? message : home,
      total = sum(
        treeRows(list, new Set(), "", reading).map((row) => row.unread ?? 0),
      ),
      needs = options.needs?.() ?? 0,
      personal = options.personal?.() ?? null,
      notices = options.notices?.() ?? 0,
      sign = JSON.stringify([
        rows,
        at,
        find,
        total,
        options.canCreate(),
        needs,
        personal,
        notices,
      ]);
    if (sign === drawn) return;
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
      project = list
        .find((item) => item.ray === at.ray)
        ?.projects.find((item) => item.id === at.project),
      cards = project?.cards;
    open.add(at.ray);
    if (at.project) open.add(at.ray + "/" + at.project);
    const lane = cards?.find((card) => card.id === at.card)?.lane;
    if (lane) open.add(at.ray + "/" + at.project + "/" + lane);
    const kind = at.item?.split(":", 1)[0],
      home = list.find((item) => item.ray === at.ray),
      count =
        kind === "document"
          ? (home?.documents?.length ?? 0) +
            (home?.projects ?? []).flatMap((item) =>
              (item.items ?? []).filter((one) => one.kind === kind),
            ).length
          : kind && project?.items?.filter((item) => item.kind === kind).length,
      group =
        kind === "document"
          ? at.ray + "/documents"
          : at.ray + "/" + at.project + "/" + kind + "s";
    if (count && !groupOpen(open, group, count) && !open.delete(group))
      open.add(group);
    if (at.turn) open.delete(at.ray + "/" + at.project + "/messages");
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
    const doc = (e.target as Element).closest<HTMLElement>("[data-tree-doc]")
      ?.dataset.treeDoc;
    if (doc) options.openDocument(next.ray, doc);
    else options.go(next);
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
