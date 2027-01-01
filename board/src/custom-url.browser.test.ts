import { expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fakeRelay, freshBoard } from "./custom-url-fixture.ts";

const CHROME =
  process.env.HARNESS_CHROME ||
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/chromium");
const shots = process.env.CUSTOM_URL_SHOTS;
const DESKTOP = { width: 1280, height: 800 },
  PHONE = { width: 390, height: 844 };

test.skipIf(!existsSync(CHROME))(
  "the owner adds, uses, re-keys and removes a custom URL with real clicks",
  async () => {
    const key = "relay-secret-" + crypto.randomUUID(),
      home = fakeRelay(key),
      office = fakeRelay(key + "-office"),
      board = await freshBoard();
    home.state.accounts = [
      {
        provider: "claude",
        email: "first@example.org",
        fiveHour: { percent: 12, resetsAt: null },
        weekly: { percent: 100, resetsAt: Date.now() + 130_000_000 },
      },
      {
        provider: "chatgpt",
        email: "second@example.org",
        error: "Its sign-in on the relay has expired and was not renewed.",
      },
    ];
    const browser = await (
      await import("puppeteer-core")
    ).default.launch({
      executablePath: CHROME,
      headless: true,
      args: ["--no-sandbox"],
    });
    try {
      const tab = await browser.newPage(),
        errors: string[] = [];
      tab.on("pageerror", (e) => errors.push(String(e)));
      tab.on("dialog", (d) => void d.accept());
      const press = async (text: string, scope = "body") => {
        const found = await tab.waitForFunction(
          (t, s) =>
            [
              ...document.querySelectorAll<HTMLButtonElement>(s + " button"),
            ].find(
              (b) =>
                b.textContent!.trim().replace(/^[+] /, "") === t &&
                b.getClientRects().length > 0 &&
                !b.disabled,
            ),
          { timeout: 10_000 },
          text,
          scope,
        );
        await (
          found.asElement() as import("puppeteer-core").ElementHandle<Element>
        ).click();
      };
      const fill = async (name: string, value: string) => {
        const field = await tab.waitForSelector(
          ".custom-url-form input[name=" + name + "]",
          { visible: true },
        );
        await field!.click({ count: 3 });
        await tab.keyboard.type(value);
      };
      const says = (text: string) =>
        tab.waitForFunction(
          (t) => document.body.innerText.includes(t),
          { timeout: 15_000 },
          text,
        );
      const shot = async (name: string) => {
        if (shots) {
          mkdirSync(shots, { recursive: true });
          await tab.screenshot({
            path: path.join(shots, name + ".png") as `${string}.png`,
          });
        }
      };
      /** What sticks out sideways, by name. */
      const tooWide = () =>
        tab.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll("dialog[open]"),
          ]
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .flatMap((root) => {
              const edge =
                root.getBoundingClientRect().left + root.clientWidth + 1;
              return [
                root.tagName +
                  "#" +
                  root.id +
                  " " +
                  root.scrollWidth +
                  ">" +
                  root.clientWidth,
                ...[...root.querySelectorAll("*")]
                  .filter((e) => e.getBoundingClientRect().right > edge)
                  .map(
                    (e) =>
                      e.tagName +
                      "#" +
                      e.id +
                      "." +
                      e.getAttribute("class") +
                      " " +
                      Math.round(e.getBoundingClientRect().right),
                  )
                  .slice(0, 12),
              ];
            }),
        );
      const rows = async () =>
        (
          (await (
            await fetch(
              board.origin + "/api/board/subscriptions?workspace=fresh",
            )
          ).json()) as any
        ).customUrls as {
          id: string;
          label: string;
          usedFor: string[];
          activeFor: string[];
        }[];

      // First-time setup on a phone: a wrong key is explained, what was typed stays, the right key connects.
      await tab.setViewport(PHONE);
      await tab.goto(board.origin + "/board/connect");
      await tab.waitForSelector("[data-add-custom]");
      await tab.click("[data-add-custom]");
      await fill("url", home.url);
      await fill("key", "wrong");
      await fill("name", "Home server");
      await press("Connect", ".custom-url-form");
      await says("The key is wrong.");
      expect(
        await tab.$eval(
          ".custom-url-form input[name=url]",
          (e) => (e as HTMLInputElement).value,
        ),
      ).toBe(home.url);
      expect(await tooWide()).toEqual([]);
      await shot("phone-wrong-key");
      await fill("key", key);
      await press("Connect", ".custom-url-form");
      await says("Board default");
      await says("first@example.org · Claude");
      await says("5h 12% used");
      await says("Week 100% used · resets");
      await says("second@example.org · ChatGPT");
      await says("has expired and was not renewed");
      expect(await tooWide()).toEqual([]);
      await shot("phone-connected");

      expect(
        (
          await board.post("/api/projects/create", {
            name: "fresh",
            mission: "Test",
            purpose: "",
            provider: "claude",
            auth: "oauth",
            replyLanguage: "en",
          })
        ).status,
      ).toBe(200);
      const openSettings = async () => {
        await tab.goto(board.origin + "/board/p/fresh");
        await tab.waitForSelector("#subscription-quota", { visible: true });
        await tab.click("#subscription-quota");
        await says("Home server");
      };

      // Workspace settings on a desktop: add a second one, wrong key first, then use it here.
      await tab.setViewport(DESKTOP);
      await openSettings();
      await press("Add subscription", "#subscription-window");
      await tab.waitForSelector("[data-add-provider=custom]", {
        visible: true,
      });
      await shot("desktop-choices");
      await tab.click("[data-add-provider=custom]");
      await fill("url", office.url);
      await fill("key", "wrong");
      await fill("name", "Office relay");
      await press("Connect", ".custom-url-form");
      await says("The key is wrong.");
      await shot("desktop-wrong-key");
      await fill("key", key + "-office");
      await press("Connect", ".custom-url-form");
      await says("Office relay is connected");
      const label = await tab.waitForFunction(
        () =>
          [...document.querySelectorAll("#subscription-window label")].find(
            (l) => l.textContent!.includes("Office relay"),
          ),
        { timeout: 10_000 },
      );
      await (
        label.asElement() as import("puppeteer-core").ElementHandle<Element>
      ).click();
      await says("answers the next message");
      const [first, second] = await rows();
      expect(second!.usedFor).toEqual(["claude", "codex"]);
      expect(first!.activeFor).toEqual(["claude", "codex"]);
      expect(await tooWide()).toEqual([]);
      await shot("desktop-in-use");
      office.seen.length = 0;
      home.seen.length = 0;
      expect((await board.turn("fresh", "Print the marker.")).answer).toContain(
        "CUSTOM-URL-42",
      );
      expect(office.seen.some((r) => r.path === "/v1/messages")).toBe(true);
      expect(home.seen.some((r) => r.path === "/v1/messages")).toBe(false);

      // The same settings on a phone: change a key, then remove the one in use; the default takes over.
      await tab.setViewport(PHONE);
      await openSettings();
      await says("first@example.org · Claude");
      await says("Week 100% used · resets");
      await says("Usage is not available from this address.");
      await tab.waitForFunction(
        () => !document.querySelector("#subscription-limits")!.textContent,
        { timeout: 10_000 },
      );
      expect(await tooWide()).toEqual([]);
      await shot("phone-settings");
      await press("Change key", "#subscription-window");
      await fill("key", "wrong");
      await press("Save key", ".custom-url-form");
      await says("The key is wrong.");
      await fill("key", key);
      await press("Save key", ".custom-url-form");
      await says("The new key works");
      const removes = await tab.$$(
        "#subscription-window .subscription-tools button",
      );
      await removes.at(-1)!.click();
      await tab.waitForFunction(
        () =>
          ![...document.querySelectorAll("#subscription-window label")].some(
            (l) => l.textContent!.includes("Office relay"),
          ),
        { timeout: 10_000 },
      );
      expect((await rows()).map((r) => [r.label, r.usedFor])).toEqual([
        ["Home server", ["claude", "codex"]],
      ]);
      await shot("phone-removed");
      expect(await tab.content()).not.toContain(key);
      expect(board.holding(key)).toEqual([]);
      expect(board.cliUsed()).toBe("");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
      home.stop();
      office.stop();
      await board.stop();
    }
  },
  120_000,
);
