export function mountRowMenu() {
  const GAP = 4,
    EDGE = 8;
  const placed = new WeakMap();
  function place(menu) {
    const list = menu.querySelector(":scope > div");
    if (!list) return;
    const box = menu.querySelector("summary").getBoundingClientRect();
    const width = list.offsetWidth,
      height = list.offsetHeight;
    let left = box.right - width,
      top = box.bottom + GAP;
    if (top + height > innerHeight - EDGE && box.top - GAP - height >= EDGE)
      top = box.top - GAP - height;
    left = Math.min(Math.max(EDGE, left), innerWidth - EDGE - width);
    top = Math.min(Math.max(EDGE, top), innerHeight - EDGE - height);
    list.style.left = Math.round(left) + "px";
    list.style.top = Math.round(top) + "px";
    menu.dataset.placed = "";
    placed.set(menu, box);
  }
  function close(menu) {
    if (!menu) return;
    menu.open = false;
    delete menu.dataset.placed;
  }
  function closeAll(except) {
    for (const menu of document.querySelectorAll("details.row-menu[open]"))
      if (menu !== except) close(menu);
  }
  function open(menu) {
    closeAll(menu);
    menu.open = true;
    place(menu);
  }
  // The summary's click opens or closes the menu here, in the same task, so the panel is placed before the first paint
  // (the details element's own toggle event comes a task later, after a frame drawn in the wrong place).
  document.addEventListener(
    "click",
    (e) => {
      const summary = e.target.closest?.("details.row-menu > summary");
      if (summary) {
        e.preventDefault();
        const menu = summary.parentElement;
        if (menu.open) close(menu);
        else open(menu);
        return;
      }
      const inside = e.target.closest?.("details.row-menu");
      if (!inside) {
        closeAll();
        return;
      }
      // An action ran: the menu closes once its own handlers had the click.
      const act = e.target.closest("button,a");
      if (act && inside.querySelector(":scope > div")?.contains(act))
        setTimeout(() => {
          if (inside.isConnected) close(inside);
        }, 0);
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape") return;
      const menu = document.querySelector("details.row-menu[open]");
      if (!menu) return;
      e.preventDefault();
      e.stopPropagation();
      close(menu);
      menu.querySelector("summary").focus();
    },
    true,
  );
  document.addEventListener(
    "scroll",
    (e) => {
      for (const menu of document.querySelectorAll("details.row-menu[open]")) {
        if (menu.contains(e.target)) continue;
        // The event of a scroll that ended before the click comes after it: only a menu whose button moved away closes.
        const was = placed.get(menu),
          box = menu.querySelector("summary").getBoundingClientRect();
        if (!was || Math.hypot(box.left - was.left, box.top - was.top) > 1)
          close(menu);
      }
    },
    true,
  );
  addEventListener("resize", () => closeAll());
  // A menu opened by script or by the keyboard (toggle without a click) is placed too.
  document.addEventListener(
    "toggle",
    (e) => {
      const menu = e.target;
      if (
        menu.matches?.("details.row-menu") &&
        menu.open &&
        !("placed" in menu.dataset)
      )
        open(menu);
      if (menu.matches?.("details.row-menu") && !menu.open)
        delete menu.dataset.placed;
    },
    true,
  );
  return { open, close, closeAll, place };
}
