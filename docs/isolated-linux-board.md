# Isolated Linux board for a cofounder

## Host and release

Use isolated **Ubuntu 24.04 LTS amd64 (x86-64)**, separate from the Mac and from Velenie's production and test bot services. The planned teammate hostname is **`velenie-board.arpeh.xyz`**; it is not live. **2 vCPU, 4 GiB RAM, 40 GB SSD** is a proposed dedicated size, not a measured minimum. Do not install this kit beside production on the existing 1 vCPU / 1 GiB VPS. For the smaller size, measure a non-production replica first; a memory cap alone does not isolate the agent from local services.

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
curl -fsS http://127.0.0.1:5195/health
```

Keep `/opt/arpeh` root-owned. The browser login restricts the teammate UI, not the agent shell. The agent can read and write the board service user's files in `/var/lib/arpeh` and reach the host's loopback listeners. Dedicate the entire installation to this project; do not put other workspaces or private owner data on it. The current Linux service unit does not separate the agent from other services on the same host or impose a global one-turn limit. No sudo, production mounts, Docker socket, inherited cloud identity, or credentials that grant production or broad deployment access. Restrict operator SSH; only the HTTPS proxy should serve the board publicly. Keep the proxy process, TLS material and deployment service outside the board account. Use a separate Velenie test identity and test infrastructure. Keep encrypted backups of the board data restricted to the host operator; agree how long approved conversation copies and chat history are kept.

## Private owner access and public routing

The owner connects from their own device with `ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:5195:127.0.0.1:5195 <named-admin>@<verified-vps>` and opens `http://127.0.0.1:5195/board`. Keep the local port at 5195; do not bind the forward to a public interface. In the Velenie3Bot workspace, use **Settings → Subscriptions → Add subscription → ChatGPT** from that forwarded browser. Sign in with the deployment account, then select ChatGPT for the workspace and `gpt-6.2-sol` for the check. Use `http://127.0.0.1:5195` exactly so the browser’s callback returns through the SSH forward. If the account cannot authorize direct ChatGPT usage, stop; legacy Claude Code or Codex is not a fallback. Do not paste credentials into chat.

Once the loopback checks pass, Velenie Infra supplies ARPEH Infra only the approved route: `velenie-board.arpeh.xyz` → `http://127.0.0.1:5196` **on the VPS connector host**. Keep the dedicated connector outside the `arpeh` service account. Do not send connector tokens, SSH keys or provider credentials in the routing handoff. ARPEH Infra owns the `arpeh.xyz` hostname route. Preserve the public `Host` and browser `Origin`, bypass caching and rate-limit sign-in at the edge. Do not route any public request to port 5195 or open either board port at the firewall.

## Access boundary

Create a dedicated **Velenie3Bot** workspace with **Velenie3Bot as its only project**. Give the teammate the normal workspace membership, with no extra teammate quotas or tool limits. Current sign-in **authorizes the workspace**, including its documents and any later project. A second project in that same workspace is readable by the teammate; a project in a different workspace is blocked. Do not put any unrelated projects or workspace-level material in the shared workspace. If the owner requires a project permission that remains in force after more projects are added, that is not implemented; do not invite on the assumption that it is.

## Accept before inviting

1. Run the account and worker fixtures on the VPS. The board and worker are real; the answer is simulated. Check with `ss -ltn '( sport = :5195 or sport = :5196 )'`: 5195 may listen on `127.0.0.1` and `::1`; 5196 must listen only on `127.0.0.1`. There must be no non-loopback binds. Confirm upstream `/sign-in` serves the login form with the approved host and `/api/board/me` is denied without a login:

   ```bash
   cd /opt/arpeh/current/board
   /opt/arpeh/bin/bun test src/people-accounts.integration.test.ts src/teammate-turn.integration.test.ts
   curl -fsS -H 'Host: velenie-board.arpeh.xyz' http://127.0.0.1:5196/sign-in
   test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Host: velenie-board.arpeh.xyz' http://127.0.0.1:5196/api/board/me)" = 403
   ```

2. After routing, check from outside the VPS that `https://velenie-board.arpeh.xyz/sign-in` shows the login with a valid TLS certificate, `/board` redirects a signed-out browser to sign-in, `/api/board/me` returns 403 when signed out, and the owner UI is not routed publicly. Verify it opens through the SSH forward.
3. From the private owner board, create the dedicated workspace and its sole **Velenie3Bot** project for the test bot, select the direct ChatGPT subscription and model, and enable the agent. Use **workspace folder → People → Add teammate** for a disposable login. Sign in over public HTTPS in one browser, change the temporary password, then sign in on a second browser with the new password. Verify neither can open owner settings or another workspace.
4. From the teammate browser, ask about a harmless, approved sample with a known answer. Verify the selected provider returns a complete reply in the project under the teammate's displayed name. A fixture reply, a queued turn, or a progress sentence does not count. Verify the test redeploy receipt's revision, time and health, and open the test bot link.
5. Restart the service and confirm account and chat persistence. Revoke the disposable account in **People** and confirm both browsers lose access. Revocation does not stop an already running turn; the owner can stop it separately. Record commit, Bun version, direct ChatGPT model, Linux version/architecture, hostname and each outcome, without passwords or conversation contents. Create the cofounder's account only after all checks pass.

## Capacity check away from production

A synthetic teammate turn on disposable macOS arm64 state with Bun 1.2.21 called the real ChatGPT endpoint and returned the expected answer without invoking either CLI. Observed: **154 MiB RSS at readiness (0.21 s)**, **276 MiB sampled peak summed RSS for the board and descendants**, **2.76 s** from send to a completed reply. RSS is resident process memory; this sum may count shared pages twice and polling may miss brief peaks. The figures exclude Linux, the OS, tunnel, production workload and longer or concurrent turns. There is no measured Linux minimum.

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
- **Redeploy:** Velenie owns the test deploy and health check. Start with Velenie triggering the deploy separately and publishing a read-only, cofounder-accessible test receipt. Link the receipt and the test bot from the project; the authoritative receipt shows the commit, completion time, and health and is writable only by Velenie's test deploy service. The board has no deploy shell, token, or authority to mark a deploy successful. Don't embed a production admin page or put signing secrets in a URL.
