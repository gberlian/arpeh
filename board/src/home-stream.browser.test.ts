import { test, expect } from "bun:test";
import { writeFileSync, mkdirSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture";

test("Home updates the decision and reply stream next to the same personal conversation", async () => {
  await withTeam(
    async ({ owner, browser, dir, project, post, ann, claude }) => {
      const waiting = dir + "/workspaces/team/decisions/pending",
        id = "d-20270101T103030-12345678ab";
      mkdirSync(waiting, { recursive: true });
      const decision = {
        id,
        allowNote: true,
        title: "Which finish for the door?",
        createdAt: new Date().toISOString(),
        question: "Pick a finish",
        options: [
          { key: "blue", label: "Blue" },
          { key: "green", label: "Green" },
        ],
      };
      writeFileSync(waiting + "/" + id + ".json", JSON.stringify(decision));
      const card = crypto.randomUUID();
      await post("/projects/" + project + "/tasks", {
        id: card,
        name: "Door opens",
        text: "The door opens",
      });
      const topic = await (
        await post("/projects/" + project + "/topics", { card })
      ).json();
      const p = await browser.newPage(),
        errors: string[] = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      p.setDefaultTimeout(16000);
      await p.setViewport({ width: 1440, height: 900 });
      await p.goto(owner + "/board/projects");
      const frame = await (await p.waitForSelector("#home-agent[src]", {
        visible: true,
      }))!.contentFrame();
      if (!frame) throw Error("Home is missing its conversation");
      const shot = async (name: string) => {
        if (process.env.HOME_SHOTS)
          await p.screenshot({ path: `${process.env.HOME_SHOTS}/${name}.png` });
      };
      try {
        await frame.waitForSelector("#notice-strip [data-kind=decision]", {
          visible: true,
        });
        await frame.waitForSelector(
          "#parallel-model[data-chat]:not(:disabled)",
        );
        await frame.waitForSelector("#chat-text", { visible: true });
        await frame.click("#chat-text");
        await frame.type("#chat-text", "Is this ready?");
        await frame.waitForFunction(
          () =>
            document.querySelector<HTMLTextAreaElement>("#chat-text")?.value ===
            "Is this ready?",
        );
        const turn = crypto.randomUUID();
        expect(
          (
            await post("/chats/" + topic.id, {
              id: turn,
              text: "Oil the hinges",
              once: true,
              model: claude,
              effort: "high",
            })
          ).ok,
        ).toBe(true);
        expect(
          (
            await ann.ask("/chats/" + project, {
              id: crypto.randomUUID(),
              text: "@Owner the paint is dry",
            })
          ).ok,
        ).toBe(true);
        await frame.waitForFunction(
          (turn) =>
            document
              .querySelector(`#notice-strip [data-kind=reply][href$="${turn}"]`)
              ?.textContent?.includes("answered by") &&
            document
              .querySelector("#notice-strip [data-kind=mention]")
              ?.textContent?.includes("paint is dry"),
          {},
          turn,
        );
        expect(
          await frame.$eval(
            "#chat-text",
            (e) => (e as HTMLTextAreaElement).value,
          ),
        ).toBe("Is this ready?");
        for (const width of [1440, 901, 390]) {
          await p.setViewport({ width, height: 900 });
          await Bun.sleep(250);
          await shot("home-" + width);
          const layout = await frame.evaluate(() => {
            const rect = (s: string) =>
                document.querySelector(s)!.getBoundingClientRect(),
              left = rect("#notice-strip"),
              right = rect(".personal-view > .chat"),
              items = [
                ...document.querySelectorAll<HTMLElement>(
                  "#notice-strip .notice-row",
                ),
              ].map((e) => Date.parse(e.dataset.at!));
            return {
              apart:
                left.width > 0 &&
                left.right <= right.left &&
                right.right === innerWidth,
              order: items.every((t, i) => !i || items[i - 1]! >= t),
              overflow: document.documentElement.scrollWidth - innerWidth,
              inside: !!document.querySelector(".chat .notice-row"),
            };
          });
          console.log(width, layout);
          expect(layout).toEqual({
            apart: width > 390,
            order: true,
            overflow: 0,
            inside: false,
          });
        }
        await frame.click(".stream-chat");
        expect(
          await frame.$eval(
            "#chat-text",
            (e) => (e as HTMLTextAreaElement).value,
          ),
        ).toBe("Is this ready?");
        await frame.waitForSelector("#chat-text", { visible: true });
        await shot("phone-chat");
        await frame.click("#notice-open");
        await frame.click(".stream-filter button:nth-child(2)");
        expect(await frame.$$("#notice-strip .notice-row")).toHaveLength(1);
        await frame.click("#notice-strip [data-kind=decision]");
        await p.waitForSelector("#card-decision-form", { visible: true });
        await shot("decision");
        writeFileSync(
          waiting + "/" + id + ".answer.json",
          JSON.stringify({ key: "blue", at: new Date().toISOString() }),
        );
        await p.goto(owner + "/");
        const f = await (await p.waitForSelector(
          "#home-agent[src]",
        ))!.contentFrame();
        await f!.waitForSelector("#notice-strip [data-kind=reply]");
        await f!.waitForFunction(
          () => !document.querySelector("#notice-strip [data-kind=decision]"),
        );
        await f!.locator(`#notice-strip a[href$="${turn}"]`).click();
        await p.waitForFunction(
          () =>
            document.body.innerText.includes("Oil the hinges") &&
            document.body.innerText.includes("answered by"),
        );
        await shot("reply");
        expect(errors).toEqual([]);
      } catch (e) {
        await shot("failure");
        console.log(
          "Home errors",
          errors,
          "url",
          p.url(),
          await frame
            .evaluate(() => document.body.innerText.slice(0, 480))
            .catch(() => ""),
        );
        throw e;
      }
    },
  );
}, 60000);
