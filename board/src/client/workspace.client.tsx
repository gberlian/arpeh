import { projectAccess } from "./project-access";
import type { ProjectAccess } from "./project-access";
import { pageData, pageString } from "./page-data";
import { mountWorkspaceLegacy } from "./workspace-legacy";

export default function mount() {
  const data = pageData();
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
  });
}

await mount();
