import {
  linkedTransfer,
  linkView,
  receiveReview,
  repositoryLink,
  serverSnapshot,
} from "./repository-link.ts";
import { resultNames } from "./result-paths.ts";
import { projectParts } from "./project-parts.ts";
import { taskLane } from "./card-lane.ts";
import {
  artifactShell,
  branchRunData,
  starterBranchModule,
} from "./outcome-starter.ts";
import { openItemTopic } from "./harness/project-chats.ts";
import { branchTarget, branchTargets } from "./branch-target.ts";
import { branchPages } from "./project-items.ts";
import { UPLOADER_HEADER } from "./harness/file-uploads.ts";
import { told } from "./notices.ts";
import { memberName, memberAuthor } from "./people.ts";
import { explainBoardCheck } from "./board-validator.ts";
import { commitsWithReplies, projectReplies } from "./harness/project-chats.ts";
import path from "node:path";
import { withWorkspaceSource } from "./doc-build.ts";
import {
  parseRepositoryChoice,
  provisionRepository,
} from "./project-repository.ts";
import {
  boardProjects,
  createDeliveryProject,
  DELIVERY_ID,
  DeliveryError,
  projectBrief,
  projectRepository,
  getBoardProject,
  getDeliveryProject,
  listArtifacts,
  openArtifact,
  openRepositoryPreview,
  projectCodeRepository,
  projectPreviewSettings,
  projectPreviewUrl,
  publishArtifact,
  repositoryPreviews,
  selectProjectPreview,
  updateDeliveryProject,
} from "./delivery-projects.ts";
import {
  ChatError,
  checkoutPath,
  attachTopic,
  createProjectTopic,
  openCardTopic,
  enableDeliveryAgent,
  getProjectChat,
  listProjectChats,
  queueProjectChat,
  recordProbe,
  updateProjectChatModel,
} from "./harness/project-chats.ts";
import {
  modelChoice,
  onceModel,
  projectModelOptions,
  workspaceModel,
} from "./harness-routes.ts";
import {
  archiveSkill,
  deleteSkill,
  deliverySkills,
  installProjectSkill,
  projectSkillRows,
  readDeliverySkill,
  readInstalledSkill,
  setProjectSkill,
} from "./harness/skills.ts";
import { ask, DecisionError } from "./decisions.ts";
import {
  pullRepo,
  pushRepo,
  repoCommits,
  withReplyFiles,
  repoRemote,
  repoRowAsync,
  repoSync,
} from "./repos-tab.ts";
import { gitQueued } from "./git-queue.ts";
import { branchMerges } from "./branch-merge.ts";
import { branchReviewView } from "./harness/branch-reviews.ts";
import { checkFolder, nextMessage, startBranch } from "./branch-stage.ts";
import { readConfig } from "./harness/provider.ts";
import {
  addBoardTask,
  addTaskDetail,
  applyBoardVerdict,
  archiveBoardTask,
  refuseWorkingBranch,
  boardTask,
  boardTasks,
  deleteBoardTask,
  isBoardTaskChecking,
  reviseInboxTask,
  runBoardValidation,
  saveBoardTask,
  withTaskCheck,
  type BoardTask,
  NAME_MOST,
  requirementName,
} from "./board-tasks.ts";
import { regenerateTaskCheck, saveTaskCheck } from "./card-actions.ts";
import {
  checksBeingWritten,
  isCheckBeingWritten,
  writeBoardCheck,
  writeMissingBoardChecks,
} from "./board-validator.ts";
import { syncPlanCardsIfChanged } from "./plan-cards.ts";
import { answerBySignature } from "./conditional.ts";
import { children, fingerprint } from "./change-gate.ts";
import { lastTurnChecks } from "./turn-checks.ts";
import { runningTurns } from "./harness/project-chats.ts";
import {
  OUTCOME_PAGE,
  privateResultPath,
  projectMainBranch,
  projectMainRef,
  projectRemoteBranches,
  projectRepoBranches,
  repositoryPreviewFile,
  setProjectMainBranch,
} from "./delivery-projects.ts";
import {
  starterOutcomeModule,
  starterOutcomePage,
  starterVersion,
} from "./outcome-starter.ts";
import { OUTCOME_MODULE } from "./result-jsx.ts";
import {
  readBranchSource,
  readSummaryPage,
  saveSummaryPage,
} from "./summary-page.ts";
import { projectStatus } from "./project-status.ts";
import {
  projectPublished,
  publishedFiles,
  publishRecords,
} from "./published-apps.ts";
import { ChatImageError, parseChatImages } from "./harness/chat-images.ts";

/** How long a kept project list may be served unchanged: what the folder stamps below miss shows within this time. */
export const LIST_MAX_AGE_MS = 10_000;
/** Stamps of what the project list is built from: the results, each project's folders, each agent chat's files and
 * the checks being written. Files are replaced by rename, which changes their folder's stamp. */
export function projectListSignature(root: string, ray: string) {
  const results = path.join(root, ray, "results");
  const board = path.join(root, ray, ".board"),
    store = path.join(board, "projects"),
    chats = path.join(board, "harness", "chats");
  return (
    fingerprint([
      results,
      ...children(results).flatMap((id) => [
        path.join(results, id),
        path.join(results, id, "index.html"),
        path.join(results, id, "parts.json"),
        path.join(results, id, "index.tsx"),
        path.join(results, id, "branches"),
        // A branch ID here is only a link to the named folder.
        ...children(path.join(results, id, "branches"))
          .filter((card) => !DELIVERY_ID.test(card))
          .flatMap((card) => [
            path.join(results, id, "branches", card),
            path.join(results, id, "branches", card, "index.tsx"),
          ]),
      ]),
      path.join(root, ray, "GOALS.md"),
      path.join(board, "tasks"),
      ...[
        "harness.json",
        "settings.json",
        "port",
        "project-previews.json",
        "project-repos.json",
      ].map((file) => path.join(board, file)),
      ...publishedFiles(),
      store,
      ...children(store).flatMap((id) => [
        path.join(store, id),
        ...children(path.join(store, id)).map((name) =>
          path.join(store, id, name),
        ),
      ]),
      chats,
      ...children(chats).flatMap((id) =>
        ["", "chat.json", "turn-checks.json", "turns", "queued"].map((name) =>
          path.join(chats, id, name),
        ),
      ),
    ]) +
    "#" +
    checksBeingWritten(ray)
  );
}

export const DELIVERY_ROUTE =
  /^\/api\/rays\/([a-z0-9-]+)\/projects(?:\/([a-z0-9-]+)\/(edit|chat|enable|artifacts|tasks|preview|code|skills|decisions|summary|replies|status|topics|reviews|targets)(?:\/(.+))?)?$/;

export async function handleDeliveryProjects(
  req: Request,
  root: string,
  names: string[],
  trusted: boolean,
  privateOwner = false,
  fullAccess = false,
) {
  const [, ray, id, action, artifact] = DELIVERY_ROUTE.exec(
    new URL(req.url).pathname,
  )!;
  if (!names.includes(ray!))
    return Response.json({ error: "Workspace not found." }, { status: 404 });
  if (req.method !== "GET" && req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  if (req.method === "POST" && !trusted)
    return Response.json({ error: "Forbidden" }, { status: 403 });
  try {
    if (id && action === "code" && artifact === "sync") {
      if (!privateOwner) throw new DeliveryError("Owner only.", 403);
      getBoardProject(root, ray!, id);
      const pair = repositoryLink(root, ray!, id);
      if (!pair || pair.side !== "server")
        throw new DeliveryError("No matching server repository.", 404);
      try {
        return Response.json(
          req.method === "GET"
            ? await serverSnapshot(root, pair)
            : await receiveReview(root, pair, await req.json()),
          { headers: { "cache-control": "no-store" } },
        );
      } catch (error) {
        throw new DeliveryError((error as Error).message, 409);
      }
    }
    if (id && action === "summary" && artifact) {
      if (!privateOwner) throw new DeliveryError("Owner only.", 403);
      if (req.method === "GET")
        return Response.json(readBranchSource(root, ray!, id, artifact), {
          headers: { "cache-control": "no-store" },
        });
      const body = (await req.json().catch(() => null)) as {
        text?: unknown;
        version?: unknown;
      } | null;
      return Response.json(
        await saveSummaryPage(root, ray!, id, body?.text, "tsx", {
          card: artifact,
          version: body?.version,
        }),
      );
    }
    if (req.method === "GET") {
      if (id && action === "artifacts" && artifact)
        return openArtifact(root, ray!, id, artifact);
      if (id && action === "code" && artifact === "commits") {
        // Load more on the Repo tab (owner 7 Dec): the next 50 commits after the ones shown.
        getBoardProject(root, ray!, id);
        const dir = projectCodeRepository(root, ray!, id);
        if (!dir) return Response.json({ commits: [], more: false });
        const query = new URL(req.url).searchParams;
        const page = await repoCommits(
          dir,
          Number(query.get("skip")) || 0,
          undefined,
          projectMainRef(root, ray!, id),
          query.get("history") === "1",
        );
        // The project page already reads the replies with their actions.
        return Response.json(
          query.get("history") === "1"
            ? page
            : commitsWithReplies(root, ray!, id, page),
        );
      }
      if (id && action === "code" && !artifact) {
        getBoardProject(root, ray!, id);
        const dir = projectCodeRepository(root, ray!, id);
        // The Repo tab: where the repository is, its remote, branch, last commit and uncommitted changes (owner 6 Dec).
        const origin = dir ? await repoRemote(dir) : null;
        if (!dir) return Response.json({ repo: null });
        const pair = repositoryLink(root, ray!, id);
        const [row, page, branches, remoteBranches, link] = await Promise.all([
          repoRowAsync(dir, 1),
          repoCommits(dir, 0, undefined, projectMainRef(root, ray!, id)),
          projectRepoBranches(dir),
          projectRemoteBranches(dir),
          pair && privateOwner ? linkView(root, pair) : undefined,
        ]);
        return Response.json({
          repo: {
            ...row,
            ...commitsWithReplies(root, ray!, id, page),
            remote: origin?.url ?? "",
            remoteWeb: origin?.web ?? "",
            link,
            linked: !!pair,
            sync:
              origin && pair?.side !== "server"
                ? await repoSync(
                    dir,
                    origin.name,
                    projectMainBranch(root, ray!, id) || row.branch,
                  )
                : null,
            branches,
            remoteBranches,
            mainBranch: projectMainBranch(root, ray!, id) ?? null,
          },
        });
      }
      // The same for a whole workspace.
      if (id === "all" && action === "replies" && !artifact) {
        const lists = await Promise.all(
          boardProjects(root, ray!).map((project) =>
            projectReplies(root, ray!, project.id, "", {
              repository: projectCodeRepository(root, ray!, project.id),
            }),
          ),
        );
        return Response.json(
          {
            replies: lists
              .flat()
              .sort((a, b) => b.at.localeCompare(a.at))
              .slice(0, 16),
          },
          { headers: { "cache-control": "no-store" } },
        );
      }
      // What changed recently, for the Overview; with ?card= only what concerns that requirement.
      if (id && action === "replies" && !artifact) {
        getBoardProject(root, ray!, id);
        const query = new URL(req.url).searchParams;
        const card = query.get("card") ?? "";
        const repository = projectCodeRepository(root, ray!, id);
        const replies = await projectReplies(root, ray!, id, card, {
          ...(card ? {} : { limit: 40 }),
          repository,
        });
        return Response.json(
          {
            replies:
              repository && query.get("history") === "1"
                ? await withReplyFiles(repository, replies)
                : replies,
          },
          { headers: { "cache-control": "no-store" } },
        );
      }
      if (id && action === "targets" && !artifact) {
        if (!privateOwner)
          return Response.json({ error: "Owner only." }, { status: 403 });
        return Response.json(branchTargets(root, ray!, id), {
          headers: { "cache-control": "no-store" },
        });
      }
      // How each branch of the project is merged or not; with ?card= only that one.
      if (id && action === "topics" && !artifact) {
        getBoardProject(root, ray!, id);
        return Response.json(
          {
            branches: await branchMerges(
              root,
              ray!,
              id,
              new URL(req.url).searchParams.get("card") ?? "",
            ),
          },
          { headers: { "cache-control": "no-store" } },
        );
      }
      // What the periodic review kept by a branch has read. It names another workspace, so only the owner reads it.
      if (id && action === "reviews" && !artifact) {
        if (!privateOwner)
          return Response.json({ error: "Forbidden" }, { status: 403 });
        getBoardProject(root, ray!, id);
        return Response.json(
          {
            review: branchReviewView(
              root,
              ray!,
              new URL(req.url).searchParams.get("card") ?? "",
              id,
            ),
          },
          { headers: { "cache-control": "no-store" } },
        );
      }
      if (id && action === "skills") {
        getBoardProject(root, ray!, id);
        // Every installed skill with this project's switch (owner 6 Dec), then the project's own local skills.
        if (!artifact)
          return Response.json({ skills: projectSkillRows(root, ray!, id) });
        const name = decodeURIComponent(artifact);
        return Response.json({
          text: deliverySkills(root, ray!, id).some(
            (item) => item.name === name,
          )
            ? readDeliverySkill(root, ray!, id, name)
            : readInstalledSkill(name),
        });
      }
      // The summary page's HTML source, for the owner's Edit (owner 7 Dec).
      if (id && action === "summary" && !artifact) {
        const url = new URL(req.url);
        return Response.json(
          await readSummaryPage(
            root,
            ray!,
            id,
            url.hostname,
            url.searchParams.get("source") ?? undefined,
          ),
          { headers: { "cache-control": "no-store" } },
        );
      }
      // The project's live status, read by its summary page on load and by requirement checks (project-status.ts).
      if (id && action === "status" && !artifact)
        return Response.json(
          await projectStatus(root, ray!, id, {
            wait: new URL(req.url).searchParams.has("wait"),
          }),
          { headers: { "cache-control": "no-store" } },
        );
      if (id && action === "preview" && artifact) {
        let file: string;
        try {
          file = decodeURIComponent(artifact);
        } catch {
          throw new DeliveryError("Invalid preview path.");
        }
        // A reserved preview address keeps a starter separate from the agent's editable index.tsx.
        const starter =
          /^\.apetown\/branch-history\/([a-z0-9-]+)\/(index\.html|index\.tsx|runs\.json)$/.exec(
            file,
          );
        if (starter) {
          const task = boardTask(root, ray!, id, starter[1]!);
          if (starter[2] === "runs.json")
            return Response.json(branchRunData(task), {
              headers: { "cache-control": "no-store" },
            });
          return starter[2] === "index.html"
            ? artifactShell()
            : starterBranchModule(task);
        }
        // No outcome page of its own yet: the board's starter summary stands in (owner 7 Dec).
        if (
          file === OUTCOME_PAGE &&
          !repositoryPreviewFile(root, ray!, id, OUTCOME_PAGE)
        )
          return starterOutcomePage(root, ray!, id, new URL(req.url).hostname);
        if (
          file === OUTCOME_MODULE &&
          !repositoryPreviewFile(root, ray!, id, OUTCOME_MODULE)
        )
          return starterOutcomeModule();
        if (
          file.startsWith(".apetown/") &&
          file.endsWith("/index.html") &&
          !repositoryPreviewFile(root, ray!, id, file) &&
          repositoryPreviewFile(root, ray!, id, file.slice(0, -4) + "tsx")
        )
          return artifactShell();
        return openRepositoryPreview(
          root,
          ray!,
          id,
          file,
          req.headers.get("range"),
        );
      }
      // GOALS.md plan lines become cards whenever the file changed (plan-cards.ts).
      if (!id) syncPlanCardsIfChanged(root, ray!);
      if (!id)
        return await answerBySignature(
          req,
          "projects:" + ray + ":" + new URL(req.url).hostname,
          projectListSignature(root, ray!),
          LIST_MAX_AGE_MS,
          () => {
            const chats = listProjectChats(root, ray!),
              projects = boardProjects(root, ray!),
              records = publishRecords();
            const tasks = new Map(
              projects.map((project) => [
                project.id,
                boardTasks(root, ray!, project.id, true).map((task) => ({
                  ...task,
                  checking:
                    isCheckBeingWritten(ray!, task.id) ||
                    isBoardTaskChecking(root, ray!, project.id, task.id),
                })),
              ]),
            );
            return {
              connected: !!readConfig(root, ray!),
              projects: projects.map((original) => {
                const project = {
                  ...original,
                  agentWorking: chats.some(
                    (chat) => chat.projectId === original.id && chat.running,
                  ),
                  quotaWait: chats.find(
                    (chat) => chat.projectId === original.id && chat.quotaWait,
                  )?.quotaWait,
                };
                const repository = projectCodeRepository(
                  root,
                  ray!,
                  project.id,
                );
                const parts = projectParts(root, ray!, project.id);
                const artifacts = listArtifacts(root, ray!, project.id);
                const files = repository
                  ? repositoryPreviews(
                      repository,
                      artifacts.flatMap((item) =>
                        item.kind === "file" ? [item.source] : [],
                      ),
                    ).map((file) =>
                      withWorkspaceSource(root, ray!, repository, file),
                    )
                  : [];
                // Every project has a summary page: its own, else the board's starter (versioned by what it shows).
                const own = [OUTCOME_PAGE, OUTCOME_MODULE]
                  .map((file) =>
                    privateResultPath(root, ray!, project.id, file),
                  )
                  .filter(Boolean);
                const previews = own.length
                  ? [
                      {
                        name: OUTCOME_PAGE,
                        version: fingerprint(own as string[]),
                      },
                      ...files.filter((file) => file.name !== OUTCOME_PAGE),
                    ]
                  : files.some((file) => file.name === OUTCOME_PAGE)
                    ? files
                    : [
                        {
                          name: OUTCOME_PAGE,
                          version: starterVersion(
                            root,
                            ray!,
                            project.id,
                            new URL(req.url).hostname,
                          ),
                        },
                        ...files,
                      ];
                const settings = projectPreviewSettings(root, ray!, project.id),
                  previewUrl = projectPreviewUrl(root, ray!, project.id),
                  names = resultNames(root, ray!, project.id),
                  pages = branchPages(root, ray!, project.id);
                return {
                  ...project,
                  slug: names?.slug,
                  aliases: names?.aliases,
                  agent: chats.find(
                    (chat) => chat.projectId === project.id && !chat.topic,
                  ),
                  legacy: !DELIVERY_ID.test(project.id),
                  repository,
                  previews,
                  previewPort: settings.port,
                  previewMicrophone: settings.microphone,
                  previewUrl,
                  previewKey: selectProjectPreview(
                    project,
                    artifacts,
                    previews,
                    settings.port,
                    previewUrl,
                  )?.key,
                  published: projectPublished(
                    ray!,
                    project.id,
                    repository,
                    projectMainRef(root, ray!, project.id),
                    records,
                  ),
                  lastChecks: lastTurnChecks(root, ray!, project.id, chats),
                  tasks: tasks.get(project.id)!.map((task) => {
                    const page =
                      !task.target || task.target === "artifact"
                        ? pages.get(task.id)
                        : undefined;
                    const part = parts.get(task.id);
                    return {
                      ...task,
                      ...names?.cards[task.id],
                      ...(part ? { part } : {}),
                      ...(page ? { page } : {}),
                    };
                  }),
                  artifacts,
                };
              }),
            };
          },
        );
    } else if (!id) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new DeliveryError("Invalid request.");
      // One project, one repository (owner 6 Dec): a new one, an existing folder, or a GitHub clone, never shared.
      // A teammate always gets a new repository: only the owner points a project at a folder of the host.
      const choice = parseRepositoryChoice(
        memberName(req) ? undefined : body.repository,
      );
      projectBrief(body);
      if (typeof body.id !== "string" || !DELIVERY_ID.test(body.id))
        throw new DeliveryError("Invalid project ID.");
      const existing =
        choice.kind === "new"
          ? undefined
          : projectRepository(root, ray!, body.id);
      const repository =
        existing ??
        (await provisionRepository(
          root,
          ray!,
          body.id,
          String(body.title ?? ""),
          choice,
        ));
      const project = createDeliveryProject(root, ray!, body, repository);
      if (readConfig(root, ray!))
        await enableDeliveryAgent(root, ray!, project).catch((error) => {
          console.error("Project agent:", error);
        });
      return Response.json(project, { status: 201 });
    } else if (!artifact && action === "code") {
      const body = await req.json().catch(() => null);
      const pair = repositoryLink(root, ray!, id);
      if (pair && (body?.push || body?.pull)) {
        if (!privateOwner) throw new DeliveryError("Owner only.", 403);
        getBoardProject(root, ray!, id);
        if (
          !body.push &&
          runningTurns(root, ray!).some((turn) => turn.chat === id)
        )
          throw new DeliveryError(
            "Wait for this project's reply to finish before pulling.",
            409,
          );
        try {
          return Response.json(await linkedTransfer(root, pair, !!body.push));
        } catch (error) {
          throw new DeliveryError((error as Error).message, 409);
        }
      }
      if (body?.push) {
        // Push on the Repo tab (owner 17 Dec): it changes no file in the folder, so a running reply does not block it.
        getBoardProject(root, ray!, id);
        const dir = projectCodeRepository(root, ray!, id);
        if (!dir)
          throw new DeliveryError("This project has no repository.", 404);
        try {
          return Response.json(
            await pushRepo(dir, projectMainBranch(root, ray!, id) ?? ""),
          );
        } catch (error) {
          throw new DeliveryError(
            error instanceof Error ? error.message : "Could not push.",
          );
        }
      }
      if (runningTurns(root, ray!).some((turn) => turn.chat === id))
        throw new DeliveryError(
          body?.pull
            ? "Wait for this project's reply to finish before pulling."
            : "Wait for this project's reply to finish before changing its main branch.",
          409,
        );
      if (body?.pull) {
        // Pull on the Repo tab (owner 17 Dec): the remote's newer commits, fast-forward only.
        getBoardProject(root, ray!, id);
        const dir = projectCodeRepository(root, ray!, id);
        if (!dir)
          throw new DeliveryError("This project has no repository.", 404);
        try {
          return Response.json(
            await pullRepo(dir, projectMainBranch(root, ray!, id) ?? ""),
          );
        } catch (error) {
          throw new DeliveryError(
            error instanceof Error ? error.message : "Could not pull.",
          );
        }
      }
      return Response.json(
        await setProjectMainBranch(root, ray!, id, body?.mainBranch),
      );
    } else if (!artifact && action === "summary") {
      const body = (await req.json().catch(() => null)) as {
        text?: unknown;
        source?: unknown;
      } | null;
      return Response.json(
        await saveSummaryPage(root, ray!, id, body?.text, body?.source),
      );
    } else if (!artifact && (action === "edit" || action === "chat")) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new DeliveryError("Invalid request.");
      if (action === "edit")
        return Response.json(updateDeliveryProject(root, ray!, id, body));
      const uploads = parseChatImages(
        body.images,
        req.headers.get(UPLOADER_HEADER) ?? "",
      );
      if (
        typeof body.text !== "string" ||
        (!body.text.trim() && !uploads.length) ||
        body.text.length > 16_000 ||
        body.text.includes("\0") ||
        typeof body.id !== "string" ||
        !DELIVERY_ID.test(body.id)
      ) {
        throw new DeliveryError(
          "Enter a message of up to 16,000 characters or attach an image.",
        );
      }
      const project = getBoardProject(root, ray!, id);
      if (!uploads.length && recordProbe(root, ray!, body.text))
        return Response.json({ id: "probe", probe: true }, { status: 202 });
      // Owner 7 Dec: the model picked before the first message applies to that first turn and stays the chat's own.
      let choice;
      if ((body.model || body.effort) && body.once !== true) {
        const cfg = readConfig(root, ray!);
        if (!cfg) throw new DeliveryError("Connect an AI account first.");
        choice = modelChoice(
          body,
          workspaceModel(cfg),
          await projectModelOptions(cfg.provider, cfg.model, root, ray!),
        );
        if (choice.error !== undefined) throw new DeliveryError(choice.error);
      }
      const chat = await enableDeliveryAgent(root, ray!, project);
      if (choice)
        updateProjectChatModel(
          root,
          ray!,
          chat.id,
          choice.model,
          choice.effort,
        );
      const once = await onceModel(body, root, ray!);
      if (once.error) throw new DeliveryError(once.error);
      const sent = queueProjectChat(root, ray!, chat.id, {
        id: body.id,
        text: body.text,
        uploads,
        via: body.via,
        page: new URL(req.url).origin,
        by: memberName(req),
        author: memberAuthor(req),
        ownerAccess: privateOwner,
        queue: body.queue === true,
        ...once.pick,
      });
      told(sent, req, root, ray!, chat.id, body.text);
      return Response.json({ id: chat.id, ...once.echo }, { status: 202 });
    } else if (!artifact && (action === "skills" || action === "decisions")) {
      getBoardProject(root, ray!, id);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new DeliveryError("Invalid request.");
      if (action === "skills") {
        const name = typeof body.name === "string" ? body.name : "";
        if (typeof body.on === "boolean") {
          setProjectSkill(root, ray!, id, name, body.on);
          return Response.json({ name, on: body.on });
        }
        if (body.archive === true)
          return Response.json(archiveSkill(root, ray!, id, name));
        if (body.delete === true)
          return Response.json(deleteSkill(root, ray!, id, name));
        return Response.json(installProjectSkill(root, ray!, id, body), {
          status: 201,
        });
      }
      const { title, question, choices } = body;
      if (
        typeof title !== "string" ||
        typeof question !== "string" ||
        typeof choices !== "string"
      )
        throw new DeliveryError("Enter a title, question, and choices.");
      const options = choices
        .split(/\r?\n/)
        .map((label) => label.trim())
        .filter(Boolean)
        .map((label, index) => ({ key: "choice-" + (index + 1), label }));
      return Response.json(
        ask(
          path.join(root, ray!),
          title.trim(),
          question.trim(),
          options,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          id,
        ),
        { status: 201 },
      );
    } else if (action === "tasks") {
      if (!artifact) {
        const body = await req.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body))
          throw new DeliveryError("Invalid request.");
        // Write missing checks (owner 8 Dec): the board's check writer for every card without a check, a few at a
        // time, never a chat turn.
        if (body.writeMissing === true) {
          getBoardProject(root, ray!, id);
          return Response.json(
            { started: writeMissingBoardChecks(root, ray!, id) },
            { status: 202 },
          );
        }
        if (fullAccess && body.script != null)
          return Response.json(
            { error: "Only the owner sets shell commands." },
            { status: 403 },
          );
        const target = Object.hasOwn(body, "target")
          ? branchTarget(root, ray!, id, body.target, privateOwner)
          : undefined;
        // Owner 31 Dec: a branch added on the project's page prepares itself in its own chat.
        if (body.prepare === true && readConfig(root, ray!))
          return Response.json(
            await startBranch(
              root,
              ray!,
              id,
              body,
              {
                by: memberName(req),
                author: memberAuthor(req),
                ownerAccess: privateOwner,
              },
              target,
            ),
            { status: 201 },
          );
        const task = addBoardTask(root, ray!, id, body, undefined, target);
        if (readConfig(root, ray!)) {
          void enableDeliveryAgent(
            root,
            ray!,
            getBoardProject(root, ray!, id),
          ).catch((error) => console.error("Project agent:", error));
        }
        // A new requirement gets its check at once from the board's check writer (owner 8 Dec: "why it didnt try to
        // write checks for them immediately"); it runs once and the card moves to Failing or Passing.
        const checking =
          !task.script &&
          !!readConfig(root, ray!) &&
          writeBoardCheck(root, ray!, id, task.id);
        return Response.json({ ...task, checking }, { status: 201 });
      }
      const input = await req.json().catch(() => ({}));
      if (input && Object.hasOwn(input, "target")) {
        const target = branchTarget(root, ray!, id, input.target, privateOwner);
        return Response.json(
          await withTaskCheck(root, ray!, id, artifact, async (task) =>
            saveBoardTask(root, ray!, { ...task, target }),
          ),
        );
      }
      // The card's ⋯ menu (owner 7 Dec): Delete removes the card with its check and runs; Archive hides it, Restore brings it back.
      if (input?.delete === true) {
        await refuseWorkingBranch(root, ray!, id, artifact, "delete");
        return Response.json(await deleteBoardTask(root, ray!, id, artifact));
      }
      if (typeof input?.archive === "boolean")
        return Response.json(
          await archiveBoardTask(root, ray!, id, artifact, input.archive),
        );
      // Edit: the owner's own script replaces the check and runs at once. Regenerate: the drafter writes a new one from
      // the card's text and runs it (owner 6 Dec). The agent's check_save and board_card share both (card-actions.ts).
      if (fullAccess && input?.script != null)
        return Response.json(
          { error: "Only the owner sets shell commands." },
          { status: 403 },
        );
      if (typeof input?.script === "string")
        return Response.json(
          await saveTaskCheck(root, ray!, id, artifact, input.script),
        );
      // The owner's answer to the check writer's question: kept with the task, and the check is written again.
      if (input && Object.hasOwn(input, "detail")) {
        await withTaskCheck(root, ray!, id, artifact, async (task) =>
          saveBoardTask(root, ray!, addTaskDetail(task, input.detail)),
        );
        writeBoardCheck(root, ray!, id, artifact);
        return Response.json(
          { ...boardTask(root, ray!, id, artifact), checking: true },
          { status: 202 },
        );
      }
      if (input && Object.hasOwn(input, "name")) {
        const name = requirementName(input.name);
        if (!name)
          throw new DeliveryError(
            "Enter a name of up to " + NAME_MOST + " characters.",
          );
        return Response.json(
          await withTaskCheck(root, ray!, id, artifact, async (task) =>
            saveBoardTask(root, ray!, { ...task, name }),
          ),
        );
      }
      // A check without its plain words is explained once, when the owner asks.
      if (input?.explain === true)
        return Response.json(await explainBoardCheck(root, ray!, id, artifact));
      if (input?.regenerate === true)
        return Response.json(
          await regenerateTaskCheck(root, ray!, id, artifact),
          { status: 202 },
        );
      if (input?.prepare === true) {
        if (boardTask(root, ray!, id, artifact).verdict)
          throw new DeliveryError("This task already has a check result.", 409);
        writeBoardCheck(root, ray!, id, artifact);
        return Response.json(
          { ...boardTask(root, ray!, id, artifact), checking: true },
          { status: 202 },
        );
      }
      const updated = await withTaskCheck(
        root,
        ray!,
        id,
        artifact,
        async (task) => {
          if (input && Object.hasOwn(input, "text")) {
            const revised = reviseInboxTask(task, input.text);
            saveBoardTask(root, ray!, revised);
            return revised;
          }
          let next: BoardTask = { ...task, error: undefined };
          if (task.script) {
            const agent = task.verdict?.agent;
            const cwd = agent
              ? checkoutPath(root, ray!, getProjectChat(root, ray!, agent).id)
              : checkFolder(root, ray!, task);
            next = applyBoardVerdict(
              task,
              await runBoardValidation(task.script, cwd, agent),
            );
          }
          return saveBoardTask(root, ray!, next);
        },
      );
      return Response.json(updated);
    } else if (!artifact && action === "artifacts") {
      const input = await req.json().catch(() => null);
      if (!input || typeof input !== "object")
        throw new DeliveryError("Enter a note.");
      return Response.json(
        (await import("./note-docs.ts")).saveNoteDocument(
          path.join(root, ray!),
          input.title,
          input.text,
        ),
        { status: 201 },
      );
    } else if (!artifact && action === "topics") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new DeliveryError("Invalid request.");
      const board = getBoardProject(root, ray!, id),
        who = { by: memberName(req), author: memberAuthor(req) };
      // {item: {kind, path}} is the agent of a document.
      // {topic, card} moves a topic under a card; {card} alone is Discuss on that card; {title} starts a named topic.
      const topic =
        body.topic !== undefined
          ? attachTopic(root, ray!, board, body.topic, body.card)
          : body.item !== undefined
            ? await openItemTopic(root, ray!, board, body.item, who)
            : body.card && body.title === undefined
              ? await openCardTopic(root, ray!, board, body.card, who)
              : await createProjectTopic(root, ray!, board, body, who);
      // The button on a branch or document: its agent starts a turn without a message.
      if (body.improve === true) {
        const { item, card } = topic.topic ?? {};
        if (!item && !card)
          throw new DeliveryError(
            "Choose a branch, an artifact or a document.",
          );
        const now = listProjectChats(root, ray!).find(
          (chat) => chat.id === topic.id,
        );
        if (now?.busy || now?.queued)
          throw new DeliveryError("Its agent is already working.", 409);
        const branch = card ? boardTask(root, ray!, id, card) : undefined,
          lane = branch && taskLane(branch),
          next = branch && nextMessage(branch);
        const sent = queueProjectChat(root, ray!, topic.id, {
          id: crypto.randomUUID(),
          text: item
            ? "Improve this " + item.kind + "."
            : next
              ? next
              : lane === "failing"
                ? "Fix what the check of this branch found."
                : lane === "unbuilt"
                  ? "Build what this branch is for, and write its check."
                  : "Improve this branch.",
          ...who,
          ownerAccess: privateOwner,
          queue: true,
        });
        return Response.json(
          { id: topic.id, title: topic.title, turn: sent.id },
          { status: 202 },
        );
      }
      return Response.json(
        { id: topic.id, title: topic.title },
        { status: 201 },
      );
    } else if (!artifact && action === "enable") {
      // Makes sure the project has its agent chat; no message is sent.
      const chat = await enableDeliveryAgent(
        root,
        ray!,
        getDeliveryProject(root, ray!, id),
      );
      return Response.json({ id: chat.id, title: chat.title });
    }
    return Response.json({ error: "Not found." }, { status: 404 });
  } catch (error) {
    if (
      error instanceof DeliveryError ||
      error instanceof ChatError ||
      error instanceof DecisionError ||
      error instanceof ChatImageError
    )
      return Response.json({ error: error.message }, { status: error.status });
    console.error("Workspace projects:", error);
    return Response.json(
      { error: "Could not load or save this project." },
      { status: 500 },
    );
  }
}
