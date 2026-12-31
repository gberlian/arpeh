import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { boardTasks, findBoardTask, requirementName } from "./board-tasks.ts";
import { nameRequirements } from "./board-validator.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("a short name is a few words on one line without a final period", () => {
  expect(requirementName("  Oven   temperature. ")).toBe("Oven temperature");
  expect(requirementName("x".repeat(41))).toBeUndefined();
  expect(requirementName(undefined)).toBeUndefined();
});

// Owner 27 Dec: whole descriptions do not fit in the sidebar, so a requirement has a very short name.
test("the tree and the page show a requirement by its short name, and a person can change it", async () => {
  await withTeam(async ({ owner, browser, dir, board, project, post }) => {
    const root = dir + "/workspaces",
      oven = crypto.randomUUID(),
      crust = crypto.randomUUID(),
      words =
        "The oven reaches 200 degrees within ten minutes and holds that temperature until the bread is done";
    for (const card of [
      { id: oven, text: words, name: "Oven temperature" },
      {
        id: crust,
        text: "The crust of every loaf is brown and crisp when it leaves the oven",
      },
    ]) {
      await post("/projects/" + project + "/tasks", card);
      await Bun.sleep(1000);
      await post("/projects/" + project + "/tasks/" + card.id, {
        script: "echo 140 degrees; exit 1",
      });
    }
    for (const card of [oven, crust]) {
      const { id: chat } = await (
        await post(`/projects/${project}/topics`, { card })
      ).json();
      const id = crypto.randomUUID(),
        turns = `${board}/harness/chats/${chat}/turns/`;
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        turns + id + ".json",
        JSON.stringify({
          id,
          at: new Date().toISOString(),
          text: "Check",
          pid: process.pid,
        }),
      );
    }
    const asked: string[] = [];
    const left = await nameRequirements(
      root,
      "team",
      project,
      async (_root, _ray, requirements, taken) => {
        asked.push(...requirements.map((item) => item.text), ...taken);
        return "Names: " + JSON.stringify({ 1: "Crisp crust." });
      },
    );
    expect(left).toBe(0);
    expect(asked).toContain("oven temperature");
    expect(asked).not.toContain(words);
    expect(findBoardTask(root, "team", project, "crisp crust").id).toBe(crust);

    const page = await browser.newPage();
    page.setDefaultTimeout(12_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewport({ width: 1920, height: 900 });
    await page.goto(
      owner + "/board/p/team?project=" + project + "&card=" + oven,
      { waitUntil: "domcontentloaded" },
    );
    await page.waitForSelector(".task-detail .task-words", { visible: true });
    const inTree = (name: string) =>
      page.waitForFunction(
        (name) =>
          [...document.querySelectorAll(".tree-name")].some(
            (row) => row.textContent === name,
          ),
        {},
        name,
      );
    const rows = async () =>
      (
        await page.$$eval(".tree-row", (all) =>
          all.flatMap((row) => {
            const name = row.querySelector(".tree-name");
            return name && row.querySelector(".tree-lane")
              ? [
                  name.textContent +
                    (name.scrollWidth > name.clientWidth ? " (cut)" : ""),
                ]
              : [];
          }),
        )
      ).sort();
    await inTree("Crisp crust");
    expect(await rows()).toEqual(["Crisp crust", "Oven temperature"]);
    const text = (selector: string) =>
      page.$eval(selector, (element) => element.textContent);
    expect(await text(".task-detail h2")).toBe("Oven temperature");
    expect(await text(".task-detail .task-words")).toBe(words);

    await page.locator(".task-detail h2 .inline-value").click();
    await page.waitForSelector(".task-detail h2 input");
    await page.$eval(".task-detail h2 input", (input) =>
      (input as HTMLInputElement).select(),
    );
    await page.keyboard.type("Oven heat");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () =>
        document.querySelector(".task-detail h2")?.textContent === "Oven heat",
    );
    expect(
      boardTasks(root, "team", project).find((task) => task.id === oven),
    ).toMatchObject({ name: "Oven heat", text: words });
    await inTree("Oven heat");
    if (process.env.SHOT_DIR)
      await page.screenshot({ path: process.env.SHOT_DIR + "/names.png" });

    // The search still finds a requirement by its full words.
    await page.type("#board-tree input", "brown and crisp");
    await page.waitForFunction(
      () => document.querySelectorAll(".tree-row .tree-lane").length === 1,
    );
    expect(await rows()).toEqual(["Crisp crust"]);
    expect(errors).toEqual([]);
  });
}, 90_000);
