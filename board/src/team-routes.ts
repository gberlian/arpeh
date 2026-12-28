import {
  AccountError,
  TeamAccounts,
  sessionCookie,
  type TeamMember,
} from "./team-accounts.ts";
import { CHANGE_PASSWORD, SIGN_IN, nextPage, teamPage } from "./team-pages.tsx";

const redirect = (location: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: { location, ...(cookie ? { "set-cookie": cookie } : {}) },
  });
const form = async (request: () => Promise<Request>) => {
  const req = await request();
  if (
    !/^application\/x-www-form-urlencoded(?:;|$)/i.test(
      req.headers.get("content-type") || "",
    )
  )
    throw new AccountError("Submit the form from this board.", 415);
  return new URLSearchParams(await req.text());
};
const errorResponse = (error: unknown) =>
  error instanceof AccountError
    ? { error: error.message, status: error.status }
    : null;

export async function teamAccess(options: {
  path: string;
  next?: string | null;
  method?: string;
  enabled: boolean;
  sameOrigin: boolean;
  request: () => Promise<Request>;
  accounts: TeamAccounts;
  token: string;
  requireProject?: boolean;
  workspace?: string;
  workspaceExists: (name: string) => boolean;
}): Promise<{ member: TeamMember | null; response?: Response }> {
  const {
    path,
    method,
    sameOrigin,
    enabled,
    request,
    accounts,
    token,
    requireProject,
  } = options;
  // Owner 21 Dec: on a host tied to one workspace only that workspace's logins sign in and stay signed in.
  const workspaceExists = (name: string) =>
    options.workspaceExists(name) &&
    (!options.workspace || name === options.workspace);
  const answer = (response: Response) => ({ member: null, response });
  const safe = method === "GET" || method === "HEAD";
  const denied = (status = 403) =>
    answer(
      Response.json(
        { error: status === 403 ? "Forbidden" : "Not found" },
        { status },
      ),
    );
  if (path.startsWith("/join/"))
    return answer(
      new Response(
        "Invite links are no longer used. Ask the workspace owner for a teammate login.",
        {
          status: 410,
          headers: { "content-type": "text/plain; charset=utf-8" },
        },
      ),
    );
  if (!enabled)
    return safe && (path === "/" || path === SIGN_IN)
      ? answer(teamPage({ mode: "disabled" }))
      : denied();
  const member = accounts.member(token);
  const active =
    member &&
    (!requireProject || member.projectId) &&
    workspaceExists(member.workspace)
      ? member
      : null;
  const workspacePath = active ? `/board/p/${active.workspace}` : SIGN_IN;
  const next = nextPage(options.next);
  const changeFirst =
    CHANGE_PASSWORD + (next ? "?next=" + encodeURIComponent(next) : "");
  const afterSignIn = active?.mustChange ? changeFirst : next || workspacePath;

  if (path === SIGN_IN || path === "/") {
    if (safe)
      return answer(
        active ? redirect(afterSignIn) : teamPage({ mode: "signin", next }),
      );
    if (path !== SIGN_IN || method !== "POST" || !sameOrigin) return denied();
    try {
      const input = await form(request);
      const signed = await accounts.signIn(
        input.get("username"),
        input.get("password"),
        workspaceExists,
        requireProject,
      );
      return answer(
        redirect(
          signed.member.mustChange
            ? changeFirst
            : next || `/board/p/${signed.member.workspace}`,
          sessionCookie(signed.token),
        ),
      );
    } catch (error) {
      const failure = errorResponse(error);
      if (!failure) throw error;
      return answer(teamPage({ mode: "signin", next, ...failure }));
    }
  }
  if (path === "/api/board/logout" && method === "POST") {
    if (!sameOrigin) return denied();
    if (token && active) accounts.signOut(token);
    return answer(redirect(SIGN_IN, sessionCookie()));
  }
  if (path === CHANGE_PASSWORD) {
    if (!active) return safe ? answer(redirect(SIGN_IN)) : denied();
    const mode = {
      mode: "password" as const,
      mustChange: active.mustChange,
      username: active.username,
      workspace: active.workspace,
      next,
    };
    if (safe) return answer(teamPage(mode));
    if (method !== "POST" || !sameOrigin) return denied();
    try {
      const input = await form(request);
      const changed = await accounts.change(
        token,
        input.get("current"),
        input.get("password"),
        input.get("confirmation"),
      );
      return answer(
        redirect(next || workspacePath, sessionCookie(changed.token)),
      );
    } catch (error) {
      const failure = errorResponse(error);
      if (!failure) throw error;
      if (failure.status === 401)
        return answer(redirect(SIGN_IN, sessionCookie()));
      return answer(teamPage({ ...mode, ...failure }));
    }
  }
  if (!active || active.mustChange) {
    if (safe && (path === "/board" || path.startsWith("/board/p/")))
      return answer(redirect(active ? CHANGE_PASSWORD : SIGN_IN));
    return denied();
  }
  if (path === "/api/board/me" && safe)
    return answer(
      Response.json({
        guest: true,
        name: active.name,
        username: active.username,
        workspace: active.workspace,
        workspaces: [active.workspace],
        fullAccess: active.fullAccess,
        projectId: active.projectId,
      }),
    );
  return { member: active };
}

export async function handleTeamPeople(
  req: Request,
  accounts: TeamAccounts,
  workspace: string,
  signIn: string | null,
  trusted: boolean,
  projects: () => { id: string; title: string }[],
  requireProject = false,
  manager?: string,
): Promise<Response> {
  const json = (body: object, status = 200) =>
    Response.json(body, { status, headers: { "cache-control": "no-store" } });
  const list = () =>
    json({
      people: accounts
        .list(workspace)
        .filter(
          (a) => !manager || (a.workspace === workspace && !a.also?.length),
        ),
      signIn,
      projects: projects(),
      requireProject,
      manager,
    });
  if (req.method === "GET") return list();
  if (req.method !== "POST" || !trusted)
    return json({ error: "Forbidden" }, 403);
  try {
    const body = (await req.json().catch(() => null)) as {
      action?: unknown;
      name?: unknown;
      username?: unknown;
      password?: unknown;
      id?: unknown;
      fullAccess?: boolean;
      projectId?: unknown;
    } | null;
    if (manager) {
      const users = accounts.list(workspace);
      const target = users.find((a) => a.id === body?.id);
      if (
        !users.some(
          (a) => a.id === manager && a.fullAccess && a.workspace === workspace,
        ) ||
        body?.fullAccess ||
        (body?.action !== "add" &&
          (!target ||
            target.workspace !== workspace ||
            target.also?.length ||
            target.fullAccess ||
            target.id === manager))
      )
        return json({ error: "Only the owner can manage Full access." }, 403);
    }
    if (body?.action === "revoke") accounts.revoke(workspace, body.id);
    else if (!signIn)
      throw new AccountError(
        "Teammate logins are switched off on this board.",
        403,
      );
    else if (body?.action === "add") {
      const projectId = body.projectId;
      if (
        projectId != null &&
        (typeof projectId !== "string" ||
          !projects().some((project) => project.id === projectId))
      )
        throw new AccountError("Choose a project in this workspace.");
      if (requireProject && projectId == null)
        throw new AccountError("Choose a project in this workspace.");
      await accounts.add(
        workspace,
        { ...body, projectId: projectId ?? undefined },
        manager,
      );
    } else if (body?.action === "share")
      throw new AccountError(
        "Each login belongs to one workspace: add a teammate here instead.",
        409,
      );
    else if (body?.action === "access") {
      const projectId = body.projectId;
      if (
        projectId != null &&
        (typeof projectId !== "string" ||
          !projects().some((project) => project.id === projectId))
      )
        throw new AccountError("Choose a project in this workspace.");
      if (requireProject && projectId == null)
        throw new AccountError("Choose a project in this workspace.");
      accounts.access(
        workspace,
        body.id,
        projectId ?? undefined,
        body.fullAccess === true,
      );
    } else if (body?.action === "reset")
      await accounts.reset(workspace, body.id, body.password, manager);
    else throw new AccountError("Unknown action.");
    return list();
  } catch (error) {
    const failure = errorResponse(error);
    if (!failure) throw error;
    return json({ error: failure.error }, failure.status);
  }
}
