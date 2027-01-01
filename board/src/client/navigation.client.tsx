import { mountTree, placeUrl } from "./board-tree";

// Board-wide tools have no selected workspace. Their first choice opens the
// workspace client, which then handles subsequent choices in place.
let some = false;
const tree = mountTree({
  host: document.getElementById("board-tree")!,
  shell: document.querySelector<HTMLElement>(".board-shell")!,
  toggle: document.getElementById("pick-btn")!,
  place: () => ({ ray: "", project: "", card: "" }),
  go: (place) => location.assign(placeUrl(place)),
  near: () => {},
  reading: () => false,
  canCreate: () => false,
  // The same people have it as on a workspace page; it opens beside a workspace, so there has to be one.
  personal: () =>
    !some ||
    (window as Window & { __arpehMe?: { projectId?: string } }).__arpehMe
      ?.projectId
      ? null
      : false,
  openPersonal: () => location.assign("/board/personal"),
});
let tag = "";
async function refresh() {
  try {
    // A page opened in a background tab has its list ready when the person turns to it.
    if (document.hidden && tag) return;
    const response = await fetch("/api/board/tree", {
      cache: "no-store",
      headers: tag ? { "If-None-Match": tag } : {},
    });
    if (!response.ok) return;
    const { workspaces } = await response.json();
    some = workspaces.length > 0;
    tree.data(workspaces);
    tag = response.headers.get("etag") || "";
  } catch {
    // Keep the current tree on screen through a board restart.
  } finally {
    setTimeout(refresh, 5000);
  }
}
void refresh();
