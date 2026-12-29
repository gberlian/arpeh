import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask, boardTasks } from "../board-tasks.ts";
import { createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import { findCards } from "./card-messages.ts";
import { getProjectChat } from "./project-chats.ts";
import { sendToWorkspace } from "./workspace-messages.ts";

// Invented projects. The connected board is a stand-in that answers like a real one.
test("an order starts in the chat of its requirement, and a new requirement is made only when none fits", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "arpeh-card-message-")),
  );
  const started: { ray: string; chat: string; input: any }[] = [],
    posted: { path: string; body: any }[] = [];
  const far = {
    id: randomUUID(),
    name: "Opening hours",
    text: "The page shows the opening hours.",
    at: "2026-12-01T00:00:00.000Z",
    failures: [],
  };
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/api/board/projects")
        return Response.json({ projects: [{ ray: "velenie" }] });
      if (pathname === "/board/p/velenie")
        return new Response(
          '<script id="board-page-data">{"token":"tok"}</script>',
        );
      if (pathname === "/api/rays/velenie/projects")
        return Response.json({
          projects: [{ id: "i1", title: "shop", tasks: [far] }],
        });
      if (req.method === "POST") {
        posted.push({ path: pathname, body: await req.json() });
        return Response.json({ id: "far-chat" }, { status: 201 });
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  const remotes = [{ name: "server", url: "http://127.0.0.1:" + server.port }],
    start = ((_root: string, ray: string, chat: string, input: any) => {
      started.push({ ray, chat, input });
      return { id: input.id };
    }) as any,
    // The real one also asks an AI to write the check.
    makeCard = (async (
      r: string,
      ray: string,
      project: string,
      text: string,
      _check: unknown,
      name: string,
    ) =>
      addBoardTask(r, ray, project, { id: randomUUID(), text, name })) as any,
    deps = { start, remotes, makeCard, from: { ownerAccess: true } };
  try {
    for (const name of ["arpeh", "velenia"])
      await createNewProject(
        root,
        { name, mission: "Voice agents", provider: "codex" },
        {
          testConnection: async () => ({ ok: true, model: "test", detail: "" }),
        },
      );
    const shop = createDeliveryProject(root, "velenia", {
        id: randomUUID(),
        title: "bakery",
      }),
      bread = addBoardTask(root, "velenia", shop.id, {
        id: randomUUID(),
        name: "Order bread",
        text: "A person can order bread for tomorrow morning.",
      });
    const send = (args: object) =>
      sendToWorkspace(
        root,
        "the owner's",
        { workspace: "velenia", project: "bakery", text: "Do it", ...args },
        "personal agent",
        deps,
      );
    const found = await findCards(
      root,
      ["arpeh", "velenia"],
      { pattern: "bread|hours" },
      remotes,
    );
    expect(found).toContain(bread.id + " | velenia / bakery | ");
    expect(found).toContain(far.id + " | velenie / shop | ");
    expect(
      await findCards(root, ["arpeh", "velenia"], { pattern: "hours" }),
    ).not.toContain(far.id);

    const said = await send({ card: bread.id });
    expect(said).toContain("Sent to velenia · bakery · Order bread (turn ");
    expect(said).toContain("&card=" + bread.id + "#turn-");
    const chat = getProjectChat(root, "velenia", started[0]!.chat);
    expect(chat.topic?.card).toBe(bread.id);
    expect(chat.id).not.toBe(shop.id);
    expect(started[0]!.input).toMatchObject({
      text: "[from the owner's personal agent] Do it",
      ownerAccess: true,
    });
    // The same card keeps its one chat.
    await send({ card: "order bread" });
    expect(started[1]!.chat).toBe(started[0]!.chat);

    // Nearly the same words, an unknown card and a card without its project send nothing and make nothing.
    await expect(
      send({ new_card: "A person can order bread for the morning." }),
    ).rejects.toThrow(bread.id);
    await expect(send({ card: "Order cake" })).rejects.toThrow(
      "Nothing was sent",
    );
    await expect(send({ card: bread.id, project: "" })).rejects.toThrow(
      "Name the project",
    );
    expect(started).toHaveLength(2);
    expect(boardTasks(root, "velenia", shop.id)).toHaveLength(1);

    const made = await send({
      new_card: "Visitors see photographs of every cake.",
      card_name: "Cake photographs",
    });
    expect(made).toContain('Made the new requirement "Cake photographs"');
    const cake = boardTasks(root, "velenia", shop.id).find(
      (card) => card.name === "Cake photographs",
    )!;
    expect(getProjectChat(root, "velenia", started[2]!.chat).topic?.card).toBe(
      cake.id,
    );
    expect(started[2]!.chat).not.toBe(started[0]!.chat);

    const away = await send({
      workspace: "velenie",
      project: "shop",
      card: far.id,
    });
    expect(away).toContain("Sent to velenie · shop · Opening hours (turn ");
    expect(posted.map((p) => p.path)).toEqual([
      "/api/rays/velenie/projects/i1/topics",
      "/api/rays/velenie/chats/far-chat",
    ]);
    expect(posted[0]!.body).toEqual({ card: far.id });
    console.log(
      "orders in card chats: 3 here, 1 on the connected board; refused: 3",
    );
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
});
