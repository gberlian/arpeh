import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";
import { moveProject } from "./workspace-admin";

// Owner 27 Dec: after a project moved to another workspace, links to its messages still name the old one.
test(
  "a link to a message of a moved project shows its status and opens it where the project is now",
  async () =>
    withTeam(
      async ({
        dir,
        owner,
        browser,
        board,
        project,
        claude,
        post,
        restart,
      }) => {
        const root = path.dirname(path.dirname(board)),
          two = path.join(root, "two", ".board");
        mkdirSync(two, { recursive: true });
        writeFileSync(path.join(root, "two", "GOALS.md"), "# Two");
        for (const file of ["harness.json", "model-catalog.json"])
          copyFileSync(path.join(board, file), path.join(two, file));
        const { token } = await fetch(owner + "/api/board/page-token", {
          method: "POST",
          headers: { origin: owner },
        }).then((r) => r.json());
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
        const far = randomUUID();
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
            const now = await fetch(
              owner + "/api/rays/" + ws + "/chats/" + chat,
            ).then((r) => r.json());
            if (!now.busy) return chat;
            await Bun.sleep(60);
          }
          throw Error("Worker still busy");
        };
        const save = (
          folder: string,
          chat: string,
          id: string,
          text: string,
          events: object[],
        ) => {
          const turns = path.join(folder, "harness", "chats", chat, "turns"),
            at = new Date().toISOString();
          writeFileSync(
            path.join(turns, id + ".json"),
            JSON.stringify({
              id,
              at,
              text,
              answer: text + " answer",
              endedAt: at,
            }),
          );
          writeFileSync(
            path.join(turns, id + ".jsonl"),
            events.map((e) => JSON.stringify(e)).join(String.fromCharCode(10)) +
              String.fromCharCode(10),
          );
        };
        const demoChat = await start("team", post, project),
          farChat = await start("two", postTwo, far),
          farTurn = randomUUID(),
          source = randomUUID(),
          old = "/board/p/two?project=" + far + "#turn-" + farTurn;
        save(two, farChat, farTurn, "Far request", [
          {
            kind: "start",
            name: "run",
            title: "Look",
            id: "r",
            input: { command: "echo" },
          },
          { kind: "end", id: "r", output: "Far request output", failed: false },
        ]);
        save(board, demoChat, source, "Source", [
          {
            kind: "start",
            name: "workspace_message",
            title: "Send",
            id: "m",
            input: { text: "Request far" },
          },
          {
            kind: "end",
            id: "m",
            output:
              "Sent to two · Far (turn " +
              farTurn +
              "); its agent started a turn. Opens at " +
              old +
              ".",
            failed: false,
          },
        ]);
        const before = process.env.APETOWN_HOME;
        process.env.APETOWN_HOME = path.join(dir, "data");
        try {
          moveProject(root, "two", far, "team");
        } finally {
          if (before === undefined) delete process.env.APETOWN_HOME;
          else process.env.APETOWN_HOME = before;
        }
        await restart();

        const tab = await browser.newPage();
        tab.setDefaultTimeout(12000);
        tab.on("pageerror", (e) => console.error(String(e)));
        await tab.setViewport({ width: 1320, height: 820 });
        await tab.goto(owner + "/board/p/team?project=" + project, {
          waitUntil: "domcontentloaded",
        });
        await tab.locator("[data-open-list=messages]").click();
        const link = "#turn-" + source + " a[data-produced-message]";
        await tab.waitForSelector(link, { visible: true });
        await tab.$eval(link, (e) => e.scrollIntoView({ block: "center" }));
        await tab.waitForFunction(
          (q: string) =>
            document.querySelector(q + " [data-sent-status]")?.textContent ===
            "Replied",
          {},
          link,
        );
        await tab.click(link);
        await tab.waitForFunction(
          () =>
            !document.getElementById("panel")!.hidden &&
            (document.getElementById("pbody")?.textContent ?? "").includes(
              "Far request output",
            ),
        );
        console.log(
          "Sent to link with the old workspace: Replied, details opened in place",
        );

        // The same message by a link that names only the old workspace.
        await tab.goto("about:blank");
        await tab.goto(owner + "/board/p/two#turn-" + farTurn, {
          waitUntil: "domcontentloaded",
        });
        await tab.waitForFunction(
          (turn: string) =>
            location.pathname === "/board/p/team" &&
            !!document.getElementById("turn-" + turn),
          {},
          farTurn,
        );
        const at = new URL(tab.url());
        expect(at.searchParams.get("project")).toBe(far);
        expect(at.hash).toBe("#turn-" + farTurn);
        console.log(
          "Link with only the old workspace opened " +
            at.pathname +
            at.search +
            at.hash,
        );
        await tab.close();
      },
    ),
  120000,
);
