/** @jsxImportSource tradjs/client */
import { renderToString } from "tradjs/server";

export const style = `
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#0d0f12;color:#e8eaed;font:16px/1.5 system-ui,sans-serif}
main{width:min(420px,100%);padding:28px;border:1px solid #2a2f37;border-radius:14px;background:#14171c}
h1{margin:4px 0 14px;font-size:1.55em;line-height:1.2}p{margin:0 0 14px;color:#a9b0ba}b{color:#7bdbab;font-size:.8em;letter-spacing:.08em}
form{display:grid;gap:14px}label{display:grid;gap:4px;color:#d0d5db}input,button{font:inherit;border-radius:8px;padding:9px 12px}input{width:100%;border:1px solid #4b5561;color:inherit;background:#0d0f12}button{border:0;background:#7bdbab;color:#0d0f12;font-weight:700;cursor:pointer}small{color:#a9b0ba}a{color:#9be4bf}p[role=alert]{color:#ffb1a6}
`;
export const SIGN_IN = "/sign-in";
export const CHANGE_PASSWORD = "/account/password";
export const CONNECTED = "/account/apps";
/** Where to go on after signing in: only to approving an app or to the connected apps. */
export const nextPage = (value: string | null | undefined) =>
  value === CONNECTED
    ? value
    : value?.startsWith("/connect?")
      ? "/connect?" + new URLSearchParams(value.slice(9))
      : "";
const going = (page: string, next?: string) =>
  page + (next ? "?next=" + encodeURIComponent(next) : "");
export function teamPage(input: {
  mode: "disabled" | "signin" | "password";
  status?: number;
  error?: string;
  mustChange?: boolean;
  workspace?: string;
  username?: string;
  next?: string;
}): Response {
  const {
    mode,
    status = 200,
    error,
    mustChange,
    workspace,
    username,
    next,
  } = input;
  const title = mode === "password" ? "Change password" : "Private board";
  const page = (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} · ARPEH</title>
        <style>{style}</style>
      </head>
      <body>
        <main>
          <b>ARPEH</b>
          <h1>{title}</h1>
          {error ? <p role="alert">{error}</p> : null}
          {mode === "signin" ? (
            <form action={going(SIGN_IN, next)} method="post">
              <label>
                Login
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellcheck={false}
                  required
                  maxLength={40}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
              </label>
              <button type="submit">Sign in</button>
              <small>
                Forgot your password? Ask the workspace owner to reset it.
              </small>
            </form>
          ) : null}
          {mode === "password" ? (
            <>
              {mustChange ? (
                <p>Choose your own password to continue to the workspace.</p>
              ) : null}
              <form action={going(CHANGE_PASSWORD, next)} method="post">
                <input
                  aria-hidden="true"
                  tabIndex={-1}
                  hidden
                  name="username"
                  autoComplete="username"
                  value={username}
                  readOnly
                />
                <label>
                  {mustChange ? "Temporary password" : "Current password"}
                  <input
                    type="password"
                    name="current"
                    autoComplete="current-password"
                    required
                    maxLength={128}
                  />
                </label>
                <label>
                  New password <small>8–128 characters</small>
                  <input
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                  />
                </label>
                <label>
                  Confirm new password
                  <input
                    type="password"
                    name="confirmation"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                  />
                </label>
                <button type="submit">Change password</button>
                <small>This signs out your other devices.</small>
              </form>
              {!mustChange ? (
                <p>
                  <a href={`/board/p/${workspace}`}>Back to workspace</a>
                </p>
              ) : (
                <form action="/api/board/logout" method="post">
                  <button type="submit">Sign out</button>
                </form>
              )}
            </>
          ) : null}
        </main>
      </body>
    </html>
  );
  return new Response("<!doctype html>" + renderToString(page), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "referrer-policy": "same-origin",
      "x-robots-tag": "noindex",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...(status === 429 ? { "retry-after": "60" } : {}),
    },
  });
}
