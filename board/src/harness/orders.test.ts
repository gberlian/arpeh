import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask, boardTasks } from "../board-tasks.ts";
import { createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import {
  followOrders,
  moveOrder,
  orders,
  ordersText,
  rememberOrder,
} from "./orders.ts";
import { requestState, withdrawRequest } from "./project-chats.ts";
import { endHold, holdTurns } from "./restart-hold.ts";
import { sendToWorkspace } from "./workspace-messages.ts";

test("an order is followed to its end, reported once, and moved when it landed in the wrong place", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-orders-"))),
    home = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-orders-home-"))),
    before = process.env.APETOWN_PERSONAL_ROOT;
  process.env.APETOWN_PERSONAL_ROOT = home;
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
      add = (name: string, text: string) =>
        addBoardTask(root, "velenia", shop.id, {
          id: randomUUID(),
          name,
          text,
        }),
      bread = add(
        "Order bread",
        "A person can order bread for tomorrow morning.",
      ),
      hours = add("Opening hours", "The page shows the opening hours.");
    const send = (args: object, words: string) =>
      sendToWorkspace(
        root,
        "the owner's",
        { workspace: "velenia", project: "bakery", text: words, ...args },
        "personal agent",
        {
          remotes: [],
          from: { ownerAccess: true },
          makeCard: (async (
            r: string,
            ray: string,
            project: string,
            text: string,
            _check: unknown,
            name: string,
          ) =>
            addBoardTask(r, ray, project, {
              id: randomUUID(),
              text,
              name,
            })) as any,
          sent: (placed) =>
            rememberOrder("owner", { ...placed, words: [words], text: words }),
        },
      );
    const told: string[] = [],
      look = () =>
        followOrders("owner", {
          root,
          may: ["velenia"],
          tell: ({ id, text }) => {
            // The chat refuses a message without a valid ID.
            expect(id).toMatch(/^[a-f0-9-]{36}$/);
            told.push(text);
          },
        }),
      only = (words: string) =>
        orders("owner").find(
          (order) => order.words[0] === words && !order.moved,
        )!,
      write = (
        order: { chat: string },
        turn: { id: string; [field: string]: unknown },
      ) => {
        const dir = path.join(
          root,
          "velenia",
          ".board",
          "harness",
          "chats",
          order.chat,
          "turns",
        );
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          path.join(dir, turn.id + ".json"),
          JSON.stringify({ text: "x", at: new Date().toISOString(), ...turn }),
        );
      },
      state = (order: { chat: string; turn: string }) =>
        requestState(root, "velenia", order.chat, order.turn);
    // Nothing starts while the hold is on, so the orders wait in their chats.
    holdTurns(root, 600_000);
    await send({ card: bread.id }, "Sell rolls too");
    await send(
      {
        new_card: "Visitors see photographs of every cake.",
        card_name: "Cake photographs",
      },
      "The hours are wrong on Sunday",
    );
    const rolls = only("Sell rolls too"),
      wrong = only("The hours are wrong on Sunday");
    expect(state(rolls).state).toBe("waiting");

    // Moved: it waits at the right card, is gone from the wrong one, and the card made for it is put away.
    expect(boardTasks(root, "velenia", shop.id)).toHaveLength(3);
    await expect(
      moveOrder(
        "owner",
        wrong,
        "nowhere",
        () => send({ card: "nowhere" }, wrong.words[0]!),
        root,
      ),
    ).rejects.toThrow("Nothing was sent");
    expect(state(wrong).state).toBe("waiting");
    const said = await moveOrder(
      "owner",
      wrong,
      hours.id,
      () => send({ card: hours.id }, wrong.words[0]!),
      root,
    );
    expect(said).toContain("before it started");
    expect(said).toContain("was archived");
    expect(state(wrong).state).toBe("gone");
    expect(boardTasks(root, "velenia", shop.id)).toHaveLength(2);
    const right = only("The hours are wrong on Sunday");
    expect(right.target).toBe("bakery · Opening hours");
    expect(state(right).state).toBe("waiting");
    await expect(
      moveOrder("owner", right, hours.id, async () => "", root),
    ).rejects.toThrow("already there");
    endHold(root);
    expect(await look()).toBe(0);

    // One is answered. The other breaks off and goes on in a second reply; only that one's answer is reported.
    for (const order of [rolls, right])
      expect(
        (await withdrawRequest(root, "velenia", order.chat, order.turn))
          .withdrawn,
      ).toBe("unstarted");
    write(rolls, { id: rolls.turn, answer: "Rolls are in the shop now." });
    write(right, {
      id: right.turn,
      error: "The board restarted.",
      endedAt: new Date().toISOString(),
    });
    expect(state(right).state).toBe("working");
    expect(await look()).toBe(1);
    expect(told[0]!.split(String.fromCharCode(10))[0]).toBe(
      "Ended: bakery · Order bread",
    );
    expect(told[0]).toContain("Rolls are in the shop now.");
    expect(told[0]).toContain("![[/board/p/velenia#turn-" + rolls.turn);
    const next = randomUUID();
    write(right, {
      id: next,
      originTurn: right.turn,
      continuedFrom: right.turn,
      at: new Date(Date.now() + 1000).toISOString(),
      answer: "Sunday is right.",
    });
    expect(await look()).toBe(1);
    expect(told[1]).toContain("#turn-" + next);
    expect(await look()).toBe(0);
    const report = await ordersText("owner", root);
    expect(report).toContain("moved elsewhere");
    expect(report).not.toContain(wrong.target);
    expect(report).not.toContain(wrong.turn);
    expect(
      (await withdrawRequest(root, "velenia", rolls.chat, rolls.turn))
        .withdrawn,
    ).toBe("ended");

    // A workspace closed to the person is not reported from any more.
    rememberOrder("owner", { ...rolls, words: ["again"], text: "again" });
    expect(
      await followOrders("owner", {
        root,
        may: [],
        tell: () => void told.push("leak"),
      }),
    ).toBe(0);
    expect(told).toHaveLength(2);
    console.log("orders reported: 2, moved: 1");
  } finally {
    if (before === undefined) delete process.env.APETOWN_PERSONAL_ROOT;
    else process.env.APETOWN_PERSONAL_ROOT = before;
    for (const dir of [root, home])
      rmSync(dir, { recursive: true, force: true });
  }
});
