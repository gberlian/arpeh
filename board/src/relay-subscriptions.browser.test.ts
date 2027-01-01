// Owner 25 Dec: two custom URLs, one for Claude and one for GPT, next to the board's own subscriptions.
import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fakeRelay } from "./custom-url-fixture.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = process.env.RELAY_SHOTS,
  CLAUDE_URL = "url-aaaaaaaa",
  GPT_URL = "url-bbbbbbbb",
  resets = Date.now() + 3 * 86_400_000;
if (shots) mkdirSync(shots, { recursive: true });
const relays = () => ({
  claude: fakeRelay("key-claude", ["claude-opus-5-6"]),
  gpt: fakeRelay("key-gpt", ["gpt-6.3-astra"]),
});
/** Both relays are saved and the board's own ChatGPT connection has used up its week. */
const prepare =
  (r: ReturnType<typeof relays>, harness?: object) => (dir: string) => {
    const folder = path.join(dir, "data", "subscriptions"),
      row = (
        id: string,
        name: string,
        url: string,
        key: string,
        model: string,
      ) => ({
        id,
        name,
        url,
        key,
        addedAt: new Date().toISOString(),
        checkedAt: Date.now(),
        models: [{ id: model, name: model }],
      });
    mkdirSync(path.join(folder, "limits"), { recursive: true });
    writeFileSync(
      path.join(folder, "custom-urls.json"),
      JSON.stringify([
        row(
          CLAUDE_URL,
          "Relay Claude",
          r.claude.url,
          "key-claude",
          "claude-opus-5-6",
        ),
        row(GPT_URL, "Relay ChatGPT", r.gpt.url, "key-gpt", "gpt-6.3-astra"),
      ]),
    );
    writeFileSync(
      path.join(
        folder,
        "limits",
        "codex-" +
          createHash("sha256").update("plan").digest("hex").slice(0, 24) +
          ".json",
      ),
      JSON.stringify({ until: resets, at: Date.now() }),
    );
    if (harness)
      writeFileSync(
        path.join(dir, "workspaces", "team", ".board", "harness.json"),
        JSON.stringify(harness),
      );
    return {} as Record<string, string>;
  };

test("with the board ChatGPT out of quota a GPT chat turn is answered through the custom URL", async () => {
  const r = relays();
  try {
    await withTeam(
      async ({ owner, project, gpt, post }) => {
        const chat = (await post("/projects/" + project + "/enable", {}).then(
            (x) => x.json(),
          )) as any,
          id = randomUUID();
        expect(
          (await post("/chats/" + chat.id, { id, text: "Print the marker." }))
            .ok,
        ).toBe(true);
        let turn: any;
        for (let i = 0; i < 200 && !turn?.answer && !turn?.error; i++) {
          await Bun.sleep(100);
          turn = (
            (await fetch(owner + "/api/rays/team/chats/" + chat.id).then((x) =>
              x.json(),
            )) as any
          ).turns.find((t: any) => t.id === id);
        }
        expect(turn).toMatchObject({
          answer: "The command printed CUSTOM-URL-42.",
          model: gpt,
        });
        expect(turn.switched).toBeUndefined();
        expect(
          r.gpt.seen.filter((s) => s.path === "/v1/responses").length,
        ).toBeGreaterThan(1);
        expect(r.claude.seen.filter((s) => s.path === "/v1/messages")).toEqual(
          [],
        );
      },
      { prepare: prepare(r) },
    );
  } finally {
    r.claude.stop();
    r.gpt.stop();
  }
}, 38_000);

test("the model menu lists models only and the quota meter opens subscriptions", async () => {
  const r = relays();
  try {
    await withTeam(
      async ({ owner, ann, browser }) => {
        const page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(12_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 1280, height: 860 });
        const rows = async () => {
          await page.goto(owner + "/board/p/team", {
            waitUntil: "domcontentloaded",
          });
          await page.waitForSelector(
            "#parallel-model:not(:disabled) optgroup option",
          );
          expect(
            await page.$$eval("#parallel-model optgroup", (els) =>
              els.map((el) => el.label),
            ),
          ).toEqual(["Claude", "GPT"]);
          const options = await page.$$eval("#parallel-model option", (els) =>
            els.map((el) => [el.value, el.textContent]),
          );
          expect(JSON.stringify(options)).not.toMatch(/relay|@|subscription/i);
          return options;
        };
        const before = await rows();
        if (shots) {
          await page.click("#parallel-model");
          await Bun.sleep(300);
          await page.screenshot({
            path: (shots + "/menu.png") as `${string}.png`,
          });
          await page.keyboard.press("Escape");
        }
        // The open menu fits a phone screen, both providers included.
        await page.setViewport({ width: 390, height: 844 });
        await rows();
        await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("nav button, nav a")]
            .find((b) => b.textContent!.trim() === "Chat")
            ?.click(),
        );
        await Bun.sleep(300);
        await page.click("#parallel-model");
        await Bun.sleep(300);
        if (shots)
          await page.screenshot({
            path: (shots + "/menu-phone.png") as `${string}.png`,
          });
        const outside = await page.$$eval("#parallel-model option", (els) =>
          els
            .map((e) => [e.textContent, e.getBoundingClientRect()] as const)
            .filter(
              ([, r]) =>
                !r.height ||
                r.left < 0 ||
                r.right > innerWidth ||
                r.top < 0 ||
                r.bottom > innerHeight,
            )
            .map(([t, r]) => t + " " + JSON.stringify(r)),
        );
        expect(outside).toEqual([]);
        await page.keyboard.press("Escape");
        await page.setViewport({ width: 1280, height: 860 });
        await rows();
        await page.waitForSelector("#subscription-quota", { visible: true });
        await page.click("#subscription-quota");
        await page.waitForFunction(() =>
          document
            .querySelector("#subscription-window")
            ?.textContent?.includes("Relay ChatGPT"),
        );
        const token = JSON.parse(
          /id="board-page-data">([^<]+)/.exec(
            await fetch(owner + "/board/p/team").then((x) => x.text()),
          )![1]!,
        ).token;
        expect(
          (
            await fetch(owner + "/api/board/subscriptions", {
              method: "POST",
              headers: {
                origin: owner,
                "x-decision-token": token,
                "content-type": "application/json",
              },
              body: JSON.stringify({
                action: "use",
                provider: "claude",
                account: "backup",
                workspace: "team",
              }),
            })
          ).status,
        ).toBe(200);
        expect(before.map((r) => r[0])).toContain("claude-opus-5-6");
        const after = (await rows()).map((r) => r[0]);
        expect(after).toContain("claude-sonnet-5-6");
        expect(after).toContain("claude-opus-5-6");
        // A teammate does not learn the names of the owner's subscriptions.
        expect(
          JSON.stringify(
            ((await ann.ask("/model").then((x) => x.json())) as any)
              .subscriptions,
          ),
        ).not.toContain("Relay");
        expect(errors).toEqual([]);
      },
      {
        prepare: (dir) => {
          // The second sign-in really offers Sonnet. Do not depend on the empty-catalog
          // fallback: selecting it must not hide Opus from the first sign-in.
          const file = path.join(
            dir,
            "workspaces",
            "team",
            ".board",
            "model-catalog.json",
          );
          const data = JSON.parse(readFileSync(file, "utf8"));
          data["claude-code:backup"] = {
            at: Date.now(),
            models: [{ id: "claude-sonnet-5-6", name: "Sonnet 5.6" }],
          };
          writeFileSync(file, JSON.stringify(data));
          return prepare(r)(dir);
        },
      },
    );
  } finally {
    r.claude.stop();
    r.gpt.stop();
  }
}, 38_000);

test("a signed-in Claude subscription works together with a custom URL for GPT", async () => {
  const r = relays(),
    saved = {
      provider: "claude",
      auth: "oauth",
      model: "claude-opus-5-6",
      workflow: "delivery",
    };
  try {
    await withTeam(
      async ({ owner, board, browser }) => {
        const page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(12_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        const choice = async () =>
          (
            (await fetch(
              owner + "/api/board/subscriptions?workspace=team",
            ).then((x) => x.json())) as any
          ).choice;
        const says = (text: string) =>
          page.waitForFunction(
            (t) =>
              document
                .querySelector("#workspace-subscriptions-status")!
                .textContent!.includes(t),
            {},
            text,
          );
        const shot = async (name: string) => {
          if (!shots) return;
          await page.$eval('[data-subscription^="custom:"]', (e) =>
            e.scrollIntoView({ block: "center" }),
          );
          await page.screenshot({
            path: (shots + "/" + name + ".png") as `${string}.png`,
          });
        };
        await page.setViewport({ width: 1280, height: 860 });
        await page.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#parallel-model:not(:disabled)");
        await page.waitForSelector("#subscription-quota", { visible: true });
        await page.click("#subscription-quota");
        const pick = async (id: string) => {
          const first = '[data-ask-first="claude:' + id + '"]:not([disabled])';
          await page.waitForSelector(first);
          await page.$eval(first, (e) => (e as HTMLElement).click());
          await says("is asked first in this workspace");
          await page.waitForSelector(
            '[data-subscription="claude:' + id + '"][data-state=answers]',
          );
        };
        const choose = async (group: string) => {
          await page.waitForSelector(
            `#subscription-model:not([disabled]) optgroup[label="${group}"] option`,
          );
          await page.$eval(
            "#subscription-model",
            (menu, label) => {
              const select = menu as HTMLSelectElement;
              select.value = select.querySelector<HTMLOptionElement>(
                `optgroup[label="${label}"] option`,
              )!.value;
              select.dispatchEvent(new Event("change", { bubbles: true }));
            },
            group,
          );
        };
        const gpt = '[data-subscription="custom:' + GPT_URL + '"]';
        await pick("backup");
        expect(await choice()).toEqual({ claude: "backup", codex: null });
        // The address that has only GPT models is never offered to a Claude model.
        expect(
          await page.$eval(gpt, (e) => (e as HTMLElement).dataset.state ?? ""),
        ).toBe("");
        // On a GPT model the board uses it without anyone selecting it.
        await choose("GPT");
        await page.waitForSelector(gpt + "[data-state=answers]");
        await shot("settings-desktop");
        await choose("Claude");
        await pick("own");
        expect(await choice()).toEqual({ claude: "own", codex: null });
        expect(
          JSON.parse(readFileSync(path.join(board, "harness.json"), "utf8")),
        ).toEqual(saved);
        await page.setViewport({ width: 390, height: 844 });
        await Bun.sleep(200);
        await shot("settings-phone");
        expect(
          await page.$eval(
            "#subscription-window",
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
        ).toBe(true);
        expect(errors).toEqual([]);
      },
      { prepare: prepare(r, saved) },
    );
  } finally {
    r.claude.stop();
    r.gpt.stop();
  }
}, 38_000);
