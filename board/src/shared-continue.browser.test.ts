import { showMessages } from "./shared-chat-fixture.ts";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";

test(
  "shared Continue from a workspace link, Mine, Everyone, feed and project targets the original chat",
  async () =>
    withTeam(
      async ({
        ann,
        bob,
        agent,
        browser,
        origin,
        board,
        dir,
        project,
        claude,
        loginAs,
        post,
      }) => {
        const sent = await ann.ask("/projects/" + project + "/chat", {
          id: randomUUID(),
          text: "Prepare project",
          model: claude,
          effort: "high",
        });
        expect(sent.status).toBe(202);
        const chat = (await sent.json()).id,
          route = "/chats/" + chat,
          url = origin + "/board/p/team";
        const get = async () => ann.ask(route).then((r) => r.json());
        const idle = async () => {
          for (let i = 0; i < 150; i++) {
            const data = await get();
            if (!data.busy) return data;
            await Bun.sleep(60);
          }
          throw Error("Worker still busy");
        };
        const author = (await idle()).turns[0].author;
        expect(author).toBeTruthy();
        const turns = path.join(board, "harness", "chats", chat, "turns");
        const save = (id: string, value: object) =>
          writeFileSync(
            path.join(turns, id + ".json"),
            JSON.stringify({ id, at: new Date().toISOString(), ...value }),
          );
        const stop = async (steps: boolean) => {
          await Bun.sleep(5);
          const id = randomUUID();
          save(id, {
            by: "Ann",
            author,
            via: "workspace",
            text: "Finish the test catalogue",
            error: "The ChatGPT response ended before completion.",
            endedAt: new Date().toISOString(),
          });
          if (steps)
            writeFileSync(
              path.join(turns, id + ".jsonl"),
              [
                {
                  kind: "start",
                  name: "run",
                  title: "Write catalogue",
                  id: "write",
                  input: {},
                },
                {
                  kind: "end",
                  id: "write",
                  output: "catalogue saved once",
                  failed: false,
                },
              ]
                .map((e) => JSON.stringify(e))
                .join("\n") + "\n",
            );
          return id;
        };
        const tab = await browser.newPage();
        tab.setDefaultTimeout(6500);
        tab.on("pageerror", (e) => console.error(String(e)));
        await tab.setViewport({ width: 1320, height: 820 });
        const visit = async (suffix: string) => {
          await tab.goto("about:blank");
          await tab.goto(url + suffix, { waitUntil: "domcontentloaded" });
        };
        const button = (id: string) => `#turn-${id} [data-continue-turn]`;
        const resume = async (id: string, label: string) => {
          await tab.waitForSelector(button(id), { visible: true });
          expect(await tab.$eval(button(id), (e) => e.textContent)).toBe(label);
          const response = tab.waitForResponse(
            (r) => r.request().method() === "POST" && r.url().endsWith(route),
          );
          await tab.click(button(id));
          const r = await response;
          expect(r.status()).toBe(202);
          expect(JSON.parse(r.request().postData()!).resumeTurnId).toBe(id);
          const last = (await idle()).turns.at(-1);
          expect(last.answer).toBe("answered by backup");
          const saved = JSON.parse(
            readFileSync(path.join(turns, last.id + ".json"), "utf8"),
          );
          expect(saved.continuedFrom).toBe(id);
          expect(saved.ownerAccess).toBeUndefined();
          expect(saved.via).toBe("workspace");
          return last;
        };
        const first = await stop(true);
        loginAs(bob);
        await visit("#turn-" + first);
        await tab.waitForFunction(
          (p) => new URL(location.href).searchParams.get("project") === p,
          {},
          project,
        );
        await tab.waitForSelector(button(first), { visible: true });
        if (process.env.CHAT_SHOT)
          await tab.screenshot({
            path: process.env.CHAT_SHOT as `${string}.png`,
          });
        const next = await resume(first, "Continue");
        expect(next.by).toBe("Bob");
        expect(next.author).not.toBe(author);
        expect(next.author).toBeTruthy();
        const prompt = readFileSync(
          path.join(dir, "home", "fixture-prompt"),
          "utf8",
        );
        expect(prompt).toContain("catalogue saved once");
        expect(prompt).toContain("[Ann] Finish the test catalogue");
        expect(prompt).toContain("[Bob] Resume");
        expect(
          (await ann.ask(route, { id: randomUUID(), resumeTurnId: first }))
            .status,
        ).toBe(409);
        loginAs(ann);
        await visit("?project=" + project + "#turn-" + first);
        await tab.waitForSelector("#turn-" + first, { visible: true });
        // Bob already continued it: no note and no second Continue.
        expect(
          await tab.$("#turn-" + first + " [data-resume-note]"),
        ).toBeNull();
        expect(await tab.$(button(first))).toBeNull();
        const second = await stop(false);
        await visit("?project=" + project + "#turn-" + second);
        expect((await resume(second, "Retry")).author).toBe(author);
        // Simulate a legacy workspace without a dedicated agent. The feed is still real.
        await tab.setRequestInterception(true);
        tab.on("request", (r) => {
          void (r.url().endsWith("/agent")
            ? r.respond({ status: 503, body: "" })
            : r.continue());
        });
        const other = randomUUID();
        expect(
          (
            await post("/projects", {
              id: other,
              title: "Other",
              repository: { kind: "new" },
            })
          ).status,
        ).toBe(201);
        const otherChat = (
          await ann
            .ask("/projects/" + other + "/chat", {
              id: randomUUID(),
              text: "Other project",
              model: claude,
              effort: "high",
              via: "workspace",
            })
            .then((r) => r.json())
        ).id;
        expect(otherChat).toBeTruthy();
        const third = await stop(true);
        const otherRoute = "/chats/" + otherChat;
        for (let i = 0; i < 120; i++) {
          if (!(await ann.ask(otherRoute).then((r) => r.json())).busy) break;
          await Bun.sleep(60);
        }
        const otherTurns = path.join(
            board,
            "harness",
            "chats",
            otherChat,
            "turns",
          ),
          later = randomUUID();
        writeFileSync(
          path.join(otherTurns, later + ".json"),
          JSON.stringify({
            id: later,
            at: new Date().toISOString(),
            answer: "Unrelated",
            text: "Later",
            via: "workspace",
            by: "Bob",
          }),
        );
        await visit("?project=" + other);
        await tab.waitForSelector("#parallel-log .ex");
        await visit("");
        await tab.waitForSelector(button(third), { visible: true });
        expect(
          await tab.$eval(
            "[data-ps=audience]",
            (e) => (e as HTMLSelectElement).value,
          ),
        ).toBe("");
        expect(
          await tab.$eval("#turn-" + third + " .turn-by", (e) => e.textContent),
        ).toBe("Demo · Ann");
        await showMessages(tab, "all");
        await tab.waitForSelector("#turn-" + later, { visible: true });
        expect(
          await tab.$eval(button(third), (e) =>
            e.getAttribute("data-resume-chat"),
          ),
        ).toBe(chat);
        expect((await resume(third, "Continue")).by).toBe("Ann");
        expect(
          (await ann.ask(otherRoute).then((r) => r.json())).turns.at(-1).id,
        ).toBe(later);
        expect(
          (await ann.ask("/chats/" + agent.id).then((r) => r.json())).turns,
        ).toEqual([]);
        const older = await stop(true),
          running = randomUUID();
        await Bun.sleep(5);
        save(running, { pid: process.pid, text: "Busy in project", by: "Bob" });
        await visit("");
        await tab.waitForSelector("#turn-" + older + " [data-resume-note]");
        expect(
          await tab.$eval(
            "#turn-" + older + " [data-resume-note]",
            (e) => e.textContent,
          ),
        ).toContain("working");
        expect(await tab.$(button(older))).toBeNull();
        expect(
          (await ann.ask(route, { id: randomUUID(), resumeTurnId: older }))
            .status,
        ).toBe(409);
        save(running, {
          text: "Busy in project",
          by: "Bob",
          answer: "Finished",
        });
        await tab.close();
        // The feed of a workspace without its own agent exists only in the earlier layout.
      },
      { prepare: () => ({ ARPEH_BRANCH_CHATS: "0" }) },
    ),
  35000,
);
