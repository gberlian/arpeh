import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture.ts";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";

test("Edit code and Open in new tab act on the selected artifact, including the starter", async () => {
  await withTeam(async ({ dir, owner, project, browser, post }) => {
    const ws = dir + "/workspaces/team",
      root = ws + "/results/demo",
      tasks = "/projects/" + project + "/tasks",
      home = owner + "/board/p/team?project=" + project + "&card=",
      custom = crypto.randomUUID(),
      starter = crypto.randomUUID();
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", ws, ...args], { encoding: "utf8" }).trim();
    git("init", "-q");
    git("config", "user.email", "tester@example.org");
    git("config", "user.name", "Tester");
    const file = (card: string) =>
      root +
      "/branches/" +
      (card === custom ? "forecast" : "history") +
      "/index.tsx";
    for (const [id, name] of [
      [custom, "Forecast"],
      [starter, "History"],
    ] as const)
      expect((await post(tasks, { id, name, text: "Show " + name })).ok).toBe(
        true,
      );
    mkdirSync(root + "/branches/forecast", { recursive: true });
    const code =
      'import {h,render} from "/board/vendor/tradjs-render.js";\nrender(<h1>Clouds</h1>, document.getElementById("app"));';
    writeFileSync(file(custom), code);
    writeFileSync(root + "/index.tsx", "// Project Result");
    writeFileSync(ws + "/note.md", "Unrelated");
    git("add", "-f", "note.md");
    const editUrl =
      owner + "/api/rays/team/projects/" + project + "/summary/" + custom;
    for (const method of ["GET", "POST"])
      expect(
        (
          await handleDeliveryProjects(
            new Request(editUrl, { method }),
            dir + "/workspaces",
            ["team"],
            true,
            false,
            true,
          )
        ).status,
      ).toBe(403);
    const p = await browser.newPage();
    p.setDefaultTimeout(9000);
    const edit = "[data-edit-artifact]",
      open = "[data-open-artifact-page]",
      input = "#panel [data-artifact-editor] textarea",
      error = "#panel [data-artifact-editor] output",
      save = "#panel [data-artifact-editor] [type=submit]",
      cancel = "#panel [data-artifact-editor] [data-cancel]";
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
    };
    const show = async (words: string) =>
      p.waitForFunction(
        (w) =>
          document
            .querySelector<HTMLIFrameElement>(".branch-artifact iframe")
            ?.contentDocument?.body?.innerText.includes(w),
        {},
        words,
      );
    const editor = async () => {
      await p.locator(edit).click();
      await p.waitForSelector(input, { visible: true });
      return p.$eval(input, (t) => (t as HTMLTextAreaElement).value);
    };
    const fill = (code: string) =>
      p.$eval(
        input,
        (t, code) => {
          (t as HTMLTextAreaElement).value = code;
          t.dispatchEvent(new Event("input", { bubbles: true }));
        },
        code,
      );
    async function standalone(words: string) {
      const src = await p.$eval(open, (e) => (e as HTMLAnchorElement).href);
      expect(src).toBe(
        owner +
          "/board/p/team?project=demo&card=" +
          (words === "Sunshine" ? "forecast" : "history") +
          "&pane=artifact",
      );
      expect(
        await p.evaluate(() =>
          [...document.querySelectorAll(".artifact-actions > *")].every((e) => {
            const r = e.getBoundingClientRect();
            return (
              r.height > 0 &&
              r.left >= 0 &&
              r.right <= innerWidth &&
              r.bottom <=
                document
                  .querySelector(".branch-artifact iframe")!
                  .getBoundingClientRect().top
            );
          }),
        ),
      ).toBe(true);
      const popup = browser.waitForTarget(
        (t) => t.type() === "page" && t.url() === src,
        { timeout: 8000 },
      );
      await p.locator(open).click();
      const tab = (await (await popup).page())!;
      await tab.waitForSelector("body > iframe");
      expect(await tab.$("script")).toBeNull();
      await tab.waitForFunction(
        (w) =>
          document
            .querySelector("iframe")
            ?.contentDocument?.body?.innerText.includes(w),
        { timeout: 6500 },
        words,
      );
      expect(await tab.$("#chat-text")).toBeNull();
      expect(await tab.evaluate(() => !window.opener)).toBe(true);
      await tab.close();
      await p.bringToFront();
    }
    try {
      await p.setViewport({ width: 1536, height: 900 });
      await p.goto(home + custom);
      await show("Clouds");
      await shot("toolbar");
      expect(await editor()).toBe(code);
      await shot("edit");
      await fill("render(<h1>");
      await p.click(save);
      await p.waitForFunction(
        (s) => document.querySelector(s)?.textContent?.includes("compile"),
        {},
        error,
      );
      expect(readFileSync(file(custom), "utf8")).toBe(code);
      const newer = code.replace("Clouds", "Sunshine");
      await fill(newer);
      await p.click(save);
      await p.waitForSelector("#panel", { hidden: true });
      await show("Sunshine");
      expect(readFileSync(file(custom), "utf8")).toBe(newer);
      expect(git("show", "--name-only", "--format=", "HEAD")).toBe(
        "results/demo/branches/forecast/index.tsx",
      );
      expect(git("diff", "--cached", "--name-only")).toBe("note.md");
      await standalone("Sunshine");
      expect(await editor()).toBe(newer);
      await fill(code);
      writeFileSync(file(custom), newer + "\n// another edit");
      await p.click(save);
      await p.waitForFunction(
        (s) => document.querySelector(s)?.textContent?.includes("changed"),
        {},
        error,
      );
      expect(readFileSync(file(custom), "utf8")).toContain("// another edit");
      await p.click(cancel);
      await p.waitForSelector("#panel", { hidden: true });
      await p.setViewport({ width: 390, height: 844 });
      await p.goto(home + starter);
      await show("Run history");
      await shot("phone-toolbar");
      await standalone("Run history");
      const template = await editor();
      await shot("phone-editor");
      expect(template).toContain("Run history");
      expect(existsSync(file(starter))).toBe(false);
      await fill(template.replace("Run history", "My history"));
      await p.click(save);
      await p.waitForSelector("#panel", { hidden: true });
      await show("My history");
      await p.reload();
      await show("My history");
      await standalone("My history");
      expect(readFileSync(file(custom), "utf8")).toContain("// another edit");
      expect(readFileSync(root + "/index.tsx", "utf8")).toBe(
        "// Project Result",
      );
    } catch (e) {
      await shot("failure");
      console.log(
        "editor error:",
        await p.$eval(error, (e) => e.textContent).catch(() => null),
      );
      throw e;
    }
  });
}, 65000);
