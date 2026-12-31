import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { boardTasks } from "./board-tasks";
import { addRequirement } from "./card-actions";
import { listProjectChats } from "./harness/project-chats";
import { withTeam } from "./shared-chat-fixture";

// Owner 26 Dec: topics are structured around requirement cards.
test(
  "a card has one topic, its agent gets the card as it is now, and a topic can move under a card",
  async () =>
    withTeam(async ({ dir, owner, post, project, claude, ann }) => {
      const program = path.join(dir, "bin/claude"),
        root = path.join(dir, "workspaces"),
        topics = "/projects/" + project + "/topics";
      writeFileSync(
        program,
        readFileSync(program, "utf8").replace(
          /^cat > .*$/m,
          (line) =>
            line +
            `\n{ printf '%s ' "$@"; for a in "$@"; do if [ -f "$a" ]; then cat "$a"; fi; done; } > "$HOME/fixture-args"`,
        ),
      );
      const get = async (route: string): Promise<any> =>
        (await fetch(owner + "/api/rays/team" + route)).json();
      const told = async (chat: string, text: string) => {
        const sent = await post("/chats/" + chat, { id: randomUUID(), text });
        expect(sent.status).toBe(202);
        for (let i = 0; i < 100; i++) {
          const now = await get("/chats/" + chat),
            last = now.turns.at(-1);
          if (!now.busy && last?.text === text && last.answer)
            return ["fixture-args", "fixture-prompt"]
              .map((f) => readFileSync(path.join(dir, "home", f), "utf8"))
              .join(" ");
          await Bun.sleep(100);
        }
        throw Error("No reply to " + text);
      };
      await post("/chats/" + project + "/model", {
        model: claude,
        effort: "high",
      });
      const card = async (text: string, script: string) => {
        await addRequirement(root, "team", project, text, { script });
        return boardTasks(root, "team", project).find((t) => t.text === text)!
          .id;
      };
      const oven = await card(
          "The oven reaches 200 degrees",
          "echo oven: 140 degrees; exit 1",
        ),
        hours = await card("Opening hours are on the site", "echo hours found");

      // Two people press Discuss at once: one topic.
      const opened = await Promise.all([
        post(topics, { card: oven }),
        ann.ask(topics, { card: oven }),
      ]);
      const [topic, same] = await Promise.all(
        opened.map(async (r) => (await r.json()).id),
      );
      expect(same).toBe(topic);
      const first = await told(topic, "What is missing?");
      expect(first).toContain(
        `Card ${oven} (Does not work): The oven reaches 200 degrees`,
      );
      expect(first).toContain("echo oven: 140 degrees; exit 1");
      expect(first).not.toContain("Opening hours are on the site");
      expect(
        (
          await post("/projects/" + project + "/tasks/" + oven, {
            script: "echo oven: 205 degrees",
          })
        ).ok,
      ).toBe(true);
      expect(await told(topic, "And now?")).toContain(`Card ${oven} (Works)`);
      expect(await told(project, "Something else")).not.toContain(
        "Card " + oven,
      );

      const old = await (await post(topics, { title: "Old talk" })).json();
      const cardOf = (id: string) =>
        listProjectChats(root, "team").find((c) => c.id === id)?.topic?.card;
      expect((await post(topics, { topic: old.id, card: hours })).ok).toBe(
        true,
      );
      expect(cardOf(old.id)).toBe(hours);
      expect((await (await post(topics, { card: hours })).json()).id).toBe(
        old.id,
      );
      expect((await post(topics, { topic: old.id, card: "" })).ok).toBe(true);
      expect(cardOf(old.id)).toBeUndefined();
      expect((await post(topics, { topic: project, card: hours })).status).toBe(
        404,
      );
      expect((await post(topics, { card: randomUUID() })).status).toBe(404);
    }),
  60_000,
);
