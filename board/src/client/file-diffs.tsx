/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";

type Preview = { patch: string; more: boolean };

/** One preview outside the scroller. Never let a late fetch paint over a different badge. */
export function watchFileDiffs(root: HTMLElement) {
  const box = document.createElement("aside");
  box.className = "history-preview";
  box.setAttribute("role", "tooltip");
  box.id = "history-file-preview";
  let badge: HTMLAnchorElement | null = null,
    timer = 0,
    leaving = 0;
  let queuedScroll = 0;
  let pending: AbortController | undefined;
  function close() {
    clearTimeout(timer);
    clearTimeout(leaving);
    queuedScroll = 0;
    pending?.abort();
    badge?.removeAttribute("aria-describedby");
    badge = null;
    box.remove();
  }
  function place(link: HTMLAnchorElement) {
    const rect = link.getBoundingClientRect();
    const below = innerHeight - rect.bottom,
      above = rect.top;
    box.style.maxHeight = Math.max(0, Math.max(below, above) - 16) + "px";
    box.style.left =
      Math.max(8, Math.min(rect.left, innerWidth - box.offsetWidth - 8)) + "px";
    box.style.top =
      (below >= above ? rect.bottom : rect.top - box.offsetHeight) + "px";
  }
  async function show(link: HTMLAnchorElement) {
    if (!link.isConnected || badge !== link) return close();
    const request = (pending = new AbortController());
    const paint = (content: string | Preview) => {
      if (request.signal.aborted || badge !== link) return;
      if (!link.isConnected) return close();
      render(
        <div>
          <header>{link.dataset.historyFile}</header>
          {typeof content === "string" ? (
            <p>{content}</p>
          ) : (
            <div>
              <pre>
                {content.patch.split("\n").map((line, i) => (
                  <span
                    key={i}
                    class={
                      line.startsWith("+")
                        ? "added"
                        : line.startsWith("-")
                          ? "removed"
                          : line.startsWith("@@")
                            ? "hunk"
                            : ""
                    }
                  >
                    {line + "\n"}
                  </span>
                ))}
              </pre>
              {content.more ? <p>Open the file to see the full diff.</p> : null}
            </div>
          )}
        </div>,
        box,
      );
      if (!box.isConnected) document.body.append(box);
      box.scrollTop = 0;
      link.setAttribute("aria-describedby", box.id);
      place(link);
      if (typeof content !== "string") box.scrollTop = queuedScroll;
    };
    paint("Loading changes…");
    try {
      const response = await fetch(link.href + "&preview=1", {
        signal: request.signal,
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      paint(await response.json());
    } catch {
      paint("Preview unavailable. Open the commit to see the changes.");
    }
  }
  const enter = (event: Event) => {
    const link =
      event.target instanceof Element &&
      event.target.closest<HTMLAnchorElement>("[data-history-file]");
    if (
      !link ||
      (event instanceof PointerEvent && event.pointerType === "touch")
    )
      return;
    clearTimeout(leaving);
    if (link === badge && box.isConnected) return;
    close();
    badge = link;
    timer = window.setTimeout(
      () => void show(link),
      event.type === "focusin" ? 0 : 220,
    );
  };
  const leave = () => {
    if (badge) {
      clearTimeout(timer);
      clearTimeout(leaving);
      leaving = window.setTimeout(close, 160);
    }
  };
  // The pointer normally stays on the file. Do not let its wheel scroll the
  // underlying history (and thereby dismiss the preview) even at either end.
  const wheel = (event: WheelEvent) => {
    if (
      event.ctrlKey ||
      !badge ||
      !(event.target instanceof Node) ||
      !(badge.contains(event.target) || box.contains(event.target))
    )
      return;
    // A trackpad gesture can start before the hover delay or Git response.
    // Start the preview immediately and apply that gesture after layout.
    if (!box.isConnected) {
      clearTimeout(timer);
      void show(badge);
    }
    if (!box.isConnected) return;
    const loaded = box.querySelector("pre");
    if (loaded && box.scrollHeight <= box.clientHeight) return;
    event.preventDefault();
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? parseFloat(getComputedStyle(box).lineHeight)
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? box.clientHeight
          : 1;
    const delta = event.deltaY * unit;
    if (loaded) box.scrollTop += delta;
    else queuedScroll = Math.max(0, queuedScroll + delta);
  };
  root.addEventListener("wheel", wheel, { passive: false });
  box.addEventListener("wheel", wheel, { passive: false });
  root.addEventListener("pointerover", enter);
  root.addEventListener("focusin", enter);
  root.addEventListener("pointerout", (e) => {
    if (e.target === badge) leave();
  });
  root.addEventListener("focusout", (e) => {
    if (e.target === badge) leave();
  });
  box.addEventListener("pointerenter", () => clearTimeout(leaving));
  box.addEventListener("pointerleave", leave);
  root.addEventListener("click", close, true);
  document.addEventListener(
    "keydown",
    (e) => {
      if (badge && e.key === "Escape") close();
    },
    true,
  );
  document.addEventListener(
    "scroll",
    (e) => {
      if (
        badge &&
        (e.target === document ||
          (e.target instanceof Element && e.target.contains(badge)))
      )
        close();
    },
    true,
  );
  window.addEventListener("resize", close);
}
