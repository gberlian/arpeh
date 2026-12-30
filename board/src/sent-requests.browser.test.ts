// Owner 29 Dec: "since you already scheduled a message what you can do edit it or something?"
import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { showMessages } from "./shared-chat-fixture.ts";
import { requestId, withTwoBoards } from "./two-boards-fixture.ts";

const shots = process.env.SENT_SHOTS;
test(
  "an agent edits and takes back its waiting requests on this board and on a connected one, and the owner edits and removes them in the chat",
  () =>
    withTwoBoards(async ({ near, site, infra, agent, hold, release }) => {
      const busy = hold();
      await site.say("Work on " + busy);
      await site.working(busy);
      const send = (text: string): [string, Record<string, unknown>] => [
        "project_message",
        { project: site.project, text },
      ];
      const first = requestId((await agent(send("Prepare the move")))[0]);
      const typed = await site.say("Typed by the owner");
      const [b, c] = await agent(
          send("Order a server"),
          send("Paint the door"),
        ),
        second = requestId(b),
        third = requestId(c);
      const [edited, back, list] = await agent(
        ["request_edit", { turn: first, text: "Leave the server where it is" }],
        ["request_take_back", { turn: second }],
        ["requests_sent"],
      );
      expect(edited).toStartWith("Changed.");
      expect(back).toContain("It never runs there");
      expect(list!.match(/WAITING/g)).toHaveLength(2);
      expect(await site.waiting()).toEqual([
        "[Workspace agent] Leave the server where it is",
        "Typed by the owner",
        "[Workspace agent] Paint the door",
      ]);

      // The owner in the chat: an edit says who made it, Remove asks first.
      const page = await near.browser.newPage(),
        errors: string[] = [];
      page.setDefaultTimeout(12_000);
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.setViewport({ width: 1320, height: 900 });
      await page.goto(near.owner + "/board/p/team?project=" + site.project, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("#parallel-log .ex");
      await showMessages(page, "all");
      // A project's messages stand behind its Messages link.
      await page.locator("[data-open-list=messages]").click();
      await page.waitForSelector("#parallel-log .ex", { visible: true });
      const at = (id: string) => `[data-waiting-turn="${id}"]`,
        line = (id: string) =>
          page.$eval(at(id) + " .turn-by", (e: Element) => e.textContent);
      await page.waitForSelector(at(first));
      expect(await line(first)).toStartWith(
        "Workspace agent · queued · edited ",
      );
      await page.click(at(third) + " [data-edit-queued]");
      await page.focus(at(third) + " [data-queue-text]");
      await page.keyboard.type(" blue");
      await page.click(at(third) + " [data-save-queued]");
      await page.waitForFunction(
        (s: string) =>
          document
            .querySelector(s)
            ?.textContent?.includes("edited by the owner"),
        {},
        at(third),
      );
      expect((await site.waiting())[2]).toBe(
        "[Workspace agent] Paint the door blue",
      );
      const shoot = async (name: string) => {
        if (!shots) return;
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: `${shots}/${name}.png` });
      };
      await shoot("computer");
      const asked: string[] = [];
      page.once("dialog", (d) => (asked.push(d.message()), void d.dismiss()));
      await page.click(at(third) + " [data-remove-queued]");
      expect(await site.waiting()).toHaveLength(3);
      page.once("dialog", (d) => void d.accept());
      await page.click(at(third) + " [data-remove-queued]");
      await page.waitForFunction(
        (s: string) => !document.querySelector(s),
        {},
        at(third),
      );
      expect(asked).toEqual([
        "Remove this waiting request? It will not start.",
      ]);
      // What is urgent goes first; the running reply is not cut off.
      await page.click(at(typed) + " [data-first-queued]");
      await page.waitForFunction(
        (s: string) =>
          document.querySelector(s)?.textContent?.includes("queued first"),
        {},
        at(typed),
      );
      expect(await page.$(at(typed) + " [data-first-queued]")).toBeNull();
      expect(await site.waiting()).toEqual([
        "Typed by the owner",
        "[Workspace agent] Leave the server where it is",
      ]);
      await page.setViewport({ width: 390, height: 844 });
      await page.waitForSelector(at(first));
      await page.$eval(at(first), (e: Element) => e.scrollIntoView());
      await shoot("phone");

      release(busy);
      const ran = [
        "Work on " + busy,
        "Typed by the owner",
        "[Workspace agent] Leave the server where it is",
      ];
      expect(await site.received()).toEqual(ran);
      await page.setViewport({ width: 1320, height: 900 });
      await page.waitForFunction(() =>
        [...document.querySelectorAll("#parallel-log .turn-by")].some(
          (e) => e.textContent === "Workspace agent · edited",
        ),
      );
      await shoot("started");

      // One that has started is reported as started. Stopped on request, its correction starts next.
      const long = hold(),
        report = "Write the report " + long,
        started = requestId((await agent(send(report)))[0]);
      await site.working(long);
      const [late, now] = await agent(
        ["request_edit", { turn: started, text: "Only the plan" }],
        ["requests_sent"],
      );
      expect(late).toStartWith("NOT CHANGED");
      expect(late).toContain("has already started");
      expect(now!.split(String.fromCharCode(10))[0]).toContain("STARTED");
      await site.say("Typed later");
      const [stopped] = await agent([
        "request_edit",
        { turn: started, text: "Only the plan", stop: "yes" },
      ]);
      expect(stopped).toContain(
        "was stopped. What it had already changed stays",
      );
      release(long);
      expect(await site.received()).toEqual([
        ...ran,
        "[Workspace agent] " + report,
        "[Workspace agent] Only the plan",
        "Typed later",
      ]);

      // The same between two boards.
      const away = hold();
      await infra.say("Work on " + away);
      await infra.working(away);
      const over = (text: string): [string, Record<string, unknown>] => [
          "workspace_message",
          { workspace: "away", project: "infra", text },
        ],
        sent = (
          await agent(over("Prepare the move"), over("Order a server"))
        ).map(requestId);
      const there = await agent(
        ["request_edit", { turn: sent[0], text: "Do not move it" }],
        ["request_take_back", { turn: sent[1] }],
      );
      expect(there[0]).toStartWith("Changed.");
      expect(there[1]).toContain("It never runs there");
      release(away);
      expect(await infra.received()).toEqual([
        "Work on " + away,
        "[from team workspace agent] Do not move it",
      ]);
      const [after] = await agent([
        "request_take_back",
        { turn: sent[0], stop: "yes" },
      ]);
      expect(after).toContain("has already ended its work");

      // One that runs on the other board is stopped there, and its correction starts next.
      const far = hold(),
        [there2] = await agent(over("Write the report " + far)),
        running = requestId(there2);
      await infra.working(far);
      const [tooLate] = await agent(["request_take_back", { turn: running }]);
      expect(tooLate).toContain("has already started");
      const [halted] = await agent([
        "request_edit",
        { turn: running, text: "Only the plan", stop: "yes" },
      ]);
      expect(halted).toMatch(/was stopped|was told to stop/);
      expect(halted).toContain("Your corrected words start next there");
      release(far);
      expect((await infra.received()).slice(2)).toEqual([
        "[from team workspace agent] Write the report " + far,
        "[from team workspace agent] Only the plan",
      ]);
      expect(errors).toEqual([]);
    }),
  150_000,
);
