# Teammate accounts

## Owner

1. Open the workspace folder → **People** → **Add teammate**.
2. Set a display name, login and temporary password (12–128 characters). Send the HTTPS sign-in address, login and password privately. Logins are case-insensitive and unique across this installation.
3. The teammate signs in, chooses a new password, and can use it on other devices. **Log out** signs out only the current browser. A browser session expires after 30 days; the account remains usable until revoked.
4. Under **⋯**, **Reset password** sets a temporary password and signs out all devices. **Revoke access** signs out all devices and removes the login. Teammates can use **Change password** in their personal sidebar; that also signs out their other devices.

Old People invites and sessions no longer work. Create new accounts rather than reusing invite records. Public links that collect an answer to a single decision are a separate feature.

## Independent deployment

For an always-on isolated host, use the [pinned Linux deployment and acceptance guide](isolated-linux-board.md).

Teammate accounts protect web access to one workspace. They do not sandbox agent shell commands, change which provider identity runs a turn, or stop an already running turn when access is revoked. Use an independent deployment with its own files and provider identity; only give its system user access to files, secrets and targets the agents should be able to use. Do not expose an owner's personal installation for team use.

On the independent deployment, add this to the ARPEH settings and restart:

```json
"publicBoard": { "port": 5196, "host": "team.example.org", "teamAccounts": true }
```

Use a free port distinct from the owner port. Both listeners bind to loopback. Route `https://team.example.org` to the team listener only; keep the owner port private. Preserve the public `Host` and `Origin` headers, disable proxy caching on this hostname, and never route public traffic to the owner listener. Teammate sign-in is off unless `teamAccounts` is explicitly `true`. **Settings → Sharing** can set an alternate sign-in address if it also routes to that listener.

Passwords are stored as salted Argon2id hashes. Browser session secrets are stored as hashes and the cookies are HTTPS-only. Keep the board's state readable only by its service account.

With dependencies installed, run the local listener test:

```sh
cd board
bun test src/people-accounts.integration.test.ts -t 'teammate account lifecycle on the workspace listener'
```

Before using real accounts, repeat the first sign-in, second-device sign-in, and revocation through the deployment’s actual HTTPS address. Check that the test account cannot open a second workspace or owner settings, then verify one complete agent reply from the intended workspace.
