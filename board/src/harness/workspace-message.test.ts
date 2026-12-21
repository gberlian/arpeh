import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import { turnProduced } from "./turn-produced.ts";
import { readWorkspace, sendToWorkspace } from "./workspace-messages.ts";

test("a message from one workspace starts a labelled turn in another workspace's agent and in a named project, on this Mac and on the server board", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-ws-message-")));
  const started: { ray: string; text: string }[] = [], posted: { path: string; text: string; token: string | null }[] = [];
  let remoteTurn = "";
  // The server board, as reached through the SSH bridge: its page token, projects, chat route and chat view.
  const server = Bun.serve({ port: 0, fetch: async req => {
    const u = new URL(req.url);
    if (u.pathname === "/api/board/projects") return Response.json({ projects: [{ ray: "velenie" }] });
    if (u.pathname === "/board/p/velenie") return new Response('<script id="board-page-data">{"token":"tok"}</script>');
    if (u.pathname === "/api/rays/velenie/projects") return Response.json({ projects: [{ id: "i1", title: "infra" }] });
    if (u.pathname === "/api/rays/velenie/projects/i1/chat" && req.method === "POST") {
      const b = await req.json() as { id: string; text: string };
      remoteTurn = b.id; posted.push({ path: u.pathname, text: b.text, token: req.headers.get("x-decision-token") });
      return Response.json({ id: "i1" }, { status: 202 });
    }
    if (u.pathname === "/api/rays/velenie/chats") return Response.json({ chats: [{ id: "i1", title: "infra" }] });
    if (u.pathname === "/api/rays/velenie/chats/i1") return Response.json({ title: "infra", turns: [{ id: remoteTurn, text: posted[0]?.text, endedAt: "2026-12-21T14:00:00Z", answer: "received" }] });
    return Response.json({ error: "Not found" }, { status: 404 });
  } });
  const start = ((_root: string, ray: string, _id: string, input: { text: string; id: string }) => { started.push({ ray, text: input.text }); return { id: input.id }; }) as any;
  const remotes = [{ name: "server", url: "http://127.0.0.1:" + server.port }];
  try {
    for (const name of ["arpeh", "velenia"]) await createNewProject(root, { name, mission: "Voice agents", provider: "codex" }, { testConnection: async () => ({ ok: true, model: "test", detail: "" }) });
    const aga = createDeliveryProject(root, "velenia", { id: randomUUID(), title: "aga" });
    const toAgent = await sendToWorkspace(root, "arpeh", { workspace: "velenia", text: "Answers for you" }, "workspace agent", { start, remotes });
    const toProject = await sendToWorkspace(root, "arpeh", { workspace: "velenia", project: "aga", text: "Check the APK" }, "workspace agent", { start, remotes });
    expect(started).toEqual([{ ray: "velenia", text: "[from arpeh workspace agent] Answers for you" }, { ray: "velenia", text: "[from arpeh workspace agent] Check the APK" }]);
    expect(toAgent).toContain("Sent to velenia · workspace agent");
    expect(toProject).toContain("/board/p/velenia?project=" + aga.id + "#turn-");
    const remote = await sendToWorkspace(root, "arpeh", { workspace: "velenie", project: "infra", text: "Hello server" }, "workspace agent", { start, remotes });
    expect(posted).toEqual([{ path: "/api/rays/velenie/projects/i1/chat", text: "[from arpeh workspace agent] Hello server", token: "tok" }]);
    // Under the sender's reply the request is a link to the turn it started there.
    const produced = turnProduced([{ kind: "start", id: "w", name: "workspace_message", input: { text: "Hello server" } }, { kind: "end", id: "w", output: remote, failed: false }] as any, [], "arpeh", undefined, () => []);
    expect(produced[0]).toMatchObject({ kind: "message", project: "velenie · infra", turn: remoteTurn, text: "Hello server" });
    expect(String((produced[0] as { href?: string }).href)).toContain("/board/p/velenie?project=i1#turn-" + remoteTurn);
    expect(await readWorkspace(root, "arpeh", { workspace: "velenie", turn: remoteTurn }, { remotes })).toContain("received");
    expect(await readWorkspace(root, "arpeh", { workspace: "velenia" }, { remotes })).toContain("- aga");
    await expect(sendToWorkspace(root, "arpeh", { workspace: "nowhere", text: "x" }, "workspace agent", { start, remotes })).rejects.toThrow("On the server board: velenie");
    await expect(sendToWorkspace(root, "arpeh", { workspace: "velenia", project: "nope", text: "x" }, "workspace agent", { start, remotes })).rejects.toThrow("Projects: aga");
    console.log("labelled turns: 2 on this Mac, 1 on the server board; reply read back:", "received");
  } finally { server.stop(true); rmSync(root, { recursive: true, force: true }); }
});
