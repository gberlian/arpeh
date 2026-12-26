import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 26 Dec: text sent just before its page closed came back as an unsent draft.
test(
  "a message sent just before its page closes returns as a draft only when it never arrived",
  () =>
    withTeam(async ({ owner, browser, project, post }) => {
      const open = async () => {
        const page = await browser.newPage();
        page.setDefaultTimeout(12000);
        await page.setViewport({ width: 1440, height: 900 });
        await page.goto(owner + "/board/p/team?project=" + project, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#parallel-model:not(:disabled)", {
          visible: true,
        });
        await Bun.sleep(800);
        return page;
      };
      type Tab = Awaited<ReturnType<typeof open>>;
      const box = (page: Tab) =>
        page.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value);
      const emptied = (page: Tab) =>
        page
          .waitForFunction(
            () =>
              !(document.querySelector("#chat-text") as HTMLTextAreaElement)
                .value,
          )
          .then(
            () => true,
            () => false,
          );
      /** The text comes back once the chat has loaded, which takes longer on a busy machine. */
      const shows = (page: Tab, text: string) =>
        page
          .waitForFunction(
            (text) =>
              (document.querySelector("#chat-text") as HTMLTextAreaElement)
                .value === text,
            {},
            text,
          )
          .then(
            () => true,
            () => false,
          );
      const send = async (page: Tab, text: string) => {
        await page.focus("#chat-text");
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
      };
      const onBoard = async (text: string) => {
        const chat = (await (
          await fetch(owner + "/api/rays/team/chats/" + project)
        ).json()) as {
          turns?: { text: string }[];
          waiting?: { text: string }[];
        };
        return [...(chat.turns ?? []), ...(chat.waiting ?? [])].filter((turn) =>
          turn.text.includes(text),
        ).length;
      };
      const arrived = async (text: string) => {
        for (let i = 0; i < 80 && !(await onBoard(text)); i++)
          await Bun.sleep(100);
        return onBoard(text);
      };
      /** What happens to the message on its way: the page never hears back, it never leaves, or it takes three seconds. */
      const network = async (page: Tab, mode: "unheard" | "lost" | "slow") => {
        // Until the list of chats has loaded, a message takes the route of the first one in a project.
        const route = "[/](chats[/][^/?]+|projects[/][^/?]+[/]chat)$";
        // On a busy machine, closing a page can let go of a message the browser holds back: a lost one stops inside the page.
        if (mode === "lost")
          return page.evaluate((route) => {
            const real = window.fetch.bind(window);
            window.fetch = ((
              input: string | URL | Request,
              init?: RequestInit,
            ) => {
              const from = input instanceof Request ? input : null;
              const method = init?.method ?? from?.method ?? "GET";
              return method === "POST" &&
                new RegExp(route).test(from?.url ?? String(input))
                ? new Promise(() => {})
                : real(input, init);
            }) as unknown as typeof fetch;
          }, route);
        await page.setRequestInterception(true);
        page.on("request", (r) => {
          const go = () => void r.continue().catch(() => {});
          if (r.method() !== "POST" || !new RegExp(route).test(r.url()))
            return go();
          if (mode === "slow") setTimeout(go, 3000);
          if (mode === "unheard")
            void fetch(r.url(), {
              method: "POST",
              headers: { ...r.headers(), origin: owner },
              body: r.postData(),
            });
        });
      };

      const unheard = await open();
      await network(unheard, "unheard");
      await send(unheard, "arrived unheard");
      expect(await arrived("arrived unheard")).toBe(1);
      await unheard.close();
      const afterUnheard = await open();
      expect(await box(afterUnheard)).toBe("");
      await afterUnheard.close();

      const lost = await open();
      await network(lost, "lost");
      await send(lost, "never delivered");
      await Bun.sleep(400);
      await lost.close();
      const afterLost = await open();
      expect(await shows(afterLost, "never delivered")).toBe(true);
      await afterLost.focus("#chat-text");
      await afterLost.keyboard.press("Enter");
      expect(await arrived("never delivered")).toBe(1);
      expect(await emptied(afterLost)).toBe(true);
      await afterLost.close();

      // A page can open while another one is clearing its confirmed message, after the first of the two removals.
      const halfway = await open();
      await halfway.evaluate(() => {
        const remove = Storage.prototype.removeItem,
          seen = window as unknown as { removed: number };
        seen.removed = 0;
        Storage.prototype.removeItem = function (key) {
          if (!key.startsWith("apetown-draft") || !seen.removed++)
            remove.call(this, key);
        };
      });
      await send(halfway, "read halfway");
      expect(await arrived("read halfway")).toBe(1);
      await halfway.waitForFunction(
        () => (window as unknown as { removed: number }).removed > 0,
      );
      await Bun.sleep(400);
      await halfway.close();
      const afterHalfway = await open();
      expect(await emptied(afterHalfway)).toBe(true);
      await afterHalfway.close();

      const slow = await open();
      await network(slow, "slow");
      await send(slow, "slow message");
      const second = await open();
      expect(await arrived("slow message")).toBe(1);
      expect(await emptied(second)).toBe(true);
      expect(await onBoard("slow message")).toBe(1);

      // A card's own chat only exists from its first message on.
      const card = crypto.randomUUID();
      await post("/projects/" + project + "/tasks", {
        id: card,
        text: "The door opens",
      });
      const link =
        "a[data-tree=" +
        JSON.stringify(["team", project, card].join("/")) +
        "]";
      const openCard = async () => {
        const page = await open();
        await page.waitForSelector(link, { visible: true });
        await page.click(link);
        await page.waitForFunction(
          (id) =>
            (
              document.querySelector(".tree-row.on a") as HTMLElement | null
            )?.dataset.tree?.endsWith(id),
          {},
          card,
        );
        await Bun.sleep(1500);
        return page;
      };
      const first = await openCard();
      await network(first, "lost");
      await send(first, "first words");
      await Bun.sleep(2500);
      await first.close();
      const afterFirst = await openCard();
      expect(await shows(afterFirst, "first words")).toBe(true);
      await afterFirst.focus("#chat-text");
      await afterFirst.keyboard.press("Enter");
      expect(await emptied(afterFirst)).toBe(true);
      await Bun.sleep(1500);
      await afterFirst.close();
      const again = await openCard();
      expect(await box(again)).toBe("");
      expect(
        await again.evaluate(
          () => document.body.innerText.split("first words").length - 1,
        ),
      ).toBe(1);
    }),
  120000,
);
