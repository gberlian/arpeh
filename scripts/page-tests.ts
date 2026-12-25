/** The page tests need a board that already runs. This starts a throwaway one with sample content and runs them on it.
 * Run from the board folder: bun ../scripts/page-tests.ts */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { addBoardTask } from "../board/src/board-tasks.ts";
import { addRequirement } from "../board/src/card-actions.ts";
import { createDeliveryProject } from "../board/src/delivery-projects.ts";
import { withTeam } from "../board/src/shared-chat-fixture.ts";

let code = 1;
await withTeam(
  async ({ owner, dir, board, project, agent }: any) => {
    const root = path.join(dir, "workspaces");
    const save = (file: string, text: string) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    };
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as any;
    const repository = projects.find((p: any) => p.id === project)?.repository;
    if (repository) {
      save(
        path.join(repository, "README.md"),
        "# Demo\n\nA sample project whose guide greets every visitor by name.\n",
      );
      save(
        path.join(repository, "docs/how-it-works.md"),
        "# How it works\n\n" + "A paragraph of the guide.\n\n".repeat(20),
      );
      save(
        path.join(repository, "src/app.ts"),
        "export const greet = (name: string) => 'Hello ' + name;\n",
      );
      const git = (...args: string[]) =>
        spawnSync("git", [
          "-C",
          repository,
          "-c",
          "user.name=Page tests",
          "-c",
          "user.email=tests@localhost",
          ...args,
        ]);
      git("add", "-A");
      git("commit", "-qm", "Sample content");
    }
    save(
      path.join(root, "team/.apetown/results", project, "index.tsx"),
      'import { h, render } from "/board/vendor/tradjs-render.js";\nrender(<h1>Demo</h1>, document.querySelector("#app"));\n',
    );
    await addRequirement(root, "team", project, "The guide greets Ann", {
      script: "echo Hello Ann",
    });
    await addRequirement(root, "team", project, "The guide greets Bob", {
      script: "echo no greeting; exit 1",
    });
    for (const who of ["everyone", "visitors", "teachers", "students"])
      addBoardTask(root, "team", project, {
        id: crypto.randomUUID(),
        text: "The guide greets " + who,
      });
    createDeliveryProject(root, "team", {
      id: crypto.randomUUID(),
      title: "Second",
    });
    for (const chat of [project, agent.id])
      for (let i = 0; i < 4; i++) {
        const id = crypto.randomUUID(),
          at = new Date(Date.now() - (10 - i) * 60_000).toISOString();
        save(
          path.join(board, "harness/chats", chat, "turns", id + ".json"),
          JSON.stringify({
            id,
            at,
            endedAt: at,
            text: "Question " + i,
            answer: "A sample answer. ".repeat(60),
          }),
        );
      }
    // The tests read the project list once, so both projects must be in it first.
    for (let i = 0; i < 100; i++) {
      const now = (await (
        await fetch(owner + "/api/rays/team/projects")
      ).json()) as any;
      if (now.projects?.length === 2) break;
      await Bun.sleep(200);
    }
    const child = Bun.spawn(
      [
        process.execPath,
        "test",
        "src/chat-page.browser.test.ts",
        ...process.argv.slice(2),
      ],
      {
        env: {
          ...process.env,
          APETOWN_BOARD_PORT: new URL(owner).port,
          APETOWN_BOARD_WORKSPACE: "team",
          APETOWN_BOARD_PROJECT: project,
          APETOWN_BOARD_ROOT: root,
        },
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    code = await child.exited;
  },
  {
    prepare: (dir: string) => {
      const quiet = path.join(dir, "workspaces/quiet");
      mkdirSync(path.join(quiet, ".board"), { recursive: true });
      writeFileSync(path.join(quiet, "GOALS.md"), "# Quiet");
      return {};
    },
  },
);
process.exit(code);
