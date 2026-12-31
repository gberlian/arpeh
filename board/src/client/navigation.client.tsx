import { mountTree, placeUrl } from "./board-tree";

// Board-wide tools have no selected workspace. Their first choice opens the
// workspace client, which then handles subsequent choices in place.
const tree = mountTree({
  host: document.getElementById("board-tree")!,
  shell: document.querySelector<HTMLElement>(".board-shell")!,
  toggle: document.getElementById("pick-btn")!,
  place: () => ({ ray: "", project: "", card: "" }),
  go: (place) => location.assign(placeUrl(place)),
  openDocument: (place, doc) =>
    location.assign(placeUrl(place, place.item ? {} : { doc })),
  near: () => {},
  reading: () => false,
  canCreate: () => false,
});
let tag = "";
async function refresh() {
  try {
    if (document.hidden) return;
    const response = await fetch("/api/board/tree", {
      cache: "no-store",
      headers: tag ? { "If-None-Match": tag } : {},
    });
    if (!response.ok) return;
    tree.data((await response.json()).workspaces);
    tag = response.headers.get("etag") || "";
  } catch {
    // Keep the current tree on screen through a board restart.
  } finally {
    setTimeout(refresh, 5000);
  }
}
void refresh();
