import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { openLog, withTeam } from "./shared-chat-fixture";

// A delegated Opus request runs out of quota. The target has a named device
// account as well as the board plan and an old oauth configuration.
const until = Math.round(Date.now() / 1000) + 14400;
const prepare = (dir: string) => {
  const config = path.join(dir, "workspaces/team/.board"),
    bin = path.join(dir, "bin"),
    sub = path.join(dir, "data/subscriptions");
  const file = path.join(dir, "fake.ts");
  const write = (f: string, o: unknown) => {
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(o));
  };
  write(path.join(config, "harness.json"), {
    provider: "codex",
    auth: "oauth",
    model: "gpt-6.3-astra",
    workflow: "delivery",
  });
  write(path.join(sub, "state.json"), {
    accounts: [
      { id: "team-login", provider: "codex", workspace: "team" },
      { id: "backup", provider: "claude" },
    ],
    active: {},
    workspaces: { team: { codex: "team-login", claude: "own" } },
  });
  write(path.join(sub, "codex-team-login/auth.json"), {
    tokens: {
      access_token: "device",
      account_id: "team-fixture",
      refresh_token: "refresh",
    },
  });
  writeFileSync(
    path.join(bin, "codex"),
    `#!/bin/sh\ntouch "$HOME/unexpected-cli"\nexit 2\n`,
    { mode: 0o755 },
  );
  writeFileSync(
    path.join(bin, "claude"),
    `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}';exit;fi
cat >/dev/null
while [ "$#" -gt 0 ]; do
  case "$1" in --model) model=$2;; --effort) effort=$2;; esac
  shift
done
if [ "$model" = claude-opus-5-6 ]; then echo "\${CLAUDE_CONFIG_DIR##*/}:$model:$effort" >> "$HOME/claude-asked"; fi
if [ "$model" = claude-sonnet-5-6 ]; then echo '{"type":"result","is_error":false,"result":"ok","structured_output":{"text":"Slides ready.","calls":[]}}'; exit; fi
echo '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","unifiedWindows":{"seven_day_opus":{"utilization":1,"status":"rejected","resetsAt":${until}}}}}'
echo '{"type":"result","is_error":true,"result":"usage limit reached"}'
exit 1`,
    { mode: 0o755 },
  );
  writeFileSync(
    file,
    `import { appendFileSync } from 'node:fs';
  const real=globalThis.fetch;
  globalThis.fetch=Object.assign(async(u,init)=>{
    const url=String(u?.url ?? u);
    if(!/^https:\\/\\/(chatgpt|api\\.openai|auth\\.openai)\\.com/.test(url))return real(u,init);
    const h=new Headers(init.headers);
    if(h.get('Authorization')!=='Bearer device' || h.get('ChatGPT-Account-Id')!=='team-fixture') return new Response('wrong account',{status:403});
    if(url.includes('/models'))return Response.json({models:[{slug:'gpt-6.3-astra',display_name:'GPT-6.3-Astra',visibility:'list'}]});
    if(url!=='https://chatgpt.com/backend-api/codex/responses')return new Response('',{status:404});
    const body=JSON.parse(init.body);
    appendFileSync(process.env.HOME+'/asked',body.model+':'+body.reasoning?.effort+'\\n');
    const item=body.input.some(i=>i.type==='function_call_output')?{type:'message',role:'assistant',content:[{type:'output_text',text:'Slides ready.'}]}:{type:'function_call',id:'f1',call_id:'call_1',namespace:'apetown',name:'run',arguments:JSON.stringify({description:'Check the slide count',command:'echo 12'})};
    return new Response('data: '+JSON.stringify({type:'response.completed',response:{status:'completed',output:[item],usage:{input_tokens:12,output_tokens:5}}})+'\\n\\n');
  },{preconnect(){}});`,
  );
  return {
    BUN_OPTIONS: "--preload=" + file,
    APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
    ARPEH_TEST_CODEX: path.join(bin, "codex"),
  };
};
test(
  "a delegated Opus turn out of quota goes on with Sonnet and never with GPT, and a delegated GPT turn calls the workspace ChatGPT subscription directly, including the step after a tool",
  () =>
    withTeam(
      async ({ owner, post, browser, project, dir, claude, gpt, board }) => {
        const chat = await post("/projects/" + project + "/enable", {}).then(
            (r) => r.json(),
          ),
          SONNET = "claude-sonnet-5-6";
        const delegate = async (model: string) => {
          const id = crypto.randomUUID(),
            r = await post("/chats/" + chat.id, {
              id,
              text: "[Workspace agent] Check the slides",
              once: true,
              model,
              effort: "high",
            });
          expect(r.ok).toBe(true);
          for (let i = 0; i < 200; i++) {
            const d = await fetch(
                owner + "/api/rays/team/chats/" + chat.id,
              ).then((r) => r.json()),
              t = d.turns.find((v: any) => v.id === id);
            if (t?.error || t?.answer) return t;
            await Bun.sleep(100);
          }
          throw Error("No reply from " + model);
        };
        const moved = await delegate(claude),
          id = moved.id;
        expect(moved.error).toBeUndefined();
        expect(moved).toMatchObject({
          answer: "Slides ready.",
          model: SONNET,
          effort: "high",
          switched: {
            from: { model: claude, effort: "high" },
            until: until * 1000,
            limited: 2,
          },
        });
        expect(
          readFileSync(path.join(dir, "home/claude-asked"), "utf8")
            .trim()
            .split("\n"),
        ).toEqual([
          ":" + claude + ":high",
          "claude-backup:" + claude + ":high",
        ]);
        // Owner 1 Jan: a Claude request is never taken to GPT.
        expect(existsSync(path.join(dir, "home/asked"))).toBe(false);
        const own = await delegate(gpt);
        expect(own.error).toBeUndefined();
        expect(own).toMatchObject({
          answer: "Slides ready.",
          model: gpt,
          effort: "high",
          transport: "ChatGPT direct",
          auth: "chatgpt-plan",
        });
        expect(own.switched).toBeUndefined();
        expect(
          readFileSync(path.join(dir, "home/asked"), "utf8").trim().split("\n"),
        ).toEqual([gpt + ":high", gpt + ":high"]);
        const p = await browser.newPage();
        p.setDefaultTimeout(12000);
        await p.setViewport({ width: 1420, height: 780 });
        await p.goto(owner + "/board/p/team?project=" + project, {
          waitUntil: "domcontentloaded",
        });
        await openLog(p);
        const key = "#turn-" + id,
          direct = "#turn-" + own.id;
        await p.waitForSelector(key + " button[data-chat-turn]", {
          visible: true,
        });
        const text = (at: string) =>
          p.$eval(at, (el) => (el as HTMLElement).innerText);
        expect(await p.$$(key + " [data-model-switched]")).toHaveLength(0);
        expect(await text(key)).toMatch(/claude-sonnet-[\d-]+/);
        expect(await text(key)).not.toMatch(/Switched to |quota limits/);
        expect(await text(direct)).toContain("ChatGPT direct");
        expect(await text(direct)).not.toContain("Codex turn");
        if (process.env.DIRECT_SHOTS)
          await p.screenshot({
            path: `${process.env.DIRECT_SHOTS}/project.png`,
          });
        const details = async (at: string, ready: string) => {
          await p.$eval(at + " button[data-chat-turn]", (e) =>
            (e as HTMLElement).click(),
          );
          await p.waitForFunction(
            (ready) =>
              document.querySelector("#pbody")?.textContent?.includes(ready),
            {},
            ready,
          );
          const said = await p.$eval("#pbody", (el) => el.textContent!);
          expect(said).not.toMatch(/team-fixture|team-login|Bearer device/);
        };
        await details(direct, "ChatGPT direct");
        await details(key, "quota");
        await p.waitForSelector("#pbody [data-switch-reason]", {
          visible: true,
        });
        expect(await text("#pbody [data-switch-reason]")).toContain(
          ": quota limits blocked " + claude + " on 2 connections. Next reset:",
        );
        if (process.env.DIRECT_SHOTS)
          await p.screenshot({
            path: `${process.env.DIRECT_SHOTS}/details.png`,
          });
        // Read the destination status from another chat, not the original request's receipt.
        const source = crypto.randomUUID(),
          original = crypto.randomUUID();
        await post("/projects", {
          id: source,
          title: "Guide",
          repository: { kind: "new" },
        });
        const from = await post("/projects/" + source + "/enable", {}).then(
          (r) => r.json(),
        );
        const folder = path.join(board, "harness/chats", from.id, "turns");
        mkdirSync(folder, { recursive: true });
        const at = new Date().toISOString();
        writeFileSync(
          path.join(folder, original + ".json"),
          JSON.stringify({
            at,
            endedAt: at,
            id: original,
            text: "Ask the team",
            answer: "Sent.",
          }),
        );
        writeFileSync(
          path.join(folder, original + ".jsonl"),
          [
            {
              kind: "start",
              id: "1",
              name: "project_message",
              input: { project, text: "Check the slides" },
            },
            {
              kind: "end",
              id: "1",
              output: `Sent to Demo (turn ${id}). Requested ${claude} with high thinking for this request only.`,
            },
          ]
            .map((e) => JSON.stringify(e))
            .join("\n") + "\n",
        );
        await p.goto(owner + "/board/p/team?project=" + source, {
          waitUntil: "domcontentloaded",
        });
        await openLog(p);
        const badge = "#turn-" + original + " [data-produced-message]";
        const line = badge + " [data-sent-route]";
        await p.waitForSelector(line + ":not(:empty)", { visible: true });
        const textOnBadge = await p.$eval(badge, (el) => el.textContent!);
        expect(textOnBadge).toContain("Requested: " + claude);
        expect(textOnBadge).toContain("Replied");
        expect(await p.$eval(line, (el) => el.textContent)).toBe(SONNET);
        if (process.env.DIRECT_SHOTS)
          await p.screenshot({ path: `${process.env.DIRECT_SHOTS}/sent.png` });
        expect(existsSync(path.join(dir, "home/unexpected-cli"))).toBe(false);
      },
      { claude: ["claude-sonnet-5-6"], prepare },
    ),
  60000,
);
