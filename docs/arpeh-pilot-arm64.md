# ARPEH pilot on Apple Silicon

## Build to copy

- Commit `e5abcca4a62079a5352cbb4af3bfaad518ae7d0c`.
- Copy `arpeh-pilot.tar.gz`, `arpeh-pilot.tar.gz.sha256` and `pilot-guest-smoke.sh` from the private ARPEH Result or have Infra copy them into the VM. Don't mount the host folder.
- The archive contains tracked board source, its dependency lockfile and install helpers; no Git history, workspace or project state, provider profiles, credentials, transcripts or installed dependencies. The app retains a host name in an example field, not a configured address. The archive was checked for state paths and common credential formats.

## Clean ARM64 VM

Use Ubuntu 24.04 LTS ARM64 (`uname -m` → `aarch64`), a non-root service user, no host mounts, forwarded SSH agent, Docker socket or inherited credentials. Start with 2 vCPU, 4 GiB RAM and 30 GiB disk; this is an estimate for one turn at a time. Install Bash, Git, curl, CA certificates, unzip and Bun. Start with Bun 1.2.21 and record `bun --revision`; the same version number runs on the Mac, but the Linux build has not been tested. Do not use the Node fallback. Use the chosen provider's supported Linux ARM64 CLI and a fresh pilot sign-in for agent turns. For Claude Code, put `claude` on the board service user's PATH and confirm the sign-in there. No provider account is needed for the listener smoke. Chromium is needed only for PDF generation or browser automation, not for the pilot chat.

```bash
sha256sum -c arpeh-pilot.tar.gz.sha256
mkdir arpeh-pilot && tar -xzf arpeh-pilot.tar.gz -C arpeh-pilot
mkdir -p arpeh-pilot/arpeh/scripts
install -m 700 pilot-guest-smoke.sh arpeh-pilot/arpeh/scripts/pilot-guest-smoke.sh
cd arpeh-pilot/arpeh
bun install --cwd board --frozen-lockfile
bun run --cwd board check:client
bash scripts/pilot-guest-smoke.sh
```

The smoke uses a temporary home, board data and two loopback ports (5965/5966), sends no agent turn, and deletes its fixture state. It checks the private gate, anonymous and owner-route refusal, a single-use invite, access to only the invited workspace and revocation.

## Wire the real pilot

1. Run `bash install.sh --root "$HOME/pilot-workspaces" --port 5195 --agent claude-code` after the pinned Bun is on PATH. The installer creates fresh settings and starts the owner board. If using another provider, confirm the matching setup before sending a real invite. Verify the installed dependency lockfile matches the archive.
2. Add `"publicBoard": {"host":"<pilot-hostname>","port":5196}` to the new `~/.arpe/settings.json` and restart the isolated board. Both ports bind to loopback. Access 5195 locally or through owner-only SSH port forwarding. Route the dedicated HTTPS hostname only to VM loopback port **5196**, preserving the incoming `Host` header. If the tunnel is outside the VM, use a private relay to that port only; never expose or forward 5195 to the public proxy. Don't log `/join/` paths or cookies. Keep tunnel credentials out of the project and agent account.
3. From outside the Mac, `/` should show **Private board** and `/board` and `/api/rays/velenie-test/projects` should return **403** before signing in. Invite a throwaway guest. Accept once in a clean browser, confirm **Velenie Test** and the invited name, reload the invite in another private window (it should be unusable), try another workspace and owner settings (neither accessible), then remove the guest and confirm access ends. Confirm the owner port is not reachable externally. The VM's contents are available to its agent; this HTTP test is not a process sandbox.
4. Only after the clean ARM64 smoke, the external HTTPS test and one complete guest agent reply: invite the cofounder. Infra alone handles a reviewed deployment to the separate Mac test bot. Do not import prod or staging data or credentials.
