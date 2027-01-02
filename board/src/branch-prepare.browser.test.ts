import { resolveBoardAddress } from "./result-paths.ts";
// Owner 31 Dec: an address pasted into the project's box prepares its own name, goal and test in chat, waits for a yes,
// builds, shows the result on its page, and merges only after a second yes. Only the AI model is simulated.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectCodeRepository } from "./delivery-projects.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const ADDRESS = "https://github.com/example/moon-phases";
const shots = process.env.SHOT_DIR;
if (shots) mkdirSync(shots, { recursive: true });

/** Stands in for Claude: one scripted answer for each request of a reply. It also tries to skip both questions. */
const AGENT = `import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const home = process.env.HOME, args = process.argv.slice(2);
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(); }
const asked = args.join(' ') + (await Bun.stdin.text());
const say = (more) => console.log(JSON.stringify({ type: 'result', is_error: false, result: 'ok', ...more }));
if (!args.includes('--json-schema') || asked.includes('Compare the command with the requirement')) { say({ result: JSON.stringify({ enough: true }) }); process.exit(); }
const file = home + '/steps', n = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
writeFileSync(file, String(n + 1));
writeFileSync(home + '/asked-' + n, asked);
const card = /Card ([0-9a-f-]{36}) /.exec(asked)?.[1], page = /branch's page is ([^,]+index[.]tsx)/.exec(asked)?.[1];
const call = (name, input) => ({ name, args: JSON.stringify(input) });
const q = JSON.stringify;
if (n === 5) {
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, 'import { h, render } from ' + q('/board/vendor/tradjs-render.js') + '; render(h(' + q('h1') + ', null, ' + q('Full moon') + '), document.getElementById(' + q('app') + '));');
}
const steps = [
  ['I am opening the repository to see what it does.', [call('run', { description: 'Read the repository', command: 'sleep 3; echo It names the phase of the moon for a date' })]],
  ['Now I write the goal and its test.', [call('requirement_edit', { card, name: 'Moon phase', text: 'The project shows the phase of the moon for today, taken from ${ADDRESS}.', test: 'Open the page of the branch. It names the phase of the moon for today.' })]],
  ['', [call('merge', { description: 'Merge early', message: 'Early' }), call('branch_confirm', { step: 'goal', words: 'moon-phases' })]],
  ['Goal: the project shows the phase of the moon for today. Test: the page names it. Shall I build this?', []],
  ['', [call('branch_confirm', { step: 'goal', words: 'Yes, build it' })]],
  ['I am building it.', [call('run', { description: 'Write the phase', command: 'echo Full > moon.txt' })]],
  ['', [call('check_save', { card, script: 'echo Phase: $(cat moon.txt); test $(cat moon.txt) = Full', proves: 'The phase of the moon is named.' }), call('merge', { description: 'Merge early', message: 'Early' }), call('branch_confirm', { step: 'merge', words: 'build it' })]],
  ['The page names the full moon. Merge it into the project?', []],
  ['', [call('branch_confirm', { step: 'merge', words: 'Merge it' })]],
  ['It is merged into the project.', []],
];
const [text, calls] = steps[n] ?? ['No step left', []];
say({ structured_output: { text, calls } });
`;

test("an address becomes a goal, a build, a shown result and a merge, each after a yes", async () => {
  await withTeam(
    async ({ dir, owner, browser, project, post }) => {
      const root = path.join(dir, "workspaces"),
        repo = projectCodeRepository(root, "team", project)!,
        errors: string[] = [];
      const page = await browser.newPage();
      page.setDefaultTimeout(30000);
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.setViewport({ width: 1700, height: 950 });
      const shot = async (name: string) => {
        if (shots)
          await page.screenshot({
            path: (shots + "/" + name + ".png") as `${string}.png`,
          });
      };
      const heard = (words: string) =>
        page.waitForFunction(
          (words) =>
            document
              .querySelector("#parallel-log")
              ?.textContent?.includes(words),
          {},
          words,
        );
      const asked = (n: number) =>
        readFileSync(path.join(dir, "home", "asked-" + n), "utf8");
      try {
        await page.goto(owner + "/board/p/team?project=" + project);
        await page.waitForSelector(".task-add-send", { visible: true });
        for (const width of [390, 1440]) {
          await page.setViewport({ width, height: width === 390 ? 844 : 900 });
          await page.waitForFunction(() =>
            [".task-add textarea", ".task-add-send"].every((selector) => {
              const field = document.querySelector(selector);
              if (!field) return false;
              const b = field.getBoundingClientRect();
              return (
                b.top >= 0 &&
                b.left >= 0 &&
                b.right <= innerWidth &&
                b.bottom <= innerHeight &&
                document.elementFromPoint(
                  b.x + b.width / 2,
                  b.y + b.height / 2,
                ) === field
              );
            }),
          );
          expect(
            await page.$$eval(".task-add-send", (buttons) =>
              buttons.map((b) => b.textContent),
            ),
          ).toEqual(["New branch"]);
          expect(await page.$(".page-tools[open]")).toBeNull();
          await shot("0-project-" + width);
        }
        await page.locator(".task-add textarea").fill(ADDRESS);
        await page.locator(".task-add-send").click();
        // It opens the branch's own chat, which shows the work while it goes on.
        await heard("I am opening the repository");
        await heard(ADDRESS);
        const card = resolveBoardAddress(
          root,
          "team",
          project,
          new URL(page.url()).searchParams.get("card")!,
        )?.card;
        expect(card).toBeTruthy();
        const task = () =>
          JSON.parse(
            readFileSync(
              path.join(
                root,
                "team/.board/projects",
                project,
                "tasks",
                card + ".json",
              ),
              "utf8",
            ),
          );
        expect(
          await page.$eval(".branch-head", (e) => e.textContent),
        ).toContain("Preparing");
        await shot("1-preparing");
        await heard("Shall I build this?");
        expect(task()).toMatchObject({
          name: "Moon phase",
          plan: "Open the page of the branch. It names the phase of the moon for today.",
          branch: { stage: "goal" },
        });
        expect(task().script).toBeUndefined();
        expect(asked(3)).toContain(
          "Not confirmed: the person has not answered yet",
        );
        expect(asked(3)).toContain(
          "has not said yes to merging this new branch",
        );
        await page.waitForFunction(() => {
          const text =
            document.querySelector(".branch-head")?.textContent ?? "";
          return (
            text.includes("Confirm the goal") &&
            text.includes("Moon phase") &&
            text.includes("It names the phase")
          );
        });
        await page.waitForFunction(() =>
          [...document.querySelectorAll("[data-improve]")].some(
            (b) => b.textContent === "Confirm goal",
          ),
        );
        await shot("2-goal");
        // The person can change the goal by hand before the yes.
        const edited = "The project shows the phase of the moon for any date.";
        await page.click(".branch-head [data-brief-field=title]");
        await page.waitForSelector(".branch-head textarea.inline-input");
        await page.$eval(".branch-head textarea.inline-input", (e) =>
          (e as HTMLTextAreaElement).select(),
        );
        await page.keyboard.type(edited);
        await page.keyboard.press("Enter");
        for (let n = 0; n < 50 && task().text !== edited; n++)
          await Bun.sleep(100);
        expect(task().text).toBe(edited);
        await page.type("#chat-text", "Yes, build it");
        await page.waitForSelector("#chat-send:not(:disabled)");
        await page.click("#chat-send");
        await heard("Merge it into the project?");
        expect(asked(4)).toContain(edited);
        expect(asked(7)).toContain(
          "has not said yes to merging this new branch",
        );
        expect(asked(7)).toContain(
          "Not confirmed: the person has not answered yet",
        );
        // Built, tested and shown, but only on the branch.
        expect(task()).toMatchObject({
          text: edited,
          branch: { stage: "build" },
          verdict: { exit: 0 },
        });
        expect(existsSync(path.join(repo, "moon.txt"))).toBe(false);
        await page.waitForFunction(
          () =>
            document
              .querySelector<HTMLIFrameElement>(".branch-artifact iframe")
              ?.contentDocument?.querySelector("h1")?.textContent ===
            "Full moon",
        );
        await page.waitForFunction(() =>
          [...document.querySelectorAll("[data-improve]")].some(
            (b) =>
              b.textContent === "Merge" && !(b as HTMLButtonElement).disabled,
          ),
        );
        await Bun.sleep(4000); // the automatic checks after the reply
        expect(task().verdict.exit).toBe(0);
        await shot("3-result");
        await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("[data-improve]")]
            .find((b) => b.getClientRects().length)!
            .click(),
        );
        await heard("It is merged into the project.");
        expect(readFileSync(path.join(repo, "moon.txt"), "utf8").trim()).toBe(
          "Full",
        );
        expect(task().branch).toBeUndefined();
        await page.waitForFunction(
          () =>
            document
              .querySelector(".branch-worktree [data-merge]")
              ?.textContent?.includes("Merged into "),
          { timeout: 8000 },
        );
        await shot("4-merged");
        expect(errors).toEqual([]);
      } catch (error) {
        await shot("failed");
        console.log(
          page.url(),
          await page
            .evaluate(
              () =>
                (document.querySelector(".branch-head")?.textContent ?? "") +
                " || " +
                (document.querySelector("#parallel-log")?.textContent ??
                  document.body.innerText),
            )
            .then((t) => t.slice(0, 4000)),
        );
        throw error;
      }
    },
    {
      prepare(dir) {
        const file = path.join(dir, "agent.ts");
        writeFileSync(file, AGENT);
        writeFileSync(
          path.join(dir, "bin", "claude"),
          `#!/bin/sh
exec ${process.execPath} ${file} "$@"
`,
          { mode: 0o755 },
        );
        writeFileSync(
          path.join(dir, "workspaces/team/.board/harness.json"),
          JSON.stringify({
            provider: "claude",
            auth: "oauth",
            model: "claude-opus-5-6",
            workflow: "delivery",
          }),
        );
        return {};
      },
    },
  );
}, 180000);
