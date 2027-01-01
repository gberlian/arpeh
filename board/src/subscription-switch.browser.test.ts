import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";

const now = Math.round(Date.now() / 1000),
  reset = now + 7200,
  week = now + 2 * 86_400;
/** Stands in for ChatGPT: its usage address and its model list. */
const fakeGPT = `const real = globalThis.fetch;
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!/^https:\\/\\/(api\\.openai|chatgpt)\\.com\\//.test(url)) return real(input, init);
  if (url.endsWith("/wham/usage")) return Response.json({ plan_type: "plus", rate_limit: {
    primary_window: { used_percent: 56, limit_window_seconds: 18000, reset_at: ${reset} },
    secondary_window: { used_percent: 57, limit_window_seconds: 604800, reset_at: ${week} } } });
  if (url.includes("/models")) return Response.json({ models: [{ slug: "gpt-6.3-astra", display_name: "gpt-6.3-astra", visibility: "list", supported_in_api: true }], data: [{ id: "gpt-6.3-astra" }] });
  return new Response("{}", { status: 404 });
}, { preconnect() {} });`;
const limits = (percent: number) =>
  JSON.stringify({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      unifiedWindows: {
        five_hour: {
          utilization: percent / 100,
          resetsAt: reset,
          status: "allowed",
        },
        seven_day: {
          utilization: (percent + 1) / 100,
          resetsAt: week,
          status: "allowed",
        },
      },
    },
  });
/** The saved subscription "silent" is signed in but reports no quota. */
const FAKE_CLAUDE = `#!/bin/sh
if [ "$1 $2" = "auth login" ]; then
  echo "open https://sign-in.example.test/start now"; read code
  echo '{"claudeAiOauth":{"refreshToken":"fixture"}}' > "$CLAUDE_CONFIG_DIR/.credentials.json"; exit 0
fi
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
cat > /dev/null
case "$CLAUDE_CONFIG_DIR" in
  *claude-silent) ;;
  *claude-backup) echo '${limits(34)}';;
  *) echo '${limits(12)}';;
esac
echo '{"type":"result","is_error":false,"result":"ok","structured_output":{"text":"ok","calls":[]}}'
`;

test(
  "on a page without a chat the quota label follows a switch between Claude and ChatGPT, a reading that could not be repeated says so, and a subscription signed in there shows its use",
  async () =>
    withTeam(
      async ({ owner, browser, project }) => {
        const page = await browser.newPage(),
          errors: string[] = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.goto(owner + "/board/p/team?project=" + project, {
          waitUntil: "domcontentloaded",
        });
        const shows = (text: string) =>
          page.waitForFunction(
            (want) =>
              document.getElementById("subscription-quota")?.textContent ===
              want,
            { timeout: 20_000 },
            text,
          );
        const GPT = "5h 56% · week 57%",
          CLAUDE = "5h 34% · week 35%";
        await shows(GPT);
        await page.evaluate(() => {
          const label = document.getElementById("subscription-quota")!,
            seen: string[] = ((window as any).seen = []);
          new MutationObserver(() => {
            if (seen.at(-1) !== label.textContent)
              seen.push(label.textContent!);
          }).observe(label, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        });
        await page.click("#subscription-quota");
        const pick = async (value: string, label: string) => {
          const choice = `#workspace-subscriptions input[value="${value}"]:not([disabled])`;
          await page.waitForSelector(choice);
          await page.evaluate(() => {
            (window as any).seen.length = 0;
          });
          await page.$eval(choice, (e) => (e as HTMLInputElement).click());
          await shows(label);
          // A late answer for the previous subscription would replace it here.
          await Bun.sleep(1500);
          return page.evaluate(() => (window as any).seen as string[]);
        };
        const cleared = "5h … · week …";
        expect(await pick("claude:backup", CLAUDE)).toEqual([cleared, CLAUDE]);
        expect(await pick("chatgpt", GPT)).toEqual([cleared, GPT]);
        await page.waitForFunction(() =>
          document
            .querySelector(
              '#workspace-subscriptions label:has([value="claude:silent"])',
            )
            ?.textContent?.includes("Could not read it again · last read "),
        );
        // One signed in here shows its own use without a click on Refresh usage.
        const press = async (selector: string) => {
          await page.waitForSelector(selector);
          await page.$eval(selector, (e) => (e as HTMLElement).click());
        };
        const signIn = "#subscription-window .subscription-signin ";
        await press("#workspace-add-subscription:not([disabled])");
        await press('#subscription-window [data-add-provider="claude"]');
        await page.waitForSelector(signIn + "input[name=code]");
        await page.type(signIn + "input[name=code]", "made-up");
        await press(signIn + "button[type=submit]");
        const listed = () =>
          page.$$eval("#workspace-subscriptions .subscription-pick", (rows) =>
            rows.map((row) => row.textContent!),
          );
        for (let i = 0; i < 100 && (await listed()).length < 5; i++)
          await Bun.sleep(100);
        const own = async () =>
          (await listed()).filter((row) => row.includes("5h 12% used")).length;
        for (let i = 0; i < 80 && (await own()) < 2; i++) await Bun.sleep(100);
        console.log(await listed());
        expect(await own()).toBe(2);
        expect(errors).toEqual([]);
      },
      {
        prepare: (dir) => {
          const data = path.join(dir, "data"),
            codex = path.join(dir, "home", ".codex"),
            file = path.join(dir, "fake-gpt.ts"),
            email = "gpt@example.test",
            write = (f: string, v: unknown) =>
              writeFileSync(f, JSON.stringify(v));
          for (const folder of [
            codex,
            path.join(data, "subscriptions", "claude-silent"),
          ])
            mkdirSync(folder, { recursive: true });
          if (process.platform === "linux")
            write(
              path.join(
                data,
                "subscriptions",
                "claude-silent",
                ".credentials.json",
              ),
              { claudeAiOauth: { refreshToken: "fixture" } },
            );
          writeFileSync(path.join(dir, "bin", "claude"), FAKE_CLAUDE, {
            mode: 0o755,
          });
          writeFileSync(file, fakeGPT);
          write(path.join(codex, "auth.json"), {
            tokens: {
              id_token:
                "x." +
                Buffer.from(JSON.stringify({ email })).toString("base64url") +
                ".x",
              access_token: "fixture",
              account_id: "fixture",
            },
          });
          write(path.join(data, "chatgpt-plan", "profile.json"), {
            scope: "chatgpt.tokens.use.direct",
            expiry: Date.now() + 3_600_000,
            access: "fixture",
            email,
          });
          write(path.join(data, "subscriptions", "state.json"), {
            accounts: [
              { provider: "claude", id: "backup" },
              { provider: "claude", id: "silent" },
            ],
            active: {},
          });
          const held = {
            key: "five_hour",
            label: "5-hour",
            percent: 40,
            resetsAt: reset * 1000,
            status: "allowed",
          };
          write(path.join(dir, "usage.json"), {
            silent: {
              at: Date.now() - 600_000,
              status: "allowed",
              windows: [held],
              fiveHour: held,
              weekly: null,
              extraUsage: { inUse: false, status: "rejected", reason: null },
            },
          });
          return {
            BUN_OPTIONS: "--preload=" + file,
            APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
          };
        },
      },
    ),
  120_000,
);
