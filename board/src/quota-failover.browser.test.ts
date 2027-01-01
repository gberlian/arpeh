import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";

const shots = process.env.QUOTA_SHOTS,
  SONNET = "claude-sonnet-5-6";
if (shots) mkdirSync(shots, { recursive: true });
const resets = Math.round(Date.now() / 1000) + 3 * 86_400;
/** Stands in for ChatGPT in the board and its agents: it asks for one command, then is out of quota for three days. */
const fakeGPT = (step: string) => `const real = globalThis.fetch;
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!/^https:\\/\\/(api\\.openai|chatgpt)\\.com\\//.test(url)) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  if (String(init.body).includes("function_call_output")) return Response.json({ error: { code: "usage_limit_reached", resets_at: ${resets} } }, { status: 429 });
  const item = { type: "function_call", id: "f", call_id: "call_1", namespace: "apetown", name: "run", arguments: ${JSON.stringify(JSON.stringify({ description: "Do the one step", command: "echo did-the-step | tee -a " + step }))} };
  return new Response([{ type: "response.output_item.done", output_index: 0, item }, { type: "response.completed", response: { status: "completed", output: [item], usage: { input_tokens: 10, output_tokens: 5 } } }]
    .map(e => "event: " + e.type + "\\ndata: " + JSON.stringify(e) + "\\n\\n").join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;
const FAKE_CLAUDE = `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
case "$*" in *claude-sonnet*) model=sonnet;; *) model=opus;; esac
cat > "$HOME/prompt-$model"
if [ -f "$HOME/claude-out" ]; then cat "$HOME/claude-out"; echo '{"type":"result","is_error":true,"result":"usage limit reached"}'; exit 1; fi
echo '{"type":"result","is_error":false,"result":"ok","structured_output":{"text":"answered by '$model'","calls":[]}}'
`;

test(
  "a turn out of quota goes on with another provider, and only when nothing has quota do messages wait, with Switch model and Stop",
  async () =>
    withTeam(
      async ({ owner, browser, dir, project, gpt, claude, post, restart }) => {
        const home = path.join(dir, "home"),
          steps = path.join(dir, "steps"),
          out = path.join(home, "claude-out"),
          reading = path.join(dir, "usage.json");
        writeFileSync(path.join(dir, "bin", "claude"), FAKE_CLAUDE, {
          mode: 0o755,
        });
        const card = randomUUID(),
          branch = owner + `/board/p/team?project=${project}&card=${card}`;
        expect(
          (
            await post(`/projects/${project}/tasks`, {
              id: card,
              name: "Archive branch",
              text: "Archive the selected branch",
            })
          ).ok,
        ).toBe(true);
        const chat = await post(`/projects/${project}/topics`, { card }).then(
            (r) => r.json(),
          ),
          api = owner + "/api/rays/team/chats/" + chat.id;
        expect(chat.id).toBeTruthy();
        const view = () => fetch(api).then((r) => r.json()) as Promise<any>;
        const send = async (text: string, more: object = {}) => {
          const id = randomUUID();
          expect(
            (await post("/chats/" + chat.id, { id, text, ...more })).ok,
          ).toBe(true);
          return id;
        };
        const until = async (what: string, ready: (v: any) => unknown) => {
          for (let i = 0; i < 200; i++) {
            const v = await view();
            if (ready(v)) return v;
            await Bun.sleep(100);
          }
          const v = await view();
          throw Error(
            "Never happened: " +
              what +
              " " +
              JSON.stringify({
                busy: v.busy,
                quotaWait: v.quotaWait,
                waiting: v.waiting,
                turns: v.turns.map((t: any) => [
                  t.text,
                  t.model,
                  t.answer,
                  t.error,
                ]),
              }),
          );
        };
        const answered = (id: string, by: string) =>
          until(by + " answers", (v) =>
            v.turns
              .find((t: any) => t.id === id)
              ?.answer?.includes("answered by " + by),
          );
        const claudeOut = (yes: boolean) => {
          if (yes)
            writeFileSync(
              out,
              JSON.stringify({
                type: "rate_limit_event",
                rate_limit_info: {
                  status: "rejected",
                  unifiedWindows: {
                    five_hour: {
                      utilization: 1,
                      status: "rejected",
                      resetsAt: resets + 86_400,
                    },
                  },
                },
              }) + "\n",
            );
          else {
            rmSync(out, { force: true });
            rmSync(reading, { force: true });
          }
        };
        const page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(12_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        const shot = async (name: string) => {
          if (shots)
            await page.screenshot({
              path: path.join(shots, name + ".png") as `${string}.png`,
            });
        };
        await page.setViewport({ width: 1920, height: 800 });

        // ChatGPT runs out after one finished step, with a Claude message behind it.
        const first = await send("Do the one step, then report"),
          behind = await send("And a question for Claude", {
            once: true,
            model: claude,
          });
        const moved = (await answered(first, "opus")).turns.find(
          (t: any) => t.id === first,
        );
        expect(moved.switched).toMatchObject({
          from: { model: gpt },
          fromName: gpt,
          toName: claude,
          until: resets * 1000,
        });
        expect(moved.model).toBe(claude);
        expect(readFileSync(steps, "utf8")).toBe("did-the-step\n");
        expect((await answered(behind, "opus")).model).toBe(gpt);
        await page.goto(branch, {
          waitUntil: "domcontentloaded",
        });
        const line = await page
          .waitForSelector("#turn-" + first + " [data-model-switched]", {
            visible: true,
          })
          .then((el) => el!.evaluate((e) => e.textContent!));
        expect(line).toStartWith(
          "Switched to " +
            claude +
            ": a subscription for " +
            gpt +
            " is out of quota until ",
        );
        console.log(line);
        expect(await page.$$("[data-model-switched]")).toHaveLength(1);
        await shot("switched");

        // Nothing has quota: the chat is free, both messages wait in order and the page says until when.
        claudeOut(true);
        const second = await send("Do another step"),
          third = await send("Another question for Claude", {
            once: true,
            model: claude,
          });
        const waiting = await until(
          "both wait",
          (v) => !v.busy && v.waiting.filter((w: any) => w.quota).length === 2,
        );
        expect(waiting.waiting.map((w: any) => [w.id, w.model])).toEqual([
          [second, gpt],
          [third, claude],
        ]);
        expect(waiting.quotaWait).toMatchObject({
          resetsAt: resets * 1000,
          count: 2,
        });
        // The page can show the first waiting message before it hears of the second.
        await page.waitForSelector("[data-quota-wait]", { visible: true });
        const both = await page.waitForFunction(() => {
          const text =
            document.querySelector("[data-quota-wait] p")?.textContent ?? "";
          return text.includes("2 messages") && text;
        });
        const notice = String(await both.jsonValue());
        expect(notice).toStartWith(
          "Waiting for quota. 2 messages wait. Next reset: ",
        );
        expect(notice).toContain("switch automatically");
        console.log(notice);
        await page.waitForFunction(
          () =>
            document.querySelectorAll("[data-quota-model] option").length > 1,
        );
        await shot("waiting");
        await page.setViewport({ width: 390, height: 844 });
        await page.goto(branch, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("[data-quota-stop]", { visible: true });
        await page.$eval("[data-quota-wait]", (e) =>
          e.scrollIntoView({ block: "center" }),
        );
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await shot("waiting-phone");
        await page.setViewport({ width: 1920, height: 800 });
        await page.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        const noticeOnCard = await page
          .waitForSelector("[data-card-quota]", { visible: true })
          .then((el) => el!.evaluate((e) => e.textContent!));
        expect(noticeOnCard).toStartWith("Out of quota until ");
        console.log(noticeOnCard);
        await shot("card");

        // Switch model: both run on the chosen model; the chat keeps its own.
        claudeOut(false);
        await page.goto(branch, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#chat-text", { visible: true });
        await page.waitForFunction(
          () =>
            document.querySelectorAll("[data-quota-model] option").length > 1,
        );
        await page.select("[data-quota-model]", SONNET);
        await page.click("[data-quota-switch]");
        await answered(second, "sonnet");
        expect((await answered(third, "sonnet")).model).toBe(gpt);
        await page.waitForFunction(
          () => !document.querySelector("[data-quota-wait]"),
        );

        // Stop: the message stays in the chat as stopped and never runs, also when there is quota again.
        claudeOut(true);
        const fourth = await send("Never mind this one");
        await page.waitForSelector("[data-quota-stop]", { visible: true });
        await page.click("[data-quota-stop]");
        await until(
          "it is stopped",
          (v) =>
            !v.waiting.length &&
            v.turns.find((t: any) => t.id === fourth)?.error ===
              "Stopped by the owner while it waited for quota.",
        );
        claudeOut(false);
        const last = await send("Go on");
        const end = await answered(last, "opus");
        expect(end.turns.find((t: any) => t.id === fourth)).toMatchObject({
          stopped: { by: "owner" },
        });
        expect(readFileSync(steps, "utf8")).toBe("did-the-step\n");
        expect(existsSync(out)).toBe(false);
        // Same subscription settings, same GPT reset three days away. A fresh
        // board scan sees Claude return and drains the queue without a click.
        const stopped = end.turns.find((t: any) => t.id === fourth);
        expect(stopped.answer).toBeUndefined();
        await page.close();
        claudeOut(true);
        const parked = await send("Resume me automatically");
        await until("parked", (v) => !v.busy && v.quotaWait?.count === 1);
        const next = await send("Start after the parked request");
        await until("both held", (v) => v.quotaWait?.count === 2);
        claudeOut(false);
        await restart();
        const resumed = await answered(next, "opus");
        const replies = resumed.turns.filter((t: any) =>
          [parked, next].includes(t.id),
        );
        expect(replies.map((t: any) => t.id)).toEqual([parked, next]);
        for (const reply of replies) {
          expect(reply.answer).toContain("answered by opus");
          expect(reply.switched).toMatchObject({
            from: { model: gpt },
            until: resets * 1000,
          });
        }
        expect(resumed.quotaWait).toBeUndefined();
        expect(resumed.waiting).toEqual([]);
        expect(resumed.model).toBe(gpt);
        expect(readFileSync(steps, "utf8")).toBe("did-the-step\n");
        console.log(
          "Both held messages answered in order on Claude before the GPT reset; the branch still prefers GPT.",
        );
        expect(errors).toEqual([]);
      },
      {
        claude: [SONNET],
        prepare: (dir) => {
          const file = path.join(dir, "fake-gpt.ts");
          writeFileSync(file, fakeGPT(path.join(dir, "steps")));
          return {
            BUN_OPTIONS: "--preload=" + file,
            APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
          };
        },
      },
    ),
  120_000,
);
