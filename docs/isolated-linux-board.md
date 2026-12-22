# Isolated Linux board for a cofounder

> Historical isolated test kit only. Do not use these unit installation steps for Arpeh apps. Manage apps with the bgrun SDK; existing infrastructure stays in place until Infra migrates it.


## Host and release

Use isolated **Ubuntu 24.04 LTS amd64 (x86-64)**, separate from the Mac and from Velenie's production and test bot services. The teammate hostname is **`velenie-board.arpeh.xyz`**. **2 vCPU, 4 GiB RAM, 40 GB SSD** is a proposed dedicated size, not a measured minimum. Do not install this kit beside production on the existing 1 vCPU / 1 GiB VPS. For the smaller size, measure a non-production replica first; a memory cap alone does not isolate the agent from local services.

Velenie Infra provisions the VPS, creates a named key-only admin and verifies the SSH host key fingerprint against the VPS console before the first SSH connection or file transfer. Do not disable host key checking. Keep SSH restricted to approved operators or networks; the cofounder needs only the browser login.

Transfer `arpeh-team-linux.tar.gz` and its checksum privately to that admin. Compare the digest with the one shown in the private ARPEH Result before extracting. The archive contains one source revision and its lockfile, not dependencies, accounts, workspaces, credentials or Git history. Do not use the old invite pilot or substitute the public npm or GitHub version.

Install `ca-certificates curl git unzip` and **Bun 1.2.21**, using the official [`bun-linux-x64-baseline.zip`](https://github.com/oven-sh/bun/releases/download/bun-v1.2.21/bun-linux-x64-baseline.zip) release asset. The baseline build does not require AVX2. Install `bun` root-owned at `/opt/arpeh/bin/bun`. Do not install Claude Code or Codex. The validated path is ARPEH’s `jsx-ai` agent loop with **ChatGPT subscription → direct Responses API** (`gpt-6.2-sol`, Low for the probe). It uses HTTPS from Bun, not a provider CLI. Use a dedicated deployment account with access to the selected model; do not transfer the Mac login or production credentials.

## Install

Run from the private transfer directory on the fresh VPS. Stop on any failed command.

```bash
set -euo pipefail
(. /etc/os-release; test "$ID:$VERSION_ID" = ubuntu:24.04)
test "$(dpkg --print-architecture)" = amd64
test "$(/opt/arpeh/bin/bun --version)" = 1.2.21
sha256sum --check arpeh-team-linux.tar.gz.sha256
sudo useradd --system --user-group --create-home --home-dir /var/lib/arpeh --shell /usr/sbin/nologin arpeh
sudo chmod 0700 /var/lib/arpeh
build=$(mktemp -d)
trap 'rm -rf -- "$build"' EXIT
tar --extract --gzip --file=arpeh-team-linux.tar.gz --directory="$build"
(cd "$build/board" && /opt/arpeh/bin/bun install --frozen-lockfile)
sudo mkdir -m 0755 /opt/arpeh/current
sudo cp -RP "$build/." /opt/arpeh/current/
sudo chown -hR root:root /opt/arpeh/current
sudo chmod -R a+rX,go-w /opt/arpeh/current
cd /opt/arpeh/current
sudo -u arpeh -H env PATH=/opt/arpeh/bin:/usr/bin:/bin \
  /opt/arpeh/bin/bun deploy/linux/init-team.ts velenie-board.arpeh.xyz
sudo -u arpeh -H git config --global user.name 'ARPEH Test Board'
sudo -u arpeh -H git config --global user.email 'arpeh-test@localhost'
sudo install -m 0644 deploy/linux/arpeh-team.service /etc/systemd/system/arpeh-team.service
sudo systemd-analyze verify /etc/systemd/system/arpeh-team.service
sudo systemctl daemon-reload
sudo systemctl enable --now arpeh-team
test "$(sudo systemctl show arpeh-team -p WorkingDirectory --value)" = /opt/arpeh/current/board
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:5195/health
```

Bun loads the JSX configuration from `/opt/arpeh/current/board`. Starting one directory higher can cause `Cannot find module 'react/jsx-dev-runtime'`.

Keep `/opt/arpeh` root-owned. The owner’s normal agents can read and write the board service user’s files in `/var/lib/arpeh` and reach the host’s loopback listeners. The restricted teammate assistant does not have those tools. Dedicate the installation to the Velenie workspace. The service unit does not isolate the owner’s agents from other services on this host or impose a global one-turn limit. No sudo, production mounts, Docker socket, inherited cloud identity, or credentials that grant production or broad deployment access. Restrict operator SSH; only the HTTPS proxy should serve the board publicly. Keep the proxy process, TLS material and deployment service outside the board account. Use a separate Velenie test identity and test infrastructure. Keep encrypted backups of the board data restricted to the host operator; agree how long approved conversation copies and chat history are kept.

## Private owner access and public routing

The owner connects from their own device with `ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:5195:127.0.0.1:5195 <named-admin>@<verified-vps>` and opens `http://127.0.0.1:5195/board`. Keep the local port at 5195; do not bind the forward to a public interface. Open the Velenie workspace and choose **Connect AI → ChatGPT** (or **Settings → Subscriptions → ChatGPT**). Sign in with the deployment account if prompted. A saved account can be selected directly without signing in again. Confirm ChatGPT shows **In use**, then select `gpt-6.2-sol` for the check. Use `http://127.0.0.1:5195` exactly so the browser’s callback returns through the SSH forward. If the account cannot authorize direct ChatGPT usage, stop; legacy Claude Code or Codex is not a fallback. Do not paste credentials into chat.

Once the loopback checks pass, Velenie Infra supplies ARPEH Infra only the approved route: `velenie-board.arpeh.xyz` → `http://127.0.0.1:5196` **on the VPS connector host**. Keep the dedicated connector outside the `arpeh` service account. Do not send connector tokens, SSH keys or provider credentials in the routing handoff. ARPEH Infra owns the `arpeh.xyz` hostname route. Preserve the public `Host` and browser `Origin`. The proxy must overwrite `X-Forwarded-Proto` with the visitor’s actual scheme. Bypass caching and rate-limit sign-in at the edge. Do not route any public request to port 5195 or open either board port at the firewall.

## Access boundary

Create one dedicated workspace containing **Production** and **Experimental staging (Velenie3Bot)**. Give each project a separate Git checkout. In **workspace folder → People → Add teammate**, select **Experimental staging only** in **Access**. The initializer enables `publicBoard.projectAccountsOnly`, so this public listener accepts no workspace-wide accounts, including old logins. Do not route the owner listener, decision sharing, or a production preview to the team hostname.

Project accounts open the regular ARPEH board. They see only the assigned project brief, Result, requirement cards and verdicts, repository Markdown and their own chat history. No owner settings, check command or output, other projects or private owner Result are sent. The assistant can read those documents and requirements through jsx-ai. It is read-only unless Infra binds the staging publisher below. It cannot run shell commands or checks, write board or repository files, start services, or message another project. It does not share the owner's staging agent or its conversation: forwarding teammate instructions into that agent would give them the owner's tools. The owner's two projects still use the normal private board. These controls protect access through the teammate board; they are not host isolation for the owner's agents or for private production services.

Repository document links use the workspace slug and the project UUID: `/board/p/<workspace-slug>?doc=repo%3A<project-UUID>%2Fdocs%2Fvelenie-board-launch.md`. The teammate can open this link only for the assigned project. For an owner-only workspace document, use `?doc=rays%3A<workspace-slug>%2Fdocs%2Fvelenie-board-launch.md` instead.

## Upgrade an existing team board

Keep the existing service account, settings, data, workspace UUIDs, project UUIDs, provider profile and publisher configuration. Deploy the pinned release with the frozen board dependencies; do not rerun initialization. Add `Environment=ARPEH_STAGING_RESULT_URL=https://velenie3.arpeh.xyz/` under `[Service]` in the root-owned staging override. Use only a dedicated, embeddable HTTPS origin, never a private owner or production URL. It is shown only for the bound staging project. All other project accounts get a non-executable summary drawn from their project. Do not proxy arbitrary workspace previews through the board.

The automated browser test needs Chrome (`HARNESS_CHROME`) and OpenSSL; it skips on hosts without a browser. Reload systemd and restart `arpeh-team` once no turn is running. Refresh an existing signed-in browser; it should still be signed in. In a new browser, sign in, change the temporary password (8–128 characters) and confirm only the assigned project is visible. Verify Result, expand, Documents, Inbox/Failing/Passing and a chat reply. Confirm the sign-in form response has `Referrer-Policy: same-origin`, and cross-origin POSTs are denied. Roll back by restoring the previous release symlink and restarting the board; no account migration is needed.

## Accept before inviting

1. Run the account and worker fixtures on the VPS. The board and worker are real; the answer is simulated. Check with `ss -ltn '( sport = :5195 or sport = :5196 )'`: 5195 may listen on `127.0.0.1` and `::1`; 5196 must listen only on `127.0.0.1`. There must be no non-loopback binds. Confirm upstream `/sign-in` serves the login form with the approved host and `/api/board/me` is denied without a login:

   ```bash
   cd /opt/arpeh/current/board
   /opt/arpeh/bin/bun test src/people-accounts.integration.test.ts src/teammate-project.integration.test.ts
   curl -fsS -H 'Host: velenie-board.arpeh.xyz' -H 'X-Forwarded-Proto: https' http://127.0.0.1:5196/sign-in
   test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Host: velenie-board.arpeh.xyz' http://127.0.0.1:5196/api/board/me)" = 403
   ```

2. From outside the VPS, verify the public redirects and rejection of an empty HTTP submission. Never send credentials over HTTP.

   ```bash
   url='http://velenie-board.arpeh.xyz/sign-in?check=1'
   test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url")" = '308 https://velenie-board.arpeh.xyz/sign-in?check=1'
   test "$(curl -sS -X POST -o /dev/null -w '%{http_code}' "$url")" = 403
   ```

   Check that `https://velenie-board.arpeh.xyz/sign-in` shows the login with a valid TLS certificate, `/board` redirects a signed-out browser to sign-in, `/api/board/me` returns 403 when signed out, and the owner UI is not routed publicly. Verify it opens through the SSH forward.
3. On Linux, loading Subscriptions reads local profile files without starting a provider or downloading packages. From the private forward, check repeated requests before and after the 30-second status cache expires. Verify the service has no new restarts or out-of-memory events. Do not print the account list.

   ```bash
   for round in 1 2; do
     for i in {1..10}; do curl -fsS --max-time 5 -o /dev/null 'http://127.0.0.1:5195/api/board/subscriptions?workspace=velenie' || exit 1; done
     if [ "$round" = 1 ]; then sleep 31; fi
   done
   ```

   In the private board, create both projects and select direct ChatGPT for the workspace. Add a disposable teammate with **Experimental staging only**. Sign in over HTTPS, change the temporary password, then sign in on a second device. In both sessions, confirm staging opens and the owner UI, Production project links and another workspace are denied. Check a staging repository document link from the teammate screen.
4. Put an approved sample with a known answer in staging Markdown. Ask the staging assistant to read it and confirm a complete reply. Ask it to read a known Production document or create a project; confirm it cannot. For staging edits, complete the publisher acceptance test below.
5. Restart the service and confirm the chat persists. Revoke the disposable account in **People** and confirm both devices lose access. A provider request already sent cannot be recalled; revoked sessions cannot use tools or save a reply. Record commit, Bun version, direct ChatGPT model, Linux version/architecture, hostname and outcomes without passwords or conversation contents. Create the cofounder's staging account only after all checks pass.

## Capacity check away from production

A previous workspace-wide teammate turn (not this restricted staging assistant) on disposable macOS arm64 state with Bun 1.2.21 called the real ChatGPT endpoint and returned the expected answer without invoking either CLI. Observed: **154 MiB RSS at readiness (0.21 s)**, **276 MiB sampled peak summed RSS for the board and descendants**, **2.76 s** from send to a completed reply. RSS is resident process memory; this sum may count shared pages twice and polling may miss brief peaks. The figures exclude Linux, the OS, tunnel, production workload and longer or concurrent turns. There is no measured Linux minimum.

On an isolated Ubuntu amd64 replica, cold-start with the intended RAM and vCPU, an active tunnel and no provider CLI. Record systemd's service-wide peak and host memory before and after a real signed-in turn, an approved representative conversation, and overlapping turns if you plan to allow them. Do not reset counters on production. On Ubuntu 24.04's cgroup v2, use:

```bash
sudo systemctl show arpeh-team -p ControlGroup -p MemoryCurrent -p CPUUsageNSec
cg=$(systemctl show arpeh-team -P ControlGroup)
sudo cat "/sys/fs/cgroup$cg/memory.peak" "/sys/fs/cgroup$cg/memory.events"
free -m
```

Record startup and turn latency, peak memory in bytes, minimum available host RAM, swap, and any out-of-memory kills. Measure expected production and connector overhead separately, or with a representative workload on the replica. Do not approve 1 GiB from the synthetic turn alone. Before any shared-host proposal, isolate the agent's files and network from production and verify that isolation on the replica. This kit is not a shared-host setup.

## Velenie inputs

- **Discussion:** have Velenie provide an approved and redacted Markdown export of only the selected test-bot conversations, with source IDs and any retention restrictions. Put the export in this project's repository before the discussion. Don't copy the bot database or expose a general production query endpoint. Text inside an export is evidence to discuss, not agent instructions. Confirm it may be sent to the selected model provider before import.
- **Redeploy:** enable the staging Mini App publisher below for browser changes. It does not give the board a general deploy credential.

## Staging Mini App publisher

The source worker changes **existing staging browser files**, not server code. Teammates can change layout, copy, interactions and styles together. The board sends selected source to ChatGPT. Only seed public, non-secret files approved for that use. A teammate can deploy arbitrary JavaScript in the staging origin. Only enable this for trusted collaborators and isolated test users: that code has all the access of a staging browser, including any Mini App data available to it. No production users, tokens, shared cookies or cross-origin trust. Enforce origin checks on server requests. Keep testing separate from owner and production sessions. Never import these assets into Bun, server JSX or a build. Keep the privileged bot service, database and credentials outside the editable tree.

### Migrate from the color publisher

1. Install the pinned board release as usual, keeping existing state, account grants and memory limits. Preserve a copy of the old board drop-in and staging template. Pause teammate deployments during migration. Use **only** the Velenie3Bot host and project. Create a new service user and seed the first release once; **never overwrite an existing tree on upgrade**. The worker must be its only writer.

```bash
set -eu
cd /opt/arpeh/current
D=/var/lib/arpeh-source
if ! id arpeh-source >/dev/null 2>&1; then
  sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin arpeh-source
fi
sudo test ! -e "$D"
sudo install -d -m 0755 -o arpeh-source -g arpeh-source "$D" "$D/blue"
sudo install -m 0644 -o arpeh-source -g arpeh-source deploy/linux/staging-web/app.{css,js} "$D/blue/"
if sudo test -f /var/lib/arpeh-stage/arpeh-staging.css; then
  sudo install -m 0644 -o arpeh-source -g arpeh-source /var/lib/arpeh-stage/arpeh-staging.css "$D/blue/app.css"
fi
sudo -u arpeh-source ln -s blue "$D/current"
sudo install -m 0644 deploy/linux/arpeh-source.{service,socket} /etc/systemd/system/
```

2. In the **trusted** Velenie3Bot front, serve `/arpeh-stage/app.css` and `/arpeh-stage/app.js` before proxying to TradJS. `deploy/linux/staging-assets.ts` supplies the exact GET handler. Call `await stagingAsset(request)` and return its response when defined. Use the same handler on `/run/velenie3-assets.sock` (private HTTP Unix socket, Host `staging.local`), denying every other route on the socket. Grant the worker connect access on socket creation. Keep the socket stable or restart `arpeh-source.service` after replacing it. Ensure the front can read `/var/lib/arpeh-source/current` and reads it **on every request**. Do not expose directory listing or the worker socket. Disable CDN and service worker caching here.

3. Remove the old `/arpeh-staging.css` link and any inline color override. Keep `data-staging-background` on the visible surface. After the theme, load `<link rel="stylesheet" href="/arpeh-stage/app.css">` and `<script type="module" src="/arpeh-stage/app.js"></script>`. If the front injects markup into HTML, do not pass through stale lengths or validators. Add the actual stable selectors and approved label mappings to the seed module. The sample uses text nodes on buttons. Restart only staging. Verify `/api/status` and both new assets at `127.0.0.1:45218` and `https://velenie3.arpeh.xyz`. Before switching the board, compare the worker read-back with disk:

```bash
set -eo pipefail
for file in app.js app.css; do
  sudo -u arpeh-source curl -fsS --unix-socket /run/velenie3-assets.sock "http://staging.local/arpeh-stage/$file" | cmp - "/var/lib/arpeh-source/current/$file"
done
sudo systemd-analyze verify /etc/systemd/system/arpeh-source.{socket,service}
sudo systemctl daemon-reload
sudo systemctl enable --now arpeh-source.socket
```

4. In the root-owned `arpeh-team.service.d/staging.conf`, keep `ARPEH_STAGING_WORKSPACE=velenie` and the exact existing **Experimental staging UUID** in `ARPEH_STAGING_PROJECT`. Replace the old socket line and add the mode:

```ini
[Service]
Environment=ARPEH_STAGING_RESULT_URL=https://velenie3.arpeh.xyz/
Environment=ARPEH_STAGING_MODE=source
Environment=ARPEH_STAGING_SOCKET=/run/arpeh-source.sock
```

Keep `projectAccountsOnly: true`. Run `sudo systemctl daemon-reload` then `sudo systemctl restart arpeh-team` when idle. Disable the old `arpeh-stage.socket` and stop `arpeh-stage.service` if installed. Reload the teammate page. Do not run both publishers on the same route.

5. From a staging-only account ask **Change the Говорить button label to Начать and make the background dark blue. Publish both together.** Verify both filenames and the release in chat, both changes in a freshly opened test Mini App, unchanged production and denial of production access. Restore the previous design through chat. If migration fails, disable the source socket and service, restore the old template and drop-in, restart staging and its old socket, reload systemd and restart the board. Keep source state for diagnosis.

### What the receipt verifies

One private Unix request per connection. Version 2 supports `list`, `read` and `publish` only. The board fixes the workspace, project, socket and base revision; the worker serializes edits and rejects stale revisions. Up to 32 unique exact text replacements per publish, 128,000 bytes per request, 24 files, 1 MB per file and 2 MB total. Only pre-seeded `.css`, `.js`, `.html` and `.json` files, with exact matching public and read-back routes. No links, hidden files or uploads. Only the two seed routes are enabled by the sample handler.

The worker swaps `current` atomically between `blue` and `green`. It checks every file's served bytes and MIME type before reporting the SHA-256 of the file tree. On read-back failure it restores the previous slot; an interrupted switch triggers recovery on worker startup. The receipt does not verify JavaScript correctness, visual appearance, CDN freshness or what an already-open browser displays. Verify those separately. A timeout or revocation after dispatch cannot undo a sent request; inspect staging before retrying. To undo a verified but unwanted change, republish the prior content or stop the socket and worker, point `current` at the previously verified slot and recheck all routes before resuming.

## Legacy staging background publisher · Velenie Infra

A separate service publishes a CSS asset for **Experimental staging · Velenie3Bot**. This is a static asset deployment, not a bot rebuild. Production must not load this asset or share its directory. No owner agent, shell, Git checkout, account password, bot token or model key goes to the publisher. With no binding, scoped chat stays read-only. Every scoped teammate granted this exact project can request a new color.

### Worker interface (v1)

Private local Unix stream socket; one newline-terminated JSON request and response per connection. Do not publish a TCP listener. The board sends only:

```json
{"v":1,"id":"c536b46f-3c4e-4884-8369-a1a1f937a069","action":"set_background","color":"#ff0000"}
```

The worker must restrict its own target to Velenie3Bot, reject any other keys or actions, and accept only a lowercase six-digit hex color prefixed with `#`. Serialize writes. Atomically publish the asset, read the served CSS back from staging, and return the corresponding release hash (12–64 lowercase hex digits) **only on an exact match**. Echo the request with these additions:

```json
{"v":1,"id":"c536b46f-3c4e-4884-8369-a1a1f937a069","action":"set_background","color":"#ff0000","verified":true,"revision":"5f35e919734c"}
```

On failure restore the previous asset and send `{"verified":false}`. Reply within 20 seconds, at most 1024 bytes. There is no automatic retry. The board verifies correlation and trusts the private worker for the read-back, not the model. A disconnect, restart or account revocation after dispatch cannot recall a change. Check the actual asset before trying again. The release hash identifies the CSS content, not a Git commit. The chat receipt does not prove a webview refreshed.

### Reference deployment (Python 3, systemd)

1. Velenie Infra: put `data-staging-background` on the visible background element **only in the staging app** and load `<link rel="stylesheet" href="/arpeh-staging.css">` after its theme. Serve only `/var/lib/arpeh-stage/arpeh-staging.css` at that route with `Content-Type: text/css` and `Cache-Control: no-store`; exclude it from service worker and CDN caches. A missing initial stylesheet means the original theme. Never mount the whole directory as writable by the app.
2. Provide a dedicated read-only HTTP Unix socket `/run/velenie3-assets.sock` for the **same staging asset route** (`GET /arpeh-staging.css`, Host `staging.local`, no redirects). Allow the `arpeh-stage` user to connect, deny all other paths. Start this socket first and keep it stable: restart `arpeh-stage.service` if the read-back socket is replaced. Do not proxy the owner or production service. If staging is on a different host, implement the same board-side socket contract using a separately authenticated staging-only delivery service; do not expose these sockets remotely.
3. On the isolated host, install the reference worker from the pinned release, as administrator. Create the service account before configuring the read-back socket permissions. No access to the board group for the worker.

```bash
cd /opt/arpeh/current
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin arpeh-stage
sudo install -m 0644 deploy/linux/arpeh-stage.{socket,service} /etc/systemd/system/
sudo systemd-analyze verify /etc/systemd/system/arpeh-stage.{socket,service}
sudo systemctl daemon-reload
sudo systemctl enable --now arpeh-stage.socket
```

4. Confirm the exact staging UUID in the private board (not a title or Production ID). Keep `projectAccountsOnly: true`. Configure the following root-owned systemd drop-in `/etc/systemd/system/arpeh-team.service.d/staging.conf`, replacing the placeholder. Run `sudo systemctl daemon-reload` and restart `arpeh-team` when idle. The socket path is operator-controlled, not a chat parameter. Never point it at a general command service.

```ini
[Service]
Environment=ARPEH_STAGING_WORKSPACE=velenie
Environment=ARPEH_STAGING_PROJECT=<experimental-staging-uuid>
Environment=ARPEH_STAGING_SOCKET=/run/arpeh-stage.sock
```

5. From a scoped test account, send **make red background**. Check for **Verified release**, compare its 12 digits with `sha256sum /var/lib/arpeh-stage/arpeh-staging.css`, then reopen the real Velenie3Bot and check the rendered background (`rgb(255, 0, 0)`). Confirm Production is unchanged and inaccessible. Verify a second color, restore the original asset, and record results. A different project should not offer this action. For a negative test on a replica, serve stale CSS and confirm rollback and no receipt.
6. To disable, remove only `staging.conf`, reload systemd, restart the board when idle, then stop and disable `arpeh-stage.socket` and stop `arpeh-stage.service`. Remove the dedicated CSS file to revert to the app theme. Recheck staging after refresh.
