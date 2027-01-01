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
      text:
        "The door opens for every guest. " +
        "The entrance is available while the hall is open. ".repeat(9).trim(),
      name: "Door opens",
    });
    await post("/projects/" + project + "/tasks", {
      id: oven,
      text:
        "The oven reaches 200 degrees. " +
        "It keeps that heat for every tray. ".repeat(58).trim(),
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
    const check = async (id: string, script: string) => {
      let saved: any;
      for (let n = 0; n < 60 && !saved?.ok; n++) {
        if (n) await Bun.sleep(300);
        saved = await post("/projects/" + project + "/tasks/" + id, {
          script,
        });
      }
      expect(saved.ok).toBe(true);
    };
    await check(door, "echo 3 doors open");
    await check(
      oven,
      "echo Error: only 140 degrees; echo; echo Bun v1.5.0; exit 1",
    );

    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => errors.push(String(e)));
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR + "/" + name + ".png") as `${string}.png`,
        });
    };
    const choose = async (id: string) => {
      await page.click(`a[data-tree="team/${project}"]`);
      await page.waitForSelector(".project-lists > summary", { visible: true });
      if (!(await page.$(".project-lists[open]")))
        await page.click(".project-lists > summary");
      await page.locator(`[data-task-id="${id}"] .task-card-title`).click();
    };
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

    /** Owner 31 Dec: some stuff on the top, and the rest of the left page is taken by the artifact. */
    const room = () =>
      page.evaluate(() => {
        const pane = document
            .querySelector("#project-details")!
            .getBoundingClientRect(),
          frame = document
            .querySelector(".branch-artifact iframe")!
            .getBoundingClientRect();
        return {
          share: frame.height / pane.height,
          frameHeight: frame.height,
          paneHeight: pane.height,
          below: pane.bottom - frame.bottom,
          beside: pane.width - frame.width,
        };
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
    // While the page loads, the round button moves to its place above the box; it must be there within a second.
    const staysInTheWay = async () => {
      let found = await inTheWay();
      for (let n = 0; n < 10 && found.length; n++) {
        await Bun.sleep(100);
        found = await inTheWay();
      }
      return found;
    };

    await page.setViewport({ width: 1920, height: 950 });
    await page.goto(owner + "/board/p/team?project=" + project);
    await page.waitForSelector(".project-lists > summary", { visible: true });
    if (!(await page.$(".project-lists[open]")))
      await page.click(".project-lists > summary");
    await page.waitForSelector(`[data-task-id="${oven}"]`, { visible: true });
    await page.waitForSelector(`a[data-tree="team/${project}"]`);
    for (const id of [oven, door])
      await page.waitForSelector(`a[data-tree="team/${project}/${id}"]`);
    const names = await page.$$eval(".task-card-name", (rows) =>
      rows.map((r) => r.textContent),
    );
    expect(names.sort()).toEqual(["Door opens", "Oven heat"]);
    await shot("project");

    await choose(door);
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
    // A description that used to be clipped is now visible without expanding.
    const goal = await page.$eval(".branch-purpose", (e) => ({
      height: e.clientHeight,
      content: e.scrollHeight,
      line: parseFloat(getComputedStyle(e).lineHeight),
      hidden: document.querySelector<HTMLButtonElement>("[data-branch-whole]")!
        .hidden,
    }));
    expect(goal.content).toBeGreaterThan(2 * goal.line);
    expect(goal.content).toBe(goal.height);
    expect(goal.hidden).toBe(true);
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
    const alone = await room();
    console.log("artifact in the left page:", JSON.stringify(alone));
    expect(alone.share).toBeGreaterThan(0.7);
    expect(alone.below).toBeLessThan(20);
    expect(alone.beside).toBeLessThan(40);
    // Owner 31 Dec: the goal under the branch's name, then the test, then the artifact, and nothing else.
    const top = await page.evaluate(() => {
      const at = (s: string) =>
        document.querySelector(s)!.getBoundingClientRect();
      const parts = [
        ".branch-head h2",
        ".branch-purpose",
        ".branch-test",
        ".branch-artifact",
      ].map(at);
      return {
        ordered: parts.every((r, i) => !i || parts[i - 1]!.bottom <= r.top + 1),
        script: !!document.querySelector(".branch-head .check-log"),
        test: document.querySelector(".branch-test")!.textContent,
      };
    });
    console.log("above the artifact:", JSON.stringify(top));
    expect(top.ordered).toBe(true);
    expect(top.script).toBe(false);
    // The script and the run history open in a window over the page.
    await page.locator("[data-open-check]").click();
    await page.waitForSelector('#pbody [data-scroll-key="task-script"]', {
      visible: true,
    });
    expect(
      await page.$eval(
        '#pbody [data-scroll-key="task-script"]',
        (e) => e.textContent,
      ),
    ).toContain("echo 3 doors open");
    await page.locator("#pbody [data-rerun-board-task]").click();
    await page.waitForFunction(
      () => document.querySelectorAll("#pbody [data-run-index]").length > 1,
    );
    expect(
      await page.$eval("#pbody [data-run-output]", (e) => e.textContent),
    ).toContain("3 doors open");
    await shot("branch-check");
    await page.click("#pclose");
    await page.waitForSelector("#panel", { hidden: true });
    expect((await room()).share).toBeCloseTo(alone.share, 1);
    await say("Which hinge do we use?");
    await page.waitForSelector(".branch-worktree", { visible: true });
    expect(await layout()).toBe("beside");
    await shot("branch-write");
    expect(await staysInTheWay()).toEqual([]);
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

    await choose(oven);
    // Poll the loaded history frame, not the previous branch or its transient empty body.
    await page.waitForFunction(
      (id) =>
        document
          .querySelector<HTMLIFrameElement>(
            `.branch-artifact iframe[src*="branch-history/${id}/"]`,
          )
          ?.contentDocument?.querySelector("header strong")?.textContent ===
        "Run history",
      { polling: 100 },
      oven,
    );
    await page.waitForFunction(
      () =>
        !document
          .querySelector("#parallel-log")!
          .textContent!.includes("hinge"),
    );
    // A long purpose and a failing check leave the artifact its room, and the page says why the check fails.
    await page.waitForFunction(
      () =>
        document.querySelector(".task-detail .task-result strong")
          ?.textContent === "Does not work",
    );
    await page.waitForSelector("[data-branch-whole]", { visible: true });
    const preview = await page.$eval(".branch-purpose", (e) => ({
      height: e.clientHeight,
      line: parseFloat(getComputedStyle(e).lineHeight),
    }));
    expect(Math.abs(preview.height - 10 * preview.line)).toBeLessThan(1);
    await shot("branch-empty");
    const failing = await room(),
      why = await page.$eval(
        ".task-detail .task-error-line",
        (e) => e.textContent,
      );
    console.log("failing branch:", JSON.stringify({ ...failing, why }));
    expect(why).toBe("Error: only 140 degrees");
    // Eight more preview lines use eight lines of the space previously left to the result.
    expect(
      (failing.frameHeight + 8 * preview.line) / failing.paneHeight,
    ).toBeGreaterThan(0.65);
    expect(failing.below).toBeLessThan(20);
    expect(failing.beside).toBeLessThan(40);
    await page.locator("[data-branch-whole]").click();
    await page.waitForSelector(".branch-purpose.whole");
    expect(
      await page.$eval(".branch-purpose", (e) => e.clientHeight),
    ).toBeGreaterThan(preview.height);
    await shot("branch-whole");
    expect((await room()).below).toBeLessThan(20);
    await page.locator("[data-branch-whole]").click();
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
    await choose(door);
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
    // Pressing the status shows the diff, with the file the agent has not committed.
    await page.locator(".branch-worktree a[data-branch-diff]").click();
    const diffFrame = await (await page.waitForSelector(
      "#panel iframe.commit-diff-frame",
      { visible: true },
    ))!.contentFrame();
    await diffFrame!.waitForSelector("#files .file");
    const diffSeen = await diffFrame!.evaluate(() => ({
      title: document.querySelector("h1")!.textContent,
      files: [...document.querySelectorAll("#files .path")].map(
        (e) => e.textContent,
      ),
      added: [...document.querySelectorAll("#files tr.a .code")].map(
        (e) => e.textContent,
      ),
    }));
    console.log("diff of the branch:", JSON.stringify(diffSeen));
    expect(diffSeen).toEqual({
      title: "Not merged: 1 uncommitted file",
      files: ["hinge.txt"],
      added: ["brass"],
    });
    await shot("branch-diff");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#panel", { hidden: true });
    await say("Keep the brass hinge.");
    await merge("Merged into ");
    expect(await page.$(".branch-worktree a")).toBeNull();
    await shot("branch-merged");

    // What a branch changed is one click away on its page, and a branch that changed nothing has no such link.
    await page.locator('.branch-head [data-open-list="changed"]').click();
    await page.waitForSelector("#list-window .change-row", { visible: true });
    const changed = await page.$eval("#list-window", (e) => ({
      title: e.querySelector("h2")!.textContent,
      commits: [...e.querySelectorAll(".change-commit")].map(
        (c) => c.textContent,
      ),
    }));
    console.log("changes of the branch:", JSON.stringify(changed));
    expect(changed.title).toBe("What changed · Door opens");
    expect(changed.commits.length).toBeGreaterThan(0);
    await shot("branch-changed");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#list-window", { hidden: true });
    await choose(oven);
    await page.waitForFunction(
      () =>
        document.querySelector(".branch-head h2")?.textContent === "Oven heat",
    );
    await Bun.sleep(1000);
    expect(await page.$('.branch-head [data-open-list="changed"]')).toBeNull();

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
      expect(await staysInTheWay()).toEqual([]);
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
      expect(await staysInTheWay()).toEqual([]);
      await shot(name + "-chat");
    }
    await page.waitForSelector("#stop-turn", { hidden: true });

    // What a person may do can arrive after they opened the menu or the window: its buttons then appear in place.
    const late = await browser.newPage();
    late.setDefaultTimeout(8000);
    late.on("pageerror", (e) => errors.push(String(e)));
    await late.setViewport({ width: 1600, height: 950 });
    await late.evaluateOnNewDocument(`(() => {
      const real = window.fetch;
      const gate = new Promise((go) => { window.__rights = go; });
      window.fetch = async (...a) => {
        if (String(a[0]?.url ?? a[0]).includes("/api/board/project/")) await gate;
        return real(...a);
      };
    })()`);
    for (const [open, there, button] of [
      [
        ".branch-actions .row-menu > summary",
        ".branch-head [data-copy-task-ref]",
        ".branch-head [data-delete-branch]",
      ],
      [
        "[data-open-check]",
        '#pbody [data-scroll-key="task-script"]',
        "#pbody [data-rerun-board-task]",
      ],
    ] as const) {
      await late.goto(
        owner + "/board/p/team?project=" + project + "&card=" + door,
      );
      await late.locator(open).click();
      await late.waitForSelector(there, { visible: true });
      expect(await late.$(button)).toBeNull();
      await late.evaluate("window.__rights()");
      await late.waitForSelector(button, { visible: true });
    }
    await late.close();

    // An answer that never comes does not leave the page without its buttons: it asks again.
    const lost = await browser.newPage();
    lost.setDefaultTimeout(8000);
    lost.on("pageerror", (e) => errors.push(String(e)));
    await lost.setViewport({ width: 1600, height: 950 });
    await lost.evaluateOnNewDocument(`(() => {
      const real = window.fetch;
      let asked = 0;
      window.fetch = (...a) =>
        String(a[0]?.url ?? a[0]).includes("/api/board/project/") && !asked++
          ? new Promise(() => {})
          : real(...a);
    })()`);
    await lost.goto(
      owner + "/board/p/team?project=" + project + "&card=" + door,
    );
    await lost.locator(".branch-actions .row-menu > summary").click();
    await lost.waitForSelector(".branch-head [data-delete-branch]", {
      visible: true,
    });
    await lost.close();
    expect(errors).toEqual([]);
  });
}, 300000);
