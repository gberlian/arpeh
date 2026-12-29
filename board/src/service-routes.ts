/** The operator's deployment inventory is separate from running board data and project repositories.
 * It can move an existing SDK link, never create one, change its account or grant access to another service. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { home } from "./config";
import { validServiceHost } from "./remote-bgrun";
import type { ServiceBinding } from "./remote-services";

export function serviceRoutes(dir: string) {
  let routes: unknown;
  try {
    routes = JSON.parse(
      readFileSync(
        path.join(home(), ".config", "arpeh", "service-routes.json"),
        "utf8",
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return () => undefined;
    throw Error("Unreadable service routes.");
  }
  if (!Array.isArray(routes)) throw Error("Invalid service routes.");
  const local = routes.filter((r) => r?.installation === path.resolve(dir));
  return (b: ServiceBinding): string | undefined => {
    const rows = local.filter(
      (r) => r.workspace === b.workspace && r.binding === b.id,
    );
    if (!rows.length) return;
    const [route] = rows;
    if (
      rows.length !== 1 ||
      route.project !== b.project ||
      route.user !== b.user ||
      route.group !== b.scope ||
      route.name !== b.name ||
      !validServiceHost(route.ssh)
    )
      throw Error("Invalid service route.");
    return route.ssh;
  };
}
