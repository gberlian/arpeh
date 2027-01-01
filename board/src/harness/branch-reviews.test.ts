import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask } from "../board-tasks.ts";
import { createDeliveryProject } from "../delivery-projects.ts";
import { handleDeliveryProjects } from "../delivery-project-routes.ts";
import { createNewProject } from "../new-project.ts";
import {
  branchReviews,
  branchReviewView,
  followBranchReviews,
  saveBranchReview,
  withoutSecrets,
} from "./branch-reviews.ts";
import {
  openCardTopic,
  projectChatFolder,
  projectChatTurnDetails,
  projectChatTool,
} from "./project-chats.ts";

test("a periodic review reads every branch once, then only what was added, and costs nothing when nothing is new", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-reviews-")));
  try {
    for (const name of ["home", "tools"])
      await createNewProject(
        root,
        { name, mission: "Test", provider: "codex" },
        {
          testConnection: async () => ({ ok: true, model: "test", detail: "" }),
        },
      );
    const project = (ray: string, title: string) =>
        createDeliveryProject(root, ray, { id: randomUUID(), title }),
      branch = async (ray: string, of: any, name: string) => {
        const card = addBoardTask(root, ray, of.id, {
          id: randomUUID(),
          name,
          text: name + " works for the person.",
        });
        return { card, chat: await openCardTopic(root, ray, of, card.id) };
      },
      write = (ray: string, chat: string, turn: Record<string, unknown>) => {
        const dir = path.join(projectChatFolder(root, ray, chat), "turns");
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, turn.id + ".json"), JSON.stringify(turn));
      };
    const fix = project("home", "fix my pc"),
      app = project("tools", "app"),
      power = await branch("home", fix, "Power supply"),
      bios = await branch("home", fix, "BIOS drive"),
      keeper = await branch("tools", app, "Harness review");
    const day = 86_400_000,
      begin = Date.parse("2027-01-01T10:00:00.000Z"),
      say = (chat: string, text: string, answer: string, at: number) => {
        const id = randomUUID();
        write("home", chat, {
          id,
          text,
          answer,
          at: new Date(at).toISOString(),
        });
        return id;
      };
    const one = say(
        power.chat.id,
        "diagnose power supply",
        "Goal saved.",
        begin - 3000,
      ),
      two = say(
        bios.chat.id,
        "try password madeup-word-42",
        "madeup-word-42 was not tried.",
        begin - 2000,
      );

    const trace = (chat: string, id: string, content: string) =>
      writeFileSync(
        path.join(
          projectChatFolder(root, "home", chat),
          "turns",
          id + ".trace.json",
        ),
        JSON.stringify({
          steps: [
            {
              capture: {
                request: JSON.stringify({
                  system: "Explain the goal",
                  messages: [{ role: "user", content }],
                }),
              },
            },
          ],
        }),
      );
    trace(power.chat.id, one, "x".repeat(6500) + "end of the opening prompt");
    saveBranchReview(root, "tools", {
      id: randomUUID(),
      from: { ray: "home", project: fix.id },
      to: { project: app.id, card: keeper.card.id },
      everyHours: 24,
      runs: [],
    });
    const sent: any[] = [];
    let breaks = false;
    const look = (now: number) =>
        followBranchReviews(root, ["home", "tools"], {
          clock: () => now,
          start: ((_root: string, ray: string, chat: string, input: any) => {
            sent.push({ ray, chat, ...input });
            const packet = input.text.match(/Read all of (.*?\.md)\./)[1];
            const report = input.text.match(
              /workspace document at (.*?\.md)\./,
            )[1];
            mkdirSync(path.dirname(report), { recursive: true });
            if (!breaks)
              writeFileSync(
                report,
                readFileSync(packet, "utf8")
                  .split("\n")
                  .filter((l) => l.startsWith("Link: "))
                  .join("\n"),
              );
            write(ray, chat, {
              id: input.id,
              text: input.text,
              at: new Date(now).toISOString(),
              endedAt: new Date(now).toISOString(),
              ...(breaks
                ? { error: "It broke off." }
                : { answer: "Reviewed." }),
            });
            return { id: input.id };
          }) as any,
        }),
      runs = () => branchReviews(root, "tools")[0]!.runs,
      ids = (n: number) =>
        runs()
          .at(n)!
          .turns.map((turn) => turn.id);

    expect(await look(begin)).toBe(1);
    expect(sent[0]).toMatchObject({
      ray: "tools",
      chat: keeper.chat.id,
      source: "event",
    });
    expect(sent[0].ownerAccess).toBeUndefined();
    expect(ids(0)).toEqual([one, two]);
    const folder = path.join(
        root,
        "tools",
        ".board",
        "harness",
        "branch-reviews",
        branchReviews(root, "tools")[0]!.id,
      ),
      evidence = readFileSync(
        path.join(folder, readdirSync(folder)[0]!),
        "utf8",
      );
    for (const words of [
      "end of the opening prompt",
      "Explain the goal",
      "diagnose power supply",
      "Power supply works for the person.",
      "BIOS drive",
      "[hidden] was not tried.",
      "#turn-" + two,
    ])
      expect(evidence).toContain(words);
    expect(evidence).not.toContain("madeup-word-42");

    // Before its time, and when its time comes without anything new, no model is called.
    const three = say(bios.chat.id, "yeah its wifi", "Noted.", begin + 1000);
    trace(bios.chat.id, three, "follow up prompt with earlier madeup-word-42");
    expect(
      branchReviewView(root, "tools", keeper.card.id)!.waiting.map((t) => t.id),
    ).toEqual([three]);
    expect(await look(begin + day - 1)).toBe(0);
    expect(await look(begin + day)).toBe(1);
    expect(ids(1)).toEqual([three]);
    const later = readFileSync(path.join(folder, sent[1].id + ".md"), "utf8");
    expect(later).toContain("follow up prompt with earlier [hidden]");
    expect(later).toContain("yeah its wifi");
    expect(later).not.toContain("madeup-word-42");
    expect(later).not.toContain("#turn-" + one);
    expect(readdirSync(folder)).toHaveLength(1);
    expect(await look(begin + 2 * day)).toBe(0);
    expect(sent).toHaveLength(2);
    expect(readdirSync(folder)).toHaveLength(0);

    // A review that broke off is made again an hour later, with the same replies.
    const four = say(
      power.chat.id,
      "yes build it",
      "Built.",
      begin + 2 * day + 1000,
    );
    breaks = true;
    expect(await look(begin + 3 * day)).toBe(1);
    breaks = false;
    expect(await look(begin + 3 * day + 60_000)).toBe(0);
    expect(await look(begin + 3 * day + 3_600_000)).toBe(1);
    expect(ids(3)).toEqual([four]);
    expect(
      branchReviewView(root, "tools", keeper.card.id)!.runs.map(
        (run) => run.state,
      ),
    ).toEqual(["done", "done", "failed", "done"]);

    // What a timed review read stays closed to a teammate of the workspace that keeps it.
    write("tools", keeper.chat.id, {
      id: sent[0].id,
      text: sent[0].text,
      source: "event",
      at: new Date(begin).toISOString(),
      endedAt: new Date(begin).toISOString(),
      answer: "Reviewed.",
    });
    writeFileSync(
      path.join(
        projectChatFolder(root, "tools", keeper.chat.id),
        "turns",
        sent[0].id + ".jsonl",
      ),
      [
        {
          kind: "start",
          id: "c1",
          name: "run",
          step: 0,
          at: new Date(begin).toISOString(),
          input: { command: "cat evidence" },
        },
        {
          kind: "end",
          id: "c1",
          at: new Date(begin).toISOString(),
          output: "diagnose power supply",
          durationMs: 1,
        },
      ]
        .map((e) => JSON.stringify(e))
        .join(String.fromCharCode(10)),
    );
    const tools = (member: boolean) =>
      JSON.stringify(
        projectChatTurnDetails(root, "tools", keeper.chat.id, sent[0].id, {
          from: 0,
          member,
        }),
      );
    expect(() =>
      projectChatTool(root, "tools", keeper.chat.id, sent[0].id, "c1", true),
    ).toThrow("Only the owner");
    expect(tools(false)).toContain("diagnose power supply");
    expect(tools(true)).not.toContain("diagnose");
    expect(tools(true)).toContain("Only the owner can open this.");

    // The page reads it as the owner; a teammate of the workspace is refused.
    const ask = (owner: boolean) =>
      handleDeliveryProjects(
        new Request(
          "http://localhost/api/rays/tools/projects/" +
            app.id +
            "/reviews?card=" +
            keeper.card.id,
        ),
        root,
        ["tools"],
        false,
        owner,
      );
    expect((await ask(false))!.status).toBe(403);
    const shown = await (await ask(true))!.json();
    expect(shown.review.runs).toHaveLength(4);
    writeFileSync(
      path.join(root, "tools", "docs", "reports", runs().at(-1)!.report!),
      "No references",
    );
    expect(
      branchReviewView(root, "tools", keeper.card.id)!.waiting.map((t) => t.id),
    ).toEqual([four]);
    expect(JSON.stringify(shown)).not.toContain("diagnose");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

test("only a password is hidden, not the words around it", () => {
  expect(
    withoutSecrets("The password field works, abc12345 too", [
      "the password field works",
      "password: abc12345",
    ]),
  ).toBe("The password field works, [hidden] too");
});
