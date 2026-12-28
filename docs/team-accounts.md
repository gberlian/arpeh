# Teammate accounts

## Owner

1. Open the workspace folder → **People** → **Add teammate**.
2. Set a display name, login and temporary password (6–128 characters; permanent passwords require at least 8). Send the HTTPS sign-in address, login and password privately. Logins are case-insensitive and unique across this installation.
3. The teammate signs in, chooses a new password, and can use it on other devices. **Log out** signs out only the current browser. A browser session expires after 30 days; the account remains usable until revoked.
4. Under **⋯**, **Reset password** sets a temporary password and signs out all devices. **Revoke access** signs out all devices and removes the login. Teammates can use **Change password** in their personal sidebar; that also signs out their other devices.

5. **Connected apps** in the personal sidebar lists the outside apps a teammate allowed to read their projects and disconnects them. A changed or reset password and a revoked login disconnect them too.

In **Access**, select a project to open the normal board with just that project, its Result, read-only requirement cards and verdicts, Markdown documents and one chat with a restricted assistant, shared by everyone assigned to that project. That assistant does not run commands or share history with the owner's agent. Select **Whole workspace** only when the teammate should use the regular workspace agents. `publicBoard.projectAccountsOnly: true` disables all workspace-wide sign-ins and grants on the public listener. A missing project never falls back to workspace-wide access.

Old People invites and sessions no longer work. Create new accounts rather than reusing invite records. Public links that collect an answer to a single decision are a separate feature.

## Independent deployment

For an always-on isolated host, use the pinned Linux deployment and acceptance guide.

![[isolated-linux-board.md]]

Workspace-wide accounts restrict web access to one workspace, but their agents can still run with the service user’s shell permissions. Project-scoped accounts use separate read-only tools by default. With an explicit staging publisher binding, everyone assigned to that exact staging project can also edit and publish the selected browser files through chat. All accounts use the installation’s provider identity. Revocation cannot recall an already-sent provider request. Use an independent deployment with its own files and provider identity; only give its system user access to files, secrets and targets the agents should be able to use. Do not expose an owner's personal installation for team use.

![[isolated-linux-board.md#Staging Mini App publisher]]

On the independent deployment, add this to the ARPEH settings and restart:

```json
"publicBoard": { "port": 5196, "host": "team.example.org", "teamAccounts": true }
```

Use a free port distinct from the owner port. Both listeners bind to loopback. Route `https://team.example.org` to the team listener only; keep the owner port private. Preserve the public `Host` and `Origin` headers, disable proxy caching on this hostname, and never route public traffic to the owner listener. Teammate sign-in is off unless `teamAccounts` is explicitly `true`. **Settings → Sharing** can set an alternate sign-in address if it also routes to that listener.

The tunnel must overwrite `X-Forwarded-Proto` with `http` or `https`. The team listener redirects HTTP links to `https://<publicBoard.host>` with the same path and query. It refuses HTTP submissions rather than forwarding credentials. Without this header, the listener assumes a trusted local connection, so keep it on loopback. Share the HTTPS link directly.

Passwords are stored as salted Argon2id hashes. Browser session secrets are stored as hashes and the cookies are HTTPS-only. Keep the board's state readable only by its service account.

With dependencies installed, run the local listener test:

```sh
cd board
bun test src/people-accounts.integration.test.ts -t 'teammate account lifecycle on the workspace listener'
```

Before using real accounts, repeat the first sign-in, second-device sign-in, and revocation through the deployment’s actual HTTPS address. Check that the test account cannot open a second workspace or owner settings, then verify one complete agent reply from the intended workspace.
