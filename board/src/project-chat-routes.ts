import { UPLOADER_HEADER } from "./harness/file-uploads.ts";
import { ownerTerminal, sessionPath } from "./harness/interactive.ts";
import { told } from "./notices.ts";
import { memberName, memberAuthor } from "./people.ts";
import { validName } from "./projects.ts";
import { answerByRevision } from "./conditional.ts";
import {
  activeOwnerTerminal,
  CHAT_ID,
  ChatError,
  createProjectChat,
  listProjectChats,
  preparingProjects,
  projectChatContext,
  projectChatRevision,
  deleteChatTurn,
  changeRequest,
  editQueuedMessage,
  removeQueuedMessage,
  urgentQueuedMessage,
  requestState,
  projectChatTool,
  projectChatTurnDetails,
  projectChatView,
  queueProjectChat,
  stopWaitingForQuota,
  switchWaitingModel,
  resetDeliveryChat,
  saveChatContext,
  stopAllTurns,
  stopProjectChatTurn,
  withdrawRequest,
  updateProjectChatModel,
} from "./harness/project-chats.ts";
import {
  modelChoice,
  onceModel,
  projectModelOptions,
  workspaceModel,
} from "./harness-routes.ts";
import { readConfig } from "./harness/provider.ts";
import { DeliveryError, hasDeliveryProjects } from "./delivery-projects.ts";
import { ChatImageError, parseChatImages } from "./harness/chat-images.ts";

export const PROJECT_CHAT_ROUTE =
  /^\/api\/rays\/([a-z0-9-]+)\/chats(?:\/([a-z0-9-]+)(?:\/(context|model|turns|reset|stop)(?:\/([a-z0-9-]+))?)?)?$/;

export async function handleProjectChats(
  req: Request,
  root: string,
  names: string[],
  trusted: boolean,
  privateOwner = false,
  fullAccess = false,
) {
  const [, ray, id, section, turnId] = PROJECT_CHAT_ROUTE.exec(
    new URL(req.url).pathname,
  )!;
  if (!ray || !validName(ray) || !names.includes(ray))
    return Response.json({ error: "Workspace not found." }, { status: 404 });
  if (req.method !== "GET" && req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  if (req.method === "POST" && !trusted)
    return Response.json({ error: "Forbidden" }, { status: 403 });
  const cfg = readConfig(root, ray);
  try {
    if (req.method === "GET") {
      if (!id) {
        return Response.json({
          enabled: !!cfg,
          chats: listProjectChats(root, ray),
          preparing: preparingProjects(root, ray),
        });
      }
      // Polled every 2 s by an open project page: an unchanged chat is a 304, built from file stamps only.
      if (!section) {
        const turn = new URL(req.url).searchParams.get("turn") ?? "";
        const linked = CHAT_ID.test(turn) ? turn : undefined;
        return await answerByRevision(
          req,
          "chat:" + ray + ":" + id,
          projectChatRevision(root, ray, id) + (linked ? ":" + linked : ""),
          () => projectChatView(root, ray, id, linked),
        );
      }
      // Where one request stands, for the agent that sent it from another board.
      if (
        section === "turns" &&
        turnId &&
        new URL(req.url).searchParams.get("request") === "state"
      )
        return Response.json({ request: requestState(root, ray, id, turnId) });
      const tool = new URL(req.url).searchParams.get("tool");
      if (section === "turns" && turnId && tool)
        return Response.json(
          projectChatTool(
            root,
            ray,
            id,
            turnId,
            tool,
            !privateOwner || !!memberName(req),
          ),
        );
      throw new ChatError("Not found.", 404);
    }
    if (id && section === "context" && !turnId) {
      // POST {} reads the Context view; POST { text } saves the owner's edit of the context file.
      const input = await req.json().catch(() => ({}));
      if (
        input &&
        typeof input === "object" &&
        typeof input.text === "string"
      ) {
        // An invited person reads the context; only the owner edits it.
        if (memberName(req))
          throw new ChatError("Only the owner edits the context.", 403);
        return Response.json(saveChatContext(root, ray, id, input.text));
      }
      return Response.json(
        await projectChatContext(
          root,
          ray,
          id,
          privateOwner && !memberName(req),
        ),
      );
    }
    if (id && section === "turns" && turnId) {
      // POST {} reads the turn's details; POST { delete:true } deletes the finished message (owner 10 Dec).
      const asked = await req.json().catch(() => null);
      if (asked?.editQueued === true)
        return Response.json(
          editQueuedMessage(
            root,
            ray,
            id,
            turnId,
            asked.previous,
            asked.text,
            privateOwner && !memberName(req),
            memberAuthor(req),
            new URL(req.url).origin,
            asked.places,
          ),
        );
      if (asked?.urgentQueued === true)
        return Response.json(
          urgentQueuedMessage(
            root,
            ray,
            id,
            turnId,
            privateOwner && !memberName(req),
            memberAuthor(req),
          ),
        );
      if (asked?.removeQueued === true)
        return Response.json(
          removeQueuedMessage(
            root,
            ray,
            id,
            turnId,
            privateOwner && !memberName(req),
            memberAuthor(req),
          ),
        );
      // An agent on another board changes or takes back a request it sent here.
      if (
        asked?.changeRequest === "edit" ||
        asked?.changeRequest === "take_back" ||
        asked?.changeRequest === "urgent"
      ) {
        if (!privateOwner || memberName(req))
          throw new ChatError("Only the owner's agents change a request.", 403);
        return Response.json({
          request: await changeRequest(root, ray, id, turnId, {
            ...(asked.changeRequest === "edit"
              ? { text: String(asked.text ?? "") }
              : {}),
            stop: asked.stop === true,
            urgent: asked.changeRequest === "urgent",
            // The other board gives up after 15 seconds; the stop goes on here.
            wait: 8_000,
          }),
        });
      }
      if (asked?.withdraw === true) {
        if (!privateOwner || memberName(req))
          throw new ChatError("Only the owner takes a request back.", 403);
        return Response.json(await withdrawRequest(root, ray, id, turnId));
      }
      if (asked?.terminal) {
        if (
          !privateOwner ||
          memberName(req) ||
          !CHAT_ID.test(id) ||
          !CHAT_ID.test(turnId) ||
          !activeOwnerTerminal(root, ray, id, turnId)
        )
          return new Response(null, { status: 403 });
        return ownerTerminal(
          sessionPath(root, ray, id, turnId),
          asked.terminal,
        );
      }
      if (asked && typeof asked === "object" && asked.delete === true) {
        if (memberName(req) && !fullAccess)
          throw new ChatError("Only the owner deletes messages.", 403);
        return Response.json(deleteChatTurn(root, ray, id, turnId));
      }
      const at = (value: unknown) =>
        Number.isInteger(value) && (value as number) >= 0
          ? (value as number)
          : undefined;
      return Response.json(
        projectChatTurnDetails(root, ray, id, turnId, {
          from: at(asked?.from),
          raw: at(asked?.raw),
          member: !!memberName(req),
          revision:
            typeof asked?.revision === "string" ? asked.revision : undefined,
        }),
      );
    }
    // Owner 7 Dec: Stop ends a running turn (model call, commands), records it as stopped by the owner and merges what
    // it changed. POST /chats/<id>/stop, or /chats/all/stop for every running turn; answers once the turns ended.
    if (id === "all" && section === "stop" && !turnId)
      return Response.json({ stopped: await stopAllTurns(root, ray) });
    if (id && section === "stop" && !turnId) {
      const by = memberName(req) || undefined;
      if ((await req.json().catch(() => null))?.waiting === true)
        return Response.json(stopWaitingForQuota(root, ray, id, by));
      return Response.json(await stopProjectChatTurn(root, ray, id));
    }
    if (id && section === "reset" && !turnId)
      return Response.json(resetDeliveryChat(root, ray, id));
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new ChatError("Invalid request.");
    if (id && !section) {
      const once = await onceModel(input, root, ray);
      if (once.error) throw new ChatError(once.error, 400);
      return Response.json(
        {
          ...told(
            queueProjectChat(root, ray, id, {
              id: input.id,
              text: input.text,
              uploads: parseChatImages(
                input.images,
                req.headers.get(UPLOADER_HEADER) ?? "",
              ),
              quotes: input.quotes,
              resumeTurnId: input.resumeTurnId,
              seen: input.seen,
              via: input.via,
              page: new URL(req.url).origin,
              by: memberName(req),
              author: memberAuthor(req),
              ownerAccess: privateOwner,
              queue: true,
              urgent: input.urgent === true,
              ...once.pick,
            }),
            req,
            root,
            ray,
            id,
            input.text,
          ),
          ...once.echo,
        },
        { status: 202 },
      );
    }
    if (section && (section !== "model" || !id || turnId))
      throw new ChatError("Not found.", 404);
    if (!cfg)
      throw new ChatError(
        "Connect an AI account for this workspace first.",
        409,
      );
    const choice = modelChoice(
      input,
      workspaceModel(cfg),
      await projectModelOptions(cfg.provider, cfg.model, root, ray),
    );
    if (choice.error !== undefined) throw new ChatError(choice.error, 400);
    if (id && (input as { waiting?: unknown }).waiting === true)
      return Response.json(
        switchWaitingModel(
          root,
          ray,
          id,
          choice.model === "default" ? workspaceModel(cfg) : choice.model,
          choice.effort,
        ),
      );
    if (id)
      return Response.json(
        updateProjectChatModel(root, ray, id, choice.model, choice.effort),
      );
    if (cfg.workflow === "delivery" || hasDeliveryProjects(root, ray))
      throw new ChatError(
        "Create a project and enable its agent from the board.",
        409,
      );
    return Response.json(
      await createProjectChat(root, ray, { ...input, ...choice }),
      { status: 201 },
    );
  } catch (error) {
    if (
      error instanceof ChatError ||
      error instanceof DeliveryError ||
      error instanceof ChatImageError
    )
      return Response.json({ error: error.message }, { status: error.status });
    console.error("Project chat:", error);
    return Response.json(
      { error: "Could not load or save this chat." },
      { status: 500 },
    );
  }
}
