import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { withTeam } from "./shared-chat-fixture.ts";

// The note of a Pull appears with the counts read after it, also when an older read of the repository is still on its way.
test("Pull stays busy until the counts read after it are shown", async () => {
  await withTeam(async ({ owner, browser, project, dir }) => {
    const url = owner + "/api/rays/team/projects/" + project + "/code",
      bare = dir + "/demo.git",
      other = dir + "/other";
    const { repo } = (await (await fetch(url)).json()) as {
      repo: { path: string };
    };
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=Test", "-c", "user.email=t@local", ...args],
        { stdio: "pipe" },
      );
    git("clone", "-q", "--bare", repo.path, bare);
    git("-C", repo.path, "remote", "add", "origin", bare);
    git("clone", "-q", bare, other);
    git("-C", other, "commit", "-q", "--allow-empty", "-m", "Newer");
    git("-C", other, "push", "-q");
    git("-C", repo.path, "fetch", "-q", "origin");

    let requestNumber = 0,
      hold = false,
      release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let caught = () => {};
    const reading = new Promise<void>((resolve) => (caught = resolve));
    const fresh = Promise.withResolvers<void>();
    const show = Promise.withResolvers<void>();
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.setViewport({ width: 1440, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      if (!hold || request.url() !== url || request.method() !== "GET")
        return void request.continue().catch(() => {});
      if (requestNumber++ === 1) {
        fresh.resolve();
        await show.promise;
        return void request.continue().catch(() => {});
      }
      const body = await (await fetch(url)).text();
      caught();
      await released;
      void request
        .respond({ status: 200, contentType: "application/json", body })
        .catch(() => {});
    });
    const open = async () => {
      // Escape can leave the project menu open behind the window.
      await page.waitForSelector("#agent-menu-trigger.project-lists", {
        visible: true,
      });
      if (
        !(await page.$$eval(".page-facts [data-open-list=code]", (nodes) =>
          nodes.some((e) => e.checkVisibility()),
        ))
      )
        await page.click("#agent-menu-trigger.project-lists > summary");
      await page.waitForSelector(".page-facts [data-open-list=code]", {
        visible: true,
      });
      await page.click(".page-facts [data-open-list=code]");
      await page.waitForSelector("#list-window [data-project-pull]", {
        visible: true,
      });
    };
    const row = () =>
      page.$eval("#project-details [data-project-pull]", (button) => ({
        button: button.textContent,
        counts: button.parentElement!.querySelector("small.mute")?.textContent,
        note:
          button.parentElement!.querySelector("[role=status]")?.textContent ??
          "",
      }));
    await page.goto(owner + "/board/p/team?project=" + project);
    await open();
    expect(await row()).toEqual({
      button: "Pull",
      counts: "1 behind",
      note: "",
    });
    await page.keyboard.press("Escape");
    await page.waitForSelector("#list-window", { hidden: true });
    hold = true;
    await open();
    await reading;
    const pulled = page.waitForResponse(
      (r) => r.url() === url && r.request().method() === "POST" && r.ok(),
    );
    await page.click("#project-details [data-project-pull]");
    await pulled;
    // The older read must not unlock the buttons during the next read.
    const stale = page.waitForResponse(
      (r) => r.url() === url && r.request().method() === "GET",
    );
    release();
    await (await stale).text();
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    expect(await row()).toEqual({
      button: "Pulling…",
      counts: "1 behind",
      note: "",
    });
    await fresh.promise;
    hold = false;
    show.resolve();
    await page.waitForSelector("#project-details .repo-branch [role=status]");
    expect(await row()).toEqual({
      button: "Pull",
      counts: "up to date at the last pull",
      note: "Pulled 1 commit from origin/main.",
    });
  });
}, 60000);
