import { mountTree, placeUrl } from "./board-tree";
import { mountDirectory } from "./workspace-directory";

const host = document.getElementById("workspace-directory");
const directory = host && mountDirectory(host);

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
    if (response.status === 304) return;
    if (!response.ok) {
      tag = "";
      directory?.failed();
      return;
    }
    const { workspaces } = await response.json();
    some = workspaces.length > 0;
    tree.data(workspaces);
    directory?.data(workspaces);
    tag = response.headers.get("etag") || "";
  } catch {
    // Keep the current tree on screen through a board restart.
    tag = "";
    directory?.failed();
  } finally {
    setTimeout(refresh, 5000);
  }
}
void refresh();
