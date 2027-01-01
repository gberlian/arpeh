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
  changeOrder,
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

test("every delegated request is checked for delays, even when reports fill the batch; a queued one never warns, and only the sender of a quiet one sees one warning until progress", async () => {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "watch-orders-"))),
    root = path.join(home, "workspaces"),
    before = process.env.APETOWN_PERSONAL_ROOT;
  process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
  try {
    const { watchView, delayMinutes } = await import("./order-watch.ts");
    const { noticesFor, changeNotices } = await import("../notices.ts");
    const { TeamAccounts } = await import("../team-accounts.ts");
    mkdirSync(root);
    await createNewProject(
      root,
      { name: "garden", mission: "Seeds", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const project = createDeliveryProject(root, "garden", {
      id: randomUUID(),
      title: "Shop",
    });
    const card = addBoardTask(root, "garden", project.id, {
      id: randomUUID(),
      name: "Pickup",
      text: "Show the pickup date.",
    });
    const place = {
      dir: home,
      root,
      accounts: new TeamAccounts(home),
      decisions: { list: () => [] },
    };
    const notices = () => noticesFor(place, "owner");
    const dir = path.join(home, "personal", "owner");
    holdTurns(root, 600_000);
    const send = async (words: string) => {
      await sendToWorkspace(
        root,
        "the owner's",
        {
          workspace: "garden",
          project: project.id,
          card: card.id,
          text: words,
        },
        "personal agent",
        {
          remotes: [],
          from: { ownerAccess: true },
          sent: (placed) =>
            rememberOrder("owner", { ...placed, words: [words], text: words }),
        },
      );
      return orders("owner").find((o) => o.text === words)!;
    };
    const done = [];
    for (let i = 0; i < 5; i++) done.push(await send(`Completed ${i}`));
    const quiet = await send("Quiet"),
      queued = await send("Queued");
    const files = path.join(
      root,
      "garden",
      ".board",
      "harness",
      "chats",
      quiet.chat,
      "turns",
    );
    mkdirSync(files, { recursive: true });
    const write = (id: string, answer?: string) =>
      writeFileSync(
        path.join(files, id + ".json"),
        JSON.stringify({
          id,
          text: "processing",
          at: new Date().toISOString(),
          pid: process.pid,
          answer,
        }),
      );
    for (const order of [...done, quiet]) {
      await withdrawRequest(root, "garden", order.chat, order.turn);
      write(order.turn, order === quiet ? undefined : "Done");
    }
    endHold(root);
    const base = Date.now(),
      limit = delayMinutes * 60_000;
    let now = base + limit + 1000;
    const look = () =>
      followOrders("owner", {
        root,
        may: ["garden"],
        clock: () => now,
        tell: () => {},
      });
    expect(await look()).toBe(4);
    const first = notices();
    expect(first.watch).toMatchObject({
      pending: 2,
      delayed: 1,
      waiting: 1,
    });
    expect(first.items.map((x) => x.text).sort()).toEqual([
      "No visible progress for 5 min.",
    ]);
    expect(watchView(dir, root, false, []).alerts).toHaveLength(0);
    expect(noticesFor(place, "someone-else").items).toHaveLength(0);
    changeNotices(place, "owner", { seen: first.items.flatMap((n) => n.ids) });
    expect(await look()).toBe(1);
    expect(notices().unseen).toBe(0);
    const live = path.join(files, quiet.turn + ".live.json");
    writeFileSync(live, "{}");
    const { utimesSync } = await import("node:fs");
    utimesSync(live, new Date(now), new Date(now));
    await look();
    expect(notices().items.map((n) => n.note)).toEqual([]);
    now += limit + 1000;
    await look();
    expect(notices().unseen).toBe(1);
    write(quiet.turn, "Finished");
    await changeOrder("owner", queued, {}, root);
    expect(notices().items.map((n) => n.note)).toEqual(["Quiet"]);
    expect(await look()).toBe(1);
    expect(notices().items).toHaveLength(0);
    expect(await look()).toBe(0);
    console.log(
      "5 completed, 1 warning for the quiet one, 0 for the queued one, duplicate warnings 0, progress clears warning, quiet again warns once, 0 left after answer and withdrawal",
    );
  } finally {
    if (before === undefined) delete process.env.APETOWN_PERSONAL_ROOT;
    else process.env.APETOWN_PERSONAL_ROOT = before;
    rmSync(home, { recursive: true, force: true });
  }
});

test("a remote outage is not called stuck; a known provider or quota wait is named, and recovery still reports", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "remote-watch-")),
    before = process.env.APETOWN_PERSONAL_ROOT;
  process.env.APETOWN_PERSONAL_ROOT = home;
  try {
    const { watchView, delayMinutes } = await import("./order-watch.ts");
    const view = () => watchView(path.join(home, "owner"), home, true, []);
    const turn = randomUUID();
    rememberOrder("owner", {
      board: "there",
      ray: "shop",
      chat: randomUUID(),
      target: "Flowers",
      href: "https://example.org/board/p/shop#turn-" + turn,
      turn,
      text: "Tulips",
      words: ["Tulips"],
    });
    let at = Date.now(),
      probes = 0,
      reports = 0;
    let state: import("./project-chats.ts").RequestState = { state: "unknown" };
    const look = () =>
      followOrders("owner", {
        root: home,
        may: [],
        clock: () => at,
        readState: async () => {
          probes++;
          if (state.state === "unknown") throw Error("offline");
          return state;
        },
        tell: () => {
          reports++;
        },
      });
    for (const reason of ["unknown", "quota", "provider"] as const) {
      if (reason !== "unknown") state = { state: "waiting", hold: reason };
      at += 60_000;
      await look();
      await look();
      expect(view().held).toHaveLength(0);
      at += delayMinutes * 60_000;
      await look();
      expect(view().alerts).toHaveLength(0);
      expect(view().held[0]?.text).toContain(
        reason === "unknown" ? "Cannot verify" : reason,
      );
    }
    expect(probes).toBe(6);
    at += 60_000;
    state = { state: "replied", turn, text: "Done" };
    await look();
    await look();
    expect(reports).toBe(1);
    expect(view().alerts).toHaveLength(0);
  } finally {
    if (before === undefined) delete process.env.APETOWN_PERSONAL_ROOT;
    else process.env.APETOWN_PERSONAL_ROOT = before;
    rmSync(home, { recursive: true, force: true });
  }
});
