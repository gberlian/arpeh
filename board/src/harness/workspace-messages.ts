/** Owner 21 Dec: a workspace agent (or a project agent in a turn the owner started) sends requests to another workspace,
 * on this Mac or on the server board reached through the SSH bridge, and reads that workspace's board and replies. */
import { placeQuery } from "./card-messages.ts";
import { statSync } from "node:fs";
import {
  MAX_CHAT_IMAGE_BYTES,
  MAX_INLINE_BYTES,
  UPLOAD_PART_BYTES,
} from "../chat-image-limits.ts";
import { mimeOf, sentImages, type ChatImageUpload } from "./chat-images.ts";
import { withQuotes } from "../chat-quote-text.ts";
import { randomUUID } from "node:crypto";
import type { Placed } from "./orders.ts";
import {
  cardName,
  localCardChat,
  remoteCardChat,
  wantsCard,
  type MakeCard,
} from "./card-messages.ts";
import path from "node:path";
import { boardProjects } from "../delivery-projects.ts";
import { projectNames } from "../projects.ts";
import { boardStatus } from "./board-status.ts";
import { historySearch } from "./history-search.ts";
import { movedProject } from "../workspace-admin.ts";
import {
  enableDeliveryAgent,
  ensureWorkspaceAgent,
  queueProjectChat,
  sendToChat,
} from "./project-chats.ts";

import { remoteBoards, type RemoteBoard } from "../remote-boards.ts";
import { readConfig } from "./provider.ts";
import { modelChoice, projectModelOptions } from "../harness-routes.ts";
import { workspaceModel } from "./model-catalog.ts";

/** The effort a request names for its model. ChatGPT blocked orders whose form had a field named thinking (1 Jan), so the
 * field is effort; calls written before that still say thinking. */
export function askedEffort(args: Record<string, unknown>): string {
  const level = args.effort || args.thinking;
  return typeof level === "string" ? level.trim() : "";
}

/** Owner 22 Dec: the optional model and effort of one request, checked against the target workspace's account. */
export async function chosenModel(
  root: string,
  workspace: string,
  args: Record<string, unknown>,
): Promise<{ model?: string; effort?: any }> {
  const model = typeof args.model === "string" ? args.model.trim() : "",
    effort = askedEffort(args);
  if (!model && !effort) return {};
  if (!model) throw new Error("Name the model together with the effort.");
  const cfg = readConfig(root, workspace);
  if (!cfg)
    throw new Error("Connect an AI account for " + workspace + " first.");
  const options = await projectModelOptions(
    cfg.provider,
    cfg.model,
    root,
    workspace,
  );
  const c = modelChoice(
    { model, effort: effort || undefined },
    workspaceModel(cfg),
    options,
  );
  if (c.error !== undefined)
    throw new Error(
      c.error +
        " " +
        workspace +
        " can use: " +
        options
          .map(
            (o) =>
              o.id +
              (o.efforts?.length ? " (" + o.efforts.join("/") + ")" : ""),
          )
          .join(", ") +
        ".",
    );
  return {
    model: c.model === "default" ? workspaceModel(cfg) : c.model,
    effort: c.effort,
  };
}
export const ranOn = (c: { model?: string; effort?: any }) =>
  c.model
    ? " Requested " +
      c.model +
      (c.effort ? " with " + c.effort + " thinking" : "") +
      " for this request only. If quota forces a switch, the turn shows which model answered and why."
    : " Runs on the chat's own model.";
export { remoteBoards, type RemoteBoard } from "../remote-boards.ts";
type Deps = {
  /** Files that go with the message; the receiving chat gets its own copy. */
  files?: ChatImageUpload[];
  /** The teammate who sends; without it the message is the owner's. */
  from?: {
    by?: string;
    author?: string;
    ownerAccess?: boolean;
    /** It starts before everything else that waits in that chat. */ urgent?: boolean;
  };
  makeCard?: MakeCard;
  /** Told where the request landed, so that its sender can follow it or take it back. */
  sent?: (placed: Placed) => void;
  remotes?: RemoteBoard[];
  start?: typeof queueProjectChat;
};

const TIMEOUT = 15_000;
export async function remoteJson(
  url: string,
  route: string,
  init: RequestInit = {},
) {
  const r = await fetch(url + route, {
    ...init,
    // Attached files need longer than words.
    signal:
      init.signal ??
      AbortSignal.timeout(
        TIMEOUT + Math.ceil(String(init.body ?? "").length / 500),
      ),
  });
  const data = (await r.json().catch(() => ({}))) as any;
  if (!r.ok)
    throw Object.assign(
      new Error(
        String(data?.error || "HTTP " + r.status) + " (" + url + route + ")",
      ),
      { status: r.status },
    );
  return data;
}
export async function remoteWorkspaces(board: RemoteBoard): Promise<string[]> {
  try {
    return ((await remoteJson(board.url, "/api/board/projects")).projects ?? [])
      .map((p: any) => String(p.ray ?? ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}
/** Files for a message to another board: in the message itself when they are small, otherwise uploaded there in parts. */
export async function filesFor(board: RemoteBoard, files: ChatImageUpload[]) {
  const all = files.map((file) => {
    const body = file.bytes
      ? new Blob([file.bytes as Buffer<ArrayBuffer>])
      : Bun.file(file.from!.file);
    return {
      name: file.name,
      mimeType: mimeOf(file.ext),
      size: file.bytes?.length ?? statSync(file.from!.file).size,
      body,
    };
  });
  if (
    all.reduce((sum, file) => sum + file.size, 0) <= MAX_INLINE_BYTES &&
    !all.some(
      (file) =>
        file.mimeType.startsWith("image/") && file.size > MAX_CHAT_IMAGE_BYTES,
    )
  )
    return sentImages(files);
  const post = (route: string, body: string | ArrayBuffer) =>
    remoteJson(board.url, "/api/board/uploads" + route, {
      method: "POST",
      headers: { origin: new URL(board.url).origin },
      body,
      signal: AbortSignal.timeout(120_000),
    });
  const sent: { name: string; upload: string }[] = [];
  for (const { body, ...file } of all) {
    const { id } = await post("", JSON.stringify(file));
    for (let at = 0; at < file.size;) {
      const { received } = await post(
        "/" + id + "/" + at,
        await body.slice(at, at + UPLOAD_PART_BYTES).arrayBuffer(),
      );
      if (!(received > at))
        throw new Error(file.name + " did not reach the other board.");
      at = received;
    }
    sent.push({ name: file.name, upload: id });
  }
  return sent;
}
export async function remoteWrite(
  board: RemoteBoard,
  workspace: string,
  route: string,
  body: object,
) {
  const html = await fetch(
    board.url + "/board/p/" + encodeURIComponent(workspace),
    { signal: AbortSignal.timeout(TIMEOUT) },
  ).then((r) => r.text());
  const data = /id="board-page-data">([^<]*)</.exec(html)?.[1];
  const token = data ? String(JSON.parse(data).token ?? "") : "";
  if (!token)
    throw new Error(
      "The " +
        board.name +
        " board did not open " +
        workspace +
        " for writing.",
    );
  return remoteJson(board.url, route, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: new URL(board.url).origin,
      "x-decision-token": token,
    },
    body: JSON.stringify(body),
  });
}

/** Owner 21 Dec ("[Workspace agent] [Workspace agent]"): a sender label the model already wrote is not repeated. */
export const withoutSenderLabels = (text: string) =>
  text.replace(/^(?:\s*\[[^\]\n]{0,80}agent\]\s*)+/i, "").trim();

type Where = { kind: "local" } | { kind: "remote"; board: RemoteBoard };
/** A workspace on this Mac, else on a reachable remote board; an unknown name lists the valid ones. */
export async function locate(
  root: string,
  workspace: string,
  remotes: RemoteBoard[],
): Promise<Where> {
  if (projectNames(root).includes(workspace)) return { kind: "local" };
  const lists = await Promise.all(
    remotes.map(async (board) => ({
      board,
      names: await remoteWorkspaces(board),
    })),
  );
  const hit = lists.find((l) => l.names.includes(workspace));
  if (hit) return { kind: "remote", board: hit.board };
  throw new Error(
    "No workspace " +
      JSON.stringify(workspace) +
      ". On this Mac: " +
      projectNames(root).join(", ") +
      "." +
      lists
        .map(
          (l) =>
            " On the " +
            l.board.name +
            " board: " +
            (l.names.join(", ") || "not reachable now") +
            ".",
        )
        .join(""),
  );
}
const pick = <T extends { id: string; title: string }>(
  list: T[],
  named: string,
) =>
  list.find((p) => p.id === named) ??
  list.find((p) => p.title.toLowerCase() === named.toLowerCase());
const noProject = (
  named: string,
  workspace: string,
  list: { title: string }[],
) =>
  new Error(
    "No project " +
      JSON.stringify(named) +
      " in " +
      workspace +
      ". Projects: " +
      list.map((p) => p.title).join(", "),
  );

/** Sends a request to another workspace's agent, or to one of its projects; the receiving chat shows where it came from. */
export async function sendToWorkspace(
  root: string,
  ray: string,
  args: Record<string, unknown>,
  sender: string,
  deps: Deps = {},
) {
  const workspace = String(args.workspace ?? "").trim(),
    named = String(args.project ?? "").trim(),
    text = String(args.text ?? "").trim();
  if (!workspace) throw new Error("Name the workspace to send to.");
  if (!text) throw new Error("Write the request.");
  if (wantsCard(args) && !named)
    throw new Error("Name the project the requirement belongs to.");
  let made = "";
  const newCard = (name: string) =>
    " Made the new requirement " + JSON.stringify(name) + " for it.";
  if (workspace === ray)
    throw new Error(
      "That is this workspace: use project_message for its projects.",
    );
  const message =
      "[from " + ray + " " + sender + "] " + withoutSenderLabels(text),
    turnId = randomUUID();
  const where = await locate(root, workspace, deps.remotes ?? remoteBoards());
  if (where.kind === "local") {
    let chatId: string,
      target: string,
      href: string,
      choice: Awaited<ReturnType<typeof chosenModel>>;
    if (named) {
      const projects = boardProjects(root, workspace),
        project = pick(projects, named);
      if (!project) {
        // Owner 22 Dec: a project moved to another workspace is still reached by its old address.
        const moved = movedProject(root, workspace, named);
        if (moved && moved.to !== ray)
          return sendToWorkspace(
            root,
            ray,
            { ...args, workspace: moved.to, project: moved.id },
            sender,
            deps,
          );
        throw noProject(named, workspace, projects);
      }
      // Before a requirement is made for it: a refused model must leave nothing behind.
      choice = await chosenModel(root, workspace, args);
      target = project.title;
      href = "/board/p/" + workspace + "?project=" + project.id;
      if (wantsCard(args)) {
        const found = await localCardChat(
          root,
          workspace,
          project,
          args,
          { by: deps.from?.by, author: deps.from?.author },
          deps.makeCard,
        );
        chatId = found.chat;
        target += " · " + cardName(found.card);
        href += placeQuery(found.card.id);
        if (found.made) made = newCard(cardName(found.card));
      } else chatId = (await enableDeliveryAgent(root, workspace, project)).id;
      href += "#turn-" + turnId;
    } else {
      choice = await chosenModel(root, workspace, args);
      chatId = (await ensureWorkspaceAgent(root, workspace)).id;
      target = "workspace agent";
      href = "/board/p/" + workspace + "#turn-" + turnId;
    }
    const state = sendToChat(
      root,
      workspace,
      chatId,
      message,
      deps.start,
      turnId,
      { ...choice, keepModel: sender === "personal agent" && !!choice.model },
      deps.from,
      deps.files,
    );
    deps.sent?.({
      turn: turnId,
      ray: workspace,
      chat: chatId,
      target,
      href,
      made: !!made,
    });
    return (
      "Sent to " +
      workspace +
      " · " +
      target +
      " (turn " +
      turnId +
      "); " +
      (state === "started"
        ? "its agent started a turn"
        : "it starts when the current turn ends") +
      "." +
      made +
      (sender === "personal agent" && choice.model
        ? ` Requested ${choice.model} ${choice.effort ?? "default"}; matching subscriptions only.`
        : ranOn(choice)) +
      " Opens at " +
      href
    );
  }
  const { board } = where,
    ws = encodeURIComponent(workspace),
    attached = deps.files?.length
      ? { images: await filesFor(board, deps.files) }
      : {};
  const hurry = deps.from?.urgent ? { urgent: true } : {};
  const wanted: {
    once?: boolean;
    keepModel?: boolean;
    model?: string;
    effort?: string;
  } =
    typeof args.model === "string" && args.model.trim()
      ? {
          once: true,
          keepModel: sender === "personal agent",
          model: args.model.trim(),
          ...(askedEffort(args) ? { effort: askedEffort(args) } : {}),
        }
      : {};
  let target: string, href: string, sent: any, chat: string;
  if (named) {
    const projects = ((
      await remoteJson(board.url, "/api/rays/" + ws + "/projects")
    ).projects ?? []) as { id: string; title: string }[];
    const project = pick(projects, named);
    if (!project) throw noProject(named, workspace, projects);
    const found = wantsCard(args)
      ? await remoteCardChat(board, workspace, project, args)
      : undefined;
    if (found?.made) made = newCard(cardName(found.card));
    chat = found?.chat ?? project.id;
    sent = await remoteWrite(
      board,
      workspace,
      found
        ? "/api/rays/" + ws + "/chats/" + found.chat
        : "/api/rays/" + ws + "/projects/" + project.id + "/chat",
      {
        id: turnId,
        text: message,
        queue: true,
        ...hurry,
        ...wanted,
        ...attached,
      },
    );
    target = project.title + (found ? " · " + cardName(found.card) : "");
    href =
      board.url +
      "/board/p/" +
      ws +
      "?project=" +
      project.id +
      (found ? placeQuery(found.card.id) : "") +
      "#turn-" +
      turnId;
  } else {
    const agent = await remoteJson(board.url, "/api/rays/" + ws + "/agent");
    chat = agent.id;
    sent = await remoteWrite(
      board,
      workspace,
      "/api/rays/" + ws + "/chats/" + agent.id,
      {
        id: turnId,
        text: message,
        queue: true,
        ...hurry,
        ...wanted,
        ...attached,
      },
    );
    target = "workspace agent";
    href = board.url + "/board/p/" + ws + "#turn-" + turnId;
  }
  deps.sent?.({
    turn: turnId,
    ray: workspace,
    chat,
    target,
    href,
    made: !!made,
    board: board.name,
  });
  return (
    "Sent to " +
    workspace +
    " · " +
    target +
    " (turn " +
    turnId +
    ") on the " +
    board.name +
    " board; it starts there at once or after the current turn." +
    made +
    " Opens at " +
    href +
    "." +
    (!wanted.model
      ? " Runs on the chat's own model."
      : sent?.ran
        ? " Requested " +
          sent.ran.model +
          (sent.ran.effort ? " with " + sent.ran.effort + " thinking" : "") +
          (wanted.keepModel
            ? " for this request only; matching subscriptions only."
            : " for this request only. If quota forces a switch, the turn shows which model answered and why.")
        : " NOT APPLIED: the " +
          board.name +
          " board is too old to take a model for one request, so the chat's own model is used. Update that board.")
  );
}

/** Reads another workspace: its projects, one project's board, or one turn's request and reply. */
export async function readWorkspace(
  root: string,
  ray: string,
  args: Record<string, unknown>,
  deps: Deps = {},
) {
  const workspace = String(args.workspace ?? "").trim(),
    named = String(args.project ?? "").trim(),
    turn = String(args.turn ?? "").trim();
  if (!workspace) throw new Error("Name the workspace to read.");
  const cap = (s: string) =>
    s.length > 12_000 ? s.slice(0, 12_000) + "\n…" : s;
  const where = await locate(root, workspace, deps.remotes ?? remoteBoards());
  if (where.kind === "local") {
    if (turn)
      return cap(
        historySearch(
          { workspace: path.join(root, workspace) },
          { turn_id: turn, all_chats: true },
        ),
      );
    const projects = boardProjects(root, workspace);
    if (named) {
      const project = pick(projects, named);
      if (!project) throw noProject(named, workspace, projects);
      return cap(boardStatus(root, workspace, project.id));
    }
    return (
      "Projects of " +
      workspace +
      ":\n" +
      projects.map((p) => "- " + p.title + " (ID " + p.id + ")").join("\n")
    );
  }
  const { board } = where,
    ws = encodeURIComponent(workspace);
  if (turn) {
    const chats = ((await remoteJson(board.url, "/api/rays/" + ws + "/chats"))
      .chats ?? []) as { id: string; title?: string }[];
    for (const chat of chats) {
      const view = await remoteJson(
        board.url,
        "/api/rays/" + ws + "/chats/" + chat.id,
      ).catch(() => null);
      const t = view?.turns?.find((x: any) => x.id === turn);
      if (t)
        return cap(
          [
            "Turn " +
              turn +
              " in " +
              (view.title ?? chat.title) +
              " on the " +
              board.name +
              " board",
            "Asked: " + withQuotes(t.quotes, t.text),
            t.endedAt
              ? "Answered " +
                t.endedAt +
                ":\n" +
                (t.answer || t.error || "(no text)")
              : "Still running.",
          ].join("\n"),
        );
    }
    throw new Error(
      "No turn " +
        turn +
        " in " +
        workspace +
        " on the " +
        board.name +
        " board.",
    );
  }
  const projects = ((
    await remoteJson(board.url, "/api/rays/" + ws + "/projects")
  ).projects ?? []) as { id: string; title: string }[];
  if (named) {
    const project = pick(projects, named);
    if (!project) throw noProject(named, workspace, projects);
    return cap(
      JSON.stringify(
        await remoteJson(
          board.url,
          "/api/rays/" + ws + "/projects/" + project.id + "/status",
        ),
        null,
        1,
      ),
    );
  }
  return (
    "Projects of " +
    workspace +
    " on the " +
    board.name +
    " board:\n" +
    projects.map((p) => "- " + p.title + " (ID " + p.id + ")").join("\n")
  );
}
