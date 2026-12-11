import { pageData, pageString } from "./page-data";
import { mountWorkspaceLegacy } from "./workspace-legacy.js";

export default function mount() {
  const data = pageData();
  return mountWorkspaceLegacy({
    ray: pageString(data, "ray"),
    token: pageString(data, "token"),
    view: pageString(data, "view"),
    taskBoard: !!data && typeof data === "object" && "taskBoard" in data && data.taskBoard === true,
  });
}

await mount();
