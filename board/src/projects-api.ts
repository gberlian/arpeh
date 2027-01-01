import { resolveBoardAddress } from "./result-paths.ts";
import { artifactWindow } from "./artifact-window.tsx";
import { createOnboardingProject } from "./onboard.ts";
import { tailnetOwner } from "./companies.ts";
import { cardTabs, cardCheck, sourcePreview } from "./card-modal.ts";
/** Workspace list and project pages. Owner edits work locally or through authenticated Tailscale Serve. */
import {
  configuredRepoRoot,
  saveBoardFolders,
  settings,
  type BoardConfig,
} from "./config.ts";
import {
  writeGuard,
  loopback,
  editingEnabled,
  sameOrigin,
} from "./goal-write.ts";
import { readLedger } from "./ledger-reader.ts";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { ledgerRay } from "./goals.ts";
import os from "node:os";
import path from "node:path";
import {
  listProjects,
  projectDetail,
  projectRays,
  writeGoals,
  jobTexts,
  validRayName,
  validName,
  projectSlug,
  syncProject,
  type StepCard,
} from "./projects.ts";
import { makeRayCard } from "./ray-goals-api.ts";
import {
  EditError,
  newProjectFiles,
  setHeader,
  setWorkspaceTitle,
  setResultField,
  setStepText,
  setStepMark,
  addStep,
  addResult,
  reorderResults,
  type Mark,
  parseRpm,
  newestResults,
} from "./rpm.ts";
import {
  artifactResponse,
  returnedArtifacts,
  localJobGuard,
  rescueJob,
  readFleetLimit,
  setFleetLimit,
  writeFloor,
  validLimit,
  validFleetLimit,
  safeArtifact,
  artifactHref,
  queueAttachments,
} from "./project-arpe.ts";
import { overlayDiff } from "./diff-page.ts";
import { parseUnifiedDiff, renderDiffHtml } from "./diff-view.ts";
import { readShelf } from "./shelf-reader.ts";
import { loadHandoffDetail } from "./handoff-detail.ts";
import {
  DecisionService,
  safeImage,
  authorizeDecisionPost,
} from "./decisions.ts";
import { renderDoc, safeUnder, serveDocAsset, DOC_STYLE } from "./docs-page.ts";
import { builtPdf, primeProjectFiles } from "./library.ts";
import {
  connectPage,
  projectsPage,
  projectPage,
  decisionInboxPage,
} from "./projects-page.ts";
import { parseGoals, readRayGoals } from "./goals.ts";
import { CheckService } from "./checks.ts";
import { boardTasks } from "./board-tasks.ts";
import { taskLane } from "./card-lane.ts";
import { normalisePlanText, syncPlanCardsIfChanged } from "./plan-cards.ts";
import { EDIT_LOG, type OwnerEdit } from "./edits-summary.ts";
import { DeliveryError, hasDeliveryProjects } from "./delivery-projects.ts";
import { workspaceTurnActivity } from "./harness/project-chats.ts";
import { listRepositoryFolders } from "./project-repository.ts";
import { readConfig } from "./harness/provider.ts";

const noStore = { "cache-control": "no-store" };
const json = (v: unknown, status = 200) =>
  Response.json(v, { status, headers: noStore });
const html = (s: string) =>
  new Response(s, {
    headers: { "content-type": "text/html; charset=utf-8", ...noStore },
  });
const str = (v: unknown, max = 4096) =>
  typeof v === "string" && v.length <= max && !v.includes("\0") ? v : null;

async function ledger(config: BoardConfig) {
  return config.integrations.ledger.enabled
    ? readLedger(config.raysRoot, Date.now(), config.integrations.ledger.path)
    : { jobs: [], error: null };
}

/** Apply one edit operation from the page to a GOALS.md text. */
export function applyEdit(md: string, body: Record<string, unknown>): string {
  const id = str(body.id, 8) ?? "";
  const index = Number(body.index);
  const text = str(body.text);
  switch (body.op) {
    case "workspace-brief": {
      const title = str(body.title, 160),
        vision = str(body.vision),
        purpose = str(body.purpose);
      if (
        (body.title !== undefined && title == null) ||
        (body.vision !== undefined && vision == null) ||
        (body.purpose !== undefined && purpose == null)
      )
        throw new EditError("Enter valid workspace details.");
      const withTitle = title == null ? md : setWorkspaceTitle(md, title);
      const withVision =
        vision == null ? withTitle : setHeader(withTitle, "vision", vision);
      return purpose == null
        ? withVision
        : setHeader(withVision, "purpose", purpose);
    }
    case "project-brief": {
      const title = str(body.title, 160),
        objective = str(body.expectations),
        purpose = str(body.purpose);
      if (
        !/^\d+$/.test(id) ||
        (body.title !== undefined && title == null) ||
        (body.expectations !== undefined && objective == null) ||
        (body.purpose !== undefined && purpose == null)
      )
        throw new EditError("Enter valid project details.");
      const withTitle =
        title == null ? md : setResultField(md, id, "title", title);
      const withObjective =
        objective == null
          ? withTitle
          : setResultField(withTitle, id, "result", objective);
      return purpose == null
        ? withObjective
        : setResultField(withObjective, id, "purpose", purpose);
    }
    case "header": {
      const key = body.key;
      if (
        (key !== "vision" && key !== "purpose" && key !== "roles") ||
        text == null
      )
        throw new EditError("bad header edit");
      return setHeader(md, key, text);
    }
    case "result": {
      const key = body.key;
      if (
        !["title", "result", "purpose", "now", "off"].includes(String(key)) ||
        text == null ||
        !/^\d+$/.test(id)
      )
        throw new EditError("bad result edit");
      return setResultField(md, id, key as "title", text);
    }
    case "step":
      if (text == null || !Number.isInteger(index))
        throw new EditError("bad step edit");
      return setStepText(md, id, index, text);
    case "mark":
      if (
        !Number.isInteger(index) ||
        ![" ", "x", "~", "-"].includes(String(body.mark))
      )
        throw new EditError("bad mark");
      return setStepMark(md, id, index, body.mark as Mark);
    // The owner's card menu (owner 7 Dec): Delete removes the plan line, Archive marks it [-], Restore puts it back to
    // [ ]. The card's text must still match, so a stale page never removes another line.
    case "card-delete":
    case "card-archive": {
      const step = parseRpm(md, "").results.find((r) => r.id === id)?.steps[
        index
      ];
      if (!step || text == null || step.text !== text)
        throw new EditError("This card changed; reload the board.", 409);
      if (body.op === "card-delete") return setStepText(md, id, index, "");
      if (body.archive === false && step.mark !== "-")
        throw new EditError("This card is not archived.", 409);
      return setStepMark(md, id, index, body.archive === false ? " " : "-");
    }
    case "add-step":
      if (text == null) throw new EditError("bad step");
      return addStep(md, id, text);
    case "add-result":
      if (text == null) throw new EditError("bad result");
      return addResult(md, text);
    case "order":
      if (
        !Array.isArray(body.ids) ||
        !body.ids.every((x) => typeof x === "string" && /^\d+$/.test(x))
      )
        throw new EditError("bad order");
      return reorderResults(md, body.ids as string[]);
    default:
      throw new EditError("unknown op");
  }
}

export async function handleProjects(
  req: Request,
  config: BoardConfig,
  running: string[],
  remoteAddress?: string,
  decisions = new DecisionService(config.raysRoot),
  checkService?: CheckService,
): Promise<Response | null> {
  const url = new URL(req.url),
    p = url.pathname;
  const throughServe =
    url.protocol === "https:" &&
    remoteAddress !== undefined &&
    tailnetOwner(url.hostname, req.headers, remoteAddress);
  const canEdit =
    editingEnabled(config) &&
    (throughServe ||
      (loopback(req) &&
        (remoteAddress === undefined ||
          [
            [127, 0, 0, 1].join("."),
            "::1",
            "::ffff:" + [127, 0, 0, 1].join("."),
          ].includes(remoteAddress))));
  const projectWriteGuard = () => {
    if (!canEdit || (throughServe && !sameOrigin(req)))
      return json({ error: "Forbidden" }, 403);
    return writeGuard(req, config, !throughServe);
  };
  const fleetLimit = config.integrations.ledger.enabled
    ? readFleetLimit(config)
    : null;
  if (
    !config.integrations.ledger.enabled &&
    (/^\/api\/board\/fleet\//.test(p) ||
      /^\/api\/board\/project\/[^/]+\/(job|floor|job-diff|rescue)(?:\/|$)/.test(
        p,
      ))
  )
    return json({ error: "integration_disabled" }, 404);
  if (
    !config.integrations.restarter.enabled &&
    p === "/api/board/restarter/context"
  )
    return json({ error: "integration_disabled" }, 404);
  if (p === "/api/board/repository-folders") {
    if (req.method !== "POST")
      return json({ error: "Method not allowed" }, 405);
    const denied = projectWriteGuard();
    if (denied) return denied;
    if (!authorizeDecisionPost(req, url, decisions, config.host))
      return json({ error: "Reload the page and try again." }, 403);
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input))
      return json({ error: "Invalid folder request." }, 400);
    try {
      return json(await listRepositoryFolders(config.raysRoot, input.path));
    } catch (error) {
      return error instanceof DeliveryError
        ? json({ error: error.message }, error.status)
        : json({ error: "Could not read this folder." }, 500);
    }
  }
  // Owner 26 Nov: "why dont we have context size in board settings": the context size at which the restarter
  // hands a session over to a fresh one, stored in the restarter's own config (read on every pass).
  if (p === "/api/board/restarter/context") {
    const file = path.join(
      process.env.RAY_RESTARTS_DIR ?? path.join(os.homedir(), ".ray-restarts"),
      "config.json",
    );
    let cfg: Record<string, unknown> = {};
    try {
      cfg = JSON.parse(readFileSync(file, "utf8"));
    } catch {}
    if (req.method === "GET")
      return json({
        ctxMax: typeof cfg.ctxMax === "number" ? cfg.ctxMax : 400_000,
      });
    const denied = localJobGuard(req, config, remoteAddress);
    if (denied) return denied;
    const b = await req.json().catch(() => null);
    const k = Number(b?.ctxMax);
    if (!Number.isInteger(k) || k < 100_000 || k > 1_000_000)
      return json({ error: "context size must be 100k–1000k" }, 400);
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ ...cfg, ctxMax: k }, null, 2));
      return json({ ok: true });
    } catch {
      return json({ error: "could not write restarter config" }, 500);
    }
  }
  if (p === "/api/board/folders") {
    if (!canEdit) return json({ error: "Forbidden" }, 403);
    if (req.method !== "GET" && req.method !== "POST")
      return json({ error: "Method not allowed" }, 405);
    if (req.method === "POST") {
      const denied = projectWriteGuard();
      if (denied) return denied;
      if (!authorizeDecisionPost(req, url, decisions, config.host))
        return json({ error: "Reload the page and try again." }, 403);
    }
    try {
      const saved =
        req.method === "POST" ? saveBoardFolders(await req.json()) : settings();
      return json({
        raysRoot: saved.root,
        activeRaysRoot: config.raysRoot,
        codeRoot: configuredRepoRoot() ?? "",
      });
    } catch (error) {
      return json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Could not read or save folders.",
        },
        400,
      );
    }
  }
  if (p === "/api/board/fleet/jobs") {
    const denied = localJobGuard(req, config, remoteAddress);
    if (denied) return denied;
    const b = await req.json().catch(() => null);
    if (!validFleetLimit(b?.limit))
      return json({ error: "jobs at once must be 1–40" }, 400);
    try {
      await setFleetLimit(config, b.limit);
      return json({ ok: true });
    } catch {
      return json(
        {
          error:
            "Fleet setting or restart failed; verify config and keeper status",
        },
        502,
      );
    }
  }
  const rescue = /^\/api\/rays\/([\w.-]+)\/jobs\/([\w.-]+)\/rescue$/.exec(p);
  if (rescue) {
    const denied = localJobGuard(req, config, remoteAddress);
    if (denied) return denied;
    const [, ray, name] = rescue;
    if (
      !validRayName(ray!) ||
      !projectRays(config.raysRoot).includes(ray!) ||
      !validRayName(name!)
    )
      return json({ error: "invalid ray or job" }, 404);
    const led = await ledger(config);
    const job = makeRayCard(config.raysRoot, ray!, led.jobs, led.error)
      .groups.flatMap((g) => g.jobs)
      .find((j) => j.name === name);
    if (!job)
      return json(
        { error: led.error || "job not found" },
        led.error ? 503 : 404,
      );
    return rescueJob(req, config, remoteAddress, ray!, job);
  }
  if (p === "/board/projects" && req.method === "GET")
    return html(projectsPage(decisions.issueToken()));
  const page = /^\/board\/p\/([^/]+)$/.exec(p);
  if (page && req.method === "GET") {
    let ray: string;
    try {
      ray = decodeURIComponent(page[1]!);
    } catch {
      return new Response("invalid encoding", { status: 400 });
    }
    if (!validRayName(ray) || !projectRays(config.raysRoot).includes(ray))
      return new Response("not found", { status: 404 });
    const project = url.searchParams.get("project"),
      card = url.searchParams.get("card") || "";
    const address =
      project && !url.searchParams.has("tasks")
        ? resolveBoardAddress(config.raysRoot, ray, project, card)
        : undefined;
    if (url.searchParams.get("pane") === "artifact")
      return address?.card
        ? artifactWindow(config.raysRoot, ray, address.project, address.card)
        : new Response("Artifact not found.", { status: 404 });
    return html(
      projectPage(
        ray,
        decisions.issueToken(),
        "",
        url.searchParams.get("tasks") === "1",
        readConfig(config.raysRoot, ray)?.replyLanguage,
        undefined,
        url.searchParams.get("beside") === "1",
        address,
      ),
    );
  }
  // Owner 2 Dec: the shared places open as board-wide pages; the switcher keeps the project the owner came from.
  const place =
    /^\/board\/(skills|workers|code|services|docs|decisions|settings)$/.exec(p);
  if (place && req.method === "GET") {
    const library = place[1] === "docs" || place[1] === "decisions";
    const rays = projectRays(config.raysRoot);
    const from =
      url.searchParams.get("p") ??
      (library
        ? (url.searchParams.get("project") ?? url.searchParams.get("ray"))
        : null) ??
      "";
    const ray =
      validRayName(from) && rays.includes(from)
        ? from
        : library
          ? undefined
          : rays.includes("coordinator")
            ? "coordinator"
            : rays[0];
    if (!ray && place[1] === "decisions") {
      const items = decisions
        .list()
        .filter(
          (x) => (x.state === "pending" || x.applicationPending) && x.decision,
        )
        .map((x) => ({
          ray: x.ray,
          id: x.id,
          title: x.decision!.title,
          question: x.decision!.question ?? "",
          createdAt: x.decision!.createdAt ?? "",
        }));
      return html(decisionInboxPage(items, decisions.issueToken()));
    }
    if (!ray)
      return Response.redirect(new URL("/board/projects", url).toString(), 302);
    return html(
      projectPage(
        ray,
        decisions.issueToken(),
        place[1],
        url.searchParams.get("tasks") === "1" || place[1] === "workers",
        readConfig(config.raysRoot, ray)?.replyLanguage,
      ),
    );
  }
  if (p === "/board/connect" && req.method === "GET")
    return html(connectPage(decisions.issueToken()));
  if (p === "/api/projects/providers") {
    if (req.method !== "POST") return json({ error: "POST required" }, 405);
    const denied = throughServe
      ? projectWriteGuard()
      : localJobGuard(req, config, remoteAddress);
    if (denied) return denied;
    if (!authorizeDecisionPost(req, url, decisions, config.host))
      return json(
        { error: "Invalid origin or page token; reload the page." },
        403,
      );
    const { providerStatus } = await import("./new-project.ts");
    return json({ providers: await providerStatus() });
  }
  if (p === "/api/projects/test-connection" || p === "/api/projects/create") {
    if (req.method !== "POST") return json({ error: "POST required" }, 405);
    const denied = throughServe
      ? projectWriteGuard()
      : localJobGuard(req, config, remoteAddress);
    if (denied) return denied;
    if (!authorizeDecisionPost(req, url, decisions, config.host))
      return json(
        { error: "Invalid origin or page token; reload the page." },
        403,
      );
    const body = await req.json().catch(() => null);
    try {
      const { testNewProject, createNewProject } =
        await import("./new-project.ts");
      return json(
        p.endsWith("test-connection")
          ? await testNewProject(config.raysRoot, body)
          : await createNewProject(config.raysRoot, body),
      );
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  }
  if (p === "/api/board/projects") {
    if (req.method === "GET")
      return json({
        projects: withRunningTurns(
          config.raysRoot,
          listProjects(
            config.raysRoot,
            running,
            Date.now(),
            url.searchParams.get("hidden") === "1",
          ),
        ),
        editEnabled: canEdit,
        fleetLimit,
      });
    if (req.method !== "POST")
      return json({ error: "method_not_allowed" }, 405);
    const denied = projectWriteGuard();
    if (denied) return denied;
    const b = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    // 29 Nov (owner: "new project ... opens page: not found"): the form accepted "MyProject" or
    // "my_project", but project pages list only lowercase-hyphen names, so the new page 404'd.
    // Turn the typed name into the one form every page accepts.
    const typed = str(b?.name, 64) ?? "";
    if (/[\\/:]|\.\.|%[a-f0-9]{2}/i.test(typed))
      return json({ error: "invalid project name" }, 400);
    const name = projectSlug(typed);
    if (!validName(name))
      return json(
        { error: "name: start with a letter; letters, digits, hyphens" },
        400,
      );
    try {
      const d = createOnboardingProject(
        config.raysRoot,
        name,
        newProjectFiles(
          name,
          str(b?.vision) ?? "",
          str(b?.purpose) ?? "",
          str(b?.roles) ?? "",
        ),
      );
      return json({
        ok: true,
        ray: name,
        decision: d.id,
        href: `/board/p/${encodeURIComponent(name)}?decision=${encodeURIComponent(d.id)}`,
      });
    } catch (e) {
      return json(
        {
          error:
            String((e as Error).message) === "exists"
              ? "exists"
              : "create failed",
        },
        409,
      );
    }
  }
  const api =
    /^\/api\/board\/project\/([^/]+)(?:\/(edit|job|floor|artifact|job-diff|doc|doc-asset|decision|decision-image|card)(?:\/([^/]+))?)?$/.exec(
      p,
    );
  if (!api) return null;
  let ray: string, job: string | null;
  try {
    ray = decodeURIComponent(api[1]!);
    job = api[3] ? decodeURIComponent(api[3]) : null;
  } catch {
    return json({ error: "invalid encoding" }, 400);
  }
  if (!validRayName(ray) || !projectRays(config.raysRoot).includes(ray))
    return json({ error: "no such project" }, 404);
  if (api[2] === "card") {
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    const result = url.searchParams.get("result") ?? "",
      step = url.searchParams.get("step") ?? "";
    if (!/^\d{1,12}$/.test(result) || !/^\d{1,8}$/.test(step))
      return json({ error: "invalid result or step" }, 400);
    const file = safeArtifact(config.raysRoot, ray, "GOALS.md");
    if (!file) return json({ error: "card not found" }, 404);
    const md = readFileSync(file, "utf8"),
      goal = parseGoals(md, ray).goals.find((g) => g.id === result);
    const card = parseRpm(md, ray)
      .results.find((r) => r.id === result)
      ?.steps.find((c) => c.index === Number(step));
    if (!goal || !card) return json({ error: "card not found" }, 404);
    const tabs = cardTabs(ray, card.proofs, config.raysRoot);
    const view = url.searchParams.get("view");
    if (view === "check") {
      const demo =
        process.env.RAY_BOARD_DEMO === "1" ||
        process.env.RAY_BOARD_DEMO === "true";
      const service =
        checkService ??
        new CheckService(config.raysRoot, config.dataDir, Date.now, demo);
      return json(
        cardCheck(config.raysRoot, ray, config.codeRoot, goal, service, demo),
      );
    }
    if (view === "source") {
      const index = url.searchParams.get("tab") ?? "";
      const tab = /^\d{1,8}$/.test(index) ? tabs[Number(index)] : undefined;
      if (
        tab?.kind !== "file" ||
        tab.preview !== "code" ||
        !tab.path ||
        (url.searchParams.has("path") &&
          url.searchParams.get("path") !== tab.path)
      )
        return json({ error: "source not found" }, 404);
      const target = safeArtifact(config.raysRoot, ray, tab.path);
      if (!target) return json({ error: "source not found" }, 404);
      try {
        const source = sourcePreview(target, 2000);
        return source ? json(source) : json({ error: "binary source" }, 415);
      } catch {
        return json({ error: "source unavailable" }, 404);
      }
    }
    if (view) return json({ error: "unknown view" }, 400);
    return json({
      result,
      step: card.index,
      title: card.text,
      mark: card.mark,
      proofs: card.proofs,
      tabs,
    });
  }
  if (api[2] === "doc" || api[2] === "doc-asset") {
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    const relative = url.searchParams.get("path") ?? "";
    const prefix = ray + "/";
    const base = safeUnder(config.raysRoot, ray);
    if (
      !base ||
      !relative.startsWith(prefix) ||
      !safeUnder(base, relative.slice(prefix.length))
    )
      return json({ error: "document not found" }, 404);
    if (api[2] === "doc-asset") return serveDocAsset(config.raysRoot, relative);
    if (url.searchParams.get("pdf") === "1") {
      const pdf = builtPdf(base, relative.slice(prefix.length));
      if (pdf && safeArtifact(config.raysRoot, ray, pdf))
        return artifactResponse(config.raysRoot, ray, pdf);
    }
    const standalone = ["view", "print", "pdf"].some(
      (key) => url.searchParams.get(key) === "1",
    );
    return renderDoc(config.raysRoot, relative, !standalone, ray);
  }
  if (api[2] === "decision-image") {
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    try {
      const image = safeImage(
        path.join(config.raysRoot, ray),
        url.searchParams.get("path") ?? "",
      );
      return new Response(readFileSync(image.file), {
        headers: {
          "content-type": image.mime,
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    } catch {
      return json({ error: "image not found" }, 404);
    }
  }
  if (api[2] === "decision") {
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    // Only this project's folder and this one decision are read (1 Dec: the list of every project's decisions made
    // the decision window wait behind a full scan).
    const id = url.searchParams.get("id") ?? "";
    const item = decisions
      .list([ray], [id])
      .find((x) => x.ray === ray && x.id === id);
    if (!item?.decision) return json({ error: "decision not found" }, 404);
    if (url.searchParams.get("format") === "json") {
      const response = json(item);
      if (canEdit)
        response.headers.set("x-decision-token", decisions.issueToken());
      return response;
    }
    const d = item.decision;
    const esc = (v: string) =>
      v.replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c]!,
      );
    const imageUrl = (img: string) =>
      `/api/board/project/${encodeURIComponent(ray)}/decision-image?path=${encodeURIComponent(img)}`;
    const questionnaire = d.questions
      ?.map((q) => {
        const a = item.answer?.answers?.[q.key];
        return `<section><h2>${esc(q.question)}</h2>${(q.options ?? []).map((o) => `<p>${esc(o.label)}${o.detail ? ` · ${esc(o.detail)}` : ""}${(o.images ?? []).map((img) => `<img alt="${esc(o.label)}" src="${esc(imageUrl(img))}">`).join("")}</p>`).join("")}${a ? `<p><strong>Answered:</strong> ${esc(q.options?.find((o) => o.key === a.key)?.label ?? a.key ?? "")} ${esc(a.note ?? "")}</p>` : ""}</section>`;
      })
      .join("");
    const answer =
      item.answer && !d.questions
        ? `<p><strong>Answered:</strong> ${esc(d.options.find((o) => o.key === item.answer!.key)?.label ?? item.answer.key ?? "")} ${esc(item.answer.note ?? "")}</p>`
        : "";
    const print = url.searchParams.get("print") === "1";
    const boardLink =
      "/board/p/" +
      encodeURIComponent(ray) +
      "?decision=" +
      encodeURIComponent(id);
    return html(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(d.title)}</title><style>body{background:var(--ink);color:var(--text)}${DOC_STYLE}@media print{body{background:var(--paper);color:var(--print-ink)}.board-document,.board-document p,.board-document li,.board-document strong{color:var(--print-ink)}.open-decision{display:none}}</style></head><body><article class="board-document"><h1>${esc(d.title)}</h1>${!print && canEdit ? `<p class="open-decision"><a href="${esc(boardLink)}">Open decision in board</a></p>` : ""}<p>${esc(d.question)}</p>${questionnaire ?? ""}${answer}<ul>${d.options.map((o) => `<li><strong>${esc(o.label)}</strong>${o.detail ? `<p>${esc(o.detail)}</p>` : ""}${(o.images ?? []).map((img) => `<img alt="${esc(o.label)}" src="${esc(imageUrl(img))}">`).join("")}</li>`).join("")}</ul></article>${print ? `<script>addEventListener("load",()=>print())</script>` : ""}</body></html>`,
    );
  }
  if (api[2] === "floor") {
    const denied = localJobGuard(req, config, remoteAddress);
    if (denied) return denied;
    const b = await req.json().catch(() => null);
    if (!validLimit(b?.floor))
      return json({ error: "jobs at once must be 1–10" }, 400);
    try {
      writeFloor(config.raysRoot, ray, b.floor);
      return json({ ok: true });
    } catch {
      return json({ error: "Could not write floor" }, 400);
    }
  }
  if (api[2] === "artifact" && req.method === "GET") {
    const relative = url.searchParams.get("path") ?? "";
    const detail = projectDetail(config.raysRoot, ray, [], [], null, false);
    const href = `/api/board/project/${encodeURIComponent(ray)}/artifact?path=${encodeURIComponent(relative)}`;
    const permitted =
      detail.results.some((r) =>
        r.cards.some(
          (c) =>
            c.proofLinks?.some((l) => l.href === href) ||
            c.modalTabs?.some((t) => t.kind === "file" && t.href === href),
        ),
      ) ||
      /^\.docs\/chatgpt\/small\/zip-[\w.-]+\/files\//.test(relative) ||
      // a document's built PDF (Documents tab and modal); safeArtifact still keeps it inside the ray
      (/\.pdf$/i.test(relative) && !relative.startsWith(".docs/"));
    return permitted
      ? artifactResponse(config.raysRoot, ray, relative)
      : json({ error: "artifact not found" }, 404);
  }
  if (api[2] === "edit") {
    if (req.method !== "POST") return json({ error: "POST required" }, 405);
    const denied = projectWriteGuard();
    if (denied) return denied;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return json({ error: "invalid JSON" }, 400);
    // Browser ownership boundary; retain the existing local programmatic API for agents/tools.
    if (
      (req.headers.has("origin") || req.headers.has("sec-fetch-site")) &&
      !(
        body.op === "workspace-brief" ||
        body.op === "project-brief" ||
        body.op === "card-delete" ||
        body.op === "card-archive" ||
        (body.op === "header" && ["vision", "purpose"].includes(body.key)) ||
        (body.op === "result" &&
          ["result", "purpose", "off"].includes(body.key))
      )
    )
      return json(
        {
          error:
            "Execution is owned by the agent; only Result and Purpose are editable here",
        },
        403,
      );
    const ownerEdits: OwnerEdit[] = [];
    try {
      writeGoals(config.raysRoot, ray, (md) => {
        const updated = applyEdit(md, body as Record<string, unknown>);
        const key = body.key;
        if (
          body.op === "project-brief" ||
          (body.op === "result" && (key === "result" || key === "purpose"))
        ) {
          const id = String(body.id);
          const prior = parseGoals(md, ray).goals.find(
            (goal) => goal.id === id,
          );
          const current = parseGoals(updated, ray).goals.find(
            (goal) => goal.id === id,
          );
          for (const field of ["result", "purpose"] as const) {
            if (body.op === "result" && key !== field) continue;
            const old = prior?.[field] ?? "",
              next = current?.[field] ?? "";
            if (old !== next)
              ownerEdits.push({
                ts: Date.now(),
                id,
                key: field,
                old,
                new: next,
              });
          }
        } else if (
          body.op === "workspace-brief" ||
          (body.op === "header" && (key === "vision" || key === "purpose"))
        ) {
          const prior = parseRpm(md, ray),
            current = parseRpm(updated, ray);
          for (const field of ["vision", "purpose"] as const) {
            if (body.op === "header" && key !== field) continue;
            if (prior[field] !== current[field])
              ownerEdits.push({
                ts: Date.now(),
                scope: "header",
                key: field,
                old: prior[field],
                new: current[field],
              });
          }
        }
        return updated;
      });
    } catch (e) {
      return json(
        { error: (e as Error).message },
        e instanceof EditError ? e.status : 400,
      );
    }
    // HEAD has no owner-edit journal yet. Log only committed changes to human-owned fields.
    if (ownerEdits.length) {
      try {
        appendFileSync(
          path.join(config.raysRoot, ray, EDIT_LOG),
          ownerEdits.map((entry) => JSON.stringify(entry) + "\n").join(""),
          { mode: 0o600 },
        );
      } catch {
        return json(
          { error: "GOALS.md saved, but owner-edit log could not be written" },
          500,
        );
      }
    }
    return json({ ok: true });
  }
  if (req.method !== "GET") return json({ error: "GET required" }, 405);
  const led = await ledger(config);
  if (api[2] === "job" || api[2] === "job-diff") {
    if (!job || !validRayName(job)) return json({ error: "job required" }, 400);
    const card = makeRayCard(config.raysRoot, ray, led.jobs, led.error);
    const found = card.groups
      .flatMap((g) => g.jobs)
      .find((j) => j.name === job);
    if (!found) return json({ error: "job not found" }, 404);
    const files = returnedArtifacts(config.raysRoot, ray, job);
    if (api[2] === "job-diff") {
      const diff = await overlayDiff(
        config.raysRoot,
        ray,
        files,
        config.codeRoot,
      );
      return html(
        renderDiffHtml({
          title: job + " · returned files",
          meta: [diff.repo ?? ""],
          message: diff.error ?? "",
          files: parseUnifiedDiff(diff.text ?? ""),
          raw: diff.text ?? "",
        }),
      );
    }
    const texts = jobTexts(config.raysRoot, ray, found);
    let attachments = found.attachments?.length
      ? found.attachments
      : queueAttachments(config.raysRoot, ray, job);
    if (
      process.env.RAY_BOARD_KEEPER ||
      (config.integrations.ledger.path &&
        !config.integrations.ledger.path.endsWith(".json"))
    ) {
      try {
        const full = await loadHandoffDetail(
          config.raysRoot,
          ray,
          found,
          config,
        );
        attachments = full.attachments?.length ? full.attachments : attachments;
      } catch {
        /* disk request/reply remain available */
      }
    }
    const metadata = `.docs/chatgpt/small/zip-${job}/DIFF.md`;
    const marker = safeArtifact(
      config.raysRoot,
      ray,
      `.docs/chatgpt/small/zip-${job}/.applied`,
    );
    const appliedCommit =
      found.appliedCommit ||
      (marker
        ? /^[0-9a-f]{7,40}\b/i.exec(readFileSync(marker, "utf8").trim())?.[0]
        : null);
    const linkedFiles = files.map(({ label, href }) => ({ label, href }));
    if (safeArtifact(config.raysRoot, ray, metadata))
      linkedFiles.unshift({
        label: "DIFF.md",
        href: artifactHref(ray, metadata),
      });
    return json({
      ...texts,
      attachments,
      appliedCommit,
      files: linkedFiles,
      overlayLink: files.length
        ? `/api/board/project/${encodeURIComponent(ray)}/job-diff/${encodeURIComponent(job)}`
        : null,
    });
  }
  const keeper =
    process.env.RAY_BOARD_KEEPER || config.integrations.ledger.path;
  const shelf =
    config.integrations.ledger.enabled && keeper && !keeper.endsWith(".json")
      ? await readShelf(config.raysRoot, Date.now(), keeper)
      : null;
  // 2 Dec: the documents a cold build would read in one blocking turn are read ahead without blocking. The page uses
  // only its own project's decisions (listing every project's read each GOALS.md and decision on every build).
  await primeProjectFiles(config.raysRoot, ray);
  syncPlanCardsIfChanged(config.raysRoot, ray);
  const detail = projectDetail(
    config.raysRoot,
    ray,
    running,
    led.jobs,
    led.error,
    canEdit,
    fleetLimit,
    shelf?.rays[ray]?.floor ?? null,
    decisions.list([ray]),
  );
  const checks =
    checkService ??
    new CheckService(
      config.raysRoot,
      config.dataDir ?? path.join(config.raysRoot, ".checks-data"),
      Date.now,
      process.env.RAY_BOARD_DEMO === "1" ||
        process.env.RAY_BOARD_DEMO === "true",
    );
  const goals = readRayGoals(config.raysRoot, ray).goals;
  const deliveryWorkflow =
    readConfig(config.raysRoot, ray)?.workflow === "delivery" ||
    hasDeliveryProjects(config.raysRoot, ray);
  return json({
    ...detail,
    workspacePath: canEdit ? path.join(config.raysRoot, ray) : undefined,
    deliveryWorkflow,
    usageEnabled: config.integrations.usageProxy.enabled,
    resultOrder: newestResults(detail.results).map((r) => r.id),
    results: detail.results.map((r) => {
      const goal = goals.find((g) => g.id === r.id);
      const checkResult = goal ? checks.light(ray, goal) : null;
      const checkState =
        checkResult?.state === "pass" || checkResult?.state === "fail"
          ? checkResult.state
          : "stale";
      // The results view reads the requirement cards, the one source on screen (owner 7 Dec): each board card, its lane
      // from its own check (taskLane), with its plan line's details (jobs, proof) when a line matches it.
      const steps = new Map(
        r.cards.map((card) => [normalisePlanText(card.text), card]),
      );
      const cards = boardTasks(config.raysRoot, ray, r.id, true).map(
        (task, i) => {
          const step = steps.get(normalisePlanText(task.text)),
            lane = taskLane(task);
          const base: StepCard = step ?? {
            index: 10_000 + i,
            mark: " ",
            must: false,
            text: task.text,
            who: null,
            dur: null,
            owners: [],
            duration: null,
            shared: false,
            raw: "",
            proofs: [],
            column: "planned",
            cause: null,
            jobs: [],
          };
          return {
            ...base,
            text: task.text,
            taskId: task.id,
            mark: task.archived
              ? ("-" as const)
              : lane === "passing"
                ? ("x" as const)
                : base.mark === "x"
                  ? (" " as const)
                  : base.mark,
            check: task.script || undefined,
            checkStatus:
              lane === "passing" ? "pass" : lane === "failing" ? "fail" : null,
          };
        },
      );
      return { ...r, cards, check: goal?.check ?? "", checkState, checkResult };
    }),
  });
}

/** Every 60 s, write the cards' job-derived columns back into GOALS.md of running rays (owner 25 Nov).
 * Local board only: needs editing on, a loopback host and the live ledger; the shared read-only proxy
 * only forwards GETs, which never write. Each change is logged to stdout and card-sync.log in the data dir. */
export function startCardSync(
  config: BoardConfig,
  running: () => string[],
  every = 60_000,
): (() => void) | null {
  const local = [[127, 0, 0, 1].join("."), "localhost", "::1"].includes(
    config.host,
  );
  if (
    !editingEnabled(config) ||
    !local ||
    process.env.RAY_BOARD_DEMO ||
    !config.integrations.ledger.enabled
  )
    return null;
  let busy = false;
  // Owner 1 Dec "why its not instant": rebuilding every project's page each minute froze the board for seconds.
  // A project is synced only when its GOALS.md or the states of its own handoffs changed since the last sync.
  const lastKey = new Map<string, string>();
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const led = await ledger(config);
      if (led.error || !led.jobs.length) return;
      for (const ray of running()) {
        if (!validRayName(ray) || !projectRays(config.raysRoot).includes(ray))
          continue;
        // Owner 1 Dec "why its not instant": all rays in one go blocked the board for up to 13 s; let requests in between rays.
        await new Promise((r) => setTimeout(r, 50));
        try {
          let key = "";
          try {
            key =
              statSync(path.join(config.raysRoot, ray, "GOALS.md")).mtimeMs +
              "|" +
              led.jobs
                .filter(
                  (j) => ledgerRay(j)?.toLowerCase() === ray.toLowerCase(),
                )
                .map((j) => j.name + ":" + j.state)
                .join(",");
          } catch {}
          if (key && lastKey.get(ray) === key) continue;
          const t0 = Date.now();
          const changes = syncProject(config.raysRoot, ray, led.jobs);
          try {
            lastKey.set(
              ray,
              statSync(path.join(config.raysRoot, ray, "GOALS.md")).mtimeMs +
                key.slice(key.indexOf("|")),
            );
          } catch {}
          const ms = Date.now() - t0;
          if (ms > 500)
            process.stdout.write(`slow timer card-sync ${ray} ${ms} ms
`);
          for (const c of changes) {
            const line = `${new Date().toISOString()} card-sync ${c.ray} #${c.result} step ${c.index + 1} [${c.from}] -> [${c.to}] ${c.why} :: ${c.step.slice(0, 80)}`;
            process.stdout.write(line + "\n");
            try {
              appendFileSync(
                path.join(config.dataDir, "card-sync.log"),
                line + "\n",
              );
            } catch {}
          }
        } catch (e) {
          process.stdout.write(
            `card-sync ${ray} failed: ${(e as Error).message}\n`,
          );
        }
      }
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, every);
  timer.unref?.();
  setTimeout(tick, 5_000).unref?.();
  return () => clearInterval(timer);
}

/** Home: keep file activity for older workspaces and break ties in the original order. */
export function withRunningTurns<
  T extends { ray: string; lastActivity: number },
>(root: string, rows: T[]): (T & { turns: number })[] {
  return rows
    .map((row) => {
      try {
        const { running, lastActivity } = workspaceTurnActivity(root, row.ray);
        return {
          ...row,
          turns: running.length,
          lastActivity: Math.max(row.lastActivity, lastActivity),
        };
      } catch {
        return { ...row, turns: 0 };
      }
    })
    .sort((a, b) => b.lastActivity - a.lastActivity);
}
