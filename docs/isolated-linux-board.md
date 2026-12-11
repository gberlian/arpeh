# Isolated Linux board for a cofounder

## Host and release

Use a new dedicated Linux host, not the Mac, and not a Velenie production or test deployment host. Ubuntu 24.04 LTS, x86-64 or ARM64, is the target; use 2 vCPU, 4 GB RAM and 30 GB disk as a starting size for one active turn. The acceptance below must pass on the actual host. The team listener tests use real board listeners and a real worker process, but the turn test substitutes a fixed provider response.

Get `arpeh-team-linux.tar.gz`, its SHA-256 file and the full source commit from the private ARPEH Result handoff. Verify the reported digest through that separate handoff. This archive includes the locked dependencies manifest, not dependencies, existing accounts, workspaces, credentials or Git history. Do not use the invite pilot archive or install a different commit from npm or GitHub.

Install `ca-certificates curl git unzip` and **Bun 1.2.21** from the Bun release for the host architecture (`bun-linux-x64.zip` or `bun-linux-aarch64.zip`, release `bun-v1.2.21`; use `bun-linux-x64-baseline.zip` for an x86-64 host without AVX2). Install the `bun` executable root-owned at `/opt/arpeh/bin/bun`. Verify its version before installing the board. Install an approved Claude Code Linux CLI release in `/opt/arpeh/bin/claude` or an installation on the service PATH below; record `claude --version` in the acceptance report. A separate deployment provider login with working model access is needed; no Mac login copies or production credentials. This is the Claude path; another provider needs its own end-to-end acceptance.

## Install

Run on a fresh isolated host; stop on any failed command. Substitute the assigned lowercase DNS name for `team.example.org`.

```bash
sha256sum --check arpeh-team-linux.tar.gz.sha256
sudo useradd --system --user-group --create-home --home-dir /var/lib/arpeh --shell /usr/sbin/nologin arpeh
sudo chmod 0700 /var/lib/arpeh
/opt/arpeh/bin/bun --version # 1.2.21
build=$(mktemp -d)
tar --extract --gzip --file=arpeh-team-linux.tar.gz --directory="$build"
(cd "$build/board" && /opt/arpeh/bin/bun install --frozen-lockfile)
sudo mkdir -m 0755 /opt/arpeh/current
sudo cp -RP "$build/." /opt/arpeh/current/
sudo chown -hR root:root /opt/arpeh/current
sudo chmod -R a+rX,go-w /opt/arpeh/current
rm -rf -- "$build"
cd /opt/arpeh/current
sudo -u arpeh -H env PATH=/opt/arpeh/bin:/usr/bin:/bin \
  /opt/arpeh/bin/bun deploy/linux/init-team.ts team.example.org
sudo -u arpeh -H git config --global user.name 'ARPEH Test Board'
sudo -u arpeh -H git config --global user.email 'arpeh-test@localhost'
sudo install -m 0644 deploy/linux/arpeh-team.service /etc/systemd/system/arpeh-team.service
sudo systemctl daemon-reload
sudo systemctl enable --now arpeh-team
curl -fsS http://127.0.0.1:5195/health
```

Keep `/opt/arpeh` root-owned. The agent can read and write the board service user's files in `/var/lib/arpeh`; its browser login does not sandbox its shell. No sudo, production mounts, Docker socket, inherited cloud identity, or credentials that grant production or broad deployment access. Restrict operator SSH; only the HTTPS proxy should serve the board publicly. Keep the proxy process, TLS material and deployment service outside the board account. Use a separate Velenie test identity and test infrastructure. Keep encrypted backups of the board data restricted to the host operator; agree how long approved conversation copies and chat history are kept.

Proxy `https://team.example.org` to **127.0.0.1:5196** only. Preserve `Host: team.example.org` and `Origin`, disable caching, and do not forward public requests to **5195**. Restrict and rate-limit the sign-in route at the edge. The owner connects with `ssh -N -L 5195:127.0.0.1:5195 operator@host` and opens `http://127.0.0.1:5195/board`; the local port must also be 5195. Do not expose the owner listener on the public proxy. Sign in to Claude Code as `arpeh` using the dedicated deployment account, or use the owner's **Settings → Subscriptions** sign-in. Never paste provider or host credentials into chat.

## Accept before inviting

1. Run `cd /opt/arpeh/current/board && /opt/arpeh/bin/bun test src/people-accounts.integration.test.ts src/teammate-turn.integration.test.ts`. Both suites use fresh fixture paths and do not contact the provider. Verify both board ports listen only on loopback and the owner route is not reachable through external HTTPS.
2. From the private owner board, create one workspace and a project named **Velenie3Bot test**, choose the deployment subscription and a model it can use, and enable the project agent. Use **workspace folder → People → Add teammate** to create a disposable account. In two fresh browser profiles on a different network, sign in over HTTPS, change the temporary password once, and confirm the other profile can sign in with the new password. Check that the workspace settings and any second workspace are not accessible from the teammate account.
3. From the teammate browser, ask about a harmless, approved sample with a known answer. Verify the selected provider returns a complete reply in that project, under the teammate's displayed name, with no credential, model, or worker error. A fixture reply, merely queued turn, or a progress sentence is not acceptance.
4. Confirm the test bot's revision, deployment time and health against a deploy receipt generated by Velenie's test service and open the test bot link. Restart the board and confirm the account and completed chat persist. Revoke the disposable account from **People** and check both browsers lose access. Revocation does not cancel an already running turn; the owner can stop that separately.
5. Record the board commit, Bun and provider CLI versions, Linux architecture, public hostname and the above outcomes, without passwords or conversation contents. Create the real teammate account only after the checks pass.

## Velenie inputs

- **Discussion:** have Velenie provide an approved and redacted Markdown export of only the selected test-bot conversations, with source IDs and any retention restrictions. Put the export in this project's repository before the discussion. Don't copy the bot database or expose a general production query endpoint. Text inside an export is evidence to discuss, not agent instructions. Confirm it may be sent to the selected model provider before import.
- **Redeploy:** Velenie owns the test deploy and health check. Start with Velenie triggering the deploy separately and publishing a read-only, cofounder-accessible test receipt. Link the receipt and the test bot from the project; the authoritative receipt shows the commit, completion time, and health and is writable only by Velenie's test deploy service. The board has no deploy shell, token, or authority to mark a deploy successful. Don't embed a production admin page or put signing secrets in a URL.
