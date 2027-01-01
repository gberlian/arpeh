import { projectAccess } from "./project-access";
import type { ProjectAccess } from "./project-access";
import { pageData, pageString } from "./page-data";
import { mountWorkspaceLegacy } from "./workspace-legacy";

export default function mount() {
  const data = pageData(),
    framed =
      !!data &&
      typeof data === "object" &&
      "framed" in data &&
      data.framed === true;
  // Opened by itself, the address of the pane is the ordinary page.
  if (framed && window.parent === window) {
    const url = new URL(location.href);
    url.searchParams.delete("beside");
    return location.replace(url);
  }
  return mountWorkspaceLegacy({
    access:
      data && typeof data === "object" && "access" in data && data.access
        ? projectAccess(data.access as ProjectAccess)
        : undefined,
    ray: pageString(data, "ray"),
    token: pageString(data, "token"),
    view: pageString(data, "view"),
    taskBoard:
      !!data &&
      typeof data === "object" &&
      "taskBoard" in data &&
      data.taskBoard === true,
    branchChats: !(
      data &&
      typeof data === "object" &&
      "branchChats" in data &&
      data.branchChats === false
    ),
    framed,
  });
}

await mount();
