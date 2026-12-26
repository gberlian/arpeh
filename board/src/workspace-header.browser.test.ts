import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 23 Dec: the header showed Russian labels over English placeholders for fields nobody had filled in.
test("empty Vision and Purpose stay out of the workspace header and are filled in from Settings", async () => {
  await withTeam(async ({ owner, browser, dir }) => {
    const tab = await browser.newPage(),
      errors: string[] = [],
      shots = process.env.SHOT_DIR;
    tab.on("pageerror", (e) => errors.push(String(e)));
    await tab.setViewport({ width: 1280, height: 800 });
    await tab.goto(owner + "/board/p/team", { waitUntil: "domcontentloaded" });
    await tab.waitForFunction(() => document.body.innerText.includes("Demo"), {
      timeout: 20_000,
    });
    await Bun.sleep(500);
    expect(
      await tab.$eval(
        "#workspace-intro",
        (e) => (e as HTMLElement).offsetHeight,
      ),
    ).toBe(0);
    if (shots) await tab.screenshot({ path: shots + "/header-empty.png" });
    await tab.click("#open-workspace-settings");
    await tab.waitForSelector("#workspace-vision-input:not(:disabled)", {
      visible: true,
    });
    await tab.type("#workspace-vision-input", "Everyone finds their way");
    await tab.keyboard.press("Enter");
    await tab.waitForFunction(
      () =>
        document.getElementById("workspace-general-status")?.textContent ===
        "Saved",
    );
    if (shots) await tab.screenshot({ path: shots + "/header-settings.png" });
    expect(
      readFileSync(path.join(dir, "workspaces", "team", "GOALS.md"), "utf8"),
    ).toContain("Vision:** Everyone finds their way");
    await tab.reload({ waitUntil: "domcontentloaded" });
    await tab.waitForSelector("[data-project-board]", { visible: true });
    await tab.click("[data-project-board]");
    await tab.waitForSelector("#workspace-brief [data-brief-field=vision]", {
      visible: true,
      timeout: 20_000,
    });
    expect(await tab.$eval("#workspace-brief", (e) => e.textContent)).toContain(
      "Everyone finds their way",
    );
    expect(
      await tab.$("#workspace-brief [data-brief-field=purpose]"),
    ).toBeNull();
    if (shots) await tab.screenshot({ path: shots + "/header-filled.png" });
    expect(errors).toEqual([]);
  });
}, 60_000);
