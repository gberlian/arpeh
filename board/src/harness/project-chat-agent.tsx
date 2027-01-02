// @jsxImportSource jsx-ai
import { repositoryPosition } from "../repository-link.ts";
import { resultRelative } from "../result-paths.ts";
import { workspaceRules } from "../workspace-rules.ts";
import { itemId, itemNamed } from "../project-items.ts";
import { placeQuery } from "./card-messages.ts";
import { openItemTopic } from "./project-chats.ts";
import { cardName } from "./card-messages.ts";
import { rememberSent, sentTool, type Placed } from "./sent-requests.ts";
import { fileList } from "./personal-files.ts";
import { askBoard, isolated } from "../approved-services.ts";
import {
  earlierWords,
  isPersonal,
  languageLine,
  liveState,
  rulesFor,
  personalTool,
} from "./personal-agent.ts";
import { terminalTool, sessionPath } from "./interactive.ts";
import { requirementLines } from "./requirement-changes.ts";
import { remoteStatusText, serviceBindings } from "../remote-services.ts";
import { publishedStatusText } from "../published-services.ts";
import { configForModel } from "./model-catalog.ts";
import {
  midTurnFoldTokens,
  readWorkspaceSettings,
  turnDurationMs,
} from "../workspace-settings.ts";
import { contextPath } from "./chat-context.ts";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import {
  parseRepositoryChoice,
  provisionRepository,
} from "../project-repository.ts";
import { readFileSync } from "node:fs";
import { acrossSleep, COMPUTER, watchSleep } from "./awake.ts";
import {
  activeDeadline,
  QuotaOut,
  quotaOutOf,
  quotaRefused,
  turnRouter,
} from "./turn-routing.ts";
import { comparableModels, turnProfiles } from "./chat-models.ts";
import { isCustomId } from "./custom-urls.ts";
import { callCustomUrl } from "./custom-url-call.ts";
import { subscriptionEnv } from "./subscriptions.ts";
import {
  countsOneRequest,
  readableTokens,
  shouldFold,
} from "./context-fold.ts";
import {
  extract,
  callLLM,
  runAgent,
  type CanonicalToolCall,
  type MessageAttachment,
} from "jsx-ai";
import { readConfig, usesClaudeCode, type HarnessConfig } from "./provider.ts";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";
import { callClaudeCode, type ModelProgress } from "./claude-code.ts";
import { withFacts } from "./opening-blocks.ts";
import {
  openCardTopic,
  ChatError,
  queueProjectChat,
  sendToChat,
  checkoutPath,
  checkpointChatContext,
  enableDeliveryAgent,
  getProjectChat,
  mergeChatProjects,
  prepareProjectCheckout,
  runProjectChatTurn,
  type ChatTrace,
  type ProjectChat,
} from "./project-chats.ts";
import {
  levelLine,
  CHAT_BOARD_TOOLS,
  CHAT_TOOLS,
  DELIVERY_TOOLS,
  SENT_TOOLS,
  WORKSPACE_TOOLS,
  projectChatOptions,
  projectChatPrompt,
  projectChatRequest,
} from "./project-chat-prompt.ts";
import {
  chosenModel,
  ranOn,
  withoutSenderLabels,
  readWorkspace,
  sendToWorkspace,
} from "./workspace-messages.ts";
import { Confined, executeTool } from "./tool-execution.ts";
import {
  COMMAND_MARK,
  commandsBelongTo,
  endCommands,
} from "./command-guard.ts";
import {
  capturePayload,
  mixedEstimate,
  modelUsage,
  type RuntimeCapture,
} from "./turn-trace.ts";
import { projectNames } from "../projects.ts";
import {
  boardProjects,
  projectCodeRepository,
  createDeliveryProject,
  updateDeliveryProject,
  deliveryProjectFolder,
  projectBrief,
  projectPreviewFile,
  readDeliveryPreviews,
} from "../delivery-projects.ts";
import { ensurePort } from "../project-port.ts";
import { waitUp } from "./service-tools.ts";
import { atomicWrite } from "./tasks.ts";
import {
  deliverySkills,
  projectSkillsOn,
  readDeliverySkill,
  readInstalledSkill,
} from "./skills.ts";
import {
  applyBoardVerdict,
  lacksPassedWork,
  findBoardTask,
  NAME_MOST,
  provesLine,
  requirementName,
  reviseInboxTask,
  runBoardValidation,
  saveBoardTask,
  taskToolTitle,
  withTaskCheck,
} from "../board-tasks.ts";
import { askDecision, decisionAnswerRead } from "./board-tools.ts";
import { readDecision } from "../decisions.ts";
import { boardStatus } from "./board-status.ts";
import { HISTORY_TOOLS, historyTool } from "./history-search.ts";
import {
  confirmStep,
  newBranch,
  prepareAgain,
  waitsForYes,
} from "../branch-stage.ts";
import {
  answeredMessage,
  syncProjectChatTitle,
  listProjectChats,
  pruneChatTurns,
  restoreChatTurns,
} from "./project-chats.ts";
import { serviceControl } from "./service-tools.ts";
import { projectPreviewSpecs } from "../delivery-projects.ts";
import { keepToolImages } from "./chat-images.ts";
import { easierCheck } from "../board-validator.ts";
import {
  addRequirement,
  boardCardAction,
  saveTaskCheck,
  type CardAction,
} from "../card-actions.ts";
import {
  guardedModelFetch,
  modelErrorMessage,
  refusedRequest,
} from "./model-fetch.ts";
import {
  checkoutFingerprint,
  LiveOutput,
  NoProgressGuard,
} from "./turn-progress.ts";
import { askTeammate } from "./ask-person.ts";

// Calls sent in one step that may run side by side. Owner 7 Dec: bash (run) is the agent's main tool, so its commands from
// one step run in parallel too (the prompt asks for independent calls only); board writes, checkpoint and task_check
// still wait for everything before them.
const READ_TOOLS = new Set([
  "run",
  "read_file",
  "list_dir",
  "web_fetch",
  "view_image",
  "skill_read",
  "decision_answer_read",
  "board_status",
  "requests_sent",
  ...HISTORY_TOOLS,
]);

export function scheduleTools<T>(
  execute: (call: CanonicalToolCall, step: number) => Promise<T>,
) {
  let write: Promise<unknown> = Promise.resolve();
  const reads = new Set<Promise<T>>();
  return (call: CanonicalToolCall, step: number) => {
    if (READ_TOOLS.has(call.name)) {
      const next = write.then(() => execute(call, step));
      reads.add(next);
      void next.finally(() => reads.delete(next)).catch(() => {});
      return next;
    }
    const next = Promise.allSettled([write, ...reads]).then(() =>
      execute(call, step),
    );
    write = next.catch(() => {});
    return next;
  };
}

export function projectChatTools(
  root: string,
  ray: string,
  checkout: string,
  signal?: AbortSignal,
  chat?: ProjectChat,
  deps: {
    ownerAccess?: boolean;
    repoFolder?: string | null;
    /** Tests: how a turn is started. */ start?: typeof queueProjectChat;
    /** Tests: how an agent's check is compared with its requirement. */ compare?: typeof easierCheck;
    onReviewWait?: (quota: QuotaOut) => void;
    /** The running turn and the context sent with it, so history searches leave out what it holds. */ turnId?: string;
    context?: string;
    /** Tests: how a workspace is created. */ newWorkspace?: (
      body: Record<string, unknown>,
    ) => Promise<{ ray: string; model: string }>;
  } = {},
) {
  const terminal =
    deps.ownerAccess === true && chat && deps.turnId
      ? terminalTool(
          sessionPath(root, ray, chat.id, deps.turnId),
          checkout,
          signal,
        )
      : null;
  // Authority comes from the persisted turn, never model arguments or chat history.
  const directory =
    deps.ownerAccess === true
      ? projectNames(root).map((name) => {
          const folder = path.join(root, name);
          const projects = boardProjects(root, name).map(({ id, title }) => ({
            id,
            title,
            repository: projectCodeRepository(root, name, id),
            result: path.join(folder, resultRelative(root, name, id)),
          }));
          return { name, folder, projects };
        })
      : null;
  const roots =
    directory?.flatMap((w) => [
      w.folder,
      ...w.projects.flatMap((p) => (p.repository ? [p.repository] : [])),
    ]) ?? [];
  const projectId = chat?.projectId;
  const files = new Confined(root, ray, undefined, [checkout, ...roots]);
  const board = new Confined(root, ray, undefined, [path.join(root, ray)]);
  const serverStatus = async (id?: string) =>
    deps.ownerAccess === true
      ? (
          await Promise.all([
            publishedStatusText(root, ray, id),
            remoteStatusText(ray, id),
          ])
        ).join("")
      : "";
  const otherProject = (named: unknown) => {
    const project = named == null ? "" : String(named).trim();
    return !!project && project !== projectId;
  };
  const workspaceProject = (named: string) => {
    const projects = boardProjects(root, ray);
    return (
      projects.find((p) => p.id === named) ??
      projects.find((p) => p.title.toLowerCase() === named.toLowerCase())
    );
  };
  const noProject = (named: string) =>
    "No project " +
    JSON.stringify(named) +
    ". Projects: " +
    boardProjects(root, ray)
      .map((p) => p.title)
      .join(", ");
  // Owner 10 Dec and 20 Dec: a project's agent and the workspace agent create projects; starting requirements become cards.
  // Owner 22 Dec: only the workspace agent in a turn the owner started may use an existing folder or GitHub repository;
  // teammates and turns other agents started always get a new one. An existing repository is never changed.
  const existingRepository = (raw: unknown) => {
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) return undefined;
    if (!(chat?.workspace && deps.ownerAccess === true))
      throw new Error(
        "Only the workspace agent in a turn the owner started can use an existing repository.",
      );
    return /^(https?:\/\/|git@)/i.test(text) || /^github\.com\//i.test(text)
      ? { kind: "github", url: text }
      : { kind: "folder", path: text };
  };
  const createProject = async (args: Record<string, unknown>) => {
    try {
      const input = {
        id: randomUUID(),
        title: args.title,
        purpose: args.purpose,
        expectations: args.expectations,
      };
      projectBrief(input);
      const requirements = requirementLines(args.requirements),
        cards: string[] = [];
      if (requirements.length > 24)
        return {
          content: "Give up to 24 starting requirements.",
          isError: true,
        };
      const repository = await provisionRepository(
        root,
        ray,
        input.id,
        String(args.title ?? ""),
        parseRepositoryChoice(existingRepository(args.repository)),
        { folder: deps.repoFolder },
      );
      const made = createDeliveryProject(root, ray, input, repository);
      if (readConfig(root, ray)) await enableDeliveryAgent(root, ray, made);
      for (const text of requirements) {
        const card = await addRequirement(root, ray, made.id, text);
        cards.push(
          "\n- card " +
            card.id +
            ": " +
            card.text.replace(/\s+/g, " ").slice(0, 160),
        );
      }
      return {
        content:
          "Created project " +
          made.title +
          " (ID " +
          made.id +
          ") with its own repository and its own agent" +
          (requirements.length
            ? ", and " +
              requirements.length +
              " requirement cards whose checks the board's check writer is writing"
            : "") +
          "." +
          cards.join(""),
      };
    } catch (error) {
      return { content: (error as Error).message, isError: true };
    }
  };
  /** The request is out already, so a full disk here must not report it as failed. */
  const remember = (placed: Placed, text: unknown) => {
    if (!chat) return;
    try {
      rememberSent(
        root,
        ray,
        chat.id,
        placed,
        withoutSenderLabels(String(text ?? "")),
        deps.ownerAccess === true,
      );
    } catch (error) {
      console.error("Could not remember a sent request:", error);
    }
  };
  return async (
    call: CanonicalToolCall,
    onOutput?: (chunk: string) => void,
  ) => {
    if (
      chat?.workspace &&
      !deps.ownerAccess &&
      ![
        "board_status",
        "project_message",
        "project_create",
        "ask_person",
        ...SENT_TOOLS,
        ...HISTORY_TOOLS,
      ].includes(call.name)
    )
      return {
        content: "Only the owner can use this workspace action.",
        isError: true,
      };
    if (call.name === "interactive")
      return terminal
        ? terminal.call(call.args)
        : {
            content: "Only direct owner turns can use a terminal.",
            isError: true,
          };
    const allowed = chat?.workspace
      ? WORKSPACE_TOOLS
      : projectId
        ? DELIVERY_TOOLS
        : CHAT_TOOLS;
    if (call.name === "workspace_directory" && directory) {
      // Owner 20 Dec: this workspace by default, another by its name; the full list was mostly unrelated noise.
      const asked = call.args.workspace,
        named = typeof asked === "string" && asked.trim() ? asked.trim() : ray;
      const found = directory.find((w) => w.name === named);
      if (!found)
        return {
          content:
            "No workspace named " +
            named +
            ". Workspaces: " +
            directory.map((w) => w.name).join(", "),
          isError: true,
        };
      return {
        content: JSON.stringify({
          ...found,
          otherWorkspaces: directory
            .map((w) => w.name)
            .filter((name) => name !== named),
        }),
      };
    }
    if (!allowed.has(call.name))
      return { content: "Tool unavailable in this chat.", isError: true };
    if (
      call.name === "board_card" ||
      call.name === "board_requirement_add" ||
      call.name === "check_save"
    ) {
      // Owner 7 Dec: the owner asks in chat to delete, archive, restore or regenerate a card, add a requirement or write
      // a check; the same functions as the board's buttons. A project's agent only on its own project.
      const named =
        call.args.project == null ? "" : String(call.args.project).trim();
      const project = chat?.workspace
        ? workspaceProject(named)?.id
        : named || projectId;
      if (!project)
        return {
          content: chat?.workspace
            ? noProject(named)
            : "Name the project (its ID or result number).",
          isError: true,
        };
      if (projectId && project !== projectId)
        return {
          content: "This agent works only on its own project.",
          isError: true,
        };
      const script =
        typeof call.args.script === "string" ? call.args.script : "";
      const proves =
        typeof call.args.proves === "string" ? call.args.proves : "";
      try {
        if (call.name === "board_card")
          return {
            content: await boardCardAction(
              root,
              ray,
              project,
              String(call.args.card ?? ""),
              String(call.args.action ?? "") as CardAction,
            ),
          };
        const task =
          call.name === "check_save"
            ? await saveTaskCheck(
                root,
                ray,
                project,
                findBoardTask(root, ray, project, String(call.args.card ?? ""))
                  .id,
                script,
                proves,
                deps.compare ?? easierCheck,
              )
            : await addRequirement(
                root,
                ray,
                project,
                String(call.args.text ?? ""),
                script.trim() ? { script, proves } : undefined,
                call.args.name,
                deps.compare ?? easierCheck,
              );
        const head =
          (call.name === "check_save"
            ? "Saved the check of card "
            : "Added card ") +
          task.id +
          ": " +
          task.text.slice(0, 160);
        if (!task.verdict && !task.error)
          return {
            content:
              head +
              ((task as { checking?: boolean }).checking
                ? ". The board's check writer is writing its check now and runs it once; read the result with board_status."
                : ". It has no check yet: write one with check_save."),
          };
        const run = task.runs?.at(-1);
        const state = task.error
          ? "could not be checked (exit 2)"
          : task.verdict!.exit === 0
            ? "PASS"
            : "FAIL";
        return {
          content:
            head +
            ".\nRan it: " +
            state +
            (run?.ms == null ? "" : " in " + Math.round(run.ms / 1000) + " s") +
            "; " +
            (task.runs?.length ?? 0) +
            " runs in the card's history.\n" +
            (run?.output ?? task.error ?? ""),
          isError: !!task.error,
        };
      } catch (error) {
        const quota = quotaOutOf(error);
        if (quota) deps.onReviewWait?.(quota);
        return { content: (error as Error).message, isError: true };
      }
    }
    if ((HISTORY_TOOLS as readonly string[]).includes(call.name)) {
      try {
        return {
          content: historyTool(
            root,
            ray,
            { chatId: chat?.id, projectId },
            call.name,
            call.args,
            !!directory,
            { turnId: deps.turnId, chatId: chat?.id, context: deps.context },
          ),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    if (call.name === "ask_person") {
      try {
        if (!chat || !deps.turnId)
          throw Error("NOT ASKED: this chat has no people.");
        return {
          content: askTeammate(root, ray, chat.id, deps.turnId, call.args),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // The decision remembers the chat that asked it, so the owner's answer starts a turn here (owner 7 Dec).
    if (call.name === "ask_decision" && chat) {
      try {
        return {
          content: askDecision(
            path.join(root, ray),
            call.args as Parameters<typeof askDecision>[1],
            projectId,
            chat.id,
          ),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 21 Dec: rename the workspace, delete or move a project, and open any installed skill.
    if (chat?.workspace && call.name === "skill_read") {
      try {
        return {
          content: readInstalledSkill(
            String(call.args.name ?? ""),
            call.args.file ? String(call.args.file) : undefined,
          ),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 22 Dec: the workspace agent creates a workspace when the owner asks, through the New workspace form's code.
    if (chat?.workspace && call.name === "workspace_create") {
      try {
        const name = String(call.args.name ?? "").trim(),
          purpose = String(call.args.purpose ?? "").trim(),
          own = readConfig(root, ray);
        const body = {
          name,
          mission: purpose,
          purpose,
          provider: own?.provider === "codex" ? "codex" : "claude",
          auth: own?.auth ?? "oauth",
        };
        const made = deps.newWorkspace
          ? await deps.newWorkspace(body)
          : await (
              await import("../new-project.ts")
            ).createNewProject(root, body);
        return {
          content:
            "Created the workspace " +
            made.ray +
            " on " +
            made.model +
            "; it opens at /board/w/" +
            made.ray +
            ". Move projects into it with project_move.",
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    if (
      chat?.workspace &&
      (call.name === "workspace_rename" ||
        call.name === "project_delete" ||
        call.name === "project_move" ||
        call.name === "workspace_archive")
    ) {
      try {
        const admin = await import("../workspace-admin.ts");
        if (call.name === "workspace_rename")
          return {
            content: admin.requestWorkspaceRename(
              root,
              ray,
              call.args.name,
              chat.id,
            ),
          };
        const named = String(call.args.project ?? "").trim();
        // Owner 25 Dec: a message the owner typed here also moves projects in from another workspace and archives an empty one.
        // The authority is the saved turn's; a teammate's or forwarded message never carries it.
        const from = String(call.args.from ?? "").trim() || ray;
        if (call.name === "workspace_archive" || from !== ray) {
          if (deps.ownerAccess !== true)
            return {
              content: "Only in a turn the owner started.",
              isError: true,
            };
          if (call.name === "workspace_archive") {
            const gone = String(call.args.workspace ?? "").trim();
            if (gone === ray)
              return {
                content:
                  "This chat belongs to " +
                  ray +
                  "; archive it from another workspace.",
                isError: true,
              };
            return {
              content: admin.archiveWorkspace(root, gone, call.args.confirm),
            };
          }
          if (String(call.args.workspace ?? "").trim() !== ray)
            return {
              content:
                "Projects of another workspace move only into this one, " +
                ray +
                ".",
              isError: true,
            };
          if (!projectNames(root).includes(from))
            return {
              content:
                "No workspace " + JSON.stringify(from) + " on this board.",
              isError: true,
            };
        }
        const candidates = boardProjects(root, from);
        const project =
          candidates.find((p) => p.id === named) ??
          candidates.find((p) => p.title.toLowerCase() === named.toLowerCase());
        if (!project && call.name === "project_move" && named === "all")
          return {
            content: admin.moveWorkspaceProjects(
              root,
              from,
              String(call.args.workspace ?? "").trim(),
            ),
          };
        if (!project)
          return {
            content:
              "No project " +
              JSON.stringify(named) +
              " in " +
              from +
              ". Projects: " +
              candidates.map((p) => p.title).join(", "),
            isError: true,
          };
        if (call.name === "project_delete")
          return {
            content: admin.deleteProject(
              root,
              ray,
              project.id,
              call.args.confirm,
            ),
          };
        return {
          content: admin.moveProject(
            root,
            from,
            project.id,
            call.args.workspace,
          ),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 22 Dec: bulk removal of old messages by author, in turns the owner started only; dry run first.
    if (chat?.workspace && call.name === "chat_prune") {
      if (deps.ownerAccess !== true)
        return { content: "Only in a turn the owner started.", isError: true };
      const named = String(call.args.project ?? "").trim(),
        project = workspaceProject(named);
      if (!project) return { content: noProject(named), isError: true };
      const target = listProjectChats(root, ray).find(
        (c) => c.projectId === project.id && !c.topic,
      );
      if (!target)
        return { content: "That project has no chat.", isError: true };
      const action = String(call.args.action ?? "dry_run");
      try {
        if (action === "restore")
          return {
            content: JSON.stringify(restoreChatTurns(root, ray, target.id)),
          };
        if (action !== "dry_run" && action !== "delete")
          return {
            content: "Choose dry_run, delete or restore.",
            isError: true,
          };
        const keep = String(call.args.keep ?? "").split(/[,\n]/);
        const before =
          typeof call.args.before === "string" && call.args.before.trim()
            ? new Date(call.args.before).toISOString()
            : undefined;
        return {
          content: JSON.stringify(
            pruneChatTurns(root, ray, target.id, {
              keep,
              before,
              includeUnattributed:
                String(call.args.include_unattributed) === "true",
              apply: action === "delete",
            }),
          ),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 22 Dec: a project's agent controls only its own declared services (the API's "owner only" answered it 403).
    if (call.name === "service_control" && projectId) {
      const name = String(call.args.name ?? "").trim(),
        action = String(call.args.action ?? "");
      if (action !== "restart" && action !== "stop" && action !== "start")
        return { content: "Choose restart, stop or start.", isError: true };
      const own = projectPreviewSpecs(root, ray, projectId).map(
        (spec) => spec.name!,
      );
      // An app bgrun approved for an isolated board is not declared here: the board asks bgrun.
      if (!own.includes(name) && isolated() && action === "restart")
        try {
          return {
            content: await askBoard(path.join(root, ray), "restart", name),
          };
        } catch (error) {
          return { content: (error as Error).message, isError: true };
        }
      if (!own.includes(name))
        return {
          content:
            "This agent controls only its own project's services: " +
            (own.join(", ") || "none declared") +
            ".",
          isError: true,
        };
      try {
        return { content: await serviceControl(root, ray, name, action) };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 20 Dec: the workspace agent creates projects and edits them and their requirements, as the owner does on the board.
    if (chat?.workspace && call.name === "project_create")
      return createProject(call.args);
    // Asked by a teammate: a requirement's own agent corrects its words too, only in its own project.
    if (
      (chat?.workspace && call.name === "project_edit") ||
      call.name === "requirement_edit"
    ) {
      const named =
          String(call.args.project ?? "").trim() ||
          (chat?.workspace ? "" : (projectId ?? "")),
        project = workspaceProject(named);
      if (!project) return { content: noProject(named), isError: true };
      if (!chat?.workspace && project.id !== projectId)
        return {
          content: "This agent works only on its own project.",
          isError: true,
        };
      try {
        if (call.name === "project_edit") {
          const input: Record<string, unknown> = {};
          for (const key of ["title", "purpose", "expectations"])
            if (typeof call.args[key] === "string") input[key] = call.args[key];
          if (!Object.keys(input).length)
            return {
              content: "Give a new title, purpose or expectations.",
              isError: true,
            };
          const made = updateDeliveryProject(root, ray, project.id, input);
          return {
            content:
              "Saved project " +
              made.title +
              (made.title !== project.title
                ? " (was " + project.title + ")"
                : "") +
              ". Purpose: " +
              (made.purpose || "none") +
              ".",
          };
        }
        const card = findBoardTask(
          root,
          ray,
          project.id,
          String(call.args.card ?? ""),
        );
        let restarted = false;
        const revised = await withTaskCheck(
          root,
          ray,
          project.id,
          card.id,
          async (now) => {
            const name = requirementName(call.args.name),
              test = provesLine(call.args.test),
              again = test ? prepareAgain(now, chat) : undefined,
              task = again ?? now,
              preparing =
                task.branch?.stage === "goal" ? task.branch : undefined;
            restarted = !!again;
            if (test && !preparing)
              throw Error(
                "Nothing was changed: the test was agreed together with the goal, before the work, and stays the measure.",
              );
            const target =
              call.args.target === undefined
                ? undefined
                : (await import("../branch-target.ts")).branchTarget(
                    root,
                    ray,
                    project.id,
                    call.args.target,
                    deps.ownerAccess === true,
                  );
            if (call.args.text == null && !name && !test && !target)
              throw Error(
                "Give the new words, or a short name of up to " +
                  NAME_MOST +
                  " characters.",
              );
            const next = {
              ...(call.args.text == null
                ? task
                : reviseInboxTask(task, call.args.text)),
              ...(name ? { name } : {}),
              ...(test ? { plan: test } : {}),
              ...(target ? { target } : {}),
            };
            // The yes to this goal can only come in a later message than the one answered now.
            if (
              preparing &&
              chat?.topic?.card === task.id &&
              deps.turnId &&
              next.name &&
              next.plan
            )
              next.branch = {
                ...preparing,
                asked:
                  preparing.asked ??
                  answeredMessage(root, ray, chat.id, deps.turnId)?.id ??
                  deps.turnId,
              };
            saveBoardTask(root, ray, next);
            return next;
          },
        );
        if (revised.name && chat?.topic?.card === revised.id)
          syncProjectChatTitle(root, ray, chat.id, revised.name);
        return {
          content:
            "Card " +
            revised.id +
            " of " +
            project.title +
            " now reads: " +
            (revised.name ? revised.name + ": " : "") +
            revised.text.slice(0, 300) +
            (revised.target ? "\nResponsible for: " + revised.target : "") +
            (call.args.test && revised.plan
              ? "\nHow it will be tested: " + revised.plan
              : "") +
            (revised.script
              ? "\nIts check is unchanged; regenerate it with board_card if the meaning changed."
              : "") +
            (restarted
              ? "\nThis branch is now at its first step: its old check and results are removed, and nothing is built or merged until the person says yes. " +
                (revised.branch?.asked
                  ? "Show them this goal and test in your reply, ask whether to build it, and end your reply."
                  : "Give it a short name too, then show them the goal and the test and ask.")
              : ""),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 29 Dec: an agent changes or takes back a request it sent, as long as that waits.
    if (SENT_TOOLS.includes(call.name)) {
      if (!chat || (!chat.workspace && deps.ownerAccess !== true))
        return {
          content:
            "Sent requests are changed only by the workspace agent or in a turn the owner started.",
          isError: true,
        };
      try {
        return await sentTool(
          root,
          ray,
          chat.id,
          call,
          deps.ownerAccess === true,
        );
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 21 Dec: the workspace agent (or an owner turn) reaches other workspaces, here and on the server board.
    if (call.name === "workspace_message" || call.name === "workspace_read") {
      if (!chat?.workspace && deps.ownerAccess !== true)
        return {
          content:
            "Another workspace opens only from the workspace agent or a turn the owner started.",
          isError: true,
        };
      const sender = chat?.workspace
        ? "workspace agent"
        : (chat?.title ?? "project") + " project's agent";
      try {
        return {
          content:
            call.name === "workspace_message"
              ? await sendToWorkspace(root, ray, call.args, sender, {
                  start: deps.start,
                  sent: (placed) => remember(placed, call.args.text),
                })
              : await readWorkspace(root, ray, call.args),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    // Owner 19 Dec: the workspace agent reads every project's board and forwards a rewritten request to a project's agent.
    // Owner 21 Dec: a project's agent in a turn the owner started sends other projects requests too, never a list for the owner to pass on.
    if (
      (chat?.workspace && call.name === "board_status") ||
      (call.name === "project_message" &&
        (chat?.workspace || (projectId && deps.ownerAccess === true)))
    ) {
      const projects = boardProjects(root, ray),
        named = String(call.args.project ?? "").trim();
      const project = projects.find(
        (p) => p.id === named || p.title.toLowerCase() === named.toLowerCase(),
      );
      if (call.name === "board_status" && !named)
        return {
          content:
            (await serverStatus()) +
            (projects
              .map((p) => "- " + p.title + " (ID " + p.id + ")")
              .join("\n") || "This workspace has no projects yet."),
        };
      if (!project)
        return {
          content:
            "No project " +
            JSON.stringify(named) +
            ". Projects: " +
            projects.map((p) => p.title).join(", "),
          isError: true,
        };
      try {
        if (call.name === "board_status")
          return {
            content:
              (await serverStatus(project.id)) +
              boardStatus(root, ray, project.id),
          };
        const text = String(call.args.text ?? "").trim();
        if (!text)
          return {
            content: "Write the request for " + project.title + "'s agent.",
            isError: true,
          };
        const item = itemNamed(call.args.card),
          card = item
            ? { id: itemId(item), name: item.path, text: item.path }
            : String(call.args.card ?? "").trim()
              ? findBoardTask(root, ray, project.id, String(call.args.card))
              : undefined;
        if (project.id === projectId && !card)
          return { content: "That is this project.", isError: true };
        const sender = chat?.workspace
          ? "Workspace agent"
          : (projects.find((p) => p.id === projectId)?.title ??
              chat?.title ??
              "project") + " project's agent";
        const target = item
            ? await openItemTopic(root, ray, project, item)
            : card
              ? await openCardTopic(root, ray, project, card.id)
              : await enableDeliveryAgent(root, ray, project),
          place = project.title + (card ? " · " + cardName(card) : ""),
          message = "[" + sender + "] " + withoutSenderLabels(text),
          turnId = randomUUID();
        if (target.id === chat?.id)
          return { content: "That is this chat.", isError: true };
        const sent = () =>
          remember(
            {
              turn: turnId,
              ray,
              chat: target.id,
              target: place,
              href:
                "/board/p/" +
                ray +
                "?project=" +
                project.id +
                (card ? placeQuery(card.id) : "") +
                "#turn-" +
                turnId,
            },
            text,
          );
        const choice = await chosenModel(root, ray, call.args);
        if (card) {
          // A card's chat counts among the project's simultaneous replies, so it may have to wait for a place.
          const state = sendToChat(
            root,
            ray,
            target.id,
            message,
            deps.start,
            turnId,
            choice,
            { ownerAccess: deps.ownerAccess === true },
          );
          sent();
          return {
            content:
              "Sent to " +
              place +
              " (turn " +
              turnId +
              "); " +
              (state === "started"
                ? "its agent started a turn."
                : "it starts when that chat and a place in the project are free.") +
              ranOn(choice),
          };
        }
        try {
          (deps.start ?? queueProjectChat)(root, ray, target.id, {
            id: turnId,
            text: message,
            ...(chat?.workspace ? { via: "workspace" } : {}),
            ownerAccess: deps.ownerAccess === true,
            ...choice,
          });
          sent();
          return {
            content:
              "Sent to " +
              place +
              " (turn " +
              turnId +
              "); its agent started a turn." +
              ranOn(choice),
          };
        } catch (error) {
          if (!(error instanceof ChatError) || error.status !== 409)
            throw error;
        }
        sendToChat(root, ray, target.id, message, deps.start, turnId, choice, {
          ownerAccess: deps.ownerAccess === true,
        });
        sent();
        return {
          content:
            place +
            "'s agent is busy; it starts on this request (turn " +
            turnId +
            ") when its current turn ends." +
            ranOn(choice),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    if (call.name === "project_message")
      return {
        content:
          "Requests to other projects are sent only in a turn the owner started.",
        isError: true,
      };
    if (!projectId || !chat)
      return executeTool(
        CHAT_BOARD_TOOLS.has(call.name) ? board : files,
        call,
        signal,
        onOutput,
      );
    if (call.name === "ask_decision" || call.name === "decision_answer_read") {
      const workspace = path.join(root, ray);
      const id = String(call.args.id ?? "");
      if (readDecision(workspace, id).project !== projectId)
        return {
          content: "This decision is outside your project.",
          isError: true,
        };
      return { content: decisionAnswerRead(workspace, id) };
    }
    if (call.name === "branch_confirm") {
      try {
        const task = await confirmStep(
          root,
          ray,
          chat,
          deps.turnId,
          call.args.step,
          call.args.words,
        );
        if (task.branch?.stage !== "merge")
          return {
            content:
              "The goal is confirmed. Build it now, show it on the branch's page and save its check. It is merged only after the person says yes to that.",
          };
        const [result] = await mergeChatProjects(
          root,
          ray,
          chat.id,
          task.name ?? "Branch changes",
        );
        return {
          content:
            result?.line ||
            "Nothing to merge: " +
              (result?.main ?? "the project") +
              " already has your work.",
          isError:
            !!result &&
            result.status !== "merged" &&
            result.status !== "nothing",
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    if (call.name === "merge" && waitsForYes(newBranch(root, ray, chat)))
      return {
        content:
          "Not merged: the person has not said yes to merging this new branch. Show them the result, ask, and end your reply; after their yes call branch_confirm with step merge.",
        isError: true,
      };
    if (call.name === "merge") {
      // Owner 7 Dec: the agent merges its own branch whenever it wants; the board also merges at the end of every turn.
      const message =
        typeof call.args.message === "string" && call.args.message.trim()
          ? call.args.message
          : String(call.args.description ?? "Agent changes");
      const [result] = await mergeChatProjects(root, ray, chat.id, message);
      if (!result)
        return {
          content:
            "This project has no separate checkout to merge; your edits are already in its folder.",
        };
      return {
        content:
          result.line ||
          "Nothing to merge: " +
            (result.main ?? "main") +
            " already has your work.",
        isError: result.status !== "merged" && result.status !== "nothing",
      };
    }
    if (call.name === "project_create") return createProject(call.args);
    if (call.name === "board_status") {
      // Owner 10 Dec: an agent may read the boards of the other projects of its workspace.
      try {
        const id = otherProject(call.args.project)
          ? String(call.args.project).trim()
          : projectId;
        return {
          content: (await serverStatus(id)) + boardStatus(root, ray, id),
        };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    if (call.name === "skill_read") {
      const skill = String(call.args.name ?? "");
      if (
        deliverySkills(root, ray, projectId).some((item) => item.name === skill)
      )
        return { content: readDeliverySkill(root, ray, projectId, skill) };
      // Owner 21 Dec: any installed skill opens, switched on or not; the context lists both.
      return {
        content: readInstalledSkill(
          skill,
          call.args.file ? String(call.args.file) : undefined,
        ),
      };
    }
    if (call.name === "task_check") {
      const taskId = String(call.args.task ?? "");
      return withTaskCheck(root, ray, projectId, taskId, async (task) => {
        if (!task.script || !task.verdict)
          return {
            content: task.script
              ? "The board is still preparing this validator."
              : "This requirement has no test command yet. Save one with check_save once it is built.",
            isError: true,
          };
        // Owner 7 Dec: task_check only runs the check and records it; the work reaches main through merge.
        const verdict = await runBoardValidation(
          task.script,
          checkout,
          chat.id,
        );
        const lacks = await lacksPassedWork(task, verdict, checkout);
        saveBoardTask(root, ray, applyBoardVerdict(task, verdict, lacks));
        return {
          content: JSON.stringify(verdict),
          isError: verdict.exit !== 0,
        };
      });
    }
    if (call.name === "serve_preview") {
      try {
        const command = call.args.command;
        if (typeof command !== "string" || !command.trim())
          return { content: "Provide a start command.", isError: true };
        const label = call.args.name;
        if (label !== undefined && (typeof label !== "string" || !label.trim()))
          return { content: "Provide a service name.", isError: true };
        if (
          serviceBindings(ray, projectId).some((binding) => binding.serverOnly)
        )
          return {
            content:
              "This project runs on the server only. Check board_status; do not start a duplicate.",
            isError: true,
          };
        const file = projectPreviewFile(
          deliveryProjectFolder(root, ray, projectId),
          label as string | undefined,
        );
        const workspace = path.join(root, ray);
        const port = ensurePort(
          path.dirname(file),
          readDeliveryPreviews(workspace).map((spec) => Number(spec.env?.PORT)),
        );
        const name = label
          ? "preview-" +
            label +
            "-" +
            createHash("sha256").update(projectId).digest("hex").slice(0, 16)
          : "preview-" + projectId;
        atomicWrite(
          file,
          JSON.stringify({
            name,
            label,
            command,
            cwd: checkout,
            env: { PORT: String(port) },
          }),
        );
        return { content: await waitUp(workspace, name) };
      } catch (error) {
        return { content: (error as Error).message, isError: true };
      }
    }
    return executeTool(
      CHAT_BOARD_TOOLS.has(call.name) ? board : files,
      call,
      signal,
      onOutput,
    );
  };
}

/** Mid-turn fold threshold for a 200k-token window at the default 90%. The live threshold is the workspace's setting
 * (Settings > Board, a share of the model's window; workspace-settings.ts), estimated from the previous request's size
 * at 4 characters per token. */
export const OVERFLOW_FOLD_TOKENS = 180_000;
/** The line a mid-turn fold leaves in the turn's steps, in plain words (owner 7 Dec). */
export const foldNote = (tokens: number) =>
  `Context was getting full (${tokens.toLocaleString("en")} tokens); earlier tool output in this turn was shortened to one-line records`;

if (import.meta.main) {
  const [root, ray, id, turnId] = process.argv.slice(2) as [
    string,
    string,
    string,
    string,
  ];
  delete process.env[COMMAND_MARK];
  commandsBelongTo(turnId);
  await runProjectChatTurn(
    root,
    ray,
    id,
    turnId,
    async ({
      previous,
      route,
      ownerAccess,
      context: opening,
      message: written,
      heading,
      history,
      onNoToolCalls,
      model,
      effort,
      keepModel,
      provider,
      auth,
      turnStarted,
      attachments,
      record,
      recordTrace,
      recordStep,
      live,
      stop,
    }) => {
      const saved = readConfig(root, ray);
      if (!saved)
        throw Error("Connect an AI account for this workspace first.");
      const selected = configForModel(saved, model);
      const cfg =
        provider && auth && model
          ? { ...saved, provider, auth, model, effort }
          : {
              ...selected,
              effort: selected.model === model ? effort : selected.effort,
            };
      if (cfg.provider === "codex" && cfg.effort === "ultra") {
        cfg.effort = "max";
        route({
          effort: "max",
          ultraAsMax: previous?.ultraAsMax ? "again" : "first",
        });
      }
      const chat = getProjectChat(root, ray, id);
      const personal = isPersonal(root);
      // The personal agent answers from the state of all work at the moment it was asked.
      const message = personal
        ? [
            written,
            fileList(ray),
            earlierWords(ray),
            "# Live state of the boards\n" + (await liveState(ray)),
            // Between the state and the older messages it was followed only now and then.
            rulesFor(ray),
            languageLine(ray),
          ]
            .filter(Boolean)
            .join("\n\n")
        : // Deep in the instructions it lost to the chat's earlier replies, so it stands beside the newest message.
          [
            written,
            // Without it a dated document got an invented date (29 Dec).
            "# Today (from the board)\n" + new Date().toLocaleDateString("sv"),
            "# Your level (from the board)\n" + levelLine(chat),
            workspaceRules(root, ray),
          ]
            .filter(Boolean)
            .join("\n\n");
      // A project's agent (one per project) runs its tools after each model response, in the board's own scheduler.
      const projectAgent = !!chat.projectId;
      const checkout =
        projectAgent || (chat.workspace && !isPersonal(root))
          ? await prepareProjectCheckout(root, ray, chat)
          : checkoutPath(root, ray, id);
      if (stop.aborted) throw stop.reason;
      const {
        system,
        facts: initialFacts,
        tools,
      } = projectChatPrompt(ray, chat, checkout, cfg, root, ownerAccess);
      const facts = [
        initialFacts,
        chat.projectId
          ? await repositoryPosition(root, ray, chat.projectId, checkout)
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const options = projectChatOptions(cfg, checkout);
      // 6 Dec: a 429 with a long retry-after held a turn 20 min at 0 tokens. Claude calls go streamed with a first-byte
      // limit and one retry; jsx-ai's own retries are off so the guard is the only policy.
      let guarded = false;
      const guard429 = (given: object) => {
        if (!guarded) {
          guarded = true;
          globalThis.fetch = guardedModelFetch(globalThis.fetch);
        }
        (given as any).retries = 0;
      };
      if (cfg.provider === "claude") guard429(options);
      const direct = cfg.provider === "codex";
      const nativeClaude = usesClaudeCode(cfg);
      const hostScheduled = projectAgent || direct || nativeClaude;
      const trace: ChatTrace = {
        model: options.model || cfg.model,
        provider: cfg.provider,
        auth: cfg.auth,
        steps: [],
        toolExecution: "after-runtime-response",
      };
      const started = Date.now(),
        // Stands still while the computer sleeps, like the limit it is shown against.
        begun = performance.now();
      const settings = readWorkspaceSettings(path.join(root, ray)),
        maxSteps = settings.maxSteps;
      const duration = turnDurationMs(settings);
      const clock = activeDeadline(duration),
        deadline = clock.signal;
      const signal = AbortSignal.any([deadline, stop]);
      const isSaved = (want: HarnessConfig) =>
        want.provider === saved.provider && want.auth === saved.auth;
      const poolOf = (want: HarnessConfig) => () =>
        turnProfiles(ray, want, isSaved(want), root);
      const routed = turnRouter(ray, cfg, isSaved(cfg), previous, route, {
        pause: clock.pause,
        pool: poolOf(cfg),
        keepModel,
        other: async () =>
          (await comparableModels(root, ray, saved, cfg)).map((next) => ({
            ...next,
            pool: poolOf(next.cfg),
          })),
      });
      // Owner 26 Dec: sleep of the computer is neither silence of the model nor working time, and the chat says it happened.
      const asleep = { ms: 0, again: 0, on: COMPUTER };
      const stopWatching = watchSleep((ms) => {
        asleep.ms += ms;
        route({ asleep: { ...asleep } });
      });
      const timeLimitMessage =
        "This turn reached its " +
        settings.maxTurnMinutes +
        "-minute time limit.";
      let foldAt = midTurnFoldTokens(
        settings,
        cfg.provider,
        options.model || cfg.model,
      );
      const ended = new AbortController();
      // Let every tool in this step finish and record its result before parking.
      let reviewWait: QuotaOut | undefined;
      const execute = projectChatTools(
        root,
        ray,
        checkout,
        AbortSignal.any([signal, ended.signal]),
        chat,
        {
          ownerAccess,
          turnId,
          context: opening,
          onReviewWait: (q) => {
            if (!reviewWait || q.until < reviewWait.until)
              reviewWait = new QuotaOut(q, q.slow, q.until, true);
          },
        },
      );
      // The opening message (context file + new message) stays fixed for the whole turn, so the provider can cache the
      // request prefix (owner 6 Dec): a checkpoint rewrites the file now and takes effect from the next turn. One
      // exception: when the next request would come near the model's context window, the board folds mid-turn as a last
      // resort (earlier tool output of this turn shrinks to one line each, the current file replaces the opening) and
      // logs it in the turn's events and trace.
      let context = opening;
      let stepBoundary = history.length,
        compactThrough = history.length,
        previousPromptBytes = 0,
        promptTokens = 0;
      // Owner 7 Dec: a running command shows its last output lines in the turn while it runs.
      const liveOutput = new LiveOutput(live);
      const noteModel = (p: ModelProgress) =>
        liveOutput.note("model", {
          tail: p.text.slice(-6000),
          thinking: p.thinkingTokens,
          chars: p.chars,
        });
      const checkedModels = new Set<string>();
      const executeWithContext = async (call: CanonicalToolCall) => {
        if (typeof call.args.invalid_arguments === "string")
          return { content: call.args.invalid_arguments, isError: true };
        if (personal && call.name !== "checkpoint")
          return personalTool(ray, call, checkedModels);
        if (call.name === "run") return execute(call, liveOutput.sink(call.id));
        if (
          chat.workspace &&
          !personal &&
          !ownerAccess &&
          call.name === "checkpoint"
        )
          return {
            content: "Only the owner can change the workspace context.",
            isError: true,
          };
        if (call.name !== "checkpoint") return execute(call);
        try {
          const { summary } = checkpointChatContext(
            root,
            ray,
            id,
            call.args as Record<string, unknown>,
          );
          return {
            content:
              summary +
              " It takes effect from your next turn; this turn keeps its opening context.",
          };
        } catch (error) {
          return { content: (error as Error).message, isError: true };
        }
      };
      const overflowFold = (
        messages: readonly unknown[],
        before: number,
        step: number,
        estimate = promptTokens + readableTokens(messages.slice(before)),
      ) => {
        if (
          !shouldFold(estimate, foldAt, messages.slice(compactThrough, before))
        )
          return false;
        // Everything before the last step's results shrinks; the results the model has not seen yet stay whole.
        compactThrough = before;
        try {
          context = readFileSync(
            contextPath(path.join(root, ray, ".board", "harness", "chats", id)),
            "utf8",
          );
        } catch {}
        const note = foldNote(estimate);
        console.error(
          "Project chat " +
            ray +
            "/" +
            id +
            ": " +
            note +
            " (step " +
            (step + 1) +
            ")",
        );
        (
          trace as ChatTrace & {
            folds?: { step: number; tokens: number; at: string }[];
          }
        ).folds = [
          ...((
            trace as ChatTrace & {
              folds?: { step: number; tokens: number; at: string }[];
            }
          ).folds ?? []),
          { step, tokens: estimate, at: new Date().toISOString() },
        ];
        record({
          kind: "start",
          id: "fold-" + step,
          step,
          at: new Date().toISOString(),
          name: "context_fold",
          title: note,
          input: { tokens: estimate },
        });
        record({
          kind: "end",
          id: "fold-" + step,
          at: new Date().toISOString(),
          durationMs: 0,
          output: note,
          size: note.length,
          failed: false,
        });
        return true;
      };
      // Owner 7 Dec: after N steps without a file change in the checkout or a board edit, the next model call carries one line asking
      // for a reply (once per turn; Settings > Board). It stays on that tool result for the rest of the turn.
      const guard = new NoProgressGuard(settings.noProgressSteps, () =>
        checkoutFingerprint(checkout),
      );
      let nudgeIndex = -1,
        nudgeLine = "";
      const nudge = (messages: readonly unknown[], step: number) => {
        const line = guard.observe(step);
        if (!line || !messages.length) return;
        nudgeIndex = messages.length - 1;
        nudgeLine = line;
        const title =
          "No change to the checkout or the board in " +
          guard.fired!.steps +
          " steps: asked the agent to reply";
        console.error(
          "Project chat " +
            ray +
            "/" +
            id +
            ": " +
            title +
            " (step " +
            (step + 1) +
            ")",
        );
        (
          trace as ChatTrace & {
            nudge?: { step: number; steps: number; at: string };
          }
        ).nudge = { ...guard.fired!, at: new Date().toISOString() };
        record({
          kind: "start",
          id: "nudge-" + step,
          step,
          at: new Date().toISOString(),
          name: "no_progress",
          title,
          input: { steps: guard.fired!.steps },
        });
        record({
          kind: "end",
          id: "nudge-" + step,
          at: new Date().toISOString(),
          durationMs: 0,
          output: line,
          size: line.length,
          failed: false,
        });
      };
      // Owner 20 Dec: a picture a tool returned is kept with its step, so turn details shows it.
      const imagesOf = (result: unknown) => {
        const images = keepToolImages(
          root,
          ray,
          (result as { attachments?: MessageAttachment[] } | null)?.attachments,
        );
        return images.length ? { images } : {};
      };
      const toolStarts = new Map<string, number>();
      const runTool = async (call: CanonicalToolCall, step: number) => {
        const description = call.args.description;
        const start = performance.now();
        record({
          kind: "start",
          id: call.id,
          step,
          at: new Date().toISOString(),
          name: call.name,
          title: taskToolTitle(
            root,
            ray,
            chat.projectId,
            call.name,
            call.args,
            typeof description === "string" ? description : undefined,
          ),
          input: call.args,
        });
        ranTool = true;
        const result = await executeWithContext(call).catch((error) => ({
          content: (error as Error).message,
          isError: true,
        }));
        const output = String(result.content);
        record({
          kind: "end",
          id: call.id,
          at: new Date().toISOString(),
          durationMs: performance.now() - start,
          output,
          size: output.length,
          failed: !!result.isError,
          ...imagesOf(result),
        });
        liveOutput.end(call.id);
        guard.toolEnded(call.name, !!result.isError);
        return result;
      };
      let ranTool = false;
      const runScheduled = scheduleTools(runTool);
      // The model that answers now, and the step it was asked. After a switch the same step goes to the other provider,
      // with every finished tool result, shortened first when that model's window is smaller.
      let active: HarnessConfig = cfg,
        asked:
          | {
              before: number;
              step: number;
              messages: readonly unknown[];
              compose: () => ReturnType<typeof projectChatRequest>;
              refit?: ReturnType<typeof projectChatRequest>;
            }
          | undefined;
      const fitTo = (want: HarnessConfig, given: Record<string, unknown>) => {
        if (want !== active) {
          active = want;
          foldAt = midTurnFoldTokens(settings, want.provider, want.model);
          Object.assign(trace, {
            model: want.model,
            provider: want.provider,
            auth: want.auth,
          });
          if (
            asked &&
            overflowFold(asked.messages, asked.before, asked.step, promptTokens)
          )
            asked.refit = asked.compose();
        }
        if (want === cfg) return given;
        const next = projectChatOptions(want, checkout);
        if (want.provider === "claude") guard429(next);
        return {
          ...Object.fromEntries(
            Object.entries(given).filter(([key]) => !(key in options)),
          ),
          ...next,
        };
      };
      const captureRequest = (body: object) => {
        if (!asked) return;
        const entry = trace.steps[asked.step]!;
        entry.responsesApi = true;
        entry.capture = { runtimeRequest: true };
        capturePayload(entry.capture, "request", body);
        recordStep(trace, asked.step);
      };
      const meteredSteps = new Set<number>();
      try {
        const result = await runAgent({
          // This process serves just this turn. Reset the selected profile before each provider call,
          // including after a quota switch. Never change the shared HTTP server's environment.
          call: (built, given) => {
            if (reviewWait) throw reviewWait;
            return routed(
              (profile, want, patient) =>
                acrossSleep(
                  async () => {
                    const o = fitTo(
                        want,
                        (given ?? {}) as Record<string, unknown>,
                      ) as NonNullable<typeof given>,
                      prompt = asked?.refit ?? built;
                    if (isCustomId(profile.id))
                      return callCustomUrl(
                        profile.id,
                        prompt,
                        o,
                        noteModel,
                        captureRequest,
                      );
                    if (want.provider === "codex")
                      return createChatGPTPlanCall(
                        {
                          account: profile.id,
                          // Another model may answer meanwhile, so one short wait is enough.
                          ...(patient ? {} : { waits: [2_000] }),
                        },
                        captureRequest,
                        noteModel,
                      )(prompt, o);
                    if (profile.auth === "apikey" || profile.id === "relay")
                      return callLLM(prompt, o);
                    subscriptionEnv(want.provider, profile.id, process.env);
                    if (want.provider === "claude") {
                      process.env.APETOWN_CLAUDE_SUBSCRIPTION = profile.id;
                      if (usesClaudeCode(want))
                        return callClaudeCode(prompt, o, noteModel, profile.id);
                    }
                    return callLLM(prompt, o);
                  },
                  {
                    signal,
                    known: (error) =>
                      quotaRefused(error) || !!refusedRequest(error),
                    again: () => {
                      asleep.again++;
                      route({ asleep: { ...asleep } });
                      liveOutput.note("model", null);
                    },
                  },
                ),
              signal,
            );
          },
          history,
          onNoToolCalls,
          signal,
          buildPrompt: (messages, { step }) => {
            const before = stepBoundary;
            stepBoundary = messages.length;
            overflowFold(messages, before, step);
            if (nudgeIndex < 0) nudge(messages, step);
            const compose = () => {
              const turn = messages
                .slice(history.length)
                .map((message, offset) => {
                  const index = history.length + offset;
                  const shown =
                    index < compactThrough && message.role === "tool"
                      ? {
                          ...message,
                          attachments: undefined,
                          content: message.isError
                            ? "Tool returned an error. Its original output is saved in the turn trace."
                            : "Tool completed successfully. Its original output is saved in the turn trace.",
                        }
                      : message;
                  return index === nudgeIndex &&
                    typeof shown.content === "string"
                    ? { ...shown, content: shown.content + "\n\n" + nudgeLine }
                    : shown;
                });
              const prompt = projectChatRequest(
                system,
                tools,
                withFacts(context, facts),
                message,
                heading,
                turn,
                attachments,
              );
              const capture = (trace.steps[step] ??= {
                index: step,
                capture: {},
              }).capture;
              try {
                const extracted = extract(prompt);
                previousPromptBytes = Buffer.byteLength(
                  JSON.stringify(extracted),
                );
                promptTokens = readableTokens(extracted);
                capturePayload(capture, "request", extracted);
              } catch {
                capture.requestOmitted = true;
              }
              return prompt;
            };
            asked = { messages, before, step, compose };
            return compose();
          },
          executeTool: async (call, context) => {
            // Keep the meter in the canonical tool result across provider switches.
            const includeMeter = !meteredSteps.has(context.step);
            if (includeMeter) meteredSteps.add(context.step);
            const result = await (hostScheduled
              ? runScheduled(call, context.step)
              : executeWithContext(call));
            const output =
              active.provider === "codex" || usesClaudeCode(active)
                ? result
                : { content: result.content, isError: result.isError };
            if (includeMeter) {
              const usage = modelUsage({
                model: trace.model,
                provider: trace.provider,
                usage: context.usage,
              });
              const cost =
                usage.estimate
                  ?.map((value) => "$" + value.toFixed(4))
                  .join("–") ?? "unavailable";
              const limit =
                duration === undefined
                  ? ""
                  : " of " + settings.maxTurnMinutes + " min";
              const meter = `[Runtime meter] Step ${context.step + 1} of ${maxSteps} · prompt ${previousPromptBytes} bytes · cumulative ${usage.input?.total ?? 0} input (${usage.input?.cached ?? 0} cached) / ${usage.output ?? 0} output tokens · API estimate ${cost} · elapsed ${Math.floor((performance.now() - begun) / 1000)} s${limit}.`;
              return { ...output, content: output.content + "\n\n" + meter };
            }
            return output;
          },
          onEvent: (event) => {
            const { step } = event.context;
            if (event.type === "model_start" && active.provider === "codex") {
              const entry = (trace.steps[step] ??= {
                index: step,
                capture: {},
              });
              entry.modelStartedMs = Date.now() - turnStarted;
            } else if (event.type === "tool_start" && !hostScheduled) {
              const description = event.call.args?.description;
              toolStarts.set(event.call.id, performance.now());
              record({
                kind: "start",
                id: event.call.id,
                step,
                at: new Date().toISOString(),
                name: event.call.name,
                title: taskToolTitle(
                  root,
                  ray,
                  chat.projectId,
                  event.call.name,
                  event.call.args,
                  typeof description === "string" ? description : undefined,
                ),
                input: event.call.args,
              });
            } else if (event.type === "tool_end" && !hostScheduled) {
              const { content, isError } = event.result;
              const start = toolStarts.get(event.call.id);
              toolStarts.delete(event.call.id);
              const output = String(content);
              record({
                kind: "end",
                id: event.call.id,
                at: new Date().toISOString(),
                durationMs:
                  start == null ? undefined : performance.now() - start,
                output,
                size: output.length,
                failed: !!isError,
                ...imagesOf(event.result),
              });
              liveOutput.end(event.call.id);
            } else if (event.type === "model_end") {
              liveOutput.note("model", null);
              const entry = (trace.steps[step] ??= {
                index: step,
                capture: {},
              });
              if (entry.modelStartedMs != null)
                entry.modelMs = Date.now() - turnStarted - entry.modelStartedMs;
              const { response } = event;
              if (response.request?.body) {
                const request: RuntimeCapture = { runtimeRequest: true };
                capturePayload(request, "request", response.request.body);
                if (
                  active.provider === "codex" ||
                  request.request !== undefined
                )
                  entry.capture = request;
              }
              capturePayload(
                entry.capture,
                "response",
                response.raw ?? response,
              );
              entry.responseText = response.text?.slice(0, 8000);
              if (response.text?.trim() && response.toolCalls?.length)
                record({
                  kind: "say",
                  id: "say:" + step,
                  step,
                  at: new Date().toISOString(),
                  text: response.text.trim().slice(0, 2000),
                });
              if (response.usage && countsOneRequest(response.raw))
                promptTokens =
                  modelUsage({
                    model: trace.model,
                    provider: trace.provider,
                    usage: { thinkingTokens: 0, ...response.usage },
                  }).input?.total || promptTokens;
              Object.assign(entry, {
                model: active.model,
                provider: active.provider,
              });
              if (response.usage)
                entry.modelTokens = { thinkingTokens: 0, ...response.usage };
              recordStep(trace, step);
            }
          },
          callOptions: options,
          parallelToolCalls: true,
          nativeToolExecution: false,
          maxSteps,
          // The workspace's step limit and the wall-clock deadline bound this turn.
          maxToolCalls: Number.MAX_SAFE_INTEGER,
          // signal enforces the active-work deadline, excluding subscription waits.
        }).catch((error) => {
          if (deadline?.aborted && !stop.aborted) {
            trace.reason = "max_duration";
            throw Error(timeLimitMessage + " What it changed so far is kept.");
          }
          const plain = modelErrorMessage(error);
          if (plain && refusedRequest(error) && ranTool)
            throw Error(
              plain.replace(/[.]$/, "") +
                ". What was done before that is kept.",
            );
          throw plain ? Error(plain) : error;
        });
        if (reviewWait) throw reviewWait;
        trace.usage = result.usage;
        trace.reason = result.reason;
        for (const step of result.steps)
          if (trace.steps[step.index])
            trace.steps[step.index]!.ms = step.durationMs;
        const last = result.steps.at(-1)?.response;
        if (
          !last?.text?.trim() ||
          !["no_tool_calls", "completed"].includes(result.reason)
        ) {
          // Owner 6 Dec: say plainly why it stopped; the board offers Continue under the message.
          const why =
            result.reason === "max_duration" ||
            (deadline?.aborted && !stop.aborted)
              ? timeLimitMessage
              : result.reason === "max_steps"
                ? "This turn reached the workspace limit of " +
                  maxSteps +
                  " model responses."
                : result.reason === "max_tool_calls"
                  ? "The next batch exceeded the remaining tool-call budget."
                  : result.reason === "max_output_tokens"
                    ? "This turn reached its output token limit."
                    : result.reason === "max_input_tokens"
                      ? "This turn reached its input token limit."
                      : result.reason === "aborted"
                        ? "This turn was stopped."
                        : "This turn ended before the agent replied.";
          throw Error(why + " What it changed so far is kept.");
        }
        return last.text.trim();
      } finally {
        stopWatching();
        ended.abort();
        await endCommands();
        trace.ms = Date.now() - started;
        if (new Set(trace.steps.flatMap((step) => step?.model ?? [])).size > 1)
          trace.estimate = mixedEstimate(trace.steps);
        try {
          recordTrace(trace);
        } catch (error) {
          console.error("Could not save chat trace:", error);
        }
      }
    },
  );
}
