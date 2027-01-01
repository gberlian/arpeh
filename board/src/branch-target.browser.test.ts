import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync, appendFileSync, unlinkSync } from "node:fs";
import { projectCodeRepository } from "./delivery-projects.ts";
import { withTeam } from "./shared-chat-fixture.ts";
import { servicesFile, servicesDir, logFile, streamFile } from "./services.ts";

test("one result per branch, persistent across reloads, without switching chats", async () => {
  await withTeam(
    async ({ dir, owner, browser, project, claude, post, ann }) => {
      const root = dir + "/workspaces",
        ws = root + "/team",
        repo = projectCodeRepository(root, "team", project)!,
        id = crypto.randomUUID(),
        other = crypto.randomUUID(),
        tasks = "/projects/" + project + "/tasks",
        url = owner + "/board/p/team?project=" + project + "&card=";
      await post("/chats/" + project + "/model", {
        model: claude,
        effort: "high",
      });
      mkdirSync(ws + "/docs", { recursive: true });
      writeFileSync(
        ws + "/docs/recipe.md",
        "# Recipe\n\nRest the dough for one hour.",
      );
      writeFileSync(
        repo + "/cookbook.md",
        "# Kitchen guide\n\nServe the bread warm.",
      );
      mkdirSync(servicesDir(ws), { recursive: true });
      for (const name of ["oven", "not-here"])
        writeFileSync(
          servicesDir(ws) + "/" + name + ".json",
          JSON.stringify({ name, wanted: "down", status: "stopped" }),
        );
      writeFileSync(
        servicesFile(ws),
        JSON.stringify([
          { name: "oven", command: "true", cwd: repo },
          { name: "not-here", command: "true", cwd: ws },
        ]),
      );
      writeFileSync(logFile(ws, "oven"), "Heat reached 180\n");
      writeFileSync(streamFile(ws, "oven", "stderr"), "Check the door\n");
      const added = await post(tasks, {
        id,
        text: "Bake the bread",
        name: "Bread baking",
        target: "workspace:docs/recipe.md",
      });
      expect(added.ok).toBe(true);
      await post(tasks, {
        id: other,
        text: "Another branch",
        name: "Second branch",
      });
      expect((await ann.ask("/projects/" + project + "/targets")).status).toBe(
        403,
      );
      expect((await ann.ask("/services/oven/logs?stream=history")).status).toBe(
        403,
      );
      expect(
        (await ann.ask(tasks + "/" + id, { target: "artifact" })).status,
      ).toBe(403);
      const page = await browser.newPage(),
        errors: string[] = [];
      page.setDefaultTimeout(14000);
      page.on("pageerror", (e) => errors.push(String(e)));
      const shot = async (name: string) => {
        if (process.env.TARGET_SHOTS)
          await page.screenshot({
            path: `${process.env.TARGET_SHOTS}/${name}.png`,
          });
      };
      await page.setViewport({ width: 1560, height: 900 });
      const seen = async (selector: string, words: string) => {
        await page.waitForFunction(
          (s, w) => document.querySelector(s)?.textContent?.includes(w),
          {},
          selector,
          words,
        );
        await page.waitForSelector("#chat-text", { visible: true });
        const result = await page.evaluate((s) => {
          const left = document.querySelector(s)!.getBoundingClientRect(),
            right = document
              .querySelector("#chat-text")!
              .getBoundingClientRect();
          return {
            alone: document.querySelectorAll(
              "#project-details > :is(.branch-artifact,.branch-document,.branch-logs)",
            ).length,
            beside:
              left.right <= right.left && left.width > 250 && left.height > 200,
            draft: (document.querySelector("#chat-text") as HTMLTextAreaElement)
              .value,
          };
        }, selector);
        console.log(words, result);
        expect(await page.$(".artifact-actions")).toBeNull();
        expect(result.alone).toBe(1);
        expect(result.beside).toBe(true);
        return result;
      };
      const choose = async (target: string) => {
        await page.locator(".branch-head .row-menu summary").click();
        await page.locator("[data-choose-target]").click();
        await page.waitForSelector("#branch-target", { visible: true });
        const choices = await page.$$eval("#branch-target option", (els) =>
          els.map((e) => (e as HTMLOptionElement).value),
        );
        expect(choices).not.toContain("service:not-here");
        expect(choices).toContain(target);
        await page.select("#branch-target", target);
        if (target === "service:oven") await shot("assignment");
        await page.locator(".branch-choice [type=submit]").click();
        await page.waitForSelector(".branch-choice", { hidden: true });
      };
      try {
        await page.goto(url + id);
        await seen(".branch-document", "Rest the dough");
        await shot("document");
        await page.type("#chat-text", "When is the bread ready?");
        await page.locator("#chat-send:not(:disabled)").click();
        await page.waitForFunction(() =>
          document
            .querySelector("#parallel-log")
            ?.textContent?.includes("answered by"),
        );
        await page.type("#chat-text", "unfinished message");
        await choose("document:cookbook.md");
        expect((await seen(".branch-document", "Serve the bread")).draft).toBe(
          "unfinished message",
        );
        await choose("service:oven");
        expect((await seen(".branch-logs", "Heat reached 180")).draft).toBe(
          "unfinished message",
        );
        await page.reload();
        await seen(".branch-logs", "Heat reached 180");
        await shot("logs");
        expect(
          await page.$eval("#parallel-log", (el) => el.textContent),
        ).toContain("When is the bread ready?");
        appendFileSync(logFile(ws, "oven"), "Tray 2 ready\n");
        await seen(".branch-logs", "Tray 2 ready");
        await page.select(".branch-logs select", "stderr");
        await seen(".branch-logs", "Check the door");
        for (const target of [
          "document:../private.md",
          "workspace:../private.md",
          "service:not-here",
          "service:oven/../other",
          "remote:unknown",
          ["service:oven", "artifact"],
        ]) {
          expect((await post(tasks + "/" + id, { target })).ok).toBe(false);
        }
        await page.goto(url + other);
        await page.waitForSelector(".branch-artifact iframe", {
          visible: true,
        });
        expect(await page.$(".branch-logs")).toBeNull();
        await page.goto(url + id);
        await seen(".branch-logs", "Tray 2 ready");
        await choose("workspace:docs/recipe.md");
        await seen(".branch-document", "Rest the dough");
        await page.setViewport({ width: 390, height: 844 });
        await page.waitForFunction(
          () => document.documentElement.scrollWidth <= innerWidth,
        );
        await shot("phone");
        unlinkSync(ws + "/docs/recipe.md");
        await page.reload();
        await page.waitForSelector(".branch-document .mute");
        await page.waitForFunction(
          () =>
            !document
              .querySelector(".branch-document")
              ?.textContent?.includes("Loading"),
        );
        expect(await page.$(".branch-artifact")).toBeNull();
        await choose("artifact");
        await page.waitForSelector(".branch-artifact iframe", {
          visible: true,
        });
        expect(await page.$(".branch-document")).toBeNull();
        expect(errors).toEqual([]);
      } catch (error) {
        console.log(
          "Page errors",
          errors,
          "pane",
          await page
            .$eval("#project-details", (e) => e.textContent?.slice(-350))
            .catch(() => ""),
        );
        await shot("failure");
        throw error;
      }
    },
  );
}, 120000);
