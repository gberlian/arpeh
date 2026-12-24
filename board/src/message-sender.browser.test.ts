// Owner 25 Dec: the chat showed teammates' names on messages they had not written.
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { showMessages, withTeam } from "./shared-chat-fixture.ts";

test("every message shows its real sender to the owner and to a teammate", () => withTeam(async ({ ann, browser, origin, owner, board, project, claude, post, loginAs }) => {
  expect((await post("/chats/" + project + "/model", { model: claude, effort: "high" })).status).toBe(200);
  const pending = path.join(board, "..", "decisions", "pending"); mkdirSync(pending, { recursive: true });
  for (const id of ["for-ann", "for-owner"]) writeFileSync(path.join(pending, id + ".json"), JSON.stringify({ id, title: "Plan " + id, createdAt: "2026-12-01T10:00:00Z",
    question: "Pick one", options: [{ key: "a", label: "Option A" }, { key: "b", label: "Option B" }], allowNote: true, project, chat: project }));
  let count = 0;
  const settled = async () => {
    count++;
    for (let i = 0; i < 240; i++) { const d = await ann.ask("/chats/" + project).then(r => r.json()) as any; if (!d.busy && !d.waiting?.length && d.turns.length === count) return d; await Bun.sleep(75); }
    throw Error("message " + count + " was not answered");
  };
  const answer = (page: Page, id: string) => page.evaluate(async (id: string) => {
    const token = JSON.parse(document.getElementById("board-page-data")!.textContent!).token;
    const r = await fetch("/api/decisions/answer", { method: "POST", headers: { "content-type": "application/json", "x-decision-token": token }, body: JSON.stringify({ ray: "team", id, key: "a", note: "" }) });
    return r.status + " " + (await r.text()).slice(0, 200);
  }, id);
  const say = async (text: string) => { const r = await post("/chats/" + project, { id: randomUUID(), text }); expect(r.status).toBe(202); };
  await say("Owner question"); await settled();
  expect((await ann.ask("/chats/" + project, { id: randomUUID(), text: "Ann question" })).status).toBe(202); await settled();
  loginAs(ann);
  const hers = await browser.newPage(); hers.setDefaultTimeout(8000); await hers.setViewport({ width: 1320, height: 900 });
  await hers.goto(origin + "/board/p/team?project=" + project, { waitUntil: "domcontentloaded" });
  expect(await answer(hers, "for-ann")).toStartWith("200"); await settled();
  const his = await browser.newPage(); his.setDefaultTimeout(8000); await his.setViewport({ width: 1320, height: 900 });
  await his.goto(owner + "/board/p/team?project=" + project, { waitUntil: "domcontentloaded" });
  expect(await answer(his, "for-owner")).toStartWith("200"); await settled();
  await say("[from arpeh workspace agent] Forwarded request"); await settled();
  for (const [name, page] of [["teammate", hers], ["owner", his]] as const) {
    await page.bringToFront(); // a tab behind another one draws nothing
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#parallel-log .ex");
    await showMessages(page, "all");
    await page.waitForFunction(() => document.querySelectorAll("#parallel-log .ex").length === 5);
    expect(await page.$$eval("#parallel-log .turn-by", els => els.map(e => e.textContent))).toEqual(["Owner", "Ann", "Ann", "Owner", "arpeh · workspace agent"]);
    if (process.env.SENDER_SHOTS) await page.screenshot({ path: (process.env.SENDER_SHOTS + "/" + name + ".png") as `${string}.png` });
    await page.close();
  }
}), 90_000);
