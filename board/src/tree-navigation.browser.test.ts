import { expect, test } from "bun:test";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { addBoardTask } from "./board-tasks.ts";
import { createDeliveryProject } from "./delivery-projects.ts";
import { treeRows } from "./client/board-tree.tsx";
import { withTeam } from "./shared-chat-fixture.ts";

test("the tree stays put and shows the new destination before a slow workspace answers", async () => {
  await withTeam(
    async ({ browser, owner, project, post, dir, board }) => {
      // An owner response must not be reused for a different permission set.
      const { boardTree } = await import("./board-tree.ts");
      const tree = (scope: string[] | null, tag = "") =>
        boardTree(
          { headers: new Headers({ "if-none-match": tag }) },
          dir + "/workspaces",
          scope,
          "reader",
          { since: "", chats: {} },
        );
      const full = await tree(null);
      const tag = full.headers.get("etag")!;
      expect((await full.json()).workspaces.length).toBe(2);
      expect((await tree(null, tag)).status).toBe(304);
      const limited = await tree(["team"], tag);
      expect(
        (await limited.json()).workspaces.map((w: { ray: string }) => w.ray),
      ).toEqual(["team"]);
      expect((await (await tree([], tag)).json()).workspaces).toEqual([]);
      const page = await browser.newPage(),
        errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.setDefaultTimeout(20000);
      await page.setViewport({ width: 1440, height: 900 });
      const card = crypto.randomUUID(),
        demo = "team/" + project,
        oven = demo + "/" + card;
      await post("/projects/" + project + "/tasks", {
        id: card,
        name: "Oven heat",
        text: "The oven heats up",
      });
      const { id: chat } = await (
        await post(`/projects/${project}/topics`, { card })
      ).json();
      const turns = `${board}/harness/chats/${chat}/turns/`,
        id = crypto.randomUUID();
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        turns + id + ".json",
        JSON.stringify({
          id,
          at: new Date().toISOString(),
          text: "Check heat",
          pid: process.pid,
        }),
      );
      const row = (key: string) => `a[data-tree="${key}"]`;
      const shot = async (name: string) => {
        if (process.env.SHOT_DIR)
          await page.screenshot({
            path: `${process.env.SHOT_DIR}/${name}.png`,
          });
      };
      for (const tool of ["projects", "decisions", "stats", "sharing"]) {
        await page.goto(owner + "/board/" + tool, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector(row("team"), { visible: true });
        const geometry = await page.evaluate(() => [
          document.getElementById("board-tree")!.offsetWidth,
          document.querySelector(".board-wide")!.getBoundingClientRect().left,
        ]);
        console.log(tool, geometry);
        expect(geometry).toEqual([290, 290]);
        if (tool === "projects") await shot("home");
      }
      await page.evaluateOnNewDocument(() => {
        const w = window as any,
          original = window.fetch;
        const blocked = new Promise<void>((resolve) => {
          w.release = resolve;
        });
        w.fetch = async (...args: Parameters<typeof fetch>) => {
          const url = String(args[0]);
          const result = await original(...args);
          if (/\/(?:rays|board\/project)\/side\b/.test(url)) {
            w.blocked = true;
            await blocked;
            w.finished = true;
          }
          return result;
        };
      });
      await page.goto(owner + "/board/p/team?project=" + project, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(row(oven), { visible: true });
      await page.waitForSelector(".tree-new", { visible: true });
      await page.waitForSelector(".delivery-project", { visible: true });
      const frames = await page.evaluate(
        async (keys) => {
          const tree = document.querySelector("#board-tree")!,
            list = tree.querySelector(".tree-list")!,
            footer = tree.querySelector(".tree-new")!;
          const read = () => [
            tree.getBoundingClientRect().left,
            tree.clientWidth,
            list.clientHeight,
            list.scrollTop,
            footer.getBoundingClientRect().top,
          ];
          const start = read(),
            samples = [];
          for (const key of keys) {
            const t = performance.now();
            tree
              .querySelector<HTMLAnchorElement>(`a[data-tree="${key}"]`)!
              .click();
            const ms = Math.round(performance.now() - t);
            await new Promise(requestAnimationFrame);
            const pane = document.querySelector<HTMLElement>(
              key.split("/").length === 3 ? ".project-details" : "#rpm",
            )!;
            samples.push({
              ms,
              stationary:
                tree.isConnected &&
                list.isConnected &&
                footer.isConnected &&
                String(read()) === String(start),
              current:
                tree.querySelector<HTMLAnchorElement>("a[aria-current=page]")
                  ?.dataset.tree === key,
              visible:
                pane.clientHeight > 0 &&
                !!pane.innerText.trim() &&
                getComputedStyle(pane).opacity === "1",
              name: pane.innerText.trim().slice(0, 35),
              actual: read(),
            });
          }
          return samples;
        },
        [oven, demo, "team", "side"],
      );
      console.log(JSON.stringify(frames));
      await page.waitForFunction(() => (window as any).blocked);
      await shot("waiting");
      expect(frames.every((f) => f.stationary && f.current && f.visible)).toBe(
        true,
      );
      expect(frames.at(-1)?.name).toContain("Side");
      await page.click(row(oven));
      await page.waitForSelector("#chat-text", { visible: true });
      await page.type("#chat-text", "remember me");
      await page.evaluate(() => (window as any).release());
      await page.waitForFunction(() => (window as any).finished);
      await page.click(row(demo));
      await page.goBack();
      await page.waitForSelector("#chat-text", { visible: true });
      await shot("back");
      expect(
        await page.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value),
      ).toBe("remember me");
      expect(errors).toEqual([]);
    },
    {
      prepare(dir) {
        const root = dir + "/workspaces/",
          dest = root + "side/.board/";
        mkdirSync(dest, { recursive: true });
        writeFileSync(root + "side/GOALS.md", "# Side");
        for (const f of ["harness.json", "model-catalog.json"])
          cpSync(root + "team/.board/" + f, dest + f);
        return {};
      },
    },
  );
}, 120_000);

test("opening Personal agent never flashes an empty frame or Voice before Text", async () => {
  await withTeam(async ({ browser, owner }) => {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewport({ width: 1440, height: 900 });
    let showFrame = () => {},
      showChat = () => {};
    const frameGate = new Promise<void>((done) => (showFrame = done)),
      chatGate = new Promise<void>((done) => (showChat = done));
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const url = new URL(request.url());
      if (request.isNavigationRequest() && url.searchParams.has("beside"))
        await frameGate;
      if (url.pathname === "/api/personal") await chatGate;
      await request.continue().catch(() => {});
    });
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
    };
    try {
      await page.goto(owner + "/board/p/team", {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("[data-tree-personal]");
      await page.evaluate(() => {
        const tree = document.getElementById("board-tree")!,
          host = document.querySelector("#personal-pane")!,
          iframe = host.querySelector("iframe")!;
        const trace: string[] = [];
        (window as any).trace = trace;
        const tick = () => {
          const d = iframe.contentDocument;
          const visible = (n: Element | null | undefined) =>
            !!n?.getBoundingClientRect().height &&
            getComputedStyle(n).visibility === "visible";
          const state =
            !tree.isConnected ||
            tree.getBoundingClientRect().right !== 290 ||
            host.getBoundingClientRect().left !== 290
              ? "moved"
              : visible(host.querySelector(".agent-start"))
                ? "frame"
                : !visible(iframe)
                  ? "blank"
                  : visible(d?.querySelector("#voice-screen"))
                    ? "voice"
                    : visible(d?.querySelector("#personal-wait"))
                      ? "chat"
                      : visible(d?.querySelector("#chat-text"))
                        ? "text"
                        : "blank";
          if (trace.at(-1) !== state) trace.push(state);
          if (state !== "text") requestAnimationFrame(tick);
        };
        document.querySelector<HTMLElement>("[data-tree-personal]")!.click();
        requestAnimationFrame(tick);
      });
      await page.waitForSelector(".agent-wide .agent-start", { visible: true });
      await page.waitForFunction(() => (window as any).trace.includes("frame"));
      // The document can finish loading before the async client has initialized.
      await page.evaluate(async () => {
        document
          .querySelector("#personal-pane iframe")!
          .dispatchEvent(new Event("load"));
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      expect(await page.evaluate(() => (window as any).trace)).toEqual([
        "frame",
      ]);
      await shot("agent-start");
      showFrame();
      await page.waitForFunction(() => (window as any).trace.includes("chat"));
      await shot("agent-chat-wait");
      showChat();
      await page.waitForFunction(() => (window as any).trace.includes("text"));
      const trace = await page.evaluate(() => (window as any).trace);
      console.log("Agent frames:", trace);
      expect(trace).toEqual(["frame", "chat", "text"]);
      await shot("agent-text");
      await page.evaluate(() => history.back());
      await page.waitForSelector(".board-shell:not(.agent-wide)");
      await page.click("[data-tree-personal]");
      expect(
        await page.evaluate(
          () =>
            !!document
              .querySelector<HTMLIFrameElement>(".agent-wide iframe")
              ?.contentDocument?.querySelector<HTMLElement>("#chat-text")
              ?.offsetHeight,
        ),
      ).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      showFrame();
      showChat();
    }
  });
}, 60000);

test("a refresh keeps the chosen workspaces and projects folded, even on the current page", async () => {
  const focus = "eps-cnc/" + crypto.randomUUID();
  await withTeam(
    async ({ browser, owner, project, loginAs, ann, bob, origin, dir }) => {
      const card = crypto.randomUUID();
      addBoardTask(dir + "/workspaces", "team", project, {
        id: card,
        name: "Oven heat",
        text: "Oven heat is ready",
      });
      const page = await browser.newPage(),
        demo = "team/" + project,
        toggle = "[data-tree-toggle=team]",
        row = (key: string) => `a[data-tree="${key}"]`,
        folded = async (closed: boolean) => {
          await page.waitForSelector(toggle);
          expect(await page.$eval(toggle, (b) => b.ariaExpanded)).toBe(
            String(!closed),
          );
          expect(!!(await page.$(row(demo)))).toBe(!closed);
        };
      await page.setViewport({ width: 1280, height: 840 });
      await page.goto(owner + "/board/p/eps-cnc");
      await folded(false);
      await page.click(toggle);
      await page.reload();
      await page.waitForSelector(row(focus), { visible: true });
      await folded(true);
      if (process.env.SHOT_DIR)
        await page.screenshot({ path: process.env.SHOT_DIR + "/focused.png" });
      await page.type(".tree-find", "Demo");
      await page.waitForSelector(row(demo));
      await page.keyboard.press("Escape");
      await folded(true);
      await page.goto(owner + "/board/projects");
      await folded(true);
      await page.click(toggle);
      await page.reload();
      await folded(false);
      await page.goto(owner + "/board/p/team?project=" + project);
      await page.waitForSelector(row(demo));
      await page.focus(row("team"));
      await page.keyboard.press("ArrowLeft");
      await page.reload();
      await folded(true);
      await page.waitForSelector(".tree-row.on " + row("team"));
      // Opening a direct project link still reveals its destination.
      await page.goto(
        owner + "/board/p/team?project=" + project + "&pane=overview",
      );
      await folded(false);
      // A project keeps its own fold, on its own page and on others.
      const arrow = `[data-tree-toggle="${demo}"]`,
        projectFolded = async (closed: boolean) => {
          await page.waitForSelector(arrow);
          expect(await page.$eval(arrow, (b) => b.ariaExpanded)).toBe(
            String(!closed),
          );
          expect(!!(await page.$(row(demo + "/" + card)))).toBe(!closed);
        };
      await page.goto(owner + "/board/p/eps-cnc");
      await folded(true);
      await page.click(toggle);
      await projectFolded(false);
      await page.click(arrow);
      await page.reload();
      await projectFolded(true);
      // A direct link shows the branch; refreshing that page keeps the choice.
      await page.goto(
        owner + "/board/p/team?project=" + project + "&card=" + card,
      );
      await projectFolded(false);
      await page.reload();
      await projectFolded(true);
      await page.waitForSelector(".tree-row.on " + row(demo));
      await page.click(arrow);
      await page.reload();
      await projectFolded(false);
      // Collapse all acts on the whole tree, not just the matches, and
      // even folds projects inside workspaces that were already closed.
      const current = page.url();
      await page.click(toggle);
      await page.type(".tree-find", "Build");
      await page.click("[data-fold-all=collapse]");
      expect(page.url()).toBe(current);
      expect(
        await page.$eval(".tree-find", (e) => (e as HTMLInputElement).value),
      ).toBe("");
      await page.reload();
      await folded(true);
      expect(await page.$(row(focus))).toBeNull();
      expect(await page.$$(".tree-row")).toHaveLength(2);
      await page.click(toggle);
      await projectFolded(true);
      await page.setViewport({ width: 360, height: 750 });
      await page.click("#pick-btn");
      await page.locator("[data-fold-all=collapse]").click();
      await folded(true);
      await page.locator("[data-fold-all=expand]").click();
      await projectFolded(false);
      await page.waitForSelector(row(focus), { visible: true });
      expect(page.url()).toBe(current);
      // The drawer links to the full directory, independently of its saved folds.
      await page.click("[data-fold-all=collapse]");
      const directory = '.tree-heading a[href="/board/workspaces"]';
      await page.click(directory);
      await page.waitForSelector("#workspace-directory .directory-task", {
        visible: true,
      });
      expect(await page.$$("#workspace-directory h2 a")).toHaveLength(2);
      expect(await page.$$("#workspace-directory h3 a")).toHaveLength(2);
      expect(await page.$$(".tree-level-2")).toHaveLength(0);
      expect(
        await page.evaluate(() => {
          const main = document.querySelector(".board-wide")!;
          return (
            main.scrollWidth <= main.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }),
      ).toBe(true);
      await page.type("#workspace-directory input", "build");
      expect(
        await page.$eval("#workspace-directory h3 a", (a) => a.textContent),
      ).toBe("Build");
      expect(await page.$$("#workspace-directory h2 a")).toHaveLength(1);
      await page.keyboard.press("Escape");
      await page.type("#workspace-directory input", "team");
      expect(
        await page.$eval("#workspace-directory h2 a", (a) => a.textContent),
      ).toBe("Team");
      await page.click("#workspace-directory .directory-task");
      await page.waitForSelector(".tree-row.on " + row(demo + "/" + card));
      loginAs(ann);
      const hers = await browser.newPage();
      await hers.setViewport({ width: 1280, height: 840 });
      await hers.goto(origin + "/board/p/team");
      await hers.waitForSelector(row(demo));
      await hers.click(toggle);
      await hers.reload();
      await hers.waitForSelector(toggle);
      expect(await hers.$(row(demo))).toBeNull();
      await hers.click(directory);
      await hers.waitForSelector("#workspace-directory .directory-task");
      expect(
        await hers.$$eval("#workspace-directory h2 a", (a) =>
          a.map((x) => x.textContent),
        ),
      ).toEqual(["Team"]);
      expect(await hers.$(row(focus))).toBeNull();
      await hers.click("#workspace-directory button");
      expect(
        await hers.$$("#workspace-directory .directory-task"),
      ).toHaveLength(0);
      expect(await hers.$$("#workspace-directory h3 a")).toHaveLength(1);
      await hers.click("#workspace-directory button");
      expect(
        await hers.$$("#workspace-directory .directory-task"),
      ).toHaveLength(1);
      loginAs(bob);
      const his = await browser.newPage();
      await his.goto(origin + "/board/p/team");
      await his.waitForSelector(row(demo));
    },
    {
      prepare(dir) {
        const root = dir + "/workspaces";
        mkdirSync(root + "/eps-cnc/.board", { recursive: true });
        writeFileSync(root + "/eps-cnc/GOALS.md", "# EPS CNC");
        for (const file of ["harness.json", "model-catalog.json"])
          cpSync(
            root + "/team/.board/" + file,
            root + "/eps-cnc/.board/" + file,
          );
        createDeliveryProject(root, "eps-cnc", {
          id: focus.split("/")[1],
          title: "Build",
        });
        return {};
      },
    },
  );
}, 60000);

test("all projects start open, with no status folders even for eleven running branches", () => {
  const cards = Array.from({ length: 11 }, (_, i) => ({
    id: String(i),
    text: `Heat ${i}`,
    lane: "passing" as const,
    working: true as const,
  }));
  const list = ["one", "two"].map((ray) => ({
    ray,
    name: ray,
    documents: [{ id: "doc:notes", name: "Notes" }],
    projects: [
      {
        id: "demo",
        title: "Demo",
        cards,
        chats: [{ id: "old", title: "Earlier" }],
        messages: [{ id: "thread", name: "Chat" }],
      },
      { id: "quiet", title: "Quiet", cards: [] },
    ],
  }));
  const rows = treeRows(list, new Set());
  expect(rows.map((r) => r.key)).toEqual(
    list.flatMap(({ ray }) => [
      ray,
      ray + "/demo",
      ...cards.map((card) => `${ray}/demo/${card.id}`),
      ray + "/quiet",
    ]),
  );
  expect(treeRows(list, new Set(), "Notes")).toEqual([]);
});

test("all unarchived branches stay in the tree after reading, switching and reloading", async () => {
  await withTeam(async ({ browser, owner, project, post, board, dir }) => {
    const base = owner + "/board/p/team",
      demo = "team/" + project;
    const page = await browser.newPage();
    page.setDefaultTimeout(13000);
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(base);
    await page.waitForSelector(".tree-level-2 a");
    const task = async (
      name: string,
      reply: "working" | "new" | "old" | "error" | "idle",
    ) => {
      const card = crypto.randomUUID(),
        id = crypto.randomUUID();
      // Create the fixture without starting an unrelated automatic check writer.
      addBoardTask(dir + "/workspaces", "team", project, {
        id: card,
        name,
        text: name + " is ready",
      });
      if (reply === "idle") return card;
      const { id: chat } = await (
        await post(`/projects/${project}/topics`, { card })
      ).json();
      const at = new Date(
        Date.now() - (reply === "old" ? 25 * 3600000 : 0),
      ).toISOString();
      const turns = `${board}/harness/chats/${chat}/turns/`;
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        turns + id + ".json",
        JSON.stringify({
          id,
          at,
          text: "Check " + name,
          ...(reply === "working"
            ? { pid: process.pid }
            : {
                endedAt: at,
                ...(reply === "error"
                  ? { error: "Stopped" }
                  : { answer: "Ready: " + name }),
              }),
        }),
      );
      return card;
    };
    const working = await task("Oven heat", "working"),
      old = await task("Old answer", "old"),
      quiet = await task("Quiet work", "idle"),
      stopped = await task("Stopped work", "error"),
      fresh = await task("Door opens", "new");
    const archived = await task("Archived work", "new");
    const archive = (on: boolean) =>
      post(`/projects/${project}/tasks/${archived}`, { archive: on });
    expect((await archive(true)).ok).toBe(true);
    // This reader has not opened even the older reply.
    const { boardTree } = await import("./board-tree.ts");
    const snapshot = await (
      await boardTree(
        { headers: new Headers() },
        dir + "/workspaces",
        null,
        "early-reader",
        { since: "", chats: {} },
      )
    ).json();
    const cards = snapshot.workspaces[0].projects[0].cards;
    expect(cards.find((c: any) => c.id === old)).toMatchObject({ unread: 1 });
    expect(cards.find((c: any) => c.id === stopped)).toMatchObject({
      unread: 1,
    });
    const visible = [working, old, quiet, stopped, fresh]
      .map((id) => `${demo}/${id}`)
      .sort();
    const rows = treeRows(snapshot.workspaces, new Set());
    expect(rows.map((r) => r.key).sort()).toEqual(
      ["team", demo, ...visible].sort(),
    );
    expect(rows.find((r) => r.key === `${demo}/${old}`)?.unread).toBe(1);
    const row = (id: string) => `a[data-tree="${demo}/${id}"]`;
    const branches = () =>
      page.$$eval(".tree-level-3 a", (links) =>
        links.map((a) => a.getAttribute("data-tree")).sort(),
      );
    await page.waitForSelector(row(working) + " .dot.running");
    await page.waitForSelector(row(fresh) + " .tree-unread");
    await page.waitForSelector(row(archived), { hidden: true });
    expect(await branches()).toEqual(visible);
    if (process.env.SHOT_DIR)
      await page.screenshot({ path: `${process.env.SHOT_DIR}/active.png` });
    await page.click(row(fresh));
    await page.waitForFunction(() =>
      document
        .querySelector("#parallel-log")
        ?.textContent?.includes("Ready: Door opens"),
    );
    await page.waitForSelector(row(fresh) + " .tree-unread", { hidden: true });
    expect(await page.$(".tree-row.on " + row(fresh))).not.toBeNull();
    expect(await branches()).toEqual(visible);
    if (process.env.SHOT_DIR)
      await page.screenshot({ path: `${process.env.SHOT_DIR}/read.png` });
    await page.waitForSelector("#chat-text", { visible: true });
    expect(new URL(page.url()).searchParams.get("card")).toBe("door-opens");
    await page.click(`a[data-tree="${demo}"]`);
    await page.waitForSelector(".project-lists > summary", { visible: true });
    if (!(await page.$(".project-lists[open]")))
      await page.click(".project-lists > summary");
    await page.waitForSelector(`[data-task-id="${quiet}"]`, { visible: true });
    await page.click(`[data-task-id="${quiet}"] .task-card-title`);
    await page.waitForFunction(
      () => location.search === "?project=demo&card=quiet-work",
    );
    await page.waitForSelector("#chat-text", { visible: true });
    await page.waitForSelector(".tree-row.on " + row(quiet));
    expect(await branches()).toEqual(visible);
    await page.goto(base);
    await page.waitForSelector(row(working));
    expect(await branches()).toEqual(visible);
    expect(await page.$(row(fresh) + " .tree-unread")).toBeNull();
    expect((await archive(false)).ok).toBe(true);
    await page.waitForSelector(row(archived));
    expect((await archive(true)).ok).toBe(true);
    await page.waitForSelector(row(archived), { hidden: true });
    expect(await branches()).toEqual(visible);
    // The arrow button stands below the list, so it never covers an unread count.
    const projects = new URL("/board/projects", page.url()).href;
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 844 });
      await page.goto(projects);
      await page.waitForSelector(".tree-level-2 a");
      if (width < 901) await page.click("#pick-btn");
      await page.waitForSelector("#personal-sidebar-toggle", { visible: true });
      const [list, button] = await page.evaluate(() => [
        document.querySelector(".tree-list")!.getBoundingClientRect().bottom,
        document
          .querySelector("#personal-sidebar-toggle")!
          .getBoundingClientRect().top,
      ]);
      expect(list).toBeLessThanOrEqual(button!);
    }
  });
}, 60000);
