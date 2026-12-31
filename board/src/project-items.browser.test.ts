// A document has an agent that is followed, not written to; a branch has a chat of its own; a project has no artifacts.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectCodeRepository } from "./delivery-projects.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("a document opens beside the workspace and expands to its page with its agent's log, and a project shows no artifacts", async () => {
  await withTeam(async ({ dir, owner, browser, project, claude, post }) => {
    const root = path.join(dir, "workspaces"),
      repo = projectCodeRepository(root, "team", project)!,
      result = path.join(root, "team/.apetown/results", project, "menu"),
      errors: string[] = [];
    mkdirSync(path.join(repo, "docs"), { recursive: true });
    writeFileSync(
      path.join(repo, "docs/plan.md"),
      "# Bakery plan\n\nBread first.\n",
    );
    for (const args of [
      ["add", "docs"],
      [
        "-c",
        "user.name=T",
        "-c",
        "user.email=t@example.test",
        "commit",
        "-qm",
        "Plan",
      ],
    ])
      // A blocking call here drops the connection to the Chrome that has just started.
      expect(await Bun.spawn(["git", "-C", repo, ...args]).exited).toBe(0);
    mkdirSync(path.join(root, "team/docs"), { recursive: true });
    writeFileSync(path.join(root, "team/docs/ovens.md"), "# Ovens compared\n");
    mkdirSync(result, { recursive: true });
    writeFileSync(
      path.join(result, "index.tsx"),
      'import { h, render } from "/board/vendor/tradjs-render.js";\nrender(<h1>Menu page</h1>, document.getElementById("app"));\n',
    );
    await post("/chats/" + project + "/model", {
      model: claude,
      effort: "high",
    });
    const card = crypto.randomUUID();
    await post("/projects/" + project + "/tasks", {
      id: card,
      text: "The door opens",
      name: "Door opens",
    });

    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(String(e)));
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR + "/" + name + ".png") as `${string}.png`,
        });
    };
    const row = (id: string) =>
      'a[data-tree="team/' + project + "/" + id + '"]';
    const box = () =>
      page.$eval("#chat-compose", (e) => (e as HTMLElement).offsetHeight > 0);
    await page.setViewport({ width: 1920, height: 950 });
    await page.goto(owner + "/board/p/team?project=" + project);
    await page.waitForSelector(row("document:docs/plan.md"), {
      visible: true,
      timeout: 30000,
    });
    const folds = (level: number) =>
      page.$$eval(".tree-level-" + level + " .tree-fold", (rows) =>
        rows.map((e) => e.textContent!.trim()),
      );
    const groups = await folds(3);
    // Owner 31 Dec: documents belong to the workspace, not to the project.
    expect(await folds(2)).toEqual(["Documents 2"]);
    expect(
      await page.$eval("a[data-tree-doc]", (e) =>
        e.getAttribute("data-tree-doc"),
      ),
    ).toBe("rays:team/docs/ovens.md");
    console.log("tree", JSON.stringify(groups));
    // The branch stands right under its project.
    expect(await page.$(".tree-level-3 " + row(card))).not.toBeNull();
    // Another page in the Result folder is not listed (owner 31 Dec: no artifacts in projects).
    expect(groups).toEqual([]);
    await page.waitForSelector(".task-inbox", { visible: true });
    expect(
      await page.evaluate(() => /artifact/i.test(document.body.innerText)),
    ).toBe(false);
    expect(await page.$(".delivery-project .delivery-preview")).toBeNull();
    const tree = await (await fetch(owner + "/api/board/tree")).json();
    const demo = tree.workspaces
      .find((w: any) => w.ray === "team")
      .projects.find((p: any) => p.id === project);
    expect(demo.items.map((item: any) => item.kind)).toEqual(["document"]);
    await shot("project");

    await page.click(row("document:docs/plan.md"));
    await page.waitForFunction(() =>
      document
        .querySelector("#panel .document-reader")
        ?.textContent?.includes("Bread first."),
    );
    expect(
      await page.evaluate(() => [
        document.body.classList.contains("docked"),
        location.search,
      ]),
    ).toEqual([true, ""]);
    await page.click("#pexpand");
    await page.waitForFunction(() =>
      document
        .querySelector(".item-page")
        ?.textContent?.includes("Bread first."),
    );
    expect(new URL(page.url()).searchParams.get("item")).toBe(
      "document:docs/plan.md",
    );
    expect(await box()).toBe(false);
    await page.waitForSelector(".item-page [data-improve]:not(:disabled)", {
      visible: true,
    });
    await shot("document");
    await page.click(".item-page [data-improve]");
    await page.waitForFunction(
      () => {
        const log = document.querySelector("#parallel-log")!.textContent!;
        return (
          log.includes("Improve this document.") && log.includes("answered by")
        );
      },
      { timeout: 30000 },
    );
    await page.waitForSelector(".item-page [data-improve]:not(:disabled)", {
      visible: true,
    });
    expect(await box()).toBe(false);
    await shot("document-log");
    await page.reload();
    await page.waitForFunction(
      () =>
        document
          .querySelector(".item-page")
          ?.textContent?.includes("Bread first.") &&
        document
          .querySelector("#parallel-log")
          ?.textContent?.includes("Improve this document."),
    );

    await page.click(row(card));
    await page.waitForSelector(".task-detail [data-improve]", {
      visible: true,
    });
    expect(await box()).toBe(true);
    await shot("command");
    await page.setViewport({ width: 1440, height: 900 });
    await page.goBack();
    await page.waitForSelector(".item-page", { visible: true });
    // On a phone an item's address opens its page, with its log under it.
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(
      owner +
        "/board/p/team?project=" +
        project +
        "&item=" +
        encodeURIComponent("document:docs/plan.md"),
    );
    await page.waitForFunction(() => {
      const item = document.querySelector<HTMLElement>(".item-page");
      return (
        !!item?.offsetHeight &&
        item.textContent!.includes("Bread first.") &&
        item.querySelector("h2")!.textContent === "plan"
      );
    });
    await shot("phone-document");
    await page.waitForFunction(() => {
      const log = document.querySelector<HTMLElement>("#parallel-log")!;
      return (
        !!log.offsetHeight &&
        log.textContent!.includes("Improve this document.")
      );
    });
    await page.waitForSelector(".item-page [data-improve]", { visible: true });
    expect(await box()).toBe(false);
    await shot("phone-log");
    expect(errors).toEqual([]);
  });
}, 150000);
