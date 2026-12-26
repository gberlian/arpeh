import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REPLY_LANGUAGES } from "./harness/reply-language";
import { withTeam } from "./shared-chat-fixture";

type Box = { left: number; right: number; top: number; bottom: number };
type Layout = {
  dialog: Box;
  cancel: Box;
  create: Box;
  title: Box;
  hidden: number;
  sideways: number;
  width: number;
  height: number;
};
const LAYOUT = `(() => {
  const d = document.getElementById('new-workspace-dialog'), box = e => { const r = e.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; };
  const fields = d.querySelector('.nw-fields');
  return { dialog:box(d), cancel:box(d.querySelector('[data-cancel]')), create:box(d.querySelector('[type=submit]')), title:box(d.querySelector('h2')),
    hidden:fields.scrollHeight - fields.clientHeight, sideways:Math.max(d.scrollWidth - d.clientWidth, fields.scrollWidth - fields.clientWidth), width:innerWidth, height:innerHeight };
})()`;

// Owner 23 Dec: New workspace opens over the page the owner is on instead of leaving it for the home page.
test(
  "New workspace opens in place and Cancel, Escape and Back return to the same chat, scroll position and draft",
  async () =>
    withTeam(
      async ({ ann, agent, owner, origin, browser, board, dir, loginAs }) => {
        const shots = process.env.NEW_WORKSPACE_SHOTS,
          root = path.dirname(path.dirname(board));
        const turns = path.join(board, "harness", "chats", agent.id, "turns");
        mkdirSync(turns, { recursive: true });
        for (let i = 0; i < 9; i++) {
          const id = randomUUID(),
            at = new Date().toISOString();
          writeFileSync(
            path.join(turns, id + ".json"),
            JSON.stringify({
              id,
              at,
              text: "Question " + i,
              answer: ("Answer " + i + "\n\n").repeat(8),
              endedAt: at,
            }),
          );
          await Bun.sleep(3);
        }
        const chat = owner + "/board/p/team",
          draft = "An unsent draft";
        const tab = await browser.newPage();
        tab.setDefaultTimeout(9000);
        const errors: string[] = [];
        tab.on("pageerror", (e) => errors.push(String(e)));
        const open = async () => {
          await tab.waitForSelector("[data-new-workspace]");
          if (
            await tab.$eval(
              "[data-new-workspace]",
              (e) => getComputedStyle(e).visibility === "hidden",
            )
          ) {
            await tab.click("#pick-btn");
            await Bun.sleep(300);
          }

          await tab.click("[data-new-workspace]");
          await tab.waitForSelector("#new-workspace-dialog[open]");
        };
        const closed = () =>
          tab.waitForFunction(
            '!document.getElementById("new-workspace-dialog").open',
          );
        const ready = () =>
          tab.waitForFunction(
            '!document.querySelector("#new-workspace-dialog .nw-status span").textContent',
          );
        const layout = () => tab.evaluate(LAYOUT) as Promise<Layout>;
        const text = (selector: string) =>
          tab.$eval(selector, (e) => e.textContent);
        const value = (name: string) =>
          tab.evaluate(
            'document.querySelector("#new-workspace-dialog [name=' +
              name +
              ']").value',
          );
        const theme = (name: string) =>
          tab.evaluate(
            'window.dispatchEvent(new StorageEvent("storage",{key:"ray-board-theme-v1",newValue:JSON.stringify({...window.__boardTheme.state,active:' +
              JSON.stringify(name) +
              "})}))",
          );
        const shoot = async (name: string) => {
          if (!shots) return;
          for (const kind of ["Apetown", "Dark", "Light"]) {
            await theme(kind);
            await Bun.sleep(120);
            await tab.screenshot({
              path: path.join(
                shots,
                name + "-" + kind.toLowerCase() + ".png",
              ) as `${string}.png`,
            });
          }
        };

        await tab.setViewport({ width: 1440, height: 900 });
        await tab.goto(chat, { waitUntil: "domcontentloaded" });
        await tab.waitForFunction(
          'document.querySelectorAll("#parallel-log [id^=turn-]").length>=9',
        );
        await Bun.sleep(900);
        await tab.type("#chat-text", draft);
        await tab.evaluate(
          'window.samePage=true;document.getElementById("parallel-log").scrollTop=240',
        );
        await Bun.sleep(300);
        const where = () =>
          tab.evaluate(
            '({url:location.href,same:!!window.samePage,scroll:Math.round(document.getElementById("parallel-log").scrollTop),draft:document.getElementById("chat-text").value})',
          );
        const before = await where();
        expect(before).toEqual({ url: chat, same: true, scroll: 240, draft });
        for (const [name, close] of [
          ["Cancel", () => tab.click("#new-workspace-dialog [data-cancel]")],
          ["Escape", () => tab.keyboard.press("Escape")],
          ["Back", () => tab.evaluate("history.back()")],
        ] as const) {
          await open();
          expect(await where()).toEqual(before);
          await tab.keyboard.type("Something else");
          await close();
          await closed();
          await Bun.sleep(400);
          expect(await where()).toEqual(before);
          console.log(name + ": same chat, scroll position and draft");
        }

        // Name rules and errors keep the form open with what was typed.
        await open();
        await ready();
        expect(await value("mission")).toBe("");
        await tab.keyboard.type("Build a field guide for mushrooms");
        expect(await value("name")).toBe("field-guide-mushrooms");
        const name = "#new-workspace-dialog [name=name]",
          create = "#new-workspace-dialog [type=submit]";
        const rename = async (to: string) => {
          await tab.click(name, { count: 3 });
          await tab.type(name, to);
        };
        await rename("Bad Name");
        expect(
          await tab.$eval(".nw-hint", (e) => (e as HTMLElement).hidden),
        ).toBe(false);
        expect(
          await tab.$eval(create, (e) => (e as HTMLButtonElement).disabled),
        ).toBe(true);
        await shoot("invalid-1440x900");
        await rename("team");
        await tab.click(create);
        await tab.waitForFunction(
          'document.querySelector(".nw-error").textContent',
        );
        expect(await text(".nw-error")).toContain("already exists");
        expect(await value("mission")).toBe(
          "Build a field guide for mushrooms",
        );
        console.log("Bad name and taken name: explained, form kept");
        await tab.keyboard.press("Escape");
        await closed();

        // Every size: buttons on screen, nothing cut sideways; only a short window scrolls, and only the fields.
        for (const [width, height] of [
          [1440, 900],
          [1280, 720],
          [756, 469],
          [390, 844],
          [320, 568],
        ] as const) {
          const phone = width < 560;
          await tab.setViewport({
            width,
            height,
            isMobile: phone,
            hasTouch: phone,
          });
          await tab.goto(chat, { waitUntil: "domcontentloaded" });
          await tab.waitForSelector("#pick-btn", { visible: true });
          await Bun.sleep(900);
          await open();
          await ready();
          const inside = async (bottom: number) => {
            const at = await layout();
            expect(at.sideways).toBe(0);
            for (const box of [at.title, at.cancel, at.create]) {
              expect(box.left).toBeGreaterThanOrEqual(0);
              expect(box.right).toBeLessThanOrEqual(width);
              expect(box.top).toBeGreaterThanOrEqual(0);
              expect(box.bottom).toBeLessThanOrEqual(bottom);
            }
            return at;
          };
          const at = await inside(height);
          if (phone) {
            expect(Math.round(at.dialog.left)).toBe(0);
            expect(Math.round(at.dialog.right)).toBe(width);
            expect(Math.round(at.dialog.bottom)).toBe(height);
          }
          if (height > 500) expect(at.hidden).toBeLessThanOrEqual(0);
          await shoot("form-" + width + "x" + height);
          await tab.click(".nw-more summary");
          const opened = await inside(height);
          if (!phone && height > 500)
            expect(opened.hidden).toBeLessThanOrEqual(0);
          await shoot("more-" + width + "x" + height);
          if (phone) {
            // The keyboard only shrinks the visible part of the page; its height is simulated here.
            const free = height - 270;
            await tab.evaluate(
              'Object.defineProperty(visualViewport,"height",{configurable:true,get:()=>' +
                free +
                '});visualViewport.dispatchEvent(new Event("resize"))',
            );
            await inside(free);
            await shoot("keyboard-" + width + "x" + height);
          }
          console.log(
            width +
              "x" +
              height +
              ": title and buttons on screen, " +
              (opened.hidden > 0
                ? "fields scroll with More options open"
                : "no inner scrolling"),
          );
        }

        // The home page, its old link and the browser's language use the same form.
        await tab.setViewport({
          width: 1280,
          height: 720,
          isMobile: false,
          hasTouch: false,
        });
        const other = Object.keys(REPLY_LANGUAGES).find(
          (code) => code !== "en",
        )!;
        const home = await browser.newPage();
        home.setDefaultTimeout(9000);
        home.on("pageerror", (e) => errors.push(String(e)));
        await home.evaluateOnNewDocument(
          'Object.defineProperty(navigator,"language",{get:()=>' +
            JSON.stringify(other + "-XX") +
            "})",
        );
        await home.goto(owner + "/board/projects?new=1", {
          waitUntil: "domcontentloaded",
        });
        await home.waitForSelector("#new-workspace-dialog[open]");
        expect(home.url()).toBe(owner + "/board/projects");
        expect(
          await home.evaluate(
            'document.querySelector("[name=replyLanguage]").value',
          ),
        ).toBe(other);
        await home.keyboard.press("Escape");
        await home.waitForFunction(
          '!document.getElementById("new-workspace-dialog").open',
        );
        await home.click("#new");
        await home.waitForSelector("#new-workspace-dialog[open]");
        if (shots)
          await home.screenshot({
            path: path.join(shots, "home.png") as `${string}.png`,
          });
        await home.close();
        console.log("Home page button and old link: same form");

        // A real creation: this board now answers through its Claude fixture.
        // Only the form's account check is answered here (the real one waits about 20 s for Codex); creation tests the account itself.
        await tab.setRequestInterception(true);
        tab.on(
          "request",
          (r) =>
            void (new URL(r.url()).pathname === "/api/projects/providers"
              ? r.respond({
                  status: 200,
                  contentType: "application/json",
                  body: JSON.stringify({
                    providers: [
                      {
                        provider: "claude",
                        auth: "relay",
                        ok: true,
                        model: "claude-opus-5-6",
                        detail: "Claude",
                      },
                    ],
                  }),
                })
              : r.continue()),
        );
        rmSync(path.join(dir, "data", "chatgpt-plan", "profile.json"));
        writeFileSync(
          path.join(dir, "data", "subscriptions", "state.json"),
          JSON.stringify({
            accounts: [{ provider: "claude", id: "backup" }],
            active: { claude: "backup" },
          }),
        );
        await tab.goto(chat, { waitUntil: "domcontentloaded" });
        await tab.waitForSelector("#pick-btn", { visible: true });
        await Bun.sleep(900);
        await open();
        await tab.keyboard.type("Build a field guide for mushrooms");
        await tab.waitForFunction(
          '!document.querySelector("#new-workspace-dialog [type=submit]").disabled',
          { timeout: 30000 },
        );
        await Promise.all([
          tab.waitForNavigation({
            waitUntil: "domcontentloaded",
            timeout: 30000,
          }),
          tab.keyboard.press("Enter"),
        ]);
        expect(tab.url()).toBe(owner + "/board/p/field-guide-mushrooms");
        expect(
          existsSync(path.join(root, "field-guide-mushrooms", "GOALS.md")),
        ).toBe(true);
        // Let the new page finish: leaving a loading page crashes older Bun versions (leave-loading-page.browser.test.ts).
        await Bun.sleep(2500);
        await tab.goBack({ waitUntil: "domcontentloaded" });
        await tab.waitForSelector("#chat-text", { visible: true });
        await Bun.sleep(900);
        expect(tab.url()).toBe(chat);
        expect(
          await tab.evaluate('document.getElementById("chat-text").value'),
        ).toBe(draft);
        expect(
          await tab.evaluate(
            '!!document.querySelector("#new-workspace-dialog[open]")',
          ),
        ).toBe(false);
        console.log(
          "Created field-guide-mushrooms, Back returned to the chat with its draft",
        );

        // A teammate has no such option, and the board refuses the request itself.
        loginAs(ann);
        const guest = await browser.newPage();
        await guest.goto(origin + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await Bun.sleep(1200);
        expect(
          await guest.evaluate(
            'document.querySelectorAll("[data-new-workspace]").length',
          ),
        ).toBe(0);
        expect(
          await guest.evaluate(
            'fetch("/api/projects/create",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.status)',
          ),
        ).toBe(403);
        await guest.close();
        await tab.close();
        expect(errors).toEqual([]);
      },
    ),
  120000,
);
