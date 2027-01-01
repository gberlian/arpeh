/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import { quoteActions } from "./quote";
import { wireDocumentLinks } from "./document-markdown.js";

// Owner 27 Dec: the whole document is one text to scroll, with its contents beside it. A page is only a place in that
// text: the arrow keys and the bar under it go from one to the next.
type Options = {
  focusOnOpen?: boolean;
  host: HTMLElement;
  /** The rendered documents, one element each; data-ref names the source its links are relative to. */
  parts: readonly HTMLElement[];
  title: string;
  workspace: string;
  /** Names the document, so opening it again returns to the page it was left on. */
  place?: string;
  /** The source line a link points at. */
  line?: number;
  open?: (source: string, line?: number) => void;
};
type Entry = { page: number; level: number; text: string; target: HTMLElement };

/** A document shorter than this is one page; a section shorter than SHORT shares its page with the next one. */
const ONE_PAGE = 4000,
  SHORT = 400;
const places = new Map<string, { page: number; top: number }>();

/** What a node adds to a page before anything is unfolded: a folded transclusion is one line. */
const shown = (node: Node) =>
  node instanceof HTMLDetailsElement && !node.open
    ? 80
    : (node.textContent?.trim().length ?? 0);
const headingLevel = (node: Node) =>
  node instanceof HTMLHeadingElement ? Number(node.tagName.slice(1)) : 0;

/** A page is a section of the document: it starts at a first or second level heading (third, when there is no second). */
export function splitPages(parts: readonly HTMLElement[]): HTMLElement[] {
  const nodes = parts.flatMap((part) => [...part.childNodes]);
  const deepest = nodes.some((node) => headingLevel(node) === 2) ? 2 : 3;
  const whole = nodes.reduce((sum, node) => sum + shown(node), 0) < ONE_PAGE;
  const pages: HTMLElement[] = [];
  for (const part of parts) {
    let page: HTMLElement | undefined,
      size = 0;
    for (const node of [...part.childNodes]) {
      const level = headingLevel(node);
      if (!page || (!whole && level > 0 && level <= deepest && size >= SHORT)) {
        page = document.createElement("article");
        page.className = "reader-page";
        if (part.dataset.ref) page.dataset.ref = part.dataset.ref;
        pages.push(page);
        size = 0;
      }
      page.append(node);
      size += shown(node);
    }
  }
  if (!pages.length)
    pages.push(
      Object.assign(document.createElement("article"), {
        className: "reader-page",
        textContent: "This document is empty.",
      }),
    );
  return pages;
}

/** The list beside the text: each page, then the headings and the whole documents inside it. */
function contents(pages: readonly HTMLElement[], title: string): Entry[] {
  return pages.flatMap((page, index) => {
    const marks = [
      ...page.querySelectorAll<HTMLElement>(
        "h1,h2,h3,details.reader-embed.whole",
      ),
    ].filter((mark) => !mark.parentElement?.closest("details.reader-embed"));
    const text = (mark: HTMLElement) => {
      const named =
        mark instanceof HTMLDetailsElement
          ? mark.querySelector("summary > span")
          : mark;
      if (!named?.querySelector(".doc-del"))
        return named?.textContent?.trim() || title;
      // A reworded heading of an older version is listed by the words it has now.
      const now = named.cloneNode(true) as Element;
      for (const gone of now.querySelectorAll(".doc-del")) gone.remove();
      return now.textContent?.trim() || title;
    };
    const [first, ...rest] =
      marks[0] && headingLevel(marks[0]) ? marks : [undefined, ...marks];
    return [
      {
        page: index,
        level: 1,
        text: first ? text(first) : title,
        target: page,
      },
      ...rest.flatMap((mark) =>
        mark
          ? [
              {
                page: index,
                level: headingLevel(mark) === 3 || !headingLevel(mark) ? 3 : 2,
                text: text(mark),
                target: mark,
              },
            ]
          : [],
      ),
    ];
  });
}

export function mountReader({
  focusOnOpen = true,
  host,
  parts,
  title,
  workspace,
  place,
  line = 0,
  open,
}: Options) {
  const pages = splitPages(parts),
    entries = contents(pages, title);
  const titles = pages.map(
    (_, index) => entries.find((entry) => entry.page === index)?.text ?? title,
  );
  // Innermost first: a link inside an embedded document is relative to that document.
  for (const scope of pages
    .flatMap((page) => [
      page,
      ...page.querySelectorAll<HTMLElement>("[data-ref]"),
    ])
    .reverse())
    wireDocumentLinks(scope, scope.dataset.ref, workspace);
  const nav = document.createElement("nav"),
    scroller = document.createElement("div"),
    text = document.createElement("div"),
    bar = document.createElement("div");
  nav.className = "reader-nav";
  scroller.className = "reader-scroll";
  text.className = "reader-text";
  bar.className = "reader-bar";
  nav.setAttribute("aria-label", "Contents");
  nav.dataset.noTranslate = text.dataset.noTranslate = "";
  scroller.tabIndex = 0;
  // The window around them has a renderer of its own: claim these two while they are still detached.
  render(null, nav);
  render(null, bar);
  text.append(...pages);
  scroller.append(text);
  quoteActions(text, title);
  host.classList.toggle("single", entries.length < 2);
  host.replaceChildren(nav, scroller, bar);
  render(
    <>
      {entries.map((entry, index) => (
        <a key={index} href="#" data-entry={index} data-level={entry.level}>
          {entry.level === 1 && <span>{entry.page + 1}</span>}
          {entry.text}
        </a>
      ))}
    </>,
    nav,
  );
  const links = [...nav.querySelectorAll("a")];
  let current = 0,
    marked = -1,
    drawing = 0;
  /** Where the last jump ended. The end of the text can stop it short of a last page, which is still the one asked for. */
  let aimed: { page: number; top: number; target?: Element } | undefined;

  const folds = () => [
    ...text.querySelectorAll<HTMLDetailsElement>("details.reader-embed"),
  ];
  const startOf = (element: Element) =>
    element.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop;
  /** Folding changes the height of the text above the line being read; the line stays where it was. */
  function keepPlace(change: () => void) {
    const target = entries[marked]?.target ?? pages[current]!,
      before = target.getBoundingClientRect().top;
    change();
    scroller.scrollTop += target.getBoundingClientRect().top - before;
  }
  function drawBar() {
    const all = folds(),
      opened = all.every((fold) => fold.open),
      last = pages.length - 1;
    render(
      <>
        <button
          type="button"
          className="reader-contents"
          data-reader="contents"
          onClick={() => host.classList.toggle("contents-open")}
        >
          Contents
        </button>
        {last > 0 && (
          <button
            type="button"
            data-reader="prev"
            aria-label="Previous page"
            disabled={current === 0}
            onClick={() => show(current - 1)}
          >
            ‹ <span data-no-translate="">{titles[current - 1] ?? ""}</span>
          </button>
        )}
        {last > 0 && (
          <output data-reader="place">{`${current + 1} / ${pages.length}`}</output>
        )}
        {last > 0 && (
          <button
            type="button"
            data-reader="next"
            aria-label="Next page"
            disabled={current === last}
            onClick={() => show(current + 1)}
          >
            <span data-no-translate="">{titles[current + 1] ?? ""}</span> ›
          </button>
        )}
        {all.length > 1 && (
          <button
            type="button"
            data-reader="folds"
            onClick={() => {
              keepPlace(() => {
                for (const fold of all) fold.open = !opened;
              });
            }}
          >
            {opened ? "Fold all" : "Open all"}
          </button>
        )}
      </>,
      bar,
    );
  }
  /** Marks the page and the heading being read in the list and keeps it in the list's view. */
  function mark() {
    const top = scroller.getBoundingClientRect().top + 90,
      at = scroller.scrollTop;
    if (aimed && Math.abs(at - aimed.top) > 2) aimed = undefined;
    let page = aimed?.page ?? 0;
    if (!aimed && at > 0) {
      if (at + scroller.clientHeight >= scroller.scrollHeight - 2)
        page = pages.length - 1;
      else
        pages.forEach((item, index) => {
          if (item.getBoundingClientRect().top <= top) page = index;
        });
    }
    if (page !== current) {
      current = page;
      drawBar();
    }
    const asked = entries.findIndex((entry) => entry.target === aimed?.target);
    let now =
      asked >= 0 ? asked : entries.findIndex((entry) => entry.page === current);
    if (asked < 0)
      entries.forEach((entry, index) => {
        if (
          entry.page === current &&
          entry.target !== pages[current] &&
          entry.target.getBoundingClientRect().top <= top
        )
          now = index;
      });
    if (place)
      places.set(place, { page: current, top: at - startOf(pages[current]!) });
    if (now === marked) return;
    links[marked]?.removeAttribute("aria-current");
    marked = now;
    const link = links[now];
    if (!link) return;
    link.setAttribute("aria-current", "true");
    if (link.offsetTop < nav.scrollTop + 40)
      nav.scrollTop = link.offsetTop - 40;
    else if (
      link.offsetTop + link.offsetHeight >
      nav.scrollTop + nav.clientHeight - 40
    )
      nav.scrollTop =
        link.offsetTop + link.offsetHeight - nav.clientHeight + 40;
  }
  function go(page: number, top: number, target?: Element) {
    scroller.scrollTop = top;
    aimed = { page, top: scroller.scrollTop, target };
    host.classList.remove("contents-open");
    mark();
  }
  function show(index: number) {
    if (index < 0 || index >= pages.length) return;
    go(index, index ? startOf(pages[index]!) - 20 : 0);
  }
  function reveal(target: Element) {
    const index = pages.findIndex((page) => page.contains(target));
    if (index < 0) return;
    if (target === pages[index]) return show(index);
    for (
      let fold = target.closest("details");
      fold;
      fold = fold.parentElement?.closest("details") ?? null
    )
      fold.open = true;
    const frame = target.parentElement?.closest(
      ".reader-embed.whole > .reader-embed-body",
    );
    if (frame)
      frame.scrollTop +=
        target.getBoundingClientRect().top -
        frame.getBoundingClientRect().top -
        12;
    go(index, startOf(frame ?? target) - 20, target);
  }

  async function follow(link: HTMLAnchorElement) {
    const address = new URL(link.href);
    address.searchParams.delete("open");
    try {
      const found: { source?: string; start?: number; error?: string } = await (
        await fetch(address, { cache: "no-store" })
      ).json();
      if (!found.source) throw Error(found.error || "Document not found.");
      open?.(found.source, found.start);
    } catch (error) {
      link.classList.add("broken");
      link.title = error instanceof Error ? error.message : String(error);
    }
  }
  text.addEventListener("click", (event) => {
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>("a[href]")
        : null;
    if (
      !link ||
      event.button ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      event.preventDefault();
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {}
      const named = [...text.querySelectorAll("[id]")].filter(
          (element) => element.id === id,
        ),
        ref = link.closest<HTMLElement>("[data-ref]")?.dataset.ref;
      const target =
        named.find(
          (element) =>
            element.closest<HTMLElement>("[data-ref]")?.dataset.ref === ref,
        ) ?? named[0];
      if (target) reveal(target);
    } else if (open && link.dataset.source) {
      event.preventDefault();
      open(link.dataset.source, Number(link.dataset.start) || undefined);
    } else if (
      open &&
      href.startsWith("/api/rays/") &&
      href.includes("/embed?")
    ) {
      event.preventDefault();
      void follow(link);
    }
  });
  nav.addEventListener("click", (event) => {
    const link =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-entry]")
          : null,
      entry = entries[Number(link?.dataset.entry)];
    if (!link || !entry) return;
    event.preventDefault();
    reveal(entry.target);
    scroller.focus({ preventScroll: true });
  });
  scroller.addEventListener("scroll", mark, { passive: true });
  scroller.addEventListener(
    "toggle",
    () => {
      clearTimeout(drawing);
      drawing = window.setTimeout(drawBar);
    },
    true,
  );
  document.addEventListener("keydown", function turn(event) {
    if (!host.isConnected) return document.removeEventListener("keydown", turn);
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (
      !step ||
      host.hidden ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (
      event.target instanceof Element &&
      event.target.closest(
        "input,textarea,select,[contenteditable],[role=tablist],pre,.work-code-scroll",
      )
    )
      return;
    event.preventDefault();
    show(current + step);
  });

  const left = place ? places.get(place) : undefined;
  const at =
    line > 1
      ? [...text.querySelectorAll<HTMLElement>("[data-source-line]")]
          .filter(
            (element) =>
              !element.closest("details") &&
              Number(element.dataset.sourceLine) <= line,
          )
          .at(-1)
      : undefined;
  drawBar();
  mark();
  if (at) {
    reveal(at);
    at.classList.add("hit");
  } else if (left && pages[left.page])
    go(left.page, startOf(pages[left.page]!) + left.top);
  // The window lies over the chat, so the keyboard belongs to the text; only a field inside the window keeps it.
  if (
    focusOnOpen &&
    !document.activeElement?.closest(
      "#panel :is(input, textarea, select, [contenteditable=true])",
    )
  )
    scroller.focus({ preventScroll: true });
}
