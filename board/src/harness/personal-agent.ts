/** Owner 27 Dec: one personal agent per signed-in person, above every workspace that person can open and no other.
 * Its conversation is an ordinary chat in a private folder outside all workspaces. */
import { createHash } from "node:crypto";
import path from "node:path";
import { boardTasks } from "../board-tasks.ts";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { jsx } from "jsx-ai/jsx-runtime";
import { installDir, settings } from "../config.ts";
import { projectNames } from "../projects.ts";
import { historyText } from "./history-search.ts";
import {
  checkpointTool,
  workspaceMessageTool,
  workspaceReadTool,
} from "./project-chat-prompt.ts";
import { catalogFile } from "./model-catalog.ts";
import { readConfig } from "./provider.ts";
import {
  readWorkspace,
  remoteBoards,
  remoteJson,
  sendToWorkspace,
} from "./workspace-messages.ts";
import { boardProjects } from "../delivery-projects.ts";
import { pendingDecisions } from "./board-status.ts";
import {
  brokenReplies,
  currentStep,
  ensureWorkspaceAgent,
  listProjectChats,
} from "./project-chats.ts";

export const personalRoot = () =>
  process.env.APETOWN_PERSONAL_ROOT || path.join(installDir(), "personal");
export const isPersonal = (root: string) =>
  path.resolve(root) === path.resolve(personalRoot());
/** The folder of one person's conversation; a teammate's login ID never appears in it. */
export const personFolder = (person: string) =>
  person === "owner"
    ? person
    : "p-" +
      createHash("sha256")
        .update("personal-agent:" + person)
        .digest("hex")
        .slice(0, 24);

/** Every conversation that exists, so that replies cut off or waiting for quota go on like any other. */
export const personalFolders = () =>
  existsSync(personalRoot())
    ? readdirSync(personalRoot()).filter((name) =>
        existsSync(path.join(personalRoot(), name, ".board", "harness.json")),
      )
    : [];

const DAY = 86_400_000;
const ago = (at: string, now: number) => {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  return minutes < 90 ? minutes + " min" : Math.round(minutes / 60) + " h";
};

/** What runs, waits and ended in the given workspaces, read from their chats at this moment. */
export function liveWork(root: string, workspaces: string[], now = Date.now()) {
  return workspaces
    .map((ray) => {
      try {
        const projects = new Map(
            boardProjects(root, ray).map((project) => [
              project.id,
              project.title,
            ]),
          ),
          chats: any[] = listProjectChats(root, ray);
        const place = (chat: any) => {
          if (!chat.projectId) return "workspace agent";
          const card =
            chat.topic?.card &&
            boardTasks(root, ray, chat.projectId, true).find(
              (task) => task.id === chat.topic.card,
            );
          return (
            (projects.get(chat.projectId) ?? chat.title) +
            (card
              ? ", requirement " + (card.name || card.text.slice(0, 60))
              : "")
          );
        };
        const step = (chat: any) =>
          chat.working
            ? currentStep(root, ray, chat.id, chat.working.turn)
            : "";
        const running = chats.filter((chat) => chat.running),
          waiting = chats.filter((chat) => chat.queued || chat.quotaWait),
          ended = chats
            .filter(
              (chat) =>
                !chat.running &&
                chat.ended?.line &&
                now - Date.parse(chat.updatedAt) < DAY,
            )
            .slice(0, 3),
          broken = chats.flatMap((chat) =>
            brokenReplies(root, ray, chat.id, now - DAY).map(
              (turn) =>
                "- STOPPED without an answer, started " +
                ago(turn.at, now) +
                " ago, " +
                place(chat) +
                ": " +
                turn.why +
                (turn.wentOn
                  ? " It went on by itself."
                  : turn.later
                    ? " It did not go on by itself; this chat has worked since."
                    : " Nothing has run in this chat since."),
            ),
          ),
          asked: any[] = pendingDecisions(root, ray);
        const lines = [
          ...running.map(
            (chat) =>
              "- RUNNING for " +
              ago(chat.updatedAt, now) +
              ", " +
              place(chat) +
              ": " +
              (chat.working?.line || "nothing written yet") +
              (step(chat) ? " Current step: " + step(chat) : ""),
          ),
          ...waiting.map(
            (chat) =>
              "- WAITING, " +
              place(chat) +
              ": " +
              (chat.quotaWait
                ? "out of AI quota"
                : "a message has not started"),
          ),
          ...broken,
          ...ended.map(
            (chat) =>
              "- Last reply started " +
              ago(chat.updatedAt, now) +
              " ago, " +
              place(chat) +
              ": " +
              chat.ended.line,
          ),
          ...(asked.length
            ? ["- Decisions waiting for a person: " + asked.length]
            : []),
        ];
        return (
          "## " + ray + "\n" + (lines.join("\n") || "Nothing in the last day.")
        );
      } catch (error) {
        return "## " + ray + "\nCould not be read: " + (error as Error).message;
      }
    })
    .join("\n\n");
}

/** The same for boards the owner reaches through a private connection. One that does not answer is named. */
async function remoteWork() {
  const parts = await Promise.all(
    remoteBoards().map(async (board) => {
      const read = (address: string): Promise<any> =>
        Promise.race([
          remoteJson(board.url, address),
          Bun.sleep(4000).then(() => {
            throw Error("no answer within 4 s");
          }),
        ]);
      try {
        const { turns = [] } = await read("/api/board/running-turns");
        const rays = [...new Set<string>(turns.map((turn: any) => turn.ray))];
        const lines = await Promise.all(
          rays.map(async (ray) =>
            ((await read("/api/rays/" + ray + "/chats")).chats ?? [])
              .filter((chat: any) => chat.running)
              .map(
                (chat: any) =>
                  "- RUNNING in " +
                  ray +
                  ", " +
                  chat.title +
                  ": " +
                  (chat.working?.line || "nothing written yet"),
              )
              .join("\n"),
          ),
        );
        return (
          "## The " +
          board.name +
          " board\n" +
          "Only running replies are read here, not stopped or waiting ones.\n" +
          (lines.filter(Boolean).join("\n") || "Nothing is running.")
        );
      } catch (error) {
        return (
          "## The " +
          board.name +
          " board\nIts state is unknown: " +
          (error as Error).message
        );
      }
    }),
  );
  return parts.join("\n\n");
}

/** Only the owner has a personal agent so far, so no other folder opens any workspace. */
const opens = (folder: string) =>
  folder === "owner" ? projectNames(settings().root) : [];
export async function liveState(folder: string) {
  return [
    "Read from the boards at " + new Date().toISOString() + ".",
    liveWork(settings().root, opens(folder)),
    folder === "owner" ? await remoteWork() : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const started = new Map<string, ReturnType<typeof ensureWorkspaceAgent>>();
/** The person's one conversation, made on first use with the AI connection of a workspace they can open. */
export function ensurePersonalAgent(folder: string) {
  const dir = path.join(personalRoot(), folder),
    file = path.join(dir, ".board", "harness.json");
  if (!existsSync(file)) {
    const root = settings().root,
      ray = opens(folder).find((name) => !!readConfig(root, name)),
      from = ray ? readConfig(root, ray) : null;
    if (!ray || !from)
      throw Error("Connect an AI account in one of your workspaces first.");
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // Its model menu starts with the list that workspace already has.
    const known = catalogFile(root, ray);
    if (existsSync(known))
      copyFileSync(known, catalogFile(personalRoot(), folder));
    const { provider, auth, model } = from;
    writeFileSync(
      file,
      JSON.stringify({ provider, auth, model, effort: "low" }, null, 2) + "\n",
      { mode: 0o600 },
    );
  }
  let chat = started.get(dir);
  if (!chat) {
    chat = ensureWorkspaceAgent(personalRoot(), folder);
    started.set(dir, chat);
    chat.catch(() => started.delete(dir));
  }
  return chat;
}

const param = (name: string, children: string, required = false) =>
  jsx("param", {
    name,
    type: "string",
    ...(required ? { required } : {}),
    children,
  });
/** How the personal level talks. The other three levels are in levelLine (project-chat-prompt.ts). */
export function personalAgentPrompt(all: any) {
  const children: any[] = [
    jsx("tool", {
      name: "work_now",
      description:
        "Reads again, at this moment, what every running reply is doing and what waits, in all workspaces.",
      children: [],
    }),
    workspaceReadTool(),
    workspaceMessageTool(),
    jsx("tool", {
      name: "words_search",
      description:
        "Finds the person's own earlier messages in one workspace, or in all of them.",
      children: [
        param("pattern", "A regular expression, case-insensitive.", true),
        param("workspace", "One workspace; leave out for all."),
      ],
    }),
    checkpointTool(),
  ];
  return {
    system: [
      "You are the person's personal agent, the top of four levels: personal (all workspaces), workspace, project and task (one requirement). You see all the work and talk with the person about it. You do none of the tasks yourself, and talking to you never touches a running reply.",
      "The live state of the boards stands at the end of their newest message, read when they wrote it. Say what is happening only from it, from work_now or from workspace_read, never from a guess. Say plainly when a reply stopped, waits, or its state is unknown.",
      "Give the whole picture: what matters now, what needs the person, and how things in different workspaces connect. Name the project each thing belongs to. Asked what is happening now, start with the replies that are running and the step each one is at. That state is only seconds old, so do not call work_now before your first answer. Leave out what does not matter. Speak as in a conversation: two to five short sentences that also work read aloud, without headings, tables, lists, commits, IDs, file names or technical terms. For more detail read the project with workspace_read and say whose answer it is, or name the project whose agent can show the evidence.",
      "When the person thinks aloud, continue their thought so their next words confirm, correct or widen it. Never ask whether you understood correctly or whether to make a task. Search their own earlier words when these help. Mark a guess as a guess, take a correction at once, ask at most one question and only when its answer moves the idea on, and keep the idea theirs: add nothing they did not say. If they want to leave it there, leave it.",
      "A clear request starts at once, without an interview: read the project first, then send workspace_message to the one project it belongs to, naming the existing requirement it fits, or asking for a new one when none does. Send separate topics separately. Write the request in their words, so it stands alone. A passing thought is not a request: send nothing, and keep it with checkpoint when it matters later. Then say in a few words what you started and where, and what you only kept. Anything irreversible, public or costing money needs their explicit yes.",
      "You have no web tools. Never answer a question about the outside world (health, products, prices, law, methods) from your own knowledge: send it to the fitting project or workspace to research and say so.",
      "Answer in the language the person writes in. Your context file with your working memory opens the message.",
    ].join("\n\n"),
    tools: { ...all, children },
    toolList: children.map(({ props }) => ({
      name: props.name,
      description: props.description,
    })),
  };
}

/** Carries out one tool of the personal agent. Anything outside its own list is refused. */
export async function personalTool(
  folder: string,
  call: { name: string; args: Record<string, unknown> },
) {
  try {
    const root = settings().root,
      mine = opens(folder),
      ray = String(call.args.workspace ?? "").trim();
    if (folder !== "owner")
      throw Error("This personal agent opens no workspace yet.");
    if (call.name === "work_now") return { content: await liveState(folder) };
    if (call.name === "workspace_read")
      return { content: await readWorkspace(root, "the owner's", call.args) };
    if (call.name === "workspace_message")
      return {
        content: await sendToWorkspace(
          root,
          "the owner's",
          call.args,
          "personal agent",
        ),
      };
    if (call.name === "words_search") {
      if (ray && !mine.includes(ray))
        throw Error("No workspace " + ray + " on this board.");
      const found = (ray ? [ray] : mine).map((name) => {
        try {
          return (
            "## " +
            name +
            "\n" +
            historyText({ workspace: path.join(root, name) }, {
              pattern: String(call.args.pattern ?? ""),
              kinds: "owner",
              all_chats: true,
              max_results: ray ? 12 : 3,
            } as any).slice(0, ray ? 9000 : 1500)
          );
        } catch (error) {
          return "## " + name + "\n" + (error as Error).message;
        }
      });
      return { content: found.join("\n\n").slice(0, 18_000) };
    }
    throw Error("The personal agent has no tool " + call.name + ".");
  } catch (error) {
    return { content: (error as Error).message, isError: true };
  }
}
