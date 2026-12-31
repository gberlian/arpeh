/** Owner 24 Dec: a teammate without Codex must understand ChatGPT's one-time code, and an update must not lose the sign-in silently. */
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = process.env.CODE_SHOTS;
const idToken =
  "x." +
  Buffer.from(JSON.stringify({ email: "ann-gpt@example.test" })).toString(
    "base64url",
  ) +
  ".x";
/** Stands in for the real command: prints an address and a code, a new one each time, and waits to be approved. */
const CODEX = `#!/bin/sh
[ "$1 $2" = "login --device-auth" ] || exit 1
echo run >> "$HOME/codex-runs"
echo "   https://auth.example.test/codex/device"
echo "   ABCD-1234$(wc -l < "$HOME/codex-runs" | tr -d ' ')"
n=0
while [ ! -f "$HOME/approve-codex" ] && [ $n -lt 300 ]; do sleep 0.1; n=$((n+1)); done
[ -f "$HOME/approve-codex" ] || exit 1
echo '{"tokens":{"refresh_token":"r","access_token":"a","id_token":"${idToken}"}}' > "$CODEX_HOME/auth.json"
`;

const env: Record<string, string> = {};
test(
  "the ChatGPT code window explains the code, and an expired or interrupted sign-in offers a new one",
  async () =>
    withTeam(
      async ({ ann, browser, origin, owner, dir, post, loginAs, restart }) => {
        const home = path.join(dir, "home"),
          data = path.join(dir, "data");
        writeFileSync(path.join(dir, "bin", "codex"), CODEX, { mode: 0o755 });
        const accounts = () =>
          JSON.parse(
            readFileSync(
              path.join(data, "subscriptions", "state.json"),
              "utf8",
            ),
          ).accounts.filter((a: any) => a.provider === "codex");
        const running = async () =>
          (
            (await fetch(owner + "/api/board/running-turns").then((r) =>
              r.json(),
            )) as any
          ).turns;
        const { people } = (await fetch(owner + "/api/rays/team/people").then(
          (r) => r.json(),
        )) as any;
        expect(
          (
            await post("/people", {
              action: "access",
              id: people.find((p: any) => p.name === "Ann").id,
              fullAccess: true,
            })
          ).status,
        ).toBe(200);
        loginAs(ann);
        const tab = await browser.newPage(),
          errors: string[] = [];
        tab.setDefaultTimeout(12_000);
        tab.on("pageerror", (e) => errors.push(String(e)));
        await tab.evaluateOnNewDocument(() => {
          (window as any).opened = [];
          window.open = ((url: string) => {
            (window as any).opened.push(String(url));
            return null;
          }) as typeof window.open;
          Object.defineProperty(navigator, "clipboard", {
            value: {
              writeText: async (text: string) => {
                (window as any).copied = text;
              },
            },
          });
        });
        const shot = async (name: string) => {
          if (shots) {
            mkdirSync(shots, { recursive: true });
            await tab.screenshot({
              path: path.join(shots, name + ".png") as `${string}.png`,
            });
          }
        };
        await tab.setViewport({ width: 1280, height: 800 });
        await tab.goto(origin + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await tab.waitForSelector("#parallel-model:not(:disabled)");
        await tab.waitForSelector("#subscription-quota", { visible: true });
        await tab.click("#subscription-quota");
        await tab.waitForSelector(
          "#workspace-add-subscription:not(:disabled)",
          { visible: true },
        );
        await tab.click("#workspace-add-subscription");
        await tab.waitForSelector("[data-add-provider=chatgpt]", {
          visible: true,
        });
        await tab.click("[data-add-provider=chatgpt]");
        const codeShown = (code: string) =>
          tab.waitForFunction(
            (c) =>
              document.querySelector("#subscription-window [data-device-code]")
                ?.textContent === c,
            {},
            code,
          );
        await codeShown("ABCD-12341");

        // Everything the person needs is in the window, and ChatGPT's page does not cover it before the code is read.
        const text = await tab.$eval(
          "#subscription-window .code-signin",
          (el) => (el as HTMLElement).innerText,
        );
        for (const part of [
          "The code expires at",
          "Copy the code.",
          "Open the ChatGPT sign-in page",
          "Sign in to your own ChatGPT account.",
          "Paste the code.",
          "Codex does not need to be installed",
          "code sign-in is turned off",
          "Settings, Security",
        ])
          expect(text).toContain(part);
        expect(await tab.evaluate(() => (window as any).opened)).toEqual([]);
        expect(
          await tab.$eval(
            ".code-signin a",
            (el) => (el as HTMLAnchorElement).href,
          ),
        ).toBe("https://auth.example.test/codex/device");
        expect(
          await tab.$eval("[data-device-code]", (el) =>
            parseFloat(getComputedStyle(el).fontSize),
          ),
        ).toBeGreaterThanOrEqual(24);
        await tab.click("[data-copy-code]");
        await tab.waitForFunction(
          () =>
            document.querySelector("[data-copy-code]")!.textContent ===
            "Copied",
        );
        expect(await tab.evaluate(() => (window as any).copied)).toBe(
          "ABCD-12341",
        );
        await tab.$eval(".code-signin", (el) =>
          el.scrollIntoView({ block: "center" }),
        );
        await shot("desktop-code");
        await tab.setViewport({ width: 390, height: 844 });
        await tab.$eval(".code-signin", (el) =>
          el.scrollIntoView({ block: "center" }),
        );
        await shot("phone-code");
        expect(
          await tab.$eval(
            "#subscription-window",
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
        ).toBe(true);

        // An update asks which turns are running; the open sign-in counts, so the restart waits for it.
        expect(await running()).toMatchObject([
          { ray: "team", chat: "sign-in" },
        ]);
        expect(accounts()).toHaveLength(1);

        // A restart that comes anyway is said plainly, and leaves no empty subscription behind.
        env.ARPEH_SIGN_IN_MS = "4000";
        await restart();
        const ended = (words: string) =>
          tab.waitForFunction(
            (w) =>
              document
                .querySelector("[data-code-ended]")
                ?.textContent?.includes(w),
            {},
            words,
          );
        await ended("the board restarted or its time ran out. Start it again.");
        await shot("phone-interrupted");
        expect(accounts()).toEqual([]);
        expect(await running()).toEqual([]);

        // A new code; it expires and offers another one.
        await tab.click("[data-new-code]");
        await codeShown("ABCD-12342");
        await ended("The code expired before the sign-in was finished.");
        await shot("phone-expired");
        expect(await running()).toEqual([]);
        writeFileSync(path.join(home, "approve-codex"), "");
        await tab.click("[data-new-code]");
        await tab.waitForFunction(() =>
          document
            .querySelector("#workspace-subscriptions")!
            .textContent!.includes("ann-gpt@example.test"),
        );
        expect(await tab.$(".code-signin")).toBeNull();
        expect(accounts()).toHaveLength(1);
        expect(accounts()[0].pending).toBeUndefined();
        expect(accounts()[0].workspace).toBe("team");
        await restart();
        expect(accounts()).toHaveLength(1);

        // The owner on another device gets the same code instead of a refusal.
        const script = `const s = await import(${JSON.stringify(path.join(import.meta.dir, "harness/subscriptions.ts"))}); const r = await s.startSubscriptionSignIn('codex', '', false); console.log(JSON.stringify(r)); s.cancelSubscriptionSignIn(r.attempt); await Bun.sleep(300); process.exit(0);`;
        const child = Bun.spawn([process.execPath, "-e", script], {
          env: {
            HOME: home,
            USERPROFILE: home,
            APETOWN_HOME: data,
            PATH: path.join(dir, "bin") + path.delimiter + process.env.PATH,
          },
          stdout: "pipe",
          stderr: "inherit",
        });
        expect(
          JSON.parse(await new Response(child.stdout).text()),
        ).toMatchObject({
          deviceCode: "ABCD-12344",
          url: "https://auth.example.test/codex/device",
          opensHere: false,
        });
        expect(errors).toEqual([]);
      },
      { prepare: () => env },
    ),
  90_000,
);
