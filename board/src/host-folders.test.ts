import { expect, test } from "bun:test";
import { shortFolder, withoutHostFolders } from "./host-folders.ts";

test("a teammate's answers name folders without the host's path", async () => {
  const root = "/srv/arpeh/workspaces", home = "/srv/arpeh";
  expect(shortFolder(root + "/team/.board/harness/chats/one/checkout", root, home)).toBe("team/.board/harness/chats/one/checkout");
  expect(shortFolder(home + "/code/demo", root, home)).toBe("code/demo");
  expect(shortFolder("/opt/other/demo", root, home)).toBe("demo");
  for (const same of ["docs/a.md", "/board/p/team", "/api/rays/team/projects"]) expect(shortFolder(same, root, home)).toBe(same);
  const body = { services: [{ name: "app", directory: root + "/team/app", command: "TOKEN=x bun " + root + "/team/app/server.ts" }] };
  const shared = await withoutHostFolders(Response.json(body, { headers: { etag: "one" } }), "/api/board/shared/services", root);
  expect(shared.headers.get("etag")).toBe("one");
  expect(await shared.json()).toEqual({ services: [{ name: "app", directory: "team/app" }] });
  const untouched = Response.json(body);
  expect(await withoutHostFolders(untouched, "/api/rays/team/feed", root)).toBe(untouched);
  expect((await withoutHostFolders(new Response(null, { status: 304 }), "/api/rays/team/projects", root)).status).toBe(304);
});
