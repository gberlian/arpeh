import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 27 Dec: Files and Services have a link of their own on the page, only where there is something in them.
test("a page links Files and Services only where there is something in them", async () => {
  await withTeam(async ({ owner, browser, project, post, claude }) => {
    const second = randomUUID();
    const made = await post("/projects", {
      id: second,
      title: "Second",
      repository: { kind: "new" },
    });
    expect(made.status).toBe(201);
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const directory = projects.find((p) => p.id === project)!.repository;
    let services: "none" | "one" | "lost" = "none";
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.setViewport({ width: 1920, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (!request.url().includes("/api/board/shared/services"))
        return void request.continue().catch(() => {});
      const shop = {
        name: "shop",
        status: "running",
        managed: true,
        directory,
      };
      void request
        .respond({
          status: services === "lost" ? 500 : 200,
          contentType: "application/json",
          body: JSON.stringify({
            projects:
              services === "one" ? [{ ray: "team", services: [shop] }] : [],
            published: [],
          }),
        })
        .catch(() => {});
    });
    const lists = async (): Promise<string[]> =>
      (
        await page.$$eval(".page-facts [data-open-list]", (all) =>
          all.map((b) => (b as HTMLElement).dataset.openList!),
        )
      )
        .filter((list) => list === "files" || list === "services")
        .sort();
    const close = async () => {
      await page.keyboard.press("Escape");
      await page.waitForSelector("#list-window", { hidden: true });
    };
    const open = async (key: string) => {
      await page.click(`a[data-tree="${key}"]`);
      await page.waitForFunction(
        (k) =>
          document.querySelector<HTMLElement>(".tree-row.on a")?.dataset
            .tree === k,
        {},
        key,
      );
      await page.locator(".page-tools:not([open]) > summary").click();
      await Bun.sleep(800);
    };
    const files = "[data-open-list=files]",
      running = "[data-open-list=services]",
      bare: string[] = [];
    await page.goto(owner + "/board/p/team?project=" + project);
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector(`a[data-tree="team/${second}"]`);
    await Bun.sleep(1500);
    expect(await lists()).toEqual(bare);

    // A file attached elsewhere brings the link without a reload.
    const sent = await post("/projects/" + project + "/chat", {
      id: randomUUID(),
      model: claude,
      effort: "high",
      once: true,
      text: "Read the plan",
      images: [
        {
          name: "plan.pdf",
          data: btoa("Sample bytes"),
          mimeType: "application/pdf",
        },
      ],
    });
    expect(sent.ok).toBe(true);
    await page.waitForSelector(files, { visible: true, timeout: 45000 });
    await page.click(files);
    await page.waitForSelector("#project-details [data-upload]");
    expect(
      await page.$eval("#project-details", (e) => e.textContent),
    ).toContain("plan.pdf");
    await close();
    await open("team/" + second);
    expect(await lists()).toEqual(bare);
    // The workspace lists it with the project it came from.
    await open("team");
    await page.click(files);
    await page.waitForSelector("#project-details [data-upload]");
    expect(
      await page.$eval("[data-upload] small", (e) => e.textContent),
    ).toMatch(/^Demo · /);
    await close();

    services = "one";
    await page.reload();
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector(`a[data-tree="team/${second}"]`);
    await page.waitForSelector(running, { visible: true });
    await open("team/" + project);
    expect(await lists()).toEqual(["files", "services"]);
    await page.click(running);
    await page.waitForSelector("#project-details .host-service");
    expect(
      await page.$eval("#project-details .host-service", (e) => e.textContent),
    ).toContain("shop");
    await close();
    await open("team/" + second);
    expect(await lists()).toEqual(bare);

    // A status that cannot be read is not the same as nothing running.
    services = "lost";
    await page.reload();
    await page.waitForSelector(`a[data-tree="team/${project}"]`);
    await open("team/" + project);
    await Bun.sleep(1500);
    expect(await lists()).toContain("services");
    await open("team/" + second);
    expect(await lists()).toEqual(bare);
    await Bun.sleep(2500);
  });
}, 180000);
