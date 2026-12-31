// The owner asks their personal agent on one board; a teammate with a login on the connected board is told there and opens
// the document and the decision, also from another workspace and on a phone. Only the model is played.
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { ask, DecisionService } from "./decisions.ts";
import { projectCodeRepository } from "./delivery-projects.ts";
import { personalAgent } from "./personal-agent-fixture.ts";
import { TeamAccounts } from "./team-accounts.ts";
import { plansOf, withTwoBoards } from "./two-boards-fixture.ts";

test(
  "a document and a decision forwarded through the personal agent open for the teammate on the connected board",
  () =>
    withTwoBoards(async ({ near, far, infra }) => {
      const errors: string[] = [],
        root = path.join(far.dir, "workspaces"),
        repo = projectCodeRepository(root, "away", infra.project)!;
      mkdirSync(path.join(repo, "docs"), { recursive: true });
      writeFileSync(
        path.join(repo, "docs", "hull.md"),
        "# Hull repair plan\n\nSand it, then two coats of epoxy.\n",
      );
      const colour = ask(
        path.join(root, "away"),
        "Hull colour",
        "Which colour for the hull?",
        [
          { key: "blue", label: "Blue" },
          { key: "green", label: "Green" },
        ],
        true,
        undefined,
        undefined,
        undefined,
        undefined,
        infra.project,
      );
      // A login that opens two workspaces, as some made earlier do.
      new TeamAccounts(path.join(far.dir, "data")).share("away", "ann");
      const shot = async (page: Page, name: string) => {
        const to = process.env.FORWARD_SHOTS;
        if (!to) return;
        mkdirSync(to, { recursive: true });
        await page.screenshot({
          path: path.join(to, name + ".png") as `${string}.png`,
        });
      };
      const says = async (
        page: Page,
        shown: Page,
        at: string,
        text: string,
      ) => {
        try {
          await page.waitForFunction(
            (s, t) =>
              [...document.querySelectorAll<HTMLElement>(s)].some(
                (e) => e.getClientRects().length && e.innerText.includes(t),
              ),
            {},
            at,
            text,
          );
        } catch {
          await shot(shown, "stuck");
          const found = await page.$$eval(at, (all) =>
            all.map((e) => e.textContent!.slice(-700)).join(" | "),
          );
          throw Error("Never showed " + text + ". There: " + found);
        }
      };
      const open = async (team: typeof near, base: string, size: number[]) => {
        const page = await team.browser.newPage();
        page.setDefaultTimeout(20_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: size[0]!, height: size[1]! });
        await page.goto(base + "/board/p/team?project=" + team.project);
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        return page;
      };

      const page = await open(near, near.owner, [1440, 900]),
        agent = await personalAgent(page, "text");
      await agent.waitForSelector("#parallel-model:not(:disabled)");
      const says1 =
          "Forward the hull repair plan to Ann. The keel comes first.",
        says2 = "Send Ann the hull colour decision too.";
      const request = async (
        text: string,
        calls: [string, Record<string, string>][],
      ) => {
        const plan = "plan-" + randomUUID().slice(0, 8);
        writeFileSync(
          path.join(plansOf(near.dir), plan),
          JSON.stringify(
            calls.map(([name, args]) => ({ name, args: JSON.stringify(args) })),
          ),
        );
        await agent.type("#chat-text", text + " " + plan);
        await agent.click("#chat-send");
      };
      await request(says1, [
        ["forward_find", { words: "hull" }],
        [
          "forward",
          {
            to: "Ann",
            workspace: "away",
            reference: "repo:" + infra.project + "/docs/hull.md",
            words: "Forward the hull repair plan to Ann.",
            note: "The keel comes first.",
          },
        ],
      ]);
      await says(agent, page, "#parallel-log", "Done.");
      await shot(page, "sender-1440");

      far.loginAs(far.ann);
      const hers = await open(far, far.origin, [1440, 900]),
        pane = await personalAgent(hers, "text");
      await says(
        pane,
        hers,
        "#notice-strip .notice-row",
        "Owner forwarded you a document",
      );
      const row = await pane.$eval("#notice-strip .notice-row", (e) =>
        (e as HTMLElement).innerText.replace(/\s+/g, " "),
      );
      expect(row).toContain("away / infra");
      expect(row).toContain("Hull repair plan");
      expect(row).toContain("The keel comes first.");
      await shot(hers, "told-1440");
      // From the page of one workspace into the document of another.
      await pane.click("#notice-strip .notice-row");
      await says(hers, hers, "#panel", "two coats of epoxy");
      expect(new URL(hers.url()).pathname).toBe("/board/p/away");
      await shot(hers, "document-1440");
      const unseen = () =>
        hers.evaluate(
          async () =>
            (await (await fetch("/api/personal/notices")).json())
              .unseen as number,
        );
      expect(await unseen()).toBe(0);

      await page.bringToFront();
      await request(says2, [
        [
          "forward",
          {
            to: "Ann",
            workspace: "away",
            reference: "decision:" + colour.id,
            words: says2,
          },
        ],
      ]);
      for (let i = 0; i < 100 && !(await unseen()); i++) await Bun.sleep(200);
      expect(await unseen()).toBe(1);
      const phone = await open(far, far.origin, [390, 844]);
      await phone.click("#pick-btn");
      await phone.waitForSelector("[data-tree-personal]", { visible: true });
      const small = await personalAgent(phone, "text");
      await small.locator("#notice-open").click();
      await says(
        small,
        phone,
        "dialog.notice-list .notice-row",
        "Owner forwarded you a decision",
      );
      await shot(phone, "told-390");
      await small.click("dialog.notice-list .notice-row");
      await says(phone, phone, "#panel", "Which colour for the hull?");
      await phone.waitForSelector("#card-decision-form input[value=green]");
      await shot(phone, "decision-390");
      expect(await unseen()).toBe(0);
      // Ann answers it there, although the page is of another workspace.
      await phone.click("#card-decision-form input[value=green]");
      await phone.click("#card-decision-form button[type=submit]");
      const answer = () =>
        new DecisionService(root).list(["away"], [colour.id])[0]?.answer;
      for (let i = 0; i < 50 && !answer(); i++) await Bun.sleep(200);
      expect(answer()).toMatchObject({ key: "green", by: "Ann" });

      // Bob is told nothing.
      far.loginAs(far.bob);
      expect(
        await hers.evaluate(
          async () =>
            (await (await fetch("/api/personal/notices")).json()).items,
        ),
      ).toEqual([]);
      expect(errors).toEqual([]);
    }),
  180_000,
);
