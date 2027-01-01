// Owner 27 Dec: requests ChatGPT refused were lost without a reason. ChatGPT and Claude are simulated here; the board is real.
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openLog, withTeam } from "./shared-chat-fixture";

const shots = process.env.REFUSED_SHOTS,
  BACKUP = "gpt-6.3-sol";
if (shots) mkdirSync(shots, { recursive: true });
/** Answers as the file "mode" says and writes down every request it gets. */
const FAKE_GPT = `import { appendFileSync, readFileSync } from "node:fs";
const real = globalThis.fetch, home = process.env.HOME, end = String.fromCharCode(10);
const stream = (event) => new Response("data: " + JSON.stringify(event) + end + end, { headers: { "content-type": "text/event-stream" } });
const done = (item) => stream({ type: "response.completed", response: { status: "completed", output: [item], usage: { input_tokens: 10, output_tokens: 5 } } });
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const body = JSON.parse(init.body), mode = readFileSync(home + "/mode", "utf8");
  if (body.model === "gpt-6.3-sol") {
    appendFileSync(home + "/backup-asked", "asked" + end);
    return done({ type: "message", role: "assistant", content: [{ type: "output_text", text: "answered by the backup" }] });
  }
  appendFileSync(home + "/gpt-asked", mode + ":" + (body.reasoning?.effort ?? "none") + end);
  if (mode === "content") return stream({ type: "response.failed", response: { status: "failed", error: { code: "invalid_prompt", message: "This content is not allowed." } } });
  if (mode === "answer") return done({ type: "message", role: "assistant", content: [{ type: "output_text", text: "answered by GPT" }] });
  if (mode === "work" && !JSON.stringify(body.input).includes("function_call_output"))
    return done({ type: "function_call", id: "f", call_id: "call_1", namespace: "apetown", name: "run", arguments: JSON.stringify({ description: "Do the one step", command: "echo did-the-step >> " + home + "/steps" }) });
  return Response.json({ error: { code: "invalid_value", message: "Invalid value: test level." } }, { status: 400 });
}, { preconnect() {} });`;
// The board also starts Claude by itself, to list its models and to test the connection. Only the request of a reply carries an answer format.
const FAKE_CLAUDE = `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
cat > /dev/null
case "$*" in *--json-schema*) echo asked >> "$HOME/claude-asked";; esac
echo '{"type":"result","is_error":false,"result":"ok","structured_output":{"text":"answered by Claude","calls":[]}}'
`;

test(
  "a refused request goes once to another model, finished work is kept, refused content stops, and the chat says which",
  () =>
    withTeam(
      async ({ owner, browser, dir, project, gpt, board, post }) => {
        const home = path.join(dir, "home");
        writeFileSync(path.join(dir, "bin", "claude"), FAKE_CLAUDE, {
          mode: 0o755,
        });
        const chat = await post("/projects/" + project + "/enable", {}).then(
            (r) => r.json(),
          ),
          api = owner + "/api/rays/team/chats/" + chat.id;
        const lines = (name: string) => {
          try {
            return readFileSync(path.join(home, name), "utf8")
              .trim()
              .split("\n");
          } catch {
            return [];
          }
        };
        const asked = (name: string) =>
          lines("gpt-asked").filter((line) => line.startsWith(name + ":"))
            .length;
        const mode = (name: string) =>
          writeFileSync(path.join(home, "mode"), name);
        const ended = async (find: (t: any) => boolean) => {
          for (let i = 0; i < 250; i++) {
            const view = await fetch(api).then((r) => r.json()),
              turn = view.turns.find(find);
            if (!view.busy && (turn?.answer || turn?.error)) return turn;
            await Bun.sleep(100);
          }
          throw Error("The reply never ended.");
        };
        const send = async (text: string) => {
          const id = crypto.randomUUID(),
            sent = await post("/chats/" + chat.id, { id, text });
          expect(await sent.text().then((t) => (sent.ok ? "" : t))).toBe("");
          return ended((t) => t.id === id);
        };
        const page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(12_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 1440, height: 900 });
        const said = (turn: any, selector: string) =>
          page
            .waitForSelector("#turn-" + turn.id + " " + selector, {
              visible: true,
            })
            .then((el) => el!.evaluate((e) => e.textContent!.trim()));
        const shot = async (name: string) => {
          if (shots)
            await page.screenshot({
              path: path.join(shots, name + ".png") as `${string}.png`,
            });
        };

        // Refused before any work: once to the chosen model, once to another GPT model, never to Claude (owner 1 Jan).
        mode("refuse");
        const moved = await send("Check the build");
        expect(moved).toMatchObject({
          answer: "answered by the backup",
          model: BACKUP,
          switched: {
            from: { model: gpt },
            refused: {
              by: gpt,
              why: "Invalid value: test level. (HTTP 400, invalid_value)",
            },
          },
        });
        expect(asked("refuse")).toBe(1);
        expect(lines("backup-asked")).toHaveLength(1);
        expect(lines("claude-asked")).toEqual([]);
        await page.goto(owner + "/board/p/team?project=" + project);
        await openLog(page);
        const line = await said(moved, "[data-model-switched]");
        console.log(line);
        expect(line).toBe(
          "Switched to " +
            BACKUP +
            ": " +
            gpt +
            " refused this request before any work was done. Its reason: Invalid value: test level. (HTTP 400, invalid_value)",
        );
        await shot("before-work");

        // Refused after a finished step: it stops, nobody else is asked, and Continue does not repeat the step.
        mode("work");
        const stopped = await send("Do the one step, then report");
        console.log(stopped.error);
        expect(stopped.error).toBe(
          "ChatGPT refused this request (HTTP 400, invalid_value): Invalid value: test level. What was done before that is kept.",
        );
        expect(stopped.answer).toBeUndefined();
        expect(lines("steps")).toEqual(["did-the-step"]);
        expect(asked("work")).toBe(2);
        expect(lines("backup-asked")).toHaveLength(1);
        expect(lines("claude-asked")).toEqual([]);
        expect(await said(stopped, "[data-continue-turn]")).toBe("Continue");
        await shot("after-work");
        mode("answer");
        await page.click("#turn-" + stopped.id + " [data-continue-turn]");
        const went = await ended(
          (t) => t.text === "Continue" && t.id !== stopped.id,
        );
        expect(went.answer).toBe("answered by GPT");
        expect(lines("steps")).toEqual(["did-the-step"]);

        // Refused content: said so, asked once, never taken to another model.
        mode("content");
        const content = await send("Something it refuses");
        console.log(content.error);
        expect(content.error).toBe(
          "ChatGPT refused this request because of its content (invalid_prompt): This content is not allowed.",
        );
        expect(content.switched).toBeUndefined();
        expect(asked("content")).toBe(1);
        expect(lines("backup-asked")).toHaveLength(1);
        expect(lines("claude-asked")).toEqual([]);
        expect(await said(content, "[data-continue-turn]")).toBe("Retry");

        // A chat saved on Ultra runs on Maximum and says so once.
        const file = path.join(board, "harness/chats", chat.id, "chat.json");
        writeFileSync(
          file,
          JSON.stringify({
            ...JSON.parse(readFileSync(file, "utf8")),
            model: gpt,
            effort: "ultra",
          }),
        );
        mode("answer");
        const first = await send("Think hard"),
          again = await send("And once more");
        expect([first.effort, first.ultraAsMax, again.ultraAsMax]).toEqual([
          "max",
          "first",
          "again",
        ]);
        expect(lines("gpt-asked").slice(-2)).toEqual([
          "answer:max",
          "answer:max",
        ]);
        console.log(await said(first, "[data-ultra-as-max]"));
        await page.waitForSelector("#turn-" + again.id);
        expect(await page.$$("[data-ultra-as-max]")).toHaveLength(1);
        await shot("content-and-ultra");
        expect(errors).toEqual([]);
      },
      {
        gpt: [BACKUP],
        prepare: (dir) => {
          const file = path.join(dir, "fake-gpt.ts");
          writeFileSync(file, FAKE_GPT);
          return {
            BUN_OPTIONS: "--preload=" + file,
            APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
          };
        },
      },
    ),
  120_000,
);
