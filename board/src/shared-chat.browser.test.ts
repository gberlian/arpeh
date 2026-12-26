import { showMessages } from "./shared-chat-fixture.ts";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { withTeam } from "./shared-chat-fixture";

test(
  "Mine and Everyone in workspace and project chats with Claude and GPT",
  async () =>
    withTeam(
      async ({
        ann,
        bob,
        agent,
        browser,
        origin,
        project,
        gpt,
        claude,
        loginAs,
      }) => {
        const first = randomUUID(),
          next = randomUUID();
        const sent = await ann.ask("/projects/" + project + "/chat", {
          text: "Ann project question",
          id: first,
          once: true,
          model: claude,
          effort: "high",
        });
        expect(sent.status).toBe(202);
        const chat = (await sent.json()).id;
        const ask = async (
          user: typeof ann,
          id: string,
          text: string,
          turn = randomUUID(),
        ) =>
          expect(
            (
              await user.ask("/chats/" + id, {
                id: turn,
                text,
                once: true,
                model: claude,
                effort: "high",
              })
            ).status,
          ).toBe(202);
        await ask(bob, chat, "Bob project question", next);
        await ask(ann, agent.id, "Ann workspace question");
        await ask(bob, agent.id, "Bob workspace question");
        for (const id of [chat, agent.id]) {
          let d: any;
          for (let i = 0; i < 160; i++) {
            d = await ann.ask("/chats/" + id).then((r) => r.json());
            if (!d.busy && d.turns.length === 2) break;
            await Bun.sleep(75);
          }
          expect(d.turns.map((t: any) => t.answer || t.error)).toEqual([
            "answered by backup",
            "answered by backup",
          ]);
          if (id === chat)
            expect(d.turns.map((t: any) => t.id)).toEqual([first, next]);
          expect(d.turns.map((t: any) => t.by)).toEqual(["Ann", "Bob"]);
          expect(d.turns[0].switchReason).toContain("quota");
          expect(d.turns[0].model).toBe(claude);
          expect(d.turns[0].effort).toBe("high");
          expect(d.model).toBe(gpt);
          expect(JSON.stringify(d)).not.toMatch(
            /test-not-for-browser|affinity|claude-backup/,
          );
        }
        for (const name of ["Ann", "Bob"]) {
          loginAs(name === "Ann" ? ann : bob);
          const tab = await browser.newPage();
          tab.setDefaultTimeout(5500);
          tab.on("pageerror", (e) => console.error(String(e)));
          await tab.setViewport({ width: 1320, height: 820 });
          for (const kind of ["workspace", "project"]) {
            await tab.goto(
              origin +
                "/board/p/team" +
                (kind === "project" ? "?project=" + project : ""),
              { waitUntil: "domcontentloaded" },
            );
            // The choice made on the workspace page holds in the project and after a reload, for this person only.
            if (kind === "project") {
              const both = () =>
                tab.waitForFunction(
                  () =>
                    document.querySelectorAll("#parallel-log .ex").length === 2,
                );
              await both();
              await tab.reload({ waitUntil: "domcontentloaded" });
              await both();
              await showMessages(tab, "");
            }
            await tab.waitForFunction(
              (q) =>
                document
                  .querySelector("#parallel-log")
                  ?.textContent?.includes(q),
              {},
              name + " " + kind + " question",
            );
            const log = () =>
              tab.$eval("#parallel-log", (el) => el.textContent);
            expect(await log()).not.toContain(
              (name === "Ann" ? "Bob" : "Ann") + " " + kind + " question",
            );
            expect(
              await tab.$$eval("#parallel-log .ex", (els) => els.length),
            ).toBe(1);
            expect(await tab.$("#chat-audience")).toBeNull();
            await showMessages(tab, "all");
            expect(
              await tab.$$eval("#parallel-log .ex", (els) => els.length),
            ).toBe(2);
            expect(
              await tab.$$eval("#parallel-log .turn-by", (els) =>
                els.map((e) => e.textContent),
              ),
            ).toEqual(["Ann", "Bob"]);
            await tab.waitForSelector("#parallel-model:not(:disabled)");
            expect(
              await tab.$$eval(
                "#parallel-model optgroup:not([data-subscriptions])",
                (els) => els.map((e) => e.label),
              ),
            ).toEqual(["Claude", "GPT"]);
            if (kind === "project") {
              const target = name === "Ann" ? claude : gpt;
              const saved = tab.waitForResponse((r) =>
                r.url().endsWith("/chats/" + chat + "/model"),
              );
              await tab.select("#parallel-model", target);
              expect((await saved).status()).toBe(200);
              expect(
                (await ann.ask("/chats/" + chat).then((r) => r.json())).model,
              ).toBe(target);
              expect(
                (await ann.ask("/chats/" + agent.id).then((r) => r.json()))
                  .model,
              ).toBe(gpt);
              if (process.env.CHAT_SHOT)
                await tab.screenshot({
                  path: process.env.CHAT_SHOT as `${string}.png`,
                });
            }
          }
          if (name === "Bob") {
            await tab.goto(
              origin + "/board/p/team?project=" + project + "#turn-" + first,
              { waitUntil: "domcontentloaded" },
            );
            await tab.reload({ waitUntil: "domcontentloaded" });
            await tab.waitForSelector("#turn-" + first, { visible: true });
            await showMessages(tab, "");
            expect(await tab.$("#turn-" + first)).not.toBeNull();
          }
          await tab.close();
        }
      },
    ),
  60000,
);

async function capture(tab: import("puppeteer-core").Page, name: string) {
  if (process.env.COMPACT_SHOTS)
    await tab.screenshot({ path: `${process.env.COMPACT_SHOTS}/${name}.png` });
}

test(
  "phone header and shared filter stay single across workspace, project and desktop",
  async () =>
    withTeam(async ({ ann, bob, agent, browser, origin, project, claude }) => {
      const send = {
        id: randomUUID(),
        text: "Where are the latest changes?",
        once: true,
        model: claude,
        effort: "high",
      };
      const chat = (
        await (await ann.ask("/projects/" + project + "/chat", send)).json()
      ).id;
      await ann.ask("/chats/" + agent.id, { ...send, id: randomUUID() });
      for (const id of [agent.id, chat]) {
        expect(
          (
            await bob.ask("/chats/" + id, {
              ...send,
              id: randomUUID(),
              text: "Please review the release.",
            })
          ).status,
        ).toBe(202);
        for (let i = 0; i < 160; i++) {
          const d = await ann.ask("/chats/" + id).then((r) => r.json());
          if (!d.busy && d.turns.length === 2) break;
          await Bun.sleep(70);
        }
      }
      const tab = await browser.newPage();
      tab.setDefaultTimeout(4500);
      const summary = "#agent-menu-trigger > summary";
      const labels = () =>
        tab.$$eval("#parallel-log .turn-by", (els) =>
          els.map((el) => el.textContent),
        );
      for (const kind of ["workspace", "project"]) {
        await tab.setViewport({ width: 320, height: 668 });
        await tab.goto(
          origin +
            "/board/p/team" +
            (kind === "project" ? "?project=" + project : ""),
          { waitUntil: "domcontentloaded" },
        );
        await tab.waitForSelector("#parallel-log .turn-by");
        await tab.click("[data-project-detail=chat]");
        await tab.waitForSelector("#parallel-model:not(:disabled)");
        await tab.evaluate(() => {
          document.getElementById("pick-name")!.textContent =
            "Velenie International Development Workspace";
          if (!document.body.classList.contains("workspace-view"))
            document.getElementById("sidebar-project-title")!.textContent =
              "Experimental staging and application development";
        });
        expect(await labels()).toEqual(["Ann"]);
        for (const width of [320, 375, 430]) {
          await tab.setViewport({ width, height: width === 320 ? 668 : 812 });
          await tab.waitForSelector(summary, { visible: true });
          const layout = await tab.evaluate(() => {
            const row = document.getElementById("project-detail-tabs")!,
              top = document
                .querySelector(".project-top")!
                .getBoundingClientRect();
            const shown = [...row.querySelectorAll("button")].filter(
                (b) => b.getClientRects().length,
              ),
              // The link around the name cuts a long one with an ellipsis, so the link is what has to fit.
              name = document
                .getElementById("pick-name")!
                .closest(".workspace-home-link")!
                .getBoundingClientRect();
            return {
              fits:
                name.width > 12 && name.left >= 0 && name.right <= innerWidth,
              under: Math.abs(row.getBoundingClientRect().top - top.bottom) < 2,
              first: shown.slice(0, 3).map((b) => b.firstChild!.textContent),
              selected: shown
                .filter((b) => b.getAttribute("aria-pressed") === "true")
                .map((b) => b.firstChild!.textContent),
              switches: document.querySelectorAll(".project-top [aria-pressed]")
                .length,
              overflow: document.documentElement.scrollWidth > innerWidth,
              filters: document.querySelectorAll("#chat-audience").length,
              inMenu: !!document.querySelector("#agent-menu #chat-audience"),
              metadata: document.getElementById("parallel-meta")!.offsetHeight,
            };
          });
          expect(
            await tab.$eval(
              "#parallel-model",
              (e) => e.getBoundingClientRect().height,
            ),
          ).toBeLessThan(45);
          await capture(tab, kind + "-" + width);
          expect(layout).toEqual({
            fits: true,
            under: true,
            first: ["Chat", "Overview", "Decisions"],
            selected: ["Chat"],
            switches: 0,
            overflow: false,
            filters: 0,
            inMenu: false,
            metadata: 0,
          });
          await tab.click(summary);
          await tab.waitForSelector("#agent-menu-trigger[open]");
          await capture(tab, kind + "-menu-" + width);
          await tab.click(summary);
          await tab.waitForSelector("#agent-menu-trigger:not([open])");
          await showMessages(tab, "all");
          expect(await labels()).toEqual(["Ann", "Bob"]);
          expect(
            await tab.$eval(
              "#reset-project-chat",
              (e) => e.getClientRects().length,
            ),
          ).toBe(0);
          await showMessages(tab, "");
          expect(await labels()).toEqual(["Ann"]);
        }
        const board = "[data-project-board]",
          detail = (name: string) => `[data-project-detail=${name}]`;
        for (const [width, height] of [
          [390, 844],
          [320, 568],
        ] as const) {
          await tab.setViewport({ width, height });
          await tab.click(detail("chat"));
          await tab.waitForSelector("#chat-text", { visible: true });
          await tab.$eval("#chat-text", (e) => {
            (e as HTMLTextAreaElement).value = "";
          });
          await tab.type("#chat-text", "Unsent draft");
          const tops = new Set<number>();
          for (const [tabName, content] of [
            [board, ".main-pane"],
            [detail("chat"), "#parallel-log"],
            [detail("decisions"), "#project-details"],
            [detail("documents"), "#project-details"],
            [board, ".main-pane"],
          ] as const) {
            await tab.click(tabName);
            await tab.waitForSelector(content, { visible: true });
            const now = await tab.evaluate(
              ([name, box]) => {
                document.querySelector(box)!.scrollTop = 400;
                window.scrollTo(0, 400);
                const row = document
                    .getElementById("project-detail-tabs")!
                    .getBoundingClientRect(),
                  on = document.querySelector(name)!,
                  r = on.getBoundingClientRect();
                return {
                  top: Math.round(row.top),
                  only:
                    document.querySelectorAll(
                      "#project-detail-tabs [aria-pressed=true]",
                    ).length === 1 &&
                    on.getAttribute("aria-pressed") === "true",
                  inRow: r.left >= row.left - 1 && r.right <= row.right + 1,
                  overflow: document.documentElement.scrollWidth > innerWidth,
                  panes: [".main-pane", ".chat"].filter(
                    (s) =>
                      (
                        document.querySelector(s) as HTMLElement
                      ).getClientRects().length,
                  ),
                };
              },
              [tabName, content] as const,
            );
            tops.add(now.top);
            expect(now).toEqual({
              top: now.top,
              only: true,
              inRow: true,
              overflow: false,
              panes: [tabName === board ? ".main-pane" : ".chat"],
            });
            await capture(
              tab,
              kind +
                "-" +
                width +
                "-" +
                (tabName === board ? "board" : tabName.slice(21, -1)),
            );
          }
          expect(tops.size).toBe(1);
          expect(
            await tab.$eval(
              "#chat-text",
              (e) => (e as HTMLTextAreaElement).value,
            ),
          ).toBe("Unsent draft");
        }
        // The last tab side chosen comes back after a reload.
        await tab.reload({ waitUntil: "domcontentloaded" });
        await tab.waitForSelector(board + "[aria-pressed=true]", {
          visible: true,
        });
        await tab.click(detail("chat"));
        await tab.waitForSelector("#parallel-log", { visible: true });
        await tab.reload({ waitUntil: "domcontentloaded" });
        await tab.waitForSelector(detail("chat") + "[aria-pressed=true]", {
          visible: true,
        });
        await tab.waitForSelector("#parallel-log .turn-by");
        // On a wide screen the chat is a pane of its own beside the tabs, so it has no tab.
        await tab.setViewport({ width: 1280, height: 720 });
        await tab.waitForSelector("[data-project-detail=chat]", {
          hidden: true,
        });
        expect(
          await tab.$eval(
            "#parallel-meta",
            (e) => (e as HTMLElement).offsetHeight,
          ),
        ).toBe(0);
        expect(
          await tab.$eval(
            "[data-project-board]",
            (e) => e.getClientRects().length,
          ),
        ).toBe(1);
        await tab.waitForFunction(() =>
          document
            .getElementById("project-detail-tabs")!
            .previousElementSibling?.classList.contains("project-top"),
        );
        expect(
          await tab.evaluate(() =>
            [".main-pane", ".chat"].filter(
              (s) => document.querySelector(s)!.getClientRects().length,
            ),
          ),
        ).toEqual([".main-pane", ".chat"]);
        await showMessages(tab, "all");
        expect(await labels()).toEqual(["Ann", "Bob"]);
        await capture(tab, kind + "-desktop");
        await showMessages(tab, "");
      }
    }),
  60000,
);

test(
  "compact model menu keeps the saved revision and manual effort across refresh",
  async () =>
    withTeam(async ({ ann, owner, browser, agent, gpt, claude }) => {
      expect(
        (
          await ann.ask("/chats/" + agent.id + "/model", {
            model: gpt,
            effort: "high",
          })
        ).status,
      ).toBe(200);
      const tab = await browser.newPage();
      tab.setDefaultTimeout(5500);
      await tab.setViewport({ width: 1320, height: 820 });
      let refreshed = false,
        writes = 0;
      await tab.setRequestInterception(true);
      tab.on("request", (r) => {
        const path = new URL(r.url()).pathname;
        if (path === "/api/rays/team/model") {
          if (r.method() === "POST" && JSON.parse(r.postData()!).refresh)
            refreshed = true;
          const ids = [
            "claude-opus-latest",
            "claude-opus-5-5",
            claude + "-20261111",
            claude,
            "claude-sonnet-5-6",
            "claude-haiku-5-5",
            "claude-fable-5-2",
            "gpt-6-astra",
            gpt,
            "gpt-6.2-sol",
            "gpt-6-sol",
            "gpt-6.1-terra",
            "gpt-6-luna",
            "gpt-6.3-astra-2026-10-01",
            "gpt-6.4-astra",
            ...(refreshed ? ["claude-opus-5-10", "gpt-6.10-astra"] : []),
          ];
          const models = ids.map((id) => ({
            id,
            name: id,
            provider: id.startsWith("claude") ? "claude" : "codex",
            efforts: ["low", "high"],
          }));
          return r.respond({
            contentType: "application/json",
            body: JSON.stringify({ grouped: true, models, saved: gpt }),
          });
        }
        if (path === "/api/board/model-defaults")
          return r.respond({ contentType: "application/json", body: "{}" });
        if (path.endsWith("/model") && r.method() === "POST") writes++;
        return r.continue();
      });
      await tab.goto(owner + "/board/p/team", {
        waitUntil: "domcontentloaded",
      });
      await tab.waitForSelector("#parallel-model:not(:disabled) optgroup");
      const choices = () =>
        tab.$$eval(
          "#parallel-model optgroup:not([data-subscriptions]) option",
          (els) => els.map((el) => (el as HTMLOptionElement).value),
        );
      const value = () =>
        tab.$eval("#parallel-model", (e) => (e as HTMLSelectElement).value);
      const effort = () =>
        tab.$eval("#parallel-effort", (e) => (e as HTMLSelectElement).value);
      const expected = [
        claude,
        "claude-sonnet-5-6",
        "claude-haiku-5-5",
        "claude-fable-5-2",
        "gpt-6.4-astra",
        "gpt-6.2-sol",
        "gpt-6.1-terra",
        "gpt-6-luna",
      ];
      expect(await choices()).toEqual(expected);
      expect(await value()).toBe(gpt);
      expect(await effort()).toBe("high");
      if (process.env.COMPACT_SHOTS) {
        await tab.click("#parallel-model");
        await Bun.sleep(160);
        await capture(tab, "models");
        await tab.keyboard.press("Escape");
      }
      await tab.$eval("#workspace-refresh-models", (e) =>
        (e as HTMLButtonElement).click(),
      );
      await tab.waitForSelector(
        '#parallel-model option[value="gpt-6.10-astra"]',
      );
      expected[0] = "claude-opus-5-10";
      expected[4] = "gpt-6.10-astra";
      expect(await choices()).toEqual(expected);
      expect(await value()).toBe(gpt);
      expect(await effort()).toBe("high");
      expect(writes).toBe(0);
      const saved = tab.waitForResponse((r) =>
        r.url().endsWith("/chats/" + agent.id + "/model"),
      );
      await tab.select("#parallel-effort", "low");
      expect((await saved).status()).toBe(200);
      await tab.waitForSelector("#parallel-model:not(:disabled)");
      expect(
        (await ann.ask("/chats/" + agent.id).then((r) => r.json())).model,
      ).toBe(gpt);
      expect(await effort()).toBe("low");
      await tab.close();
    }),
  26000,
);
