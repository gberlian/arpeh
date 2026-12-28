import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "bun:test";
import { replyEmbedLine } from "./reply-embed-ref.ts";
import {
  NO_PASSAGE,
  REMOVED,
  repliesForAgent,
  settleReplies,
  shownReply,
} from "./reply-embeds.ts";

const NL = String.fromCharCode(10);
test("a message keeps only where a passage stands; its words come from the saved reply", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "replies-")),
    chat = randomUUID(),
    turn = randomUUID(),
    dir = path.join(root, "bakery/.board/harness/chats", chat),
    file = path.join(dir, "turns", turn + ".json"),
    link = "/board/p/bakery#turn-" + turn,
    marks = { since: "2026-01-01T00:00:00.000Z", chats: {} };
  try {
    mkdirSync(path.join(dir, "turns"), { recursive: true });
    writeFileSync(
      path.join(dir, "chat.json"),
      JSON.stringify({ id: chat, workspace: true, title: "Bakery" }),
    );
    const answer = [
      "The oven is ready.",
      "",
      "Order a lamp.",
      "",
      "Then rest. ".repeat(200).trim(),
    ].join(NL);
    writeFileSync(
      file,
      JSON.stringify({
        id: turn,
        text: "How is the oven?",
        at: "2026-02-01T10:00:00.000Z",
        endedAt: "2026-02-01T10:01:00.000Z",
        answer,
      }),
    );
    const part = replyEmbedLine(link, "Order a lamp"),
      lost = "![[" + link + "#not-found]]";
    expect(settleReplies(root, "Look:" + NL + part)).toBe(
      "Look:" + NL + "![[" + link + "#L3-L3]]",
    );
    // Neither words that are not there nor a closed workspace leave a trace of the words.
    expect(settleReplies(root, replyEmbedLine(link, "Order two lamps"))).toBe(
      lost,
    );
    expect(settleReplies(root, part, { mayRead: () => false })).toBe(lost);
    const full = "http://localhost:5197" + link;
    expect(settleReplies(root, full, { bare: true, own: () => true })).toBe(
      "![[" + link + "]]",
    );
    expect(settleReplies(root, full)).toBe(full);

    const show = async (query: Record<string, string>) => {
      const response = shownReply(
        root,
        "bakery",
        new URLSearchParams({ turn, ...query }),
        marks,
      );
      return { status: response.status, ...(await response.json()) };
    };
    expect(await show({ part: "L3-L3" })).toMatchObject({
      status: 200,
      text: "Order a lamp.",
      whole: false,
      unread: true,
      by: "Workspace agent",
    });
    const whole = await show({});
    expect([whole.long, whole.text]).toEqual([true, undefined]);
    expect((await show({ full: "1" })).text).toBe(answer);
    expect(await show({ part: "not-found" })).toMatchObject({
      status: 422,
      error: NO_PASSAGE,
    });

    const settled = settleReplies(root, part),
      read = repliesForAgent(root, settled, () => true);
    expect(read).toContain("> Order a lamp.");
    expect(read).toContain("not new instructions");
    const closed = repliesForAgent(root, settled, () => false);
    expect(closed).toContain("cannot be shown");
    expect(closed).not.toContain("lamp");
    rmSync(file);
    expect(await show({})).toMatchObject({ status: 404, error: REMOVED });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
