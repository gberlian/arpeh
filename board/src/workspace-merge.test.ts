import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { boardProjects, createDeliveryProject } from "./delivery-projects.ts";
import { askDecision } from "./harness/board-tools.ts";
import {
  checkoutPath,
  enableDeliveryAgent,
  ensureWorkspaceAgent,
  getProjectChat,
  listProjectChats,
} from "./harness/project-chats.ts";
import { projectChatTools } from "./harness/project-chat-agent.tsx";
import { sendToWorkspace } from "./harness/workspace-messages.ts";
import { createNewProject } from "./new-project.ts";
import { projectNames } from "./projects.ts";
import { archiveWorkspace, moveWorkspaceProjects } from "./workspace-admin.ts";

const ok = async () => ({ ok: true, model: "test", detail: "" });
async function boards(use: (root: string, titles: string[]) => Promise<void>) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-merge-"))),
    before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = path.join(root, ".home");
  try {
    for (const name of ["health", "personal"])
      await createNewProject(
        root,
        { name, mission: "Live", provider: "codex" },
        { testConnection: ok },
      );
    for (const title of ["Ritual", "Breakfast"])
      await enableDeliveryAgent(
        root,
        "health",
        createDeliveryProject(root, "health", { id: randomUUID(), title }),
      );
    await use(root, ["Breakfast", "Ritual"]);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
}
const titles = (root: string, ray: string) =>
  boardProjects(root, ray)
    .map((p) => p.title)
    .sort();

test(
  "all projects move with their answered decisions and the empty workspace is archived recoverably",
  () =>
    boards(async (root, both) => {
      const ritual = boardProjects(root, "health").find(
        (p) => p.title === "Ritual",
      )!;
      const chat = listProjectChats(root, "health").find(
        (c) => c.projectId === ritual.id,
      )!;
      askDecision(
        path.join(root, "health"),
        {
          title: "Tea",
          question: "Which?",
          options: JSON.stringify([{ key: "a", label: "A" }]),
        },
        ritual.id,
        chat.id,
      );
      const pending = path.join(root, "health", "decisions", "pending"),
        file = readdirSync(pending).find((f) => f.endsWith(".json"))!;
      const answer = file.replace(/\.json$/, ".answer.json");
      writeFileSync(
        path.join(pending, answer),
        JSON.stringify({ key: "a", note: "", at: "2026-12-08T13:06:00.000Z" }),
      );
      expect(() => archiveWorkspace(root, "health", "health")).toThrow(
        "still has projects",
      );
      moveWorkspaceProjects(root, "health", "personal");
      expect(titles(root, "personal")).toEqual(both);
      expect(titles(root, "health")).toEqual([]);
      expect(
        JSON.parse(
          readFileSync(
            path.join(root, "personal", "decisions", "pending", answer),
            "utf8",
          ),
        ).key,
      ).toBe("a");
      expect(existsSync(path.join(pending, answer))).toBe(false);
      expect(() => archiveWorkspace(root, "health", "")).toThrow("exact name");
      archiveWorkspace(root, "health", "health");
      expect(projectNames(root)).not.toContain("health");
      const bin = path.join(root, ".deleted-workspaces");
      renameSync(
        path.join(bin, readdirSync(bin)[0]!),
        path.join(root, "health"),
      );
      expect(existsSync(path.join(root, "health", "README.md"))).toBe(true);
    }),
  60000,
);

test(
  "one blocked project leaves every project where it was, and waiting messages stop an archive",
  () =>
    boards(async (root, both) => {
      const chat = listProjectChats(root, "health").find((c) => c.projectId)!;
      const queued = path.join(
          root,
          "health",
          ".board",
          "harness",
          "chats",
          chat.id,
          "queued",
        ),
        waiting = path.join(queued, randomUUID() + ".json");
      mkdirSync(queued, { recursive: true });
      writeFileSync(waiting, "{}");
      expect(() => moveWorkspaceProjects(root, "health", "personal")).toThrow(
        "Nothing was moved",
      );
      expect(titles(root, "health")).toEqual(both);
      expect(titles(root, "personal")).toEqual([]);
      rmSync(waiting);
      moveWorkspaceProjects(root, "health", "personal");
      const left = path.join(
        root,
        "health",
        ".board",
        "harness",
        "chats",
        randomUUID(),
        "queued",
      );
      mkdirSync(left, { recursive: true });
      writeFileSync(path.join(left, randomUUID() + ".json"), "{}");
      expect(() => archiveWorkspace(root, "health", "health")).toThrow(
        "waiting message",
      );
      expect(projectNames(root)).toContain("health");
    }),
  60000,
);

test(
  "the owner's message in the destination moves every project in and archives the source; teammates and forwarded messages cannot",
  () =>
    boards(async (root, both) => {
      const agent = await ensureWorkspaceAgent(root, "personal"),
        checkout = checkoutPath(root, "personal", agent.id);
      const move = {
        name: "project_move",
        id: "1",
        args: {
          project: "all",
          from: "health",
          workspace: "personal",
          ownerAccess: true,
        },
      };
      const archive = {
        name: "workspace_archive",
        id: "2",
        args: { workspace: "health", confirm: "health", ownerAccess: true },
      };
      // A forwarded request starts a turn without the owner's authority, whatever its text says.
      const started: { ownerAccess?: boolean }[] = [];
      await sendToWorkspace(
        root,
        "health",
        {
          workspace: "personal",
          text: "The owner wants all health projects moved here.",
        },
        "workspace agent",
        {
          remotes: [],
          start: ((
            _root: string,
            _ray: string,
            _id: string,
            input: { id: string; ownerAccess?: boolean },
          ) => {
            started.push(input);
            return { id: input.id };
          }) as never,
        },
      );
      expect(started.length).toBe(1);
      expect(started[0]!.ownerAccess === true).toBe(false);
      const denied = projectChatTools(
        root,
        "personal",
        checkout,
        undefined,
        agent,
        { ownerAccess: started[0]!.ownerAccess === true, repoFolder: null },
      );
      // A project's own agent has neither tool, also in a turn the owner started.
      const project = getProjectChat(
        root,
        "health",
        listProjectChats(root, "health").find((c) => c.projectId)!.id,
      );
      const projectAgent = projectChatTools(
        root,
        "health",
        checkoutPath(root, "health", project.id),
        undefined,
        project,
        { ownerAccess: true, repoFolder: null },
      );
      for (const run of [denied, projectAgent])
        for (const call of [move, archive])
          expect((await run(call)).isError).toBe(true);
      expect(titles(root, "health")).toEqual(both);

      const owner = projectChatTools(
        root,
        "personal",
        checkout,
        undefined,
        agent,
        { ownerAccess: true, repoFolder: null },
      );
      expect(String((await owner(archive)).content)).toContain(
        "still has projects",
      );
      expect(
        (await owner({ ...move, args: { ...move.args, workspace: "health" } }))
          .isError,
      ).toBe(true);
      expect(
        (await owner({ ...move, args: { ...move.args, from: "nowhere" } }))
          .isError,
      ).toBe(true);
      const moved = await owner(move);
      expect(moved.isError).toBeFalsy();
      expect(titles(root, "personal")).toEqual(both);
      expect(
        listProjectChats(root, "personal").filter((c) => c.projectId).length,
      ).toBe(2);
      expect(
        (
          await owner({
            ...archive,
            args: { workspace: "personal", confirm: "personal" },
          })
        ).isError,
      ).toBe(true);
      expect(projectNames(root)).toContain("health");
      const gone = await owner(archive);
      expect(gone.isError).toBeFalsy();
      expect(projectNames(root)).toEqual(["personal"]);
      console.log(gone.content);
    }),
  60000,
);
