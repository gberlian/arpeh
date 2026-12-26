/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";

type Person = {
  id: string;
  name: string;
  username: string;
  mustChange: boolean;
  fullAccess?: boolean;
  projectId?: string;
  workspace?: string;
  also?: string[];
};
type People = {
  manager?: string;
  signIn: string | null;
  people: Person[];
  projects: { id: string; title: string }[];
  requireProject?: boolean;
};
type Action =
  | {
      action: "add";
      name: string;
      username: string;
      password: string;
      fullAccess?: boolean;
      projectId?: string;
    }
  | { action: "reset"; id: string; password: string }
  | { action: "revoke"; id: string }
  | { action: "share"; username: string }
  | { action: "access"; id: string; fullAccess?: boolean; projectId?: string };

export function mountTeamPeople(
  root: HTMLElement,
  url: () => string,
  post: (url: string, body: string, signal: AbortSignal) => Promise<Response>,
) {
  let data: People | null = null,
    busy = false;
  const here = () =>
    decodeURIComponent(/\/api\/rays\/([^/]+)\/people/.exec(url())?.[1] ?? "");
  let status = "",
    failed = false;
  const edit = document.createElement("dialog");
  edit.className = "team-account-dialog";
  edit.setAttribute("aria-labelledby", "team-account-heading");
  document.body.append(edit);
  edit.addEventListener("close", () => render(null, edit));
  edit.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  const note = (message: string, error = false) => {
    status = message;
    failed = error;
    draw();
  };
  function draw() {
    render(
      <div class="people-rows">
        {data ? (
          <div class="team-account-header">
            {data.signIn ? (
              <>
                <label>
                  Sign-in address
                  <input
                    aria-label="Sign-in address"
                    value={data.signIn}
                    readOnly
                    onFocus={(e: FocusEvent) =>
                      (e.currentTarget as HTMLInputElement).select()
                    }
                  />
                </label>
                <button
                  type="button"
                  class="primary-action"
                  onClick={() => open("add")}
                >
                  Add teammate
                </button>
              </>
            ) : (
              <p class="mute">
                Teammates cannot sign in to this board: teammate logins are
                switched off. To switch them on, give the board a public HTTPS
                address and set teamAccounts to true under publicBoard in its
                settings file, then restart the board.
              </p>
            )}
          </div>
        ) : null}
        {data?.signIn && !data.people.length ? (
          <p class="mute">No teammates yet.</p>
        ) : null}
        {data?.people.map((person) => (
          <div key={person.id} class="people-row">
            <div class="people-who">
              <strong data-no-translate="">{person.name}</strong>
              <small>
                <code data-no-translate="">{person.username}</code>
                {person.mustChange ? " · Temporary password" : ""}
                {" · "}
                {person.projectId
                  ? (data?.projects.find((p) => p.id === person.projectId)
                      ?.title ?? "Project unavailable")
                  : person.fullAccess
                    ? "Full access"
                    : "Whole workspace"}
                {person.workspace && person.workspace !== here()
                  ? " · from " + person.workspace
                  : person.also?.length
                    ? " · also opens " + person.also.join(", ")
                    : ""}
              </small>
            </div>
            {data?.manager && person.fullAccess ? null : (
              <details class="row-menu">
                <summary aria-label={`Actions for ${person.name}`}>⋯</summary>
                <div>
                  {data?.signIn ? (
                    <button type="button" onClick={() => open("reset", person)}>
                      Reset password
                    </button>
                  ) : null}
                  {!person.workspace || person.workspace === here() ? (
                    <button
                      type="button"
                      onClick={() => open("access", person)}
                    >
                      Change access
                    </button>
                  ) : null}
                  <button type="button" onClick={() => open("revoke", person)}>
                    Revoke access
                  </button>
                </div>
              </details>
            )}
          </div>
        ))}
        <output role="status" class={failed ? "bad" : ""}>
          {status}
        </output>
      </div>,
      root,
    );
  }
  function open(
    action: "add" | "share" | "access" | "reset" | "revoke",
    person?: Person,
  ) {
    let message = "";
    const title =
      action === "add"
        ? "Add teammate"
        : action === "share"
          ? "Add existing login"
          : action === "access"
            ? "Change access"
            : action === "reset"
              ? "Reset password"
              : "Revoke access";
    function paint() {
      render(
        <form onSubmit={submit} autocomplete="off">
          <div class="workspace-settings-header">
            <h2 id="team-account-heading">{title}</h2>
            <button
              type="button"
              aria-label="Close"
              disabled={busy}
              onClick={() => edit.close()}
            >
              ×
            </button>
          </div>
          {action === "add" ? (
            <>
              <label>
                Display name
                <input name="name" maxLength={60} required autofocus />
              </label>
              <label>
                Login
                <input
                  name="username"
                  maxLength={40}
                  minLength={3}
                  pattern={String.raw`[A-Za-z0-9][A-Za-z0-9._\-]{2,39}`}
                  spellcheck={false}
                  required
                />
              </label>
              {data ? (
                <label>
                  Access
                  <select name="projectId" required>
                    <option value="" selected disabled>
                      Choose a project
                    </option>
                    {data?.projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title} only
                      </option>
                    ))}
                    {!data?.requireProject ? (
                      <option value="workspace">Whole workspace</option>
                    ) : null}
                    {!data?.manager && !data?.requireProject ? (
                      <option value="full" selected={!!person?.fullAccess}>
                        Full access
                      </option>
                    ) : null}
                  </select>
                </label>
              ) : null}
            </>
          ) : action === "share" ? (
            <>
              <label>
                Login
                <input
                  name="username"
                  maxLength={40}
                  minLength={3}
                  spellcheck={false}
                  required
                  autofocus
                />
              </label>
              <small>
                A teammate who already signs in to another workspace on this
                board also gets this whole workspace, with the same password.
              </small>
            </>
          ) : (
            <p>
              {person?.name} · <code>{person?.username}</code>
            </p>
          )}
          {action === "share" ? null : action === "access" ? (
            <label>
              Access
              <select name="projectId" required autofocus>
                {data?.projects.map((project) => (
                  <option
                    key={project.id}
                    value={project.id}
                    selected={person?.projectId === project.id}
                  >
                    {project.title} only
                  </option>
                ))}
                {!data?.requireProject ? (
                  <option
                    value="workspace"
                    selected={!person?.projectId && !person?.fullAccess}
                  >
                    Whole workspace
                  </option>
                ) : null}
                {!data?.manager && !data?.requireProject ? (
                  <option value="full" selected={!!person?.fullAccess}>
                    Full access
                  </option>
                ) : null}
              </select>
            </label>
          ) : action === "revoke" ? (
            <p>
              {person?.workspace && person.workspace !== here()
                ? "They lose this workspace and keep their login for the others."
                : "They will be signed out on every device and won’t be able to sign in again."}
            </p>
          ) : (
            <>
              <label>
                Temporary password (6–128 characters)
                <input
                  name="password"
                  type="password"
                  minLength={6}
                  maxLength={128}
                  autocomplete="new-password"
                  required
                  autofocus={action === "reset"}
                />
              </label>
              <small>
                {action === "reset"
                  ? "This signs them out on every device. Share the temporary password privately."
                  : "Share the login and temporary password privately. They’ll choose their own password when they sign in."}
              </small>
            </>
          )}
          <button type="submit" class="primary-action" disabled={busy}>
            {busy
              ? "Saving…"
              : action === "reset"
                ? "Set temporary password"
                : title}
          </button>
          <output role="status" class="bad">
            {message}
          </output>
        </form>,
        edit,
      );
    }
    async function submit(event: Event) {
      event.preventDefault();
      if (busy) return;
      const values = new FormData(event.currentTarget as HTMLFormElement);
      const get = (name: string) => String(values.get(name) ?? "");
      const scope = get("projectId");
      const payload: Action =
        action === "access"
          ? {
              action,
              id: person!.id,
              fullAccess: scope === "full" || undefined,
              projectId:
                scope && scope !== "workspace" && scope !== "full"
                  ? scope
                  : undefined,
            }
          : action === "share"
            ? { action, username: get("username") }
            : action === "add"
              ? {
                  action,
                  name: get("name"),
                  username: get("username"),
                  password: get("password"),
                  fullAccess: scope === "full" || undefined,
                  projectId:
                    scope && scope !== "workspace" && scope !== "full"
                      ? scope
                      : undefined,
                }
              : action === "reset"
                ? { action, id: person!.id, password: get("password") }
                : { action, id: person!.id };
      busy = true;
      message = "";
      paint();
      try {
        const response = await post(
          url(),
          JSON.stringify(payload),
          AbortSignal.timeout(15000),
        );
        const result = await response.json();
        if (!response.ok)
          throw Error(result.error || "Could not update access.");
        data = result;
        edit.close();
        note(
          action === "add"
            ? "Teammate added."
            : action === "share"
              ? "Workspace opened to that login."
              : action === "access"
                ? "Access changed."
                : action === "reset"
                  ? "Password reset. All devices signed out."
                  : "Access revoked.",
        );
      } catch (error) {
        message =
          error instanceof Error ? error.message : "Could not update access.";
      } finally {
        busy = false;
        if (edit.open) paint();
      }
    }
    paint();
    edit.showModal();
  }
  return async function load() {
    note("Loading people…");
    try {
      const response = await fetch(url(), { cache: "no-store" });
      if (!response.ok) throw Error("Could not load people.");
      data = await response.json();
      note("");
    } catch (error) {
      data = null;
      note(
        error instanceof Error ? error.message : "Could not load people.",
        true,
      );
    }
  };
}
