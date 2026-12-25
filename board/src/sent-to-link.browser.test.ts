import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { showMessages, withTeam } from "./shared-chat-fixture";

// Owner 25 Dec: a Sent to link opens the turn details of that request over the current page.
for (const place of ["project", "workspace"])
  test(
    "a Sent to link on the " +
      place +
      " page opens the turn details in place and closing returns to the same chat, scroll position and draft",
    async () =>
      withTeam(
        async ({
          ann,
          agent,
          dir,
          owner,
          browser,
          origin,
          board,
          project,
          claude,
          post,
        }) => {
          const root = path.dirname(path.dirname(board)),
            two = path.join(root, "two", ".board");
          mkdirSync(two, { recursive: true });
          writeFileSync(path.join(root, "two", "GOALS.md"), "# Two");
          for (const file of ["harness.json", "model-catalog.json"])
            copyFileSync(path.join(board, file), path.join(two, file));
          const html = await fetch(owner + "/board/p/two").then((r) =>
              r.text(),
            ),
            token = JSON.parse(
              /id="board-page-data">([^<]+)/.exec(html)![1]!,
            ).token;
          const postTwo = (route: string, body: object) =>
            fetch(owner + "/api/rays/two" + route, {
              method: "POST",
              headers: {
                origin: owner,
                "x-decision-token": token,
                "content-type": "application/json",
              },
              body: JSON.stringify(body),
            });
          const second = randomUUID(),
            far = randomUUID();
          expect(
            (
              await post("/projects", {
                id: second,
                title: "Second",
                repository: { kind: "new" },
              })
            ).status,
          ).toBe(201);
          expect(
            (
              await postTwo("/projects", {
                id: far,
                title: "Far",
                repository: { kind: "new" },
              })
            ).status,
          ).toBe(201);
          const start = async (ws: string, send: typeof post, id: string) => {
            const sent = await send("/projects/" + id + "/chat", {
              id: randomUUID(),
              text: "Prepare",
              model: claude,
              effort: "high",
            });
            expect(sent.status).toBe(202);
            const chat = (await sent.json()).id as string;
            for (let i = 0; i < 150; i++) {
              if (
                !(
                  await fetch(
                    owner + "/api/rays/" + ws + "/chats/" + chat,
                  ).then((r) => r.json())
                ).busy
              )
                return chat;
              await Bun.sleep(60);
            }
            throw Error("Worker still busy");
          };
          const save = (
            folder: string,
            chat: string,
            id: string,
            text: string,
            events: object[] = [],
          ) => {
            const turns = path.join(folder, "harness", "chats", chat, "turns");
            mkdirSync(turns, { recursive: true });
            const at = new Date().toISOString();
            writeFileSync(
              path.join(turns, id + ".json"),
              JSON.stringify({
                id,
                at,
                text,
                answer: (text + " answer\n\n").repeat(8),
                endedAt: at,
              }),
            );
            if (events.length)
              writeFileSync(
                path.join(turns, id + ".jsonl"),
                events.map((e) => JSON.stringify(e)).join("\n") + "\n",
              );
          };
          const call = (
            name: string,
            id: string,
            input: object,
            output: string,
          ) => [
            { kind: "start", name, title: "Send", id, input },
            { kind: "end", id, output, failed: false },
          ];
          const target = (folder: string, chat: string, text: string) => {
            const id = randomUUID();
            save(
              folder,
              chat,
              id,
              text,
              call("run", "r", { command: "echo" }, text + " output"),
            );
            return id;
          };
          const demo = await start("team", post, project),
            near = await start("team", post, second),
            other = await start("two", postTwo, far);
          const nearTurn = target(board, near, "Near request"),
            farTurn = target(two, other, "Far request");
          const waiting = randomUUID(),
            running = randomUUID(),
            connected = owner.replace("127.0.0.1", "localhost");
          writeFileSync(
            path.join(dir, "data", "remote-boards.json"),
            JSON.stringify([{ name: "server", url: connected }]),
          );
          // The running turn keeps the request behind it waiting.
          const nearDir = path.join(board, "harness", "chats", near),
            queued = path.join(
              nearDir,
              "queued",
              new Date().toISOString().replace(/[:.]/g, "-") +
                "-" +
                waiting +
                ".json",
            );
          mkdirSync(path.dirname(queued), { recursive: true });
          const hold = () => {
            for (const ext of [".json", ".jsonl"])
              rmSync(path.join(nearDir, "turns", waiting + ext), {
                force: true,
              });
            writeFileSync(
              path.join(nearDir, "turns", running + ".json"),
              JSON.stringify({
                id: running,
                at: new Date().toISOString(),
                text: "Running request",
                pid: process.pid,
              }),
            );
            writeFileSync(
              path.join(nearDir, "turns", running + ".jsonl"),
              call("run", "r", { command: "echo" }, "so far")
                .map((e) => JSON.stringify(e))
                .join("\n") + "\n",
            );
            writeFileSync(
              queued,
              JSON.stringify({
                id: waiting,
                at: new Date().toISOString(),
                text: "Waiting request",
              }),
            );
          };
          hold();
          const other36 = (first: string) => first + nearTurn.slice(2);
          const nearLink = "/board/p/team?project=" + second + "#turn-",
            farLink = "/board/p/two?project=" + far + "#turn-" + farTurn;
          const events = [
            ...call(
              "project_message",
              "a",
              { project: second, text: "Request near" },
              "Sent to Second (turn " + nearTurn + ").",
            ),
            ...call(
              "workspace_message",
              "b",
              { text: "Request far" },
              "Sent to two · Far (turn " +
                farTurn +
                "); its agent started a turn. Opens at " +
                farLink +
                ".",
            ),
            ...call(
              "workspace_message",
              "c",
              { text: "Request server" },
              "Sent to team · Second (turn " +
                other36("ee") +
                ") on the server board. Opens at " +
                connected +
                nearLink +
                nearTurn +
                ".",
            ),
            ...call(
              "project_message",
              "d",
              { project: second, text: "Request waiting" },
              "Sent to Second (turn " + waiting + ").",
            ),
            ...call(
              "project_message",
              "e",
              { project: second, text: "Request running" },
              "Sent to Second (turn " + running + ").",
            ),
            ...call(
              "workspace_message",
              "f",
              { text: "Request elsewhere" },
              "Sent to team · Second (turn " +
                other36("dd") +
                ") on another board. Opens at " +
                origin +
                nearLink +
                nearTurn +
                ".",
            ),
          ];
          const source = randomUUID(),
            fromWorkspace = randomUUID();
          for (const [chat, id] of [
            [demo, source],
            [agent.id, fromWorkspace],
          ] as const)
            for (let i = 0; i < 7; i++) {
              save(
                board,
                chat,
                i === 3 ? id : randomUUID(),
                i === 3 ? "Source" : "Filler " + i,
                i === 3 ? events : [],
              );
              await Bun.sleep(3);
            }
          const tab = await browser.newPage();
          tab.setDefaultTimeout(9000);
          tab.on("pageerror", (e) => console.error(String(e)));
          await tab.setViewport({ width: 1320, height: 820 });
          await tab.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, "clipboard", {
              value: {
                writeText: async (text: string) => {
                  (window as any).copied = text;
                },
              },
            });
          });
          const tabs = async () => (await browser.pages()).length;
          const link = (from: string, n: number) =>
            "#turn-" + from + " .turn-produced a:nth-of-type(" + n + ")";
          const reach = async (from: string, n: number) => {
            await tab.waitForSelector(link(from, n), { visible: true });
            await Bun.sleep(700);
            await tab.$eval(link(from, n), (e) =>
              e.scrollIntoView({ block: "center" }),
            );
            await Bun.sleep(150);
          };
          const shows = (text: string) =>
            tab.waitForFunction(
              (want: string) =>
                !document.getElementById("panel")!.hidden &&
                (document.getElementById("pbody")?.textContent ?? "").includes(
                  want,
                ),
              { polling: 100 },
              text,
            );
          const position = () =>
            tab.evaluate(() => ({
              scroll: Math.round(
                document.getElementById("parallel-log")!.scrollTop,
              ),
              draft: (
                document.getElementById("chat-text") as HTMLTextAreaElement
              ).value,
              url: location.href,
            }));
          for (const [from, url] of [
            [source, owner + "/board/p/team?project=" + project],
            [fromWorkspace, owner + "/board/p/team"],
          ] as const) {
            if ((from === source) !== (place === "project")) continue;
            hold();
            await tab.goto("about:blank");
            await tab.goto(url, { waitUntil: "domcontentloaded" });
            await reach(from, 1);
            await tab.type("#chat-text", "Unsent draft");
            const count = await tabs();
            for (const [n, ref, text] of [
              [1, owner + nearLink + nearTurn, "Near request output"],
              [2, owner + farLink, "Far request output"],
              [3, connected + nearLink + nearTurn, "Near request output"],
              [5, owner + nearLink + running, "Still running."],
              [4, owner + nearLink + waiting, "has not started yet"],
            ] as const) {
              await reach(from, n);
              await tab.hover(link(from, n));
              await tab.waitForSelector("[data-sent-preview]");
              expect(
                await tab.$eval("[data-sent-preview]", (e) => e.textContent),
              ).toContain("Request");
              const before = await position();
              expect(before.draft).toBe("Unsent draft");
              await tab.click(link(from, n));
              await shows(text);
              expect(await tab.$("[data-sent-preview]")).toBeNull();
              expect(await tab.$("#delete-turn")).toBeNull();
              await tab.click("#copy-ref");
              expect(await tab.evaluate(() => (window as any).copied)).toBe(
                ref,
              );
              if (process.env.SENT_SHOT)
                await tab.screenshot({
                  path: (process.env.SENT_SHOT +
                    "/" +
                    (from === source ? "project" : "workspace") +
                    "-" +
                    n +
                    ".png") as `${string}.png`,
                });
              if (n === 4) {
                // The request starts while its window is open: the steps appear by themselves.
                rmSync(queued);
                save(
                  board,
                  near,
                  waiting,
                  "Waiting request",
                  call("run", "r", { command: "echo" }, "Started by itself"),
                );
                await shows("Started by itself");
              }
              expect(await tabs()).toBe(count);
              await tab.click("#pclose");
              await tab.waitForFunction(
                () => document.getElementById("panel")!.hidden,
              );
              await Bun.sleep(400);
              expect(await position()).toEqual(before);
              console.log(
                (from === source ? "project" : "workspace") +
                  " chat, link " +
                  n +
                  ": opened in place; page, scroll and draft unchanged after closing",
              );
            }
            for (const n of [1, 2]) {
              const before = await tabs();
              await reach(from, n);
              await tab.click(link(from, n), { button: "middle" });
              for (let i = 0; i < 40 && (await tabs()) === before; i++)
                await Bun.sleep(50);
              expect(await tabs()).toBe(before + 1);
              expect(tab.url()).toBe(url);
              await (await browser.pages()).at(-1)!.close();
              await tab.bringToFront();
            }
            // A board this one is not connected to keeps its normal link, in the same tab.
            await reach(from, 6);
            await tab.click(link(from, 6));
            await tab.waitForFunction(
              (want: string) => location.href === want,
              {},
              origin + nearLink + nearTurn,
            );
            expect(await tabs()).toBe(count);
            await tab.goBack({ waitUntil: "domcontentloaded" });
            expect(tab.url()).toBe(url);
          }
          if (place === "project") return void (await tab.close());
          // A teammate of this workspace reads its turns and nothing outside it.
          await tab.goto(origin + "/board/p/team", {
            waitUntil: "domcontentloaded",
          });
          await tab.waitForSelector("#personal-sidebar-toggle", {
            visible: true,
          });
          await showMessages(tab, "all");
          for (const [n, text] of [
            [1, "Near request output"],
            [2, "You do not have access to this request."],
            [3, "You do not have access to this request."],
          ] as const) {
            await reach(fromWorkspace, n);
            await tab.click(link(fromWorkspace, n));
            await shows(text);
            if (n > 1)
              expect(
                await tab.$eval("#pbody", (e) => e.textContent),
              ).not.toContain("request output");
            await tab.click("#pclose");
            await tab.waitForFunction(
              () => document.getElementById("panel")!.hidden,
            );
          }
          expect((await ann.ask("/feed?turn=" + nearTurn)).status).toBe(200);
          await tab.close();
        },
      ),
    120000,
  );
