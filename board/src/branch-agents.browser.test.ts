// Owner 31 Dec: branches stand under their project; each has its own rendered page, check, chat and worktree.
import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectCodeRepository } from "./delivery-projects.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("two branches of a project each have their own page, check, chat and worktree", async () => {
  await withTeam(async ({ dir, owner, browser, project, claude, post }) => {
    const root = path.join(dir, "workspaces"),
      repo = projectCodeRepository(root, "team", project)!,
      door = crypto.randomUUID(),
      oven = crypto.randomUUID(),
      errors: string[] = [];
    await post("/chats/" + project + "/model", {
      model: claude,
      effort: "high",
    });
    await post("/projects/" + project + "/tasks", {
      id: door,
      text: "The door opens for every guest",
      name: "Door opens",
    });
    await post("/projects/" + project + "/tasks", {
      id: oven,
      text: "The oven reaches 200 degrees",
      name: "Oven heat",
    });
    const file = path.join(
      root,
      "team/.apetown/results",
      project,
      "branches",
      door,
      "index.tsx",
    );
    const show = (words: string) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        'import { h, render } from "/board/vendor/tradjs-render.js";\nrender(<h1>' +
          words +
          '</h1>, document.getElementById("app"));\n',
      );
    };
    show("Door page");

    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => errors.push(String(e)));
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR + "/" + name + ".png") as `${string}.png`,
        });
    };
    const row = (id: string) =>
      'a[data-tree="team/' + project + "/" + id + '"]';
    const framed = async (words: string) => {
      await page.waitForFunction(
        (words) =>
          document
            .querySelector<HTMLIFrameElement>(".branch-artifact iframe")
            ?.contentDocument?.querySelector("h1")?.textContent === words,
        {},
        words,
      );
    };
    const say = async (words: string) => {
      await page.waitForSelector("#chat-text", { visible: true });
      await page.type("#chat-text", words);
      await page.waitForSelector("#chat-send:not(:disabled)");
      await page.click("#chat-send");
      await page.waitForFunction(
        (words) => {
          const log = document.querySelector("#parallel-log")!.textContent!;
          return log.includes(words) && log.includes("answered by");
        },
        { timeout: 30000 },
        words,
      );
    };
    /** Where the chat stands against the page. */
    const layout = () =>
      page.evaluate(() => {
        const at = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect(),
          details = at(".branch-artifact"),
          log = at("#parallel-log");
        return log.left >= details.right - 1
          ? "beside"
          : log.top >= details.bottom - 1
            ? "under"
            : "over";
      });

    /** Owner 31 Dec: people go on chatting with a branch, so its box is in sight and nothing lies on it. */
    const inTheWay = () =>
      page.evaluate(() =>
        ["#chat-text", "#chat-send"].flatMap((s) => {
          const e = document.querySelector(s)!,
            r = e.getBoundingClientRect(),
            top = document.elementFromPoint(
              r.x + r.width / 2,
              r.y + r.height / 2,
            );
          // An empty box has a disabled Send, which lets the pointer through to the box itself.
          if (
            r.height &&
            r.top >= 0 &&
            r.bottom <= innerHeight &&
            top?.closest("#chat-compose")
          )
            return [];
          return [
            s +
              " at " +
              [r.left, r.top, r.right, r.bottom].map(Math.round).join(" ") +
              " under " +
              (top?.outerHTML.slice(0, 200) ?? "nothing"),
          ];
        }),
      );

    await page.setViewport({ width: 1920, height: 950 });
    await page.goto(owner + "/board/p/team?project=" + project);
    await page.waitForSelector(row(oven), { visible: true, timeout: 30000 });
    const rows = await page.$$eval(".tree-level-3", (all) =>
      all.map((e) => e.textContent!.replace(/[▾▸]/g, "").trim()),
    );
    console.log("tree", JSON.stringify(rows));
    expect(rows.sort()).toEqual(["Door opens", "Oven heat"]);
    await shot("project");

    await page.click(row(door));
    await framed("Door page");
    expect(await page.$eval(".task-words", (e) => e.textContent)).toContain(
      "The door opens for every guest",
    );
    await page.evaluate(() => {
      const frame = document.querySelector<HTMLIFrameElement>(
        ".branch-artifact iframe",
      )!;
      (frame.contentWindow as any).kept = true;
    });
    await shot("branch");
    // Its check stands above its page.
    expect(
      await page.evaluate(
        () =>
          document.querySelector(".task-detail")!.getBoundingClientRect()
            .bottom <=
          document.querySelector(".branch-artifact")!.getBoundingClientRect()
            .top,
      ),
    ).toBe(true);
    await say("Which hinge do we use?");
    await page.waitForSelector(".branch-worktree code", { visible: true });
    expect(await layout()).toBe("beside");
    await shot("branch-write");
    expect(await inTheWay()).toEqual([]);
    // A reply draws the purpose and check again, not the page.
    expect(
      await page.$eval(
        ".branch-artifact iframe",
        (e) => (e as any).contentWindow.kept,
      ),
    ).toBe(true);
    await shot("branch-chat");
    show("New door page");
    await framed("New door page");

    await page.click(row(oven));
    await page.waitForFunction(() =>
      document
        .querySelector<HTMLIFrameElement>(".branch-artifact iframe")
        ?.contentDocument?.body.innerText.includes("Run history"),
    );
    await page.waitForFunction(
      () =>
        !document
          .querySelector("#parallel-log")!
          .textContent!.includes("hinge"),
    );
    await shot("branch-empty");
    await say("How hot is it?");
    expect(
      await page.$eval("#parallel-log", (e) => e.textContent),
    ).not.toContain("hinge");

    const chats = path.join(root, "team/.board/harness/chats"),
      own = readdirSync(chats)
        .filter((id) => !id.startsWith("."))
        .map((id) =>
          JSON.parse(readFileSync(path.join(chats, id, "chat.json"), "utf8")),
        )
        .filter((chat) => [door, oven].includes(chat.topic?.card));
    expect(own).toHaveLength(2);
    const listed = await new Response(
      Bun.spawn(["git", "-C", repo, "worktree", "list", "--porcelain"], {
        stdout: "pipe",
      }).stdout,
    ).text();
    for (const chat of own)
      expect(listed).toContain("branch refs/heads/" + chat.branch);

    // The worktree says how it is merged or not, as Git has it now.
    const merge = (words: string) =>
      page.waitForFunction(
        (words) =>
          document
            .querySelector(".branch-worktree [data-merge]")
            ?.textContent?.includes(words),
        { timeout: 40000 },
        words,
      );
    await page.click(row(door));
    await framed("New door page");
    await merge("Nothing to merge yet");
    writeFileSync(
      path.join(
        chats,
        own.find((chat) => chat.topic.card === door).id,
        "checkout/hinge.txt",
      ),
      "brass",
    );
    await merge("Not merged: 1 uncommitted file");
    await shot("branch-open");
    await say("Keep the brass hinge.");
    await merge("Merged into ");
    await shot("branch-merged");

    // Without room for both, the messages stand under the page and the message box stays in sight.
    for (const [name, width, height] of [
      ["narrow", 1000, 900],
      ["phone", 390, 844],
    ] as const) {
      await page.setViewport({ width, height });
      await page.goto(
        owner + "/board/p/team?project=" + project + "&card=" + door,
      );
      await framed("New door page");
      await page.waitForFunction(() =>
        document.querySelector("#parallel-log")!.textContent!.includes("hinge"),
      );
      expect(await layout()).toBe("under");
      await shot(name);
      expect(await inTheWay()).toEqual([]);
      const words = "Is the hinge oiled on a " + name + " screen?";
      await say(words);
      // What was just sent comes into sight above the box.
      await page.waitForFunction(
        (words) => {
          const sent = [
              ...document.querySelectorAll("#parallel-log .owner"),
            ].find((e) => e.textContent!.includes(words)),
            r = sent?.getBoundingClientRect();
          return (
            !!r &&
            r.top >= 0 &&
            r.top <
              document.querySelector("#chat-compose")!.getBoundingClientRect()
                .top
          );
        },
        {},
        words,
      );
      expect(await inTheWay()).toEqual([]);
      await shot(name + "-chat");
    }
    await page.waitForSelector("#stop-turn", { hidden: true });
    expect(errors).toEqual([]);
  });
}, 300000);
