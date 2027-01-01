import { test, expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openLog, withTeam } from "./shared-chat-fixture";

// Real workspace → project_message → project worker. Only provider responses are fixtures.
const opus = "claude-opus-5-6",
  sonnet = "claude-sonnet-5-6";
const prepare = (dir: string) => {
  const file = (name: string, value: unknown) => {
    const f = path.join(dir, name);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(value));
  };
  const accounts = ["foreign", "blocked", "backup", "first"].map((id) => ({
    provider: "claude",
    id,
    ...(id === "foreign" ? { workspace: "other" } : {}),
  }));
  file("data/subscriptions/state.json", {
    accounts,
    active: { claude: "backup" },
  });
  for (const { id } of accounts)
    file(`data/subscriptions/claude-${id}/.credentials.json`, {
      claudeAiOauth: { refreshToken: "fixture" },
    });
  file("data/subscriptions/routing.json", {
    team: { claude: ["foreign", "first", "backup"], codex: ["own"] },
  });
  const catalog = {
    at: Date.now(),
    models: [opus, sonnet].map((id) => ({ id, name: id })),
  };
  file("workspaces/team/.board/model-catalog.json", {
    "claude-code:first": catalog,
    "claude-code:backup": catalog,
    "chatgpt-plan": {
      at: Date.now(),
      models: [{ id: "gpt-6.3-astra", name: "Astra" }],
    },
  });
  file("usage.json", {
    first: {
      at: Date.now(),
      windows: [
        { key: "seven_day_opus", percent: 100, resetsAt: Date.now() + 3600000 },
      ],
    },
  });
  const result = (text: string, calls: object[] = []) =>
    JSON.stringify({
      type: "result",
      is_error: false,
      result: text,
      structured_output: { text, calls },
    });
  const delegate = {
    name: "project_message",
    args: JSON.stringify({
      project: "Demo",
      text: "Check the slides",
      model: opus,
      thinking: "high",
    }),
  };
  writeFileSync(
    path.join(dir, "bin/claude"),
    `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}';exit;fi
cat >/dev/null
while [ "$#" -gt 0 ];do
 case "$1" in --model) model=$2;; --effort) effort=$2;; esac
 shift
done
case "$model" in
${sonnet})
 if [ ! -f "$HOME/sent" ]; then touch "$HOME/sent";echo '${result("Delegating", [delegate])}';else echo '${result("Sent.")}';fi;;
${opus})
 echo "\${CLAUDE_CONFIG_DIR##*/} $model $effort" >> "$HOME/asked"
 echo '${result("Slides checked.")}';;
*) echo '${result("ok")}';;
esac`,
    { mode: 0o755 },
  );
  // GPT is available but must not receive a request while an eligible Claude account has quota.
  const guard = path.join(dir, "guard.ts");
  writeFileSync(
    guard,
    `import {writeFileSync} from 'node:fs';const real=fetch;globalThis.fetch=Object.assign(async(u,i)=>{if(/^https:\\/\\//.test(String(u.url||u))){writeFileSync(process.env.HOME+'/unexpected','blocked');return new Response('blocked',{status:403})}return real(u,i)},{preconnect(){}})`,
  );
  return {
    BUN_OPTIONS: "--preload=" + guard,
    APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
  };
};

test(
  "a delegated Opus high request keeps Opus on another granted login and returns to the workspace preference on recovery",
  () =>
    withTeam(
      async ({ owner, agent, project, browser, post, dir, gpt }) => {
        const page = await browser.newPage();
        page.setDefaultTimeout(12000);
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 1420, height: 800 });
        const workspace = owner + "/board/p/team";
        const html = await fetch(workspace).then((r) => r.text());
        const token = JSON.parse(
          /id="board-page-data">([^<]+)/.exec(html)![1]!,
        ).token;
        const choice = await fetch(owner + "/api/board/subscriptions", {
          method: "POST",
          headers: {
            origin: owner,
            "x-decision-token": token,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            workspace: "team",
            action: "use",
            provider: "claude",
            account: "first",
          }),
        }).then((r) => r.json());
        expect(choice.choice.claude).toBe("first");
        const chat = await post("/projects/" + project + "/enable", {}).then(
          (r) => r.json(),
        );
        const ask = async (id: string, model: string) =>
          expect(
            (
              await post("/chats/" + id, {
                id: crypto.randomUUID(),
                once: true,
                model,
                effort: "high",
                text: "Review the presentation",
              })
            ).status,
          ).toBe(202);
        const completed = async (id: string, count: number) => {
          let d: any;
          for (let i = 0; i < 180; i++) {
            d = await fetch(owner + "/api/rays/team/chats/" + id).then((r) =>
              r.json(),
            );
            if (!d.busy && d.turns.length === count) return d;
            await Bun.sleep(90);
          }
          throw Error(
            "Waiting for reply: " +
              JSON.stringify(
                d.turns.map((t: any) => [t.model, t.answer, t.error]),
              ),
          );
        };
        await ask(agent.id, sonnet);
        const sent = (await completed(agent.id, 1)).turns[0];
        expect(sent.answer).toBe("Sent.");
        expect(sent.produced?.some((v: any) => v.kind === "message")).toBe(
          true,
        );
        const dest = await completed(chat.id, 1),
          t = dest.turns[0];
        expect(t.text).toBe("[Workspace agent] Check the slides");
        expect(t).toMatchObject({
          answer: "Slides checked.",
          model: opus,
          effort: "high",
          transport: "Claude",
          switchReason: "Subscription changed · quota reached",
        });
        expect(t.switched).toBeUndefined();
        expect(dest.model).toBe(gpt);
        const asked = () =>
          readFileSync(path.join(dir, "home/asked"), "utf8").trim().split("\n");
        expect(asked()).toEqual(["claude-backup " + opus + " high"]);
        const shot = async (name: string) => {
          if (process.env.PREFERRED_SHOTS)
            await page.screenshot({
              path: `${process.env.PREFERRED_SHOTS}/${name}.png`,
            });
        };
        await page.goto(workspace, { waitUntil: "domcontentloaded" });
        await page.locator(".page-tools:not([open]) > summary").click();
        await page.locator("[data-open-list=messages]").click();
        const badge = "#turn-" + sent.id + " [data-produced-message]";
        const line = badge + " [data-sent-route]";
        await page.waitForSelector(line + ":not(:empty)", { visible: true });
        expect(await page.$eval(line, (el) => el.textContent)).toBe(opus);
        await shot("sent");
        await page.goto(workspace + "?project=" + project, {
          waitUntil: "domcontentloaded",
        });
        await openLog(page);
        for (const width of [1420, 390]) {
          await page.setViewport({ width, height: 820 });
          const key = "#turn-" + t.id;
          await page.waitForSelector(key + " button[data-chat-turn]", {
            visible: true,
          });
          expect(await page.$$(key + " [data-model-switched]")).toHaveLength(0);
          const text = await page.$eval(
            key,
            (e) => (e as HTMLElement).innerText,
          );
          expect(text).toContain(opus);
          expect(text).not.toContain("Switched subscriptions");
          expect(text).not.toMatch(
            /Switched to |is out of quota|claude-backup|affinity/,
          );
          await shot("chat-" + width);
          await page.click(key + " button[data-chat-turn]");
          await page.waitForSelector("#pbody [data-switch-reason]", {
            visible: true,
          });
          expect(
            await page.$eval(
              "#pbody [data-switch-reason]",
              (e) => e.textContent,
            ),
          ).toContain("same model");
          await shot("details-" + width);
          await page.keyboard.press("Escape");
          await page.waitForSelector("#pbody [data-switch-reason]", {
            hidden: true,
          });
        }
        writeFileSync(path.join(dir, "usage.json"), "{}");
        await ask(chat.id, opus);
        const next = await completed(chat.id, 2);
        expect(asked()).toEqual([
          "claude-backup " + opus + " high",
          "claude-first " + opus + " high",
        ]);
        expect(next.model).toBe(gpt);
        expect(next.turns[1].switchReason).toContain("workspace preference");
        expect(existsSync(path.join(dir, "home/unexpected"))).toBe(false);
        expect(errors).toEqual([]);
      },
      { prepare },
    ),
  60000,
);
