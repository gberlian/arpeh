// Owner 25 Dec: Refresh models showed 6 models and told the owner to update Claude Code.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

const own = ["claude-opus-5-6", "claude-sonnet-5-6"],
  backup = [
    "claude-opus-5-6",
    "claude-opus-5-5",
    "claude-haiku-5-5",
    "claude-fable-5-2",
  ],
  second = ["gpt-6.3-astra", "gpt-6-luna"];
const said = (ids: string[]) =>
  JSON.stringify({
    type: "control_response",
    response: {
      request_id: "apetown-models",
      subtype: "success",
      response: {
        models: ids.map((id) => ({
          value: id,
          resolvedModel: id,
          displayName: id,
        })),
      },
    },
  });

test(
  "refresh models lists every model of each signed-in Claude and ChatGPT subscription and names no Claude Code version",
  () =>
    withTeam(
      async ({ browser, owner, post }) => {
        const data = (await post("/model", { refresh: true }).then((r) =>
          r.json(),
        )) as any;
        const ids = data.lists.map((s: any) => [
          s.provider,
          s.models.map((m: any) => m.id),
        ]);
        expect(ids).toContainEqual(["Claude", own]);
        expect(ids).toContainEqual(["Claude", backup]);
        expect(ids).toContainEqual(["ChatGPT", second]);
        // The fixture cannot reach ChatGPT for this one: its last list stays.
        expect(ids).toContainEqual(["ChatGPT", ["gpt-6.3-astra"]]);
        expect(ids).toHaveLength(4);
        expect(JSON.stringify(data)).not.toMatch(/claude code/i);
        const page = await browser.newPage();
        page.setDefaultTimeout(15_000);
        await page.setViewport({ width: 1320, height: 900 });
        await page.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#parallel-model:not(:disabled)");
        await page.$eval("#open-workspace-settings", (e) =>
          (e as HTMLElement).click(),
        );
        await page.$eval("#settings-subscriptions-tab", (e) =>
          (e as HTMLElement).click(),
        );
        await page.waitForSelector("#workspace-refresh-models", {
          visible: true,
        });
        await page.$eval("#workspace-refresh-models", (e) =>
          (e as HTMLButtonElement).click(),
        );
        await page.waitForSelector("#workspace-model-lists dt", {
          visible: true,
        });
        const shown = await page.$$eval("#workspace-model-lists dd", (els) =>
          els.map((e) => e.textContent ?? ""),
        );
        expect(shown).toHaveLength(4);
        expect(
          await page.$eval(
            "#workspace-model-tools output",
            (e) => e.textContent,
          ),
        ).toContain("7 models");
        expect(
          await page.$eval("#settings-subscriptions", (e) => e.textContent),
        ).not.toMatch(/claude code/i);
        if (process.env.MODEL_SHOTS) {
          await page.$eval("#workspace-model-lists", (e) =>
            e.scrollIntoView({ block: "center" }),
          );
          await page.screenshot({
            path: (process.env.MODEL_SHOTS +
              "/refresh-desktop.png") as `${string}.png`,
          });
          await page.setViewport({ width: 390, height: 844 });
          await Bun.sleep(200);
          await page.$eval("#workspace-model-lists", (e) =>
            e.scrollIntoView({ block: "center" }),
          );
          await page.screenshot({
            path: (process.env.MODEL_SHOTS +
              "/refresh-phone.png") as `${string}.png`,
          });
        }
        await page.close();
      },
      {
        prepare: (dir) => {
          const bin = path.join(dir, "bin"),
            data = path.join(dir, "data", "subscriptions");
          writeFileSync(
            path.join(bin, "claude"),
            `#!/bin/sh\nif [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi\ncat >/dev/null\nif [ -z "$CLAUDE_CONFIG_DIR" ]; then echo '${said(own)}'; else echo '${said(backup)}'; fi\n`,
            { mode: 0o755 },
          );
          const file = path.join(dir, "models.ts");
          writeFileSync(
            file,
            `const real=fetch;globalThis.fetch=Object.assign(async (u,init)=>{
    if (String(u).startsWith('https://chatgpt.com/backend-api/codex/models') && new Headers(init.headers).get('Authorization')==='Bearer device') return Response.json({models:${JSON.stringify(second.map((slug) => ({ slug, visibility: "list" })))}});
    if (String(u).startsWith('https://chatgpt.com/') || String(u).startsWith('https://api.openai.com/')) return new Response('',{status:403});
    return real(u,init);
  },{preconnect(){}});`,
          );
          mkdirSync(path.join(data, "codex-second"), { recursive: true });
          writeFileSync(
            path.join(data, "codex-second", "auth.json"),
            JSON.stringify({
              tokens: { refresh_token: "fixture", access_token: "device" },
            }),
          );
          writeFileSync(
            path.join(data, "state.json"),
            JSON.stringify({
              accounts: [
                { provider: "claude", id: "backup" },
                { provider: "codex", id: "second" },
              ],
              active: {},
            }),
          );
          return { BUN_OPTIONS: "--preload=" + file };
        },
      },
    ),
  60_000,
);
