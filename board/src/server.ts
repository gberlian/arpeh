#!/usr/bin/env bun
import { migrateResults } from "./result-migration.ts";
import { measure } from "measure-fn";
import { startApprovedServices } from "./services-tab.ts";
import { sweepCommands } from "./harness/command-guard.ts";
import { boardTree } from "./board-tree.ts";
import { searchBoard, searchResponse } from "./board-search.ts";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Companies, ownerRequest, tailnetOwner } from "./companies.ts";
import { WORKSPACE_REPO_ROUTE, workspaceRepoResponse } from "./repos-tab.ts";
import { REPO_FILES_ROUTE, repoFilesResponse } from "./repo-files.ts";
import {
  AUTHOR_HEADER,
  authorIn,
  MEMBER_HEADER,
  PEOPLE_ROUTE,
  memberMay,
  teamAddress,
  setTeamAddress,
} from "./people.ts";
import { TeamAccounts, sessionToken } from "./team-accounts.ts";
import { handleTeamPeople, teamAccess } from "./team-routes.ts";
import { stagingBinding } from "./staging-deploy.ts";
import { ScopedProject } from "./scoped-project.tsx";
import { listDeliveryProjects } from "./delivery-projects.ts";
import { userInfo as osUserInfo } from "node:os";
import { injectSidebar } from "./personal-sidebar.ts";
import { StatsCache } from "./stats.ts";
import { sendNote } from "./ray-note.ts";
import { sessionUsage } from "./session-usage.ts";
import { chatFor, chatRevision } from "./chat-export.ts";
import {
  DecisionService,
  authorizeDecisionPost,
  handleDecisionsApi,
  MAX_ANSWER_BYTES,
} from "./decisions.ts";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { STREAMED } from "./file-response.ts";
import {
  handleUploads,
  sweepUploads,
  UPLOAD_ROUTE,
  UPLOADER_HEADER,
} from "./harness/file-uploads.ts";
import { chatUploads } from "./harness/project-chats";
import { assignments } from "./assignments";
import { handleNotices, NOTICES_ROUTE } from "./notices";
import { DecisionSharing } from "./decision-sharing.ts";
import { CheckService, handleChecksApi } from "./checks.ts";
import { handleProjects } from "./projects-api.ts";
import { configuredRepoRoot, loadConfig } from "./config.ts";
import { notificationScript } from "./decision-notifications.ts";
import { markRead, readMarks } from "./read-marks.ts";
import { BOARD_ICON, BOARD_SW, boardManifest } from "./turn-notify-client.ts";
import { settings, loopback, installDir, home } from "./config.ts";
import {
  noteRequest,
  requestStats,
  resetRequestStats,
} from "./request-stats.ts";
import { voiceRecords, voiceSection } from "./voice-answers-page.ts";
import {
  answerByRevision,
  clearAnswers,
  keepAnswer,
  keptAnswer,
} from "./conditional.ts";
// Answers the open pages poll every 2-5 s: one build serves every tab for this long, and an unchanged one is a 304.
const POLLED: [RegExp, number][] = [
  [/^\/api\/rays\/[a-z0-9-]+\/(?:projects|chats)$/, 1500],
  [/^\/api\/(?:rays|board\/project)\/[a-z0-9-]+\/chat$/, 1500],
  [/^\/api\/board\/shared\/workers$/, 4000],
];
import { historyDiff } from "./history-diff.ts";
import { renderBranchDiff } from "./branch-diff.ts";
import { renderDiffPage, renderRangeDiff, serveBlob } from "./diff-page.ts";
import { clearFolderMemo, listProjects, projectNames } from "./projects.ts";
import { projectsPage, projectPage, workspacesPage } from "./projects-page.ts";
import { renderDoc, serveDocAsset, safeUnder } from "./docs-page.ts";
import { handleHarnessRoutes, isHarnessProject } from "./harness-routes.ts";
import { readConfig } from "./harness/provider.ts";
import {
  CHATGPT_PLAN_ROUTE,
  chatGPTPlanCallback,
  handleChatGPTPlan,
} from "./chatgpt-plan-routes.ts";
import {
  CHAT_IMAGE_ROUTE,
  CHAT_IMAGE_SEND_ROUTE,
  MAX_CHAT_IMAGE_JSON,
  serveChatImage,
} from "./harness/chat-images.ts";
import {
  handleProjectChats,
  PROJECT_CHAT_ROUTE,
} from "./project-chat-routes.ts";
import {
  handleDeliveryProjects,
  DELIVERY_ROUTE,
} from "./delivery-project-routes.ts";
import { syncAllPlanCards } from "./plan-cards.ts";
import {
  resumeHeldEverywhere,
  resumeInterruptedTurns,
  resumeQuotaWaits,
  scanQuotaWaits,
  runningTurns,
} from "./harness/project-chats.ts";
import {
  handlePersonalChats,
  PERSONAL_CHAT_ROUTE,
} from "./personal-chat-routes.ts";
import {
  DICTATION_ROUTE,
  handleDictation,
  handleSpeechService,
  SPEECH_SERVICE_ROUTE,
} from "./dictation-routes.ts";
import { personalFolders, personalRoot } from "./harness/personal-agent.ts";
import { endHold } from "./harness/restart-hold.ts";
import {
  forgetQuota,
  subscriptionUsage,
} from "./harness/subscription-usage.ts";
import {
  subscriptionHome,
  subscriptionKnown,
  workspaceAccount,
} from "./harness/subscriptions.ts";
import { isCustomId } from "./harness/custom-urls.ts";
import { forgetCustomLimits } from "./harness/turn-routing.ts";
import { connectCustomUrl, saveCustomUrl } from "./custom-url-routes.ts";
import { teamSubscriptions } from "./team-subscriptions.ts";
import {
  cancelSubscriptionSignIn,
  clearInterruptedSignIns,
  keepClaudeCurrent,
  openSignIns,
  listSubscriptions,
  removeSubscription,
  startSubscriptionSignIn,
  submitSubscriptionCode,
  subscriptionInUse,
  subscriptionSignInState,
  useSubscription,
} from "./harness/subscriptions.ts";
import {
  probeClaudeCodeQuota,
  probeClaudeCodeQuotaOf,
} from "./harness/claude-code.ts";
import { handleWorkspaceChat, WORKSPACE_CHAT_ROUTE } from "./workspace-chat.ts";
import { remoteTurn } from "./remote-turn.ts";
import { REPLY_ROUTE, shownReply } from "./reply-embeds.ts";
import {
  movedProjectLocation,
  renamedWorkspaceLocation,
} from "./workspace-admin.ts";
import { REPLIES_AT_ONCE, repliesRunning } from "./harness/reply-limit.ts";
import { startTurnChecks, turnCheckActivity } from "./turn-checks.ts";
import { handleTasksApi, handleTaskRecheck } from "./harness/tasks-api.ts";
import {
  handleThemes,
  readThemes,
  injectTheme,
  setWorkspaceTheme,
  themeFor,
} from "./themes.ts";
import { contextServer } from "./app-context.ts";
import { AppSignIn } from "./app-sign-in.tsx";
import { ConnectedApps } from "./connected-apps.ts";
import { injectLocale } from "./locale.ts";
import { RouteCache } from "./route-cache.ts";
import { handleSharedApi } from "./shared-api.ts";
import { withoutHostFolders } from "./host-folders.ts";
import { handleSkillsApi } from "./project-skills.ts";
import { handleWorkspaceSettings } from "./workspace-settings.ts";
import { handleDocSources } from "./doc-embeds.ts";
import { DEFAULTS } from "./settings.ts";
import { catalog, handleRolesApi } from "./harness/roles-api.ts";
import { remoteServiceResponse } from "./remote-services.ts";
import { handleServicesApi } from "./services-api.ts";
import {
  activeServices,
  independentPreviews,
  startServiceManager,
} from "./services.ts";
import { handleDocsList } from "./docs-list.ts";
import { startJobScanStore } from "./jobs-cache-store.ts";
import { buildBoardClients } from "./client-entry.ts";
const browserBundles = await buildBoardClients();
const markdownModule = readFileSync(
  new URL(import.meta.resolve("markdown-it/browser")),
);
const tradjsRenderer = readFileSync(
  new URL("./vendor/tradjs-render.js", import.meta.url),
);
import { READING_FONTS } from "./reader-style.ts";
const readingFonts = new Map(
  READING_FONTS.map((name) => [
    "/board/vendor/fonts/" + name,
    readFileSync(new URL("./vendor/fonts/" + name, import.meta.url)),
  ]),
);
import { seedBundledSkills, skillsRoot } from "./harness/skills.ts";
import { noteSeededSkills } from "./seeded-skills.ts";
if (process.env.NODE_ENV !== "test")
  noteSeededSkills(
    path.join(installDir(), "seeded-skills.json"),
    skillsRoot(),
    seedBundledSkills(),
  );
import { startWelcome, welcomeState } from "./welcome";
import {
  carryLeftAnswers,
  setAsideDeletedDecisions,
} from "./workspace-admin.ts";
const s = settings();
process.env.APETOWN_WORKSPACE_ROOT = s.root;
// Checks open the pages this board serves.
process.env.APETOWN_BOARD_URL = "http://127.0.0.1:" + s.port;
await startWelcome(installDir(), s.root);
// Owner 7 Dec: GOALS.md plan lines are requirement cards, synced whenever GOALS.md changes (a backup is kept first).
{
  const moved = syncAllPlanCards(s.root, projectNames(s.root));
  if (moved) console.log("Plan lines synced to requirement cards: " + moved);
}
for (const ray of projectNames(s.root)) migrateResults(s.root, ray);
// Owner 26 Dec: a deleted project's decisions are set aside with it, also those an earlier deletion left waiting.
try {
  const aside = setAsideDeletedDecisions(s.root);
  if (aside) console.log("Decisions of deleted projects set aside: " + aside);
  const carried = carryLeftAnswers(s.root);
  if (carried) console.log("Answers left behind by a move: " + carried);
} catch (e) {
  console.error("Decisions of deleted projects:", e);
}
const config = loadConfig();
const decisions = new DecisionService(s.root);
const checks = new CheckService(
  s.root,
  installDir(),
  Date.now,
  false,
  config.features?.priorityChecks,
);
const schedule = () => {
  try {
    checks.schedule();
  } catch (e) {
    console.error("Check scheduler:", e);
  }
};
// settings.json "scheduledChecks": false runs checks only on request (Run check, a finished task), never on a timer.
if ((s as { scheduledChecks?: boolean }).scheduledChecks !== false) {
  const scan = setInterval(schedule, 60_000);
  scan.unref();
  schedule();
}
/** Where replies run: every workspace, and the private conversations with a personal agent. */
const chatPlaces = () => [
  ...projectNames(s.root).map((ray) => [s.root, ray] as const),
  ...personalFolders().map((folder) => [personalRoot(), folder] as const),
];
// APETOWN_AGENTS=off: a second board over the same workspace root (a trial next to the live one) shows everything
// but runs no agent turns, validators or services, so the two never answer the same message twice.
if (process.env.APETOWN_AGENTS !== "off") {
  // The manager starts declared services and reconnects to surviving previews.
  startServiceManager(s.root, config.features);
  startApprovedServices(s.root, () => projectNames(s.root));
  // Owner 22 Dec: this start is the restart new turns waited for; they start now, and each minute any that arrived late.
  endHold(s.root);
  // Owner 27 Dec: what the commands of a stopped or dead reply left running ends too.
  const sweepLeftovers = () =>
    void sweepCommands().catch((e) =>
      console.error("Leftover programs:", (e as Error).message),
    );
  sweepLeftovers();
  setInterval(sweepLeftovers, 60_000).unref?.();
  void clearInterruptedSignIns().catch((e) =>
    console.error("Interrupted sign-ins:", (e as Error).message),
  );
  if (process.env.NODE_ENV !== "test") {
    void keepClaudeCurrent();
    setInterval(() => void keepClaudeCurrent(), 3_600_000).unref?.();
  }
  const startHeld = () => {
    const started = resumeHeldEverywhere(chatPlaces());
    if (started.length)
      console.log(
        "Started after waiting: " +
          started.map(({ ray, id }) => ray + " " + id).join(", "),
      );
  };
  setTimeout(startHeld, 5000).unref?.();
  setInterval(startHeld, 60_000).unref?.();
  // Owner 27 Dec: requirements without a short name get one once the board is up, and later ones within a quarter hour.
  const nameCards = () =>
    void import("./board-validator.ts")
      .then(async (validator) => {
        const corrected = await validator.correctGuessedChecks(s.root);
        if (corrected.length)
          console.log("Not built yet: " + corrected.join(", "));
        await validator.nameEveryRequirement(s.root);
      })
      .catch((error) => console.error("Naming requirements:", error));
  setTimeout(nameCards, 90_000).unref?.();
  setInterval(nameCards, 900_000).unref?.();
  // Owner 7 Dec: turns a restart cut off continue by themselves once the board is back.
  setTimeout(() => {
    for (const [root, ray] of chatPlaces()) {
      try {
        const resumed = resumeInterruptedTurns(root, ray);
        if (resumed.length)
          console.log(
            "Resumed after a board restart: " + ray + " " + resumed.join(", "),
          );
      } catch (error) {
        console.error("Resuming turns in " + ray + ":", error);
      }
    }
  }, 4000).unref?.();
  // Owner 27 Dec: a reply whose program dies while the board runs goes on by itself.
  setInterval(() => {
    for (const [root, ray] of chatPlaces()) {
      try {
        const resumed = resumeInterruptedTurns(root, ray, { died: true });
        if (resumed.length)
          console.log(
            "Continued replies that broke off: " +
              ray +
              " " +
              resumed.join(", "),
          );
      } catch (error) {
        console.error("Continuing broken replies in " + ray + ":", error);
      }
    }
  }, 20_000).unref?.();
  // Automatic checks share one lane. A failure never starts another turn.
  startTurnChecks(s.root, checks);
  // Owner 1 Jan: what was written in a project's branches is read periodically for what the harness can do better.
  setInterval(() => {
    void import("./harness/branch-reviews.ts")
      .then((reviews) =>
        measure("Scheduled branch reviews started", () =>
          reviews.followBranchReviews(s.root, projectNames(s.root)),
        ),
      )
      .catch((error) => console.error("Periodic reviews:", error));
  }, 300_000).unref?.();
  // Owner 29 Dec: the personal agent reports how the orders it passed on ended.
  let following = false;
  setInterval(() => {
    if (following) return;
    following = true;
    void import("./harness/orders.ts")
      .then((orders) => orders.followAllOrders())
      .catch((error) => console.error("Following orders:", error))
      .finally(() => (following = false));
  }, 15_000).unref?.();
  // Do not let a slow provider delay other workspaces or overlap a scan of its own.
  const checkingQuota = new Set<string>();
  const quotaScan = () => {
    for (const [root, ray] of chatPlaces()) {
      const key = path.join(root, ray);
      if (checkingQuota.has(key)) continue;
      checkingQuota.add(key);
      void scanQuotaWaits(root, ray)
        .then((resumed) => {
          if (resumed.length)
            console.log(
              "Resumed after the quota wait: " + ray + " " + resumed.join(", "),
            );
        })
        .catch((e) => console.error("Quota wait in " + ray + ":", e))
        .finally(() => checkingQuota.delete(key));
    }
  };
  quotaScan();
  setInterval(quotaScan, 60_000).unref();
}
const routeCache = new RouteCache({
  dir: path.join(installDir(), "route-cache"),
  build: async (q, remote) =>
    (await handleProjects(q, config, [], remote, decisions, checks)) ??
    new Response("not found", { status: 404 }),
});
if (process.env.NODE_ENV !== "test") {
  routeCache.preload();
  if (config.integrations.handoffQueues.enabled)
    startJobScanStore(installDir());
  setInterval(() => void routeCache.warm(2 * 60_000), 20_000).unref?.();
  // Owner 1 Jan: the first search took 3 s. One search after the start reads the documents into memory.
  setTimeout(
    () =>
      void searchBoard(s.root, null, decisions, "warm-up").catch((error) =>
        console.error("Preparing search:", error),
      ),
    10_000,
  ).unref?.();
}
const companies = new Companies({
  root: s.root,
  dataDir: installDir(),
  actions: true,
  ownerToken: s.token,
  sharePort: s.sharePort,
  shareOrigin: s.shareOrigin,
});
const publicPort = s.publicDecisions?.port;
if (
  publicPort !== undefined &&
  (!Number.isInteger(publicPort) ||
    publicPort < 1 ||
    publicPort > 65535 ||
    publicPort === s.port ||
    publicPort === s.sharePort)
)
  throw Error("Public decisions need their own loopback port.");
const decisionSharing = new DecisionSharing(decisions, {
  dataDir: installDir(),
  secret: s.token,
  origin: s.sharePort
    ? (s.shareOrigin ?? `http://${loopback}:${s.sharePort}`)
    : undefined,
  domains: publicPort ? s.publicDecisions?.domains : undefined,
});
const stats = new StatsCache({
  raysRoot: s.root,
  claudeProjectsDir:
    s.claudeProjectsDir || path.join(home(), ".claude", "projects"),
  dataDir: installDir(),
});
async function request(
  req: import("node:http").IncomingMessage,
  scheme: "http" | "https" = "http",
): Promise<Request> {
  const host = req.headers.host || "localhost";
  const method = req.method || "GET";
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers))
    if (value !== undefined)
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  let body: Buffer | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const route = req.url?.split("?", 1)[0] ?? "";
    const limit =
      route === "/api/decisions/answer" ||
      route === "/shared/decision/item" ||
      /^\/decisions\/[\w-]+\/item$/.test(route) ||
      /^\/c\/[^/]+\/api\/answer$/.test(route)
        ? MAX_ANSWER_BYTES
        : route === DICTATION_ROUTE
          ? 1_100_000
          : CHAT_IMAGE_SEND_ROUTE.test(route)
            ? MAX_CHAT_IMAGE_JSON
            : /^\/api\/rays\/[\w.-]+\/source$/.test(route)
              ? 4_100_000
              : 65536;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > limit)
        throw Object.assign(Error("Request too large"), { status: 413 });
      chunks.push(c);
    }
    body = Buffer.concat(chunks);
  }
  return new Request(new URL(req.url || "/", `${scheme}://${host}`), {
    method,
    headers,
    body: body as Buffer<ArrayBuffer> | undefined,
  });
}
/** Sends an answer. A file marked for it is read from disk while it is sent; anything else is collected first. */
async function send(
  res: import("node:http").ServerResponse,
  r: Response,
  counted: (bytes: number) => void = () => {},
) {
  const { [STREAMED]: streamed, ...headers } = Object.fromEntries(r.headers);
  Object.assign(headers, {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  if (streamed && r.body) {
    counted(Number(headers["content-length"]) || 0);
    res.writeHead(r.status, headers);
    // A person who closes the page in the middle of a download is not an error.
    await pipeline(Readable.fromWeb(r.body as any), res).catch(() =>
      res.destroy(),
    );
    return;
  }
  const out = Buffer.from(await r.arrayBuffer());
  counted(out.length);
  res.writeHead(r.status, headers);
  res.end(out);
}
const guest =
  s.sharePort === undefined
    ? null
    : createServer(async (req, res) => {
        try {
          const incoming = await request(req);
          await send(
            res,
            (await decisionSharing.guest(incoming)) ??
              (await companies.handle(
                incoming,
                "tailnet",
                req.socket.remoteAddress,
              )),
          );
        } catch (error) {
          res
            .writeHead(
              (error as { status?: number })?.status === 413 ? 413 : 404,
            )
            .end();
        }
      });
const publicGuest =
  publicPort === undefined
    ? null
    : createServer(async (req, res) => {
        if (!req.url?.startsWith("/") || req.url.startsWith("//")) {
          res.writeHead(404).end();
          return;
        }
        try {
          await send(
            res,
            await decisionSharing.publicGuest(await request(req)),
          );
        } catch (error) {
          res
            .writeHead(
              (error as { status?: number })?.status === 413 ? 413 : 404,
            )
            .end();
        }
      });
// The reverse proxy forwards this loopback listener over HTTPS. It can never authenticate an owner.
const publicBoard =
  s.publicBoard &&
  Number.isInteger(s.publicBoard.port) &&
  s.publicBoard.port >= 1 &&
  s.publicBoard.port <= 65535 &&
  /^[a-z0-9.-]+$/i.test(s.publicBoard.host || "")
    ? s.publicBoard
    : null;
if (publicBoard && [s.port, s.sharePort, publicPort].includes(publicBoard.port))
  throw Error("The public board needs its own loopback port.");
const teamAccounts = new TeamAccounts(installDir());
const appSignIn = new AppSignIn({
  apps: new ConnectedApps(installDir(), teamAccounts),
  accounts: teamAccounts,
  workspaces: () => projectNames(s.root),
  serve: contextServer(s.root),
});
const scopedProject = new ScopedProject(
  s.root,
  installDir(),
  publicBoard?.projectAccountsOnly === true ? stagingBinding() : undefined,
);
const publicHosts = () => {
  const alternate = teamAddress(installDir());
  return [
    publicBoard?.host,
    alternate ? new URL(alternate).host : undefined,
    ...Object.keys(publicBoard?.hosts ?? {}),
  ].filter(Boolean);
};
const teamSignIn = () =>
  publicBoard?.teamAccounts === true
    ? (teamAddress(installDir()) || "https://" + publicBoard.host) + "/sign-in"
    : null;
const teamListener = publicBoard
  ? createServer((req, res) => void serveBoard(req, res, true))
  : null;
sweepUploads();
setInterval(sweepUploads, 3600_000).unref();
const guestListeners = [
  [guest, s.sharePort],
  [publicGuest, publicPort],
  [teamListener, publicBoard?.port],
] as const;
const closeGuests = () => {
  for (const [listener] of guestListeners) {
    listener?.close();
    listener?.closeAllConnections();
  }
};

const html = (body: string) =>
  new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const ownerName = () => {
  try {
    return osUserInfo().username;
  } catch {
    return "Owner";
  }
};
async function serveBoard(
  req: IncomingMessage,
  res: ServerResponse,
  team = false,
) {
  try {
    const host = req.headers.host;
    if (!req.url?.startsWith("/") || req.url.startsWith("//")) {
      res.writeHead(403).end();
      return;
    }
    if (team && !publicHosts().includes(host)) {
      res.writeHead(404).end();
      return;
    }
    const base = new URL(`http://${host}`),
      u = new URL(req.url, base),
      p = u.pathname;
    if (u.origin !== base.origin) {
      res.writeHead(403).end();
      return;
    }
    // The trusted tunnel sets the visitor scheme. Check before stripping proxy headers
    // or reading any session or form data. Direct loopback probes omit this header.
    if (team && publicBoard?.teamAccounts === true) {
      const scheme = req.headers["x-forwarded-proto"]
        ?.toString()
        .trim()
        .toLowerCase();
      if (scheme !== undefined && scheme !== "https") {
        if (
          scheme === "http" &&
          (req.method === "GET" || req.method === "HEAD")
        ) {
          res
            .writeHead(308, {
              location: `https://${host}${u.pathname}${u.search}`,
              "cache-control": "no-store",
            })
            .end();
        } else {
          res.writeHead(403, { "cache-control": "no-store" }).end();
        }
        return;
      }
    }
    const peer = req.socket.remoteAddress;
    let tailnet =
      !team &&
      !!host &&
      tailnetOwner(
        host.replace(/:\d+$/, ""),
        {
          get: (k) => {
            const v = req.headers[k];
            return v === undefined ? null : String(v);
          },
          has: (k) => req.headers[k] !== undefined,
        },
        peer,
      );
    delete req.headers[MEMBER_HEADER];
    delete req.headers[AUTHOR_HEADER];
    delete req.headers[UPLOADER_HEADER];
    // Only a connected app shows a key of its own; no other route ever sees this header.
    const authorization = team ? req.headers.authorization : undefined;
    if (team)
      for (const key of Object.keys(req.headers))
        if (
          /^(tailscale-|x-forwarded-|forwarded$|cf-|cdn-loop$|x-arpeh-|authorization$)/i.test(
            key,
          )
        )
          delete req.headers[key];
    if (
      !tailnet &&
      !team &&
      (Object.keys(req.headers).some((k) =>
        /^(tailscale-|x-forwarded-|forwarded$)/i.test(k),
      ) ||
        ![
          `${loopback}:${s.port}`,
          `127.0.0.1:${s.port}`,
          `[::1]:${s.port}`,
        ].includes(host || ""))
    ) {
      res.writeHead(403).end();
      return;
    }
    const selfOrigin = team || tailnet ? `https://${host}` : `http://${host}`;
    const sameOrigin = req.headers.origin === selfOrigin;
    // The server board's installer finds this line and `const member` below by their exact text.
    // prettier-ignore
    if(!team&&p.startsWith('/join/')) {
      await send(
        res,
        new Response(
          "Invite links are no longer used. Ask the workspace owner for a teammate login.",
          { status: 410 },
        ),
      );
      return;
    }
    const teamToken = team ? sessionToken(req.headers.cookie) : "";
    const boundWorkspace = team
      ? publicBoard?.hosts?.[String(host).toLowerCase()]
      : undefined;
    const app =
      team &&
      publicBoard?.teamAccounts === true &&
      !publicBoard.projectAccountsOnly
        ? await appSignIn.handle({
            path: p,
            method: req.method || "GET",
            query: u.searchParams,
            host: String(host),
            bound: boundWorkspace,
            session: teamToken,
            authorization,
            origin: req.headers.origin,
            request: () => request(req, "https"),
          })
        : null;
    if (app) {
      await send(res, app);
      return;
    }
    const access = team
      ? await teamAccess({
          next: u.searchParams.get("next"),
          workspace: boundWorkspace,
          path: p,
          method: req.method,
          enabled: publicBoard?.teamAccounts === true,
          sameOrigin,
          request: () => request(req, "https"),
          accounts: teamAccounts,
          token: teamToken,
          requireProject: publicBoard?.projectAccountsOnly === true,
          workspaceExists: (name) => projectNames(s.root).includes(name),
        })
      : null;
    if (access?.response) {
      await send(res, access.response);
      return;
    }
    const signed = access?.member ?? null,
      also = boundWorkspace ? [] : (signed?.also ?? []),
      mine = signed ? [signed.workspace, ...also] : [];
    const asked = also.length
      ? [
          /^\/(?:board\/[pw]|api\/rays|api\/board\/project)\/([a-z0-9][a-z0-9-]{0,63})(?:\/|$)/.exec(
            p,
          )?.[1],
          u.searchParams.get("workspace"),
          u.searchParams.get("ray"),
          u.searchParams.get("project"),
        ].find(
          (w) => !!w && also.includes(w) && projectNames(s.root).includes(w),
        )
      : undefined;
    // A login opened to further workspaces acts there as a whole-workspace teammate.
    // prettier-ignore
    const member=signed&&asked?{ ...signed, workspace: asked, fullAccess: false }:signed;
    const fullAccess =
      member?.fullAccess === true && !member.projectId && !member.also?.length;
    const stillFull = () => {
      const current = teamAccounts.member(teamToken);
      return (
        !!current &&
        current.id === member?.id &&
        current.workspace === member.workspace &&
        current.fullAccess === true &&
        !current.projectId &&
        !current.mustChange &&
        !current.also?.length
      );
    };
    // Read before any other route collects the request: a part of a file goes straight to disk.
    if (UPLOAD_ROUTE.test(p)) {
      await send(
        res,
        team && (!member || member.mustChange)
          ? Response.json({ error: "Forbidden" }, { status: 403 })
          : await handleUploads(req, p, member?.id ?? "owner", sameOrigin),
      );
      return;
    }
    // Dictation opens nothing of the project, so a project-only login has it too; its page holds no decision token.
    if (member?.projectId !== undefined && p === DICTATION_ROUTE) {
      await send(
        res,
        member.mustChange
          ? Response.json({ error: "Forbidden" }, { status: 403 })
          : await handleDictation(
              await request(req, "https"),
              member.id,
              sameOrigin,
            ),
      );
      return;
    }
    if (member?.projectId !== undefined) {
      await send(
        res,
        await scopedProject.handle({
          member,
          url: u,
          method: req.method || "GET",
          sameOrigin,
          request: () => request(req, "https"),
          account: req.headers["x-expected-account"]?.toString(),
          client:
            p === "/board/vendor/markdown-it.js"
              ? new Blob([markdownModule])
              : readingFonts.has(p)
                ? new Blob([readingFonts.get(p)!])
                : browserBundles.get(p),
          active: () => {
            const current = teamAccounts.member(teamToken);
            return (
              current?.id === member.id &&
              current.projectId === member.projectId &&
              !current.mustChange
            );
          },
        }),
      );
      return;
    }
    if (member) {
      if (
        !memberMay(
          member.workspace,
          req.method || "GET",
          p,
          u.searchParams,
          fullAccess,
        ) ||
        (!["GET", "HEAD"].includes(req.method || "") && !sameOrigin)
      ) {
        if (req.method === "GET" && (p === "/board" || p.startsWith("/board/")))
          res
            .writeHead(302, {
              location: "/board/p/" + member.workspace,
              "cache-control": "no-store",
            })
            .end();
        else
          await send(
            res,
            Response.json({ error: "Forbidden" }, { status: 403 }),
          );
        return;
      }
      req.headers[MEMBER_HEADER] = encodeURIComponent(member.name);
      req.headers[AUTHOR_HEADER] = authorIn(member.workspace, member.id);
      // Downstream workspace routes only run after the teammate allowlist.
      tailnet = true;
    }
    req.headers[UPLOADER_HEADER] = member?.id ?? "owner";
    // Owner 22 Dec: a moved project's old links (its page, turns, documents, Result) forward to its new workspace.
    if (req.method === "GET" || req.method === "HEAD") {
      const to =
        movedProjectLocation(s.root, p, u.search) ??
        renamedWorkspaceLocation(s.root, p, u.search);
      if (to) {
        res.writeHead(302, { location: to, "cache-control": "no-store" }).end();
        return;
      }
    }
    const image = CHAT_IMAGE_ROUTE.exec(p);
    const readMark = /^\/api\/rays\/([a-z0-9-]+)\/read-marks$/.exec(p)?.[1];
    const began = performance.now();
    let sent = 0;
    res.once("finish", () =>
      noteRequest(
        req.method || "GET",
        p,
        performance.now() - began,
        res.statusCode,
        sent,
      ),
    );
    if (
      req.method !== "GET" &&
      req.method !== "HEAD" &&
      p !== "/api/board/repository-folders" &&
      // Read marks are already part of this person's tree signature. Keep the other cached pages.
      !readMark &&
      // Several pieces of speech arrive every second and change nothing on the board.
      p !== DICTATION_ROUTE
    ) {
      clearFolderMemo();
      clearAnswers();
      if (!/\/(?:chat|model|wake|page-token)$/.test(p)) routeCache.invalidate();
    }
    // The board listens on loopback only (Host checked above); a write must also come from a page it served.
    const owner = () =>
      req.method === "GET" ||
      req.method === "HEAD" ||
      req.headers.origin === selfOrigin;
    let r: Response;
    let harness: Response | null = null;
    const polled =
        req.method === "GET"
          ? POLLED.find(([re]) => re.test(p))?.[1]
          : undefined,
      pollKey =
        (member ? "m" + member.workspace + ":" : tailnet ? "t" : "l") +
        p +
        u.search;
    const asking = {
      headers: {
        get: (k: string) => {
          const v = req.headers[k.toLowerCase()];
          return v === undefined ? null : String(v);
        },
      },
    };
    const hit = polled ? keptAnswer(asking, pollKey, polled) : null;
    const assignment = /^\/api\/rays\/([a-z0-9-]+)\/assignments$/.exec(p)?.[1];
    const uploads =
      /^\/api\/rays\/([a-z0-9-]+)\/uploads(?:\/([a-z0-9.-]+))?$/.exec(p);
    if (
      uploads &&
      req.method === "GET" &&
      projectNames(s.root).includes(uploads[1]!)
    ) {
      const ws = uploads[1]!,
        file = uploads[2],
        rows = chatUploads(
          s.root,
          ws,
          u.searchParams.get("project") || undefined,
        );
      r = !file
        ? Response.json(rows)
        : CHAT_IMAGE_ROUTE.test(`/api/rays/${ws}/chat-images/${file}`) &&
            rows.some((x) => x.file === file)
          ? serveChatImage(s.root, ws, file, req.headers.range)
          : new Response("File not found", { status: 404 });
      r.headers.set("cache-control", "private, no-store");
    } else if (assignment && projectNames(s.root).includes(assignment)) {
      const write = req.method === "POST";
      r =
        req.method === "GET" ||
        (write &&
          sameOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")))
          ? assignments(
              s.root,
              assignment,
              teamAccounts,
              decisions,
              member?.id ?? "owner",
              write
                ? await (await request(req)).json().catch(() => null)
                : undefined,
            )
          : Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (
      readMark &&
      req.method === "POST" &&
      projectNames(s.root).includes(readMark)
    ) {
      r =
        sameOrigin &&
        decisions.hasToken(String(req.headers["x-decision-token"] || ""))
          ? markRead(
              installDir(),
              s.root,
              readMark,
              member?.id ?? "owner",
              await (await request(req)).json().catch(() => null),
            )
          : Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (image && req.method === "GET") {
      r = projectNames(s.root).includes(image[1]!)
        ? serveChatImage(s.root, image[1]!, image[2]!, req.headers.range)
        : new Response("Image not found", { status: 404 });
    } else if (
      req.method === "POST" &&
      CHAT_IMAGE_SEND_ROUTE.test(p) &&
      (req.headers.origin !== selfOrigin ||
        !decisions.hasToken(String(req.headers["x-decision-token"] || "")))
    ) {
      r = Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (hit) r = hit;
    else if (p === "/health" && req.method === "GET")
      r = Response.json({
        ok: true,
        owned: req.headers.authorization === `Bearer ${s.token}`,
        independentPreviews,
      });
    else if (
      p === "/api/board/request-stats" &&
      req.method === "GET" &&
      !tailnet
    ) {
      r = Response.json(requestStats());
      if (u.searchParams.has("reset")) resetRequestStats();
    } else if (p === "/auth/chatgpt/callback") {
      r =
        !tailnet && host === `127.0.0.1:${s.port}` && req.method === "GET"
          ? await chatGPTPlanCallback(
              u.searchParams,
              s.root,
              projectNames(s.root),
            )
          : new Response("Forbidden", { status: 403 });
    } else if (CHATGPT_PLAN_ROUTE.test(p)) {
      r = await handleChatGPTPlan(
        await request(req),
        s.root,
        projectNames(s.root),
        s.port,
        req.headers.origin === selfOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
        !tailnet,
      );
    } else if (p === "/api/board/page-token" && req.method === "POST") {
      const site = req.headers["sec-fetch-site"];
      r =
        req.headers.origin === selfOrigin && (!site || site === "same-origin")
          ? Response.json({ token: decisions.issueToken() })
          : Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (
      p === "/shutdown" &&
      req.method === "POST" &&
      req.headers.authorization === `Bearer ${s.token}`
    ) {
      r = Response.json({ ok: true });
      res.once("finish", () => {
        setTimeout(() => process.exit(0), 1500).unref();
        closeGuests();
        server.close();
        server.closeAllConnections();
        alt.close();
        alt.closeAllConnections();
      });
    } else if (req.method === "GET" && browserBundles.has(p))
      r = new Response(browserBundles.get(p), {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-cache",
        },
      });
    else if (p === "/board/vendor/markdown-it.js" && req.method === "GET")
      r = new Response(markdownModule, {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    else if (req.method === "GET" && readingFonts.has(p))
      r = new Response(readingFonts.get(p), {
        headers: {
          "content-type": "font/woff2",
          "cache-control": "max-age=31536000, immutable",
        },
      });
    else if (p === "/board/vendor/tradjs-render.js" && req.method === "GET")
      r = new Response(tradjsRenderer, {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    else if (
      p === "/board/sharing" ||
      p === "/api/companies" ||
      p.startsWith("/api/companies/")
    ) {
      const q = await request(req);
      r = ownerRequest(q, req.socket.remoteAddress)
        ? await companies.owner(q)
        : new Response("forbidden", { status: 403 });
    } else if (p === "/board/notifications.js")
      r = new Response(
        notificationScript(config.features?.lightweightNotifications),
        { headers: { "content-type": "text/javascript" } },
      );
    else if (p === "/board/sw.js")
      r = new Response(BOARD_SW, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-cache",
        },
      });
    else if (p === "/board/manifest.webmanifest")
      r = new Response(boardManifest(u.searchParams.get("ray") || ""), {
        headers: { "content-type": "application/manifest+json" },
      });
    else if (p === "/board/icon.svg")
      r = new Response(BOARD_ICON, {
        headers: {
          "content-type": "image/svg+xml",
          "cache-control": "max-age=86400",
        },
      });
    else if (p === "/api/checks/run") {
      if (req.headers.origin !== selfOrigin)
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else r = (await handleChecksApi(await request(req), u, checks))!;
    } else if (p === "/api/decisions/share") {
      r = await decisionSharing.owner(
        await request(req),
        req.headers.origin === selfOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
      );
    } else if (
      p.startsWith("/api/decisions") &&
      p !== "/api/decisions/answer"
    ) {
      r =
        (await handleDecisionsApi(
          await request(req),
          u,
          decisions,
          loopback,
          req.socket.remoteAddress,
        )) ?? new Response("not found", { status: 404 });
    } else if (REPO_FILES_ROUTE.test(p) && req.method === "GET") {
      // The read-only file explorer of a project's repository or the workspace folder: the owner's only.
      const m = REPO_FILES_ROUTE.exec(p)!,
        ws = m[1]!;
      r =
        member || !projectNames(s.root).includes(ws)
          ? Response.json({ error: "Not found." }, { status: 404 })
          : await repoFilesResponse(s.root, ws, u, !!m[2]);
    } else if (WORKSPACE_REPO_ROUTE.test(p) && req.method === "GET") {
      // The workspace's own (private) repository: the owner's only, never answered to a person the workspace is shared with.
      const ws = WORKSPACE_REPO_ROUTE.exec(p)![1]!;
      r =
        member || !projectNames(s.root).includes(ws)
          ? Response.json({ error: "Not found." }, { status: 404 })
          : await workspaceRepoResponse(
              s.root + "/" + ws,
              Number(u.searchParams.get("skip")) || 0,
              u.searchParams.get("history") === "1",
            );
    } else if (PEOPLE_ROUTE.test(p)) {
      // The owner's list of people a workspace is shared with; never answered to one of those people.
      const ws = PEOPLE_ROUTE.exec(p)![1]!;
      r =
        (member && !fullAccess) || !projectNames(s.root).includes(ws)
          ? Response.json({ error: "Not found." }, { status: 404 })
          : await handleTeamPeople(
              await request(req),
              teamAccounts,
              ws,
              teamSignIn(),
              sameOrigin &&
                decisions.hasToken(
                  String(req.headers["x-decision-token"] || ""),
                ),
              () =>
                listDeliveryProjects(s.root, ws).map(({ id, title }) => ({
                  id,
                  title,
                })),
              publicBoard?.projectAccountsOnly === true,
              member?.id,
            );
    } else if (p === "/api/board/search" && req.method === "GET") {
      r = await searchResponse(u, (query) =>
        searchBoard(
          s.root,
          member ? mine : null,
          decisions,
          query,
          () => res.destroyed,
        ),
      );
    } else if (p === "/api/board/tree" && req.method === "GET") {
      const person = member?.id ?? "owner";
      r = await boardTree(
        asking,
        s.root,
        member ? mine : null,
        person,
        readMarks(installDir(), person),
      );
    } else if (p === "/api/board/me" && req.method === "GET") {
      r = Response.json(
        {
          guest: false,
          name: (() => {
            try {
              return osUserInfo().username;
            } catch {
              return "Owner";
            }
          })(),
          workspace: null,
        },
        { headers: { "cache-control": "no-store" } },
      );
    } else if (
      p === "/api/board/team-address" &&
      (req.method === "GET" || req.method === "POST")
    ) {
      if (
        req.method === "POST" &&
        !(
          sameOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || ""))
        )
      )
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else
        try {
          if (req.method === "POST") {
            const b = (await (await request(req)).json().catch(() => null)) as {
              address?: unknown;
            } | null;
            setTeamAddress(installDir(), b?.address);
          }
          r = Response.json({
            address: teamAddress(installDir()),
            fallback: publicBoard ? "https://" + publicBoard.host : null,
            enabled: publicBoard?.teamAccounts === true,
          });
        } catch (error) {
          r = Response.json(
            { error: error instanceof Error ? error.message : String(error) },
            { status: 400 },
          );
        }
    } else if (p === "/api/board/running-turns" && req.method === "GET") {
      // Turns running anywhere: restart only when this is empty (src/wait-idle.ts waits for it; owner 7 Dec).
      r = Response.json(
        {
          turnChecks: turnCheckActivity(),
          agentHandoffs: {
            capacity: REPLIES_AT_ONCE,
            occupied: repliesRunning(s.root),
          },
          turns: [
            ...projectNames(s.root).flatMap((ray) => {
              try {
                return runningTurns(s.root, ray);
              } catch {
                return [];
              }
            }),
            ...openSignIns(),
          ],
        },
        { headers: { "cache-control": "no-store" } },
      );
    } else if (p === "/api/board/subscription-usage" && req.method === "GET") {
      // Owner 10 Dec: the Claude subscription's 5-hour and weekly quota above the chat. ?refresh asks Claude Code again, at most once a minute.
      // ?workspace reads the subscription that workspace uses; without it, the board default. Without ?provider it is the
      // provider the workspace runs on (owner 10 Dec: after a switch the label shows the new subscription, never the previous one).
      const quotaWorkspace = projectNames(s.root).find(
          (n) => n === u.searchParams.get("workspace"),
        ),
        quotaProvider =
          (u.searchParams.get("provider") ??
            (quotaWorkspace &&
              readConfig(s.root, quotaWorkspace)?.provider)) === "codex"
            ? "codex"
            : "claude";
      let branchQuota: object | null = null;
      if (
        member &&
        !(
          fullAccess &&
          workspaceAccount(
            member.workspace,
            u.searchParams.get("provider") === "codex" ? "codex" : "claude",
            u.searchParams.get("account"),
          )
        )
      )
        r = Response.json(
          { error: "Subscription details are private." },
          { status: 403 },
        );
      else if (u.searchParams.get("account") !== null) {
        // Owner 18 Dec: one subscription's own limits, for its row in the Subscriptions window.
        const account = u.searchParams.get("account")!,
          provider =
            u.searchParams.get("provider") === "codex" ? "codex" : "claude",
          fresh = u.searchParams.has("refresh"),
          headers = { "cache-control": "no-store" };
        if (isCustomId(account)) {
          const m = await import("./harness/custom-url-usage.ts"),
            { visibleCustomUrls } = await import("./harness/custom-urls.ts");
          const row = visibleCustomUrls(
            projectNames(s.root).find(
              (n) => n === u.searchParams.get("workspace"),
            ),
          ).find((url) => url.id === account);
          // A teammate never gets a reading from the owner's own sign-ins.
          r = row
            ? Response.json(
                await m.customUsage(
                  row,
                  member ? undefined : m.usageHere(fresh),
                ),
                { headers },
              )
            : Response.json(
                { error: "Unknown subscription." },
                { status: 404 },
              );
        } else if (
          !subscriptionKnown(
            provider,
            account,
            projectNames(s.root).find(
              (n) => n === u.searchParams.get("workspace"),
            ),
          )
        )
          r = Response.json(
            { error: "Unknown subscription." },
            { status: 404 },
          );
        else if (provider === "codex") {
          const m = await import("./harness/chatgpt-usage.ts"),
            home = subscriptionHome("codex", account),
            gpt = home
              ? await m.chatGPTUsageIn(home, Date.now(), fetch, fresh)
              : await m.chatGPTUsage();
          r = Response.json(
            gpt ?? {
              error: "ChatGPT did not report this subscription’s usage.",
            },
            { headers },
          );
        } else {
          const ask = () => probeClaudeCodeQuotaOf(account);
          let quota = await subscriptionUsage(ask, false, Date.now(), account);
          if (quota && !quota.failed && fresh && Date.now() - quota.at > 60_000)
            quota = await subscriptionUsage(ask, true, Date.now(), account);
          r = Response.json(
            quota ?? {
              error: "Claude did not report this subscription’s usage.",
            },
            { headers },
          );
        }
      } else if (
        quotaWorkspace &&
        (branchQuota = await (
          await import("./harness/branch-usage.ts")
        ).branchUsage(s.root, quotaWorkspace, {
          chat: u.searchParams.get("chat") || undefined,
          provider: u.searchParams.get("provider") || undefined,
          model: u.searchParams.get("model") || undefined,
          refresh: u.searchParams.has("refresh"),
          own: !member,
        }))
      ) {
        r = Response.json(branchQuota, {
          headers: { "cache-control": "no-store" },
        });
      } else if (isCustomId(subscriptionInUse(quotaProvider, quotaWorkspace))) {
        // Its own row in the Subscriptions window shows the use of each subscription behind it.
        r = Response.json(
          { custom: true },
          { headers: { "cache-control": "no-store" } },
        );
      } else if (quotaProvider === "codex") {
        const usage = await import("./harness/chatgpt-usage.ts");
        const home = subscriptionHome(
          "codex",
          subscriptionInUse("codex", quotaWorkspace),
        );
        const gpt = home
          ? await usage.chatGPTUsageIn(home)
          : await usage.chatGPTUsage();
        r = Response.json(
          gpt ?? {
            error:
              "ChatGPT did not report usage for the selected subscription.",
          },
          { headers: { "cache-control": "no-store" } },
        );
      } else {
        const quotaOf = subscriptionInUse("claude", quotaWorkspace),
          askQuota = () => probeClaudeCodeQuota(quotaWorkspace);
        let quota = await subscriptionUsage(
          askQuota,
          false,
          Date.now(),
          quotaOf,
        );
        if (
          quota &&
          !quota.failed &&
          u.searchParams.has("refresh") &&
          Date.now() - quota.at > 60_000
        )
          quota = await subscriptionUsage(askQuota, true, Date.now(), quotaOf);
        r = Response.json(
          quota ?? {
            error:
              "Claude did not report the subscription quota. Check its sign-in in Subscriptions.",
          },
          { headers: { "cache-control": "no-store" } },
        );
      }
    } else if (p === "/api/board/model-defaults") {
      // Owner 22 Dec: the model and thinking level new workspaces start on, one for Claude and one for GPT.
      const m = await import("./harness/model-defaults.ts");
      if (req.method === "GET")
        r = Response.json(await m.modelDefaultsView(false), {
          headers: { "cache-control": "no-store" },
        });
      else if (
        req.method !== "POST" ||
        req.headers.origin !== selfOrigin ||
        !decisions.hasToken(String(req.headers["x-decision-token"] || ""))
      )
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else
        try {
          const b = (await (await request(req)).json()) as Record<
            string,
            unknown
          >;
          if (b?.refresh !== true) m.saveModelDefaults(b);
          r = Response.json(await m.modelDefaultsView(b?.refresh === true));
        } catch (e) {
          r = Response.json(
            { error: e instanceof Error ? e.message : String(e) },
            { status: 400 },
          );
        }
    } else if (p === "/api/board/subscriptions" && member) {
      r = await teamSubscriptions(
        await request(req, "https"),
        s.root,
        { workspace: member.workspace, actor: member.id, valid: stillFull },
        sameOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
      );
      if (req.method === "POST" && r.ok && process.env.APETOWN_AGENTS !== "off")
        try {
          resumeQuotaWaits(s.root, member.workspace);
        } catch (e) {
          console.error(
            "Quota wait in " + member.workspace + ":",
            (e as Error).message,
          );
        }
    } else if (p === "/api/board/subscriptions") {
      // Owner 10 Dec: sign in to Claude or ChatGPT subscriptions from the board, keep several and choose the one agents use.
      // With a workspace: that workspace's own choice; without: the board default.
      const wsOf = (v: unknown) => projectNames(s.root).find((n) => n === v);
      if (req.method === "GET")
        r = Response.json(
          u.searchParams.has("attempt")
            ? subscriptionSignInState(u.searchParams.get("attempt"))
            : await listSubscriptions(wsOf(u.searchParams.get("workspace"))),
          { headers: { "cache-control": "no-store" } },
        );
      else if (
        req.method !== "POST" ||
        req.headers.origin !== selfOrigin ||
        !decisions.hasToken(String(req.headers["x-decision-token"] || ""))
      )
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else
        try {
          const b = (await (await request(req)).json()) as Record<
            string,
            unknown
          >;
          if (b.action === "signin")
            r = Response.json(
              await startSubscriptionSignIn(b.provider, b.account, !tailnet),
            );
          else if (b.action === "code") {
            submitSubscriptionCode(b.attempt, b.code);
            r = Response.json({ ok: true });
          } else if (b.action === "cancel") {
            cancelSubscriptionSignIn(b.attempt);
            r = Response.json({ ok: true });
          } else if (b.action === "use") {
            const ws = wsOf(b.workspace);
            if (b.workspace != null && !ws) throw Error("Workspace not found.");
            useSubscription(b.provider, b.account, ws);
            if (ws && isCustomId(b.account))
              connectCustomUrl(s.root, ws, b.account);
            if (process.env.APETOWN_AGENTS !== "off")
              for (const w of ws ? [ws] : projectNames(s.root)) {
                try {
                  resumeQuotaWaits(s.root, w);
                } catch (e) {
                  console.error("Quota wait in " + w + ":", e);
                }
              }
            if (b.provider === "claude" && !isCustomId(b.account))
              void subscriptionUsage(
                () => probeClaudeCodeQuota(ws),
                true,
                Date.now(),
                subscriptionInUse("claude", ws),
              ).catch(() => {});
            r = Response.json(await listSubscriptions(ws));
          } else if (b.action === "custom-add" || b.action === "custom-key") {
            const ws = wsOf(b.workspace);
            if (b.workspace != null && !ws) throw Error("Workspace not found.");
            r = Response.json(await saveCustomUrl(s.root, b, ws));
            if (process.env.APETOWN_AGENTS !== "off")
              for (const w of projectNames(s.root)) {
                try {
                  resumeQuotaWaits(s.root, w);
                } catch (e) {
                  console.error(
                    "Quota wait in " + w + ":",
                    (e as Error).message,
                  );
                }
              }
          } else if (b.action === "remove") {
            removeSubscription(b.provider, b.account);
            if (isCustomId(b.account)) forgetCustomLimits(b.account);
            forgetQuota();
            r = Response.json(await listSubscriptions(wsOf(b.workspace)));
          } else
            r = Response.json({ error: "Unknown action." }, { status: 400 });
        } catch (e) {
          r = Response.json(
            { error: e instanceof Error ? e.message : String(e) },
            { status: 400 },
          );
        }
    } else if (
      /^\/api\/rays\/[a-z0-9-]+\/theme$/.test(p) &&
      req.method === "GET"
    ) {
      r = Response.json(themeFor(config.dataDir, s.root, p.split("/")[3]!));
    } else if (
      /^\/api\/rays\/[a-z0-9-]+\/theme$/.test(p) &&
      req.method === "POST"
    ) {
      // Owner 21 Dec: anyone signed in to a workspace sets its shared theme (a teammate only their own, by memberMay).
      const ray = p.split("/")[3]!;
      if (
        req.headers.origin !== selfOrigin ||
        !projectNames(s.root).includes(ray)
      )
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else {
        try {
          const b = (await (await request(req)).json()) as {
            active?: unknown;
            draft?: Parameters<typeof setWorkspaceTheme>[4];
          };
          r = Response.json(
            setWorkspaceTheme(config.dataDir, s.root, ray, b?.active, b?.draft),
          );
        } catch (e) {
          r = Response.json({ error: (e as Error).message }, { status: 400 });
        }
      }
    } else if (p === "/api/board/themes") {
      r =
        req.method === "GET" || req.headers.origin === selfOrigin
          ? await handleThemes(await request(req), config)
          : Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (/^[/]board[/]w[/][^/]+$/.test(p) && req.method === "GET") {
      // Owner 18 Dec: the page a workspace opens on.
      let ws = "";
      try {
        ws = decodeURIComponent(p.slice(9));
      } catch {}
      r = projectNames(s.root).includes(ws)
        ? new Response(null, {
            status: 302,
            headers: { location: "/board/p/" + encodeURIComponent(ws) },
          })
        : new Response("not found", { status: 404 });
    } else if (p === "/api/board/remote-turn" && req.method === "POST") {
      r =
        !team &&
        !member &&
        req.headers.origin === selfOrigin &&
        decisions.hasToken(String(req.headers["x-decision-token"] || ""))
          ? await remoteTurn(
              (await (await request(req)).json().catch(() => null)) as Record<
                string,
                unknown
              > | null,
            )
          : Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (REPLY_ROUTE.test(p) && req.method === "GET") {
      // Who may read this workspace was decided above, for this reader and this moment.
      const ws = REPLY_ROUTE.exec(p)![1]!;
      r = projectNames(s.root).includes(ws)
        ? shownReply(
            s.root,
            ws,
            u.searchParams,
            readMarks(installDir(), member?.id ?? "owner"),
          )
        : Response.json({ error: "Not found." }, { status: 404 });
    } else if (WORKSPACE_CHAT_ROUTE.test(p) && req.method === "GET") {
      const [, ws, kind] = WORKSPACE_CHAT_ROUTE.exec(p)!;
      r = projectNames(s.root).includes(ws!)
        ? await handleWorkspaceChat(u, s.root, ws!, kind!)
        : Response.json({ error: "Not found." }, { status: 404 });
    } else if (DELIVERY_ROUTE.test(p)) {
      r = await handleDeliveryProjects(
        await request(req),
        s.root,
        projectNames(s.root),
        req.headers.origin === selfOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
        !team && !member,
        fullAccess,
      );
    } else if (p === SPEECH_SERVICE_ROUTE) {
      r =
        team || member
          ? Response.json({ error: "Forbidden" }, { status: 403 })
          : await handleSpeechService(
              await request(req),
              req.headers.origin === selfOrigin &&
                decisions.hasToken(
                  String(req.headers["x-decision-token"] || ""),
                ),
            );
    } else if (p === DICTATION_ROUTE) {
      r = await handleDictation(
        await request(req),
        member?.id ?? "owner",
        req.headers.origin === selfOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
      );
    } else if (p === NOTICES_ROUTE) {
      r =
        team && !member
          ? Response.json({ error: "Forbidden" }, { status: 403 })
          : await handleNotices(
              await request(req),
              member?.id ?? "owner",
              req.headers.origin === selfOrigin &&
                decisions.hasToken(
                  String(req.headers["x-decision-token"] || ""),
                ),
              s.root,
              teamAccounts,
              decisions,
            );
    } else if (PERSONAL_CHAT_ROUTE.test(p)) {
      r =
        team && !member
          ? Response.json({ error: "Forbidden" }, { status: 403 })
          : await handlePersonalChats(
              await request(req),
              member?.id ?? "owner",
              req.headers.origin === selfOrigin &&
                decisions.hasToken(
                  String(req.headers["x-decision-token"] || ""),
                ),
            );
    } else if (PROJECT_CHAT_ROUTE.test(p)) {
      r = await handleProjectChats(
        await request(req),
        s.root,
        projectNames(s.root),
        req.headers.origin === selfOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
        !team && !member,
        fullAccess,
      );
    } else if (
      (/^\/api\/(?:rays|board\/project)\/[^/]+\/(?:wake|model|requests|harness-context)$/.test(
        p,
      ) ||
        (/^\/api\/(?:rays|board\/project)\/[a-z0-9-]+\/chat$/.test(p) &&
          !u.searchParams.has("legacy") &&
          isHarnessProject(s.root, p.split("/").at(-2)!))) &&
      (harness = await handleHarnessRoutes(
        await request(req),
        s.root,
        projectNames(s.root),
        req.headers.origin === selfOrigin &&
          decisions.hasToken(String(req.headers["x-decision-token"] || "")),
        decisions,
      ))
    ) {
      r = harness;
    } else if (/^\/api\/rays\/[^/]+\/tasks\/[^/]+\/validate$/.test(p)) {
      const q = await request(req);
      r = (await handleTaskRecheck(
        q,
        s.root,
        authorizeDecisionPost(q, u, decisions, loopback),
      ))!;
    } else if (
      req.method === "GET" &&
      (p === "/api/workers" || /^\/api\/rays\/[^/]+\/tasks(\/|$)/.test(p))
    ) {
      r =
        handleTasksApi(await request(req), s.root, s.root) ??
        new Response("not found", { status: 404 });
    } else if (/^\/api\/rays\/[^/]+\/chat$/.test(p)) {
      const ray = p.split("/")[3]!;
      if (!projectNames(s.root).includes(ray))
        r = new Response("not found", { status: 404 });
      else if (req.method === "GET")
        r = await answerByRevision(
          asking,
          "cc:" + ray + u.search,
          chatRevision(s, ray),
          () =>
            chatFor(
              s,
              ray,
              u.searchParams.has("before")
                ? Math.max(
                    0,
                    Math.floor(Number(u.searchParams.get("before"))) || 0,
                  )
                : null,
              Number(u.searchParams.get("limit") || 100),
            ),
        );
      else if (
        req.method === "POST" &&
        req.headers.origin === selfOrigin &&
        decisions.hasToken(String(req.headers["x-decision-token"] || ""))
      ) {
        try {
          const q = await request(req);
          const { text, images } = await q.json();
          if (images?.length)
            r = Response.json(
              { error: "Open an agent chat to send images." },
              { status: 409 },
            );
          else if (typeof text === "string")
            r = Response.json(sendNote(s.root, ray, "board", "chat", text), {
              status: 202,
            });
          else throw Error();
        } catch {
          r = Response.json({ error: "Invalid message" }, { status: 400 });
        }
      } else r = new Response("forbidden", { status: 403 });
    } else if (/^\/api\/rays\/[^/]+\/usage$/.test(p)) {
      r = Response.json(
        config.integrations.usageProxy.enabled
          ? await sessionUsage(
              { ...s, usageProxyDb: config.integrations.usageProxy.path },
              p.split("/")[3]!,
            )
          : null,
      );
    } else if (p.startsWith("/api/board/shared/")) {
      r =
        (await handleSharedApi(await request(req), config)) ??
        new Response("not found", { status: 404 });
    } else if (
      /^\/api\/rays\/[\w.-]+\/(?:(?:embed|source|book|pdf|history|download)$|page\/)/.test(
        p,
      )
    ) {
      r =
        (await handleDocSources(
          await request(req),
          {
            rays: s.root,
            code: configuredRepoRoot() ?? DEFAULTS.codeRoot,
            team: !!member,
          },
          projectNames(s.root),
          req.headers.origin === selfOrigin &&
            decisions.hasToken(String(req.headers["x-decision-token"] || "")),
          s.port,
        )) ?? new Response("not found", { status: 404 });
    } else if (/^\/api\/rays\/[\w.-]+\/settings$/.test(p)) {
      r =
        (await handleWorkspaceSettings(
          await request(req),
          s.root,
          projectNames(s.root),
          owner,
        )) ?? new Response("not found", { status: 404 });
    } else if (
      /^\/api\/rays\/[\w.-]+\/skills$/.test(p) ||
      p === "/api/board/defaults"
    ) {
      r =
        (await handleSkillsApi(await request(req), s.root, owner, async () =>
          catalog(process.env.RAY_BOARD_MODELS_URL ?? ""),
        )) ?? new Response("not found", { status: 404 });
    } else if (/^\/api\/rays\/[\w-]+\/roles$/.test(p)) {
      r =
        (await handleRolesApi(await request(req), s.root, owner)) ??
        new Response("not found", { status: 404 });
    } else if (/^\/api\/rays\/[\w.-]+\/remote-services(\/|$)/.test(p)) {
      r = await remoteServiceResponse(
        await request(req),
        !team && !member && !tailnet,
        config.dataDir,
      );
    } else if (/^\/api\/rays\/[\w.-]+\/services(\/|$)/.test(p)) {
      r =
        (await handleServicesApi(
          await request(req),
          s.root,
          activeServices(),
          owner,
          !team && !member && !tailnet,
        )) ?? new Response("not found", { status: 404 });
    } else if (/^\/api\/rays\/[\w.-]+\/docs$/.test(p)) {
      r =
        handleDocsList(await request(req), s.root) ??
        new Response("not found", { status: 404 });
    } else if (
      member &&
      p === "/api/board/project/" + member.workspace + "/edit"
    ) {
      // Full access edits the workspace's vision and purpose, and nothing else through this route.
      const b = (await (
        await request(req, "https")
      )
        .json()
        .catch(() => null)) as Record<string, unknown> | null;
      if (!fullAccess || !stillFull() || b?.op !== "workspace-brief")
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else
        r =
          (await handleProjects(
            new Request("http://127.0.0.1:" + s.port + p, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                op: b.op,
                vision: b.vision,
                purpose: b.purpose,
              }),
            }),
            config,
            [],
            "127.0.0.1",
            decisions,
            checks,
          )) ?? new Response("not found", { status: 404 });
    } else if (
      (p === "/api/projects/test-connection" ||
        p === "/api/projects/create" ||
        p === "/api/projects/providers" ||
        p === "/board/connect" ||
        /^\/board\/(?:skills|workers|code|services|docs|decisions|settings)$/.test(
          p,
        ) ||
        p === "/api/board/projects" ||
        p === "/api/board/folders" ||
        p === "/api/board/repository-folders" ||
        p.startsWith("/api/board/project/") ||
        p.startsWith("/board/p/")) &&
      !/\/chat$|\/usage$/.test(p)
    ) {
      const q = await request(req, tailnet ? "https" : "http");
      // Board and project data answer at once from the last built answer (kept on disk) and are rebuilt in the background.
      r =
        req.method === "GET" &&
        /^\/api\/board(?:\/projects|\/project\/[^/]+)$/.test(p) &&
        process.env.NODE_ENV !== "test"
          ? await routeCache.get(
              (tailnet ? "tailnet:" : "") + p + u.search,
              q,
              req.socket.remoteAddress,
            )
          : ((await handleProjects(
              q,
              config,
              [],
              req.socket.remoteAddress,
              decisions,
              checks,
            )) ?? new Response("not found", { status: 404 }));
      // A teammate may answer in every workspace their login opens, so the page offers it there too.
      if (
        member &&
        r.ok &&
        u.searchParams.get("format") === "json" &&
        mine.some(
          (ray) =>
            p === "/api/board/project/" + encodeURIComponent(ray) + "/decision",
        )
      )
        r.headers.set("x-decision-token", decisions.issueToken());
    } else if (p === "/board/stats" && req.method === "GET") {
      const page = (await stats.get()).html;
      r = html(page.replace("<section>", () => voiceSection() + "<section>"));
    } else if (p === "/api/board/voice-answers" && req.method === "GET")
      r = Response.json({ answers: voiceRecords() });
    else if (
      (p === "/api/board/stats" || p === "/api/stats") &&
      req.method === "GET"
    )
      r = new Response((await stats.get()).json, {
        headers: { "content-type": "application/json" },
      });
    else if (
      /^\/api\/board\/project\/[a-z][a-z0-9-]{0,63}\/usage$/.test(p) &&
      req.method === "GET"
    ) {
      const ray = p.split("/")[4]!;
      r = projectNames(s.root).includes(ray)
        ? Response.json(
            config.integrations.usageProxy.enabled
              ? await sessionUsage(
                  { ...s, usageProxyDb: config.integrations.usageProxy.path },
                  ray,
                )
              : null,
          )
        : new Response("not found", { status: 404 });
    } else if (
      /^\/api\/board\/project\/[a-z][a-z0-9-]{0,63}\/chat$/.test(p) &&
      req.method === "POST"
    ) {
      if (
        req.headers.origin !== selfOrigin ||
        !decisions.hasToken(String(req.headers["x-decision-token"] || ""))
      )
        r = Response.json({ error: "Forbidden" }, { status: 403 });
      else
        try {
          const q = await request(req);
          const { text } = await q.json();
          if (typeof text !== "string") throw Error();
          r = Response.json(
            sendNote(s.root, p.split("/")[4]!, "board", "chat", text),
            { status: 202 },
          );
        } catch {
          r = Response.json({ error: "Invalid message" }, { status: 400 });
        }
    } else if (
      /^\/api\/board\/project\/[a-z][a-z0-9-]{0,63}\/chat$/.test(p) &&
      req.method === "GET"
    ) {
      const ray = p.split("/")[4]!;
      r = projectNames(s.root).includes(ray)
        ? await answerByRevision(
            asking,
            "cc:" + ray + u.search,
            chatRevision(s, ray),
            () =>
              chatFor(
                s,
                ray,
                u.searchParams.has("before")
                  ? Math.max(
                      0,
                      Math.floor(Number(u.searchParams.get("before"))) || 0,
                    )
                  : null,
                Number(u.searchParams.get("limit") || 100),
              ),
          )
        : new Response("not found", { status: 404 });
    } else if (p === "/api/decisions/answer" && req.method === "POST") {
      const q = await request(req, member ? "https" : "http");
      // A teammate answers only their own workspace's decisions.
      const foreign = member
        ? await q
            .clone()
            .json()
            .then(
              (b: { ray?: unknown }) => !mine.includes(String(b?.ray)),
              () => true,
            )
        : false;
      r = foreign
        ? Response.json({ error: "Forbidden" }, { status: 403 })
        : (await handleDecisionsApi(
            q,
            new URL(q.url),
            decisions,
            member ? base.hostname : loopback,
            peer,
          ))!;
    } else if (req.method !== "GET")
      r = new Response("read only", { status: 405 });
    else if (p === "/board/workspaces") r = html(workspacesPage(!!member));
    else if (p === "/board/personal") {
      // The conversation opens beside the workspace this person can open that was active last.
      const [latest] = listProjects(s.root, [])
        .filter((x) => !member || mine.includes(x.ray))
        .sort((a, b) => Number(b.lastActivity) - Number(a.lastActivity));
      r = new Response(null, {
        status: 302,
        headers: {
          location: latest
            ? "/board/p/" + encodeURIComponent(latest.ray) + "?personal=1"
            : "/board/projects",
        },
      });
    } else if (["/", "/board", "/board/projects", "/board/all"].includes(p)) {
      // Initial HTML also exposes the real project names before browser JS loads.
      const initial = listProjects(s.root, [])
        .map(
          (x) =>
            `<div class="prow stopped"><a class="name" href="/board/w/${encodeURIComponent(x.ray)}">${esc(x.ray)}</a><span class="vision">${esc(x.vision)}</span></div>`,
        )
        .join("");
      r = html(
        projectsPage(
          decisions.issueToken(),
          member ? null : welcomeState(installDir(), s.root),
        ).replace(
          '<main class="list" id="list"></main>',
          () => `<main class="list" id="list">${initial}</main>`,
        ),
      );
    } else if (p === "/api/board")
      r = Response.json({
        projects: listProjects(s.root, []),
        editEnabled: false,
      });
    else if (p === "/board/diff" && u.searchParams.has("file"))
      r = await historyDiff(u, s.root, member?.workspace);
    else if (p === "/board/diff")
      r = u.searchParams.has("hash")
        ? renderDiffPage(u, s.root)
        : u.searchParams.has("base")
          ? renderRangeDiff(u, s.root)
          : u.searchParams.has("card")
            ? await renderBranchDiff(u, s.root)
            : new Response("Commit required", { status: 400 });
    else if (p === "/board/blob") r = serveBlob(u, s.root);
    else if (p === "/board/doc")
      r = renderDoc(s.root, u.searchParams.get("path") || "");
    else if (p === "/board/doc-asset")
      r = serveDocAsset(s.root, u.searchParams.get("path") || "");
    else r = new Response("not found", { status: 404 });
    if (polled && !hit) r = await keepAnswer(asking, pollKey, r);
    // A person sees their own workspace in the workspace list, nothing else.
    if (
      member &&
      p === "/api/board/projects" &&
      req.method === "GET" &&
      r.status === 200
    ) {
      try {
        const d = (await r.json()) as { projects?: { ray?: string }[] };
        r = Response.json({
          ...d,
          projects: (d.projects || []).filter((x) =>
            mine.includes(x.ray || ""),
          ),
          editEnabled: false,
        });
      } catch {
        r = Response.json({ projects: [], editEnabled: false });
      }
    }
    // Every board page carries the board's theme (colours, fonts, size, the Apetown layout) and the English/Russian switch.
    if (
      (p === "/" || p === "/board" || p.startsWith("/board/")) &&
      p !== "/board/doc-asset" &&
      // An artifact window only hosts the existing preview. No board scripts or sidebar.
      r.headers.get("x-board-standalone") !== "artifact" &&
      r.headers.get("content-type")?.includes("text/html")
    ) {
      const headers = new Headers(r.headers);
      headers.delete("content-length");
      // The private Sharing page permits inline scripts only. Keep its strict
      // policy and inline just the same trusted bundle as on Home.
      let pageHTML = await r.text();
      if (p === "/board/sharing") {
        const navigation = await browserBundles
          .get("/board/client/navigation.js")!
          .text();
        pageHTML = pageHTML.replace(
          '<script type="module" src="/board/client/navigation.js"></script>',
          () =>
            `<script type="module">${navigation.replace(/<\/script/gi, "<\\/script")}</script>`,
        );
      }
      const themeRay =
        boundWorkspace ||
        member?.workspace ||
        /^\/board\/[pw]\/([a-z0-9-]+)/.exec(p)?.[1] ||
        undefined;
      r = new Response(
        injectSidebar(
          injectLocale(
            injectTheme(
              pageHTML,
              themeFor(config.dataDir, s.root, themeRay),
              true,
              p === "/board/diff" && u.searchParams.get("embed") === "1",
              themeRay,
            ),
            config.features?.settingsLanguage,
          ),
          member
            ? {
                guest: true,
                fullAccess,
                author: String(req.headers[AUTHOR_HEADER]),
                name: member.name,
                username: member.username,
                workspace: member.workspace,
                workspaces: mine,
              }
            : {
                guest: false,
                shared: !!publicBoard?.teamAccounts,
                name: ownerName(),
                workspace: null,
              },
        ),
        { status: r.status, headers },
      );
    }
    if (member) r = await withoutHostFolders(r, p, s.root);
    await send(res, r, (bytes) => (sent = bytes));
  } catch (e) {
    console.error(e);
    const big = (e as { status?: number })?.status === 413;
    if (!res.headersSent)
      res.writeHead(
        big ? 413 : 500,
        big ? { "content-type": "application/json; charset=utf-8" } : {},
      );
    res.end(
      big
        ? JSON.stringify({
            error:
              "This request is too large. Reload the page and attach the files again.",
          })
        : "board error",
    );
  }
}
const server = createServer((req, res) => void serveBoard(req, res));
server.on("error", (e) => {
  console.error(e);
  process.exitCode = 1;
});
// 'localhost' may resolve to ::1 only, and then the numeric loopback address was refused (1 Dec): listen on both loopbacks.
const alt = createServer((q, r) => {
  server.emit("request", q, r);
});
alt.on("error", () => {});
const start = () =>
  server.listen(s.port, [127, 0, 0, 1].join("."), () => {
    alt.listen(s.port, "::1");
    console.log(`Board: http://${loopback}:${s.port}/board`);
  });
server.on("error", closeGuests);
const listeners = guestListeners.filter(([listener]) => listener !== null);
let pendingListeners = listeners.length;
if (!pendingListeners) start();
else
  for (const [listener, port] of listeners) {
    listener!.once("error", (e) => {
      console.error(e);
      process.exitCode = 1;
      closeGuests();
    });
    listener!.listen(port, [127, 0, 0, 1].join("."), () => {
      if (--pendingListeners === 0) start();
    });
  }
