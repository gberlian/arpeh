<p align="center">
  <img src="docs/branding/apetown-sun.svg" width="160" alt="ARPEH sun">
</p>

# ARPEH

**Agentic Results-driven Purpose-oriented Execution Harness: a local board where you describe what a project must deliver and lead Claude or ChatGPT agents to it.**

Describe a goal in a project. Open its branch to talk to the agent, see the result and inspect the check that tests it. For example, a release branch can show the version in the repository beside the one people can install, and fail if they differ.

## How it works

- A **workspace** groups projects, decisions and documents. The personal agent in the corner can discuss work across the workspaces you can open.
- A **project** has its own repository and lists its branches and recent changes. Its agent coordinates the work. The project menu controls which **skills** are available.
- A **branch** is one requirement with its own chat and working copy. For a new branch, confirm the goal and test before work begins. Review the result before approving the merge.
- A **check** shows the action, expected result and evidence. Open **Script and runs** to see the command and earlier results. An older branch may show only a history chart until its own page is built.

## Quick start

With [Bun](https://bun.sh) and Git installed:

```sh
bunx arpeh
```

This installs the board into `~/.arpe`, starts it and opens `http://localhost:5195/board`. `npx arpeh` does the same with Node 18 or later (it needs `curl` and `unzip` to fetch Bun). Run it again after a new release to upgrade; workspaces are kept.

## Run on a server

These steps are written so that a person or their agent can follow them on a fresh Linux host. The board listens on loopback only; nothing is public until you route a hostname to it in step 5.

1. Install the tools and Bun:

   ```sh
   sudo apt-get install -y git curl unzip
   curl -fsSL https://bun.sh/install | bash && export PATH="$HOME/.bun/bin:$PATH"
   ```

2. Install and start the board (set `RAY_BOARD_PORT` for a port other than 5195):

   ```sh
   bunx --bun arpeh --no-open
   ```

   It prints `PASS install: http://localhost:5195/board`.

3. Create a workspace:

   ```sh
   ~/.arpe/bin/arpeh new NAME "What this workspace is for"
   ```

   Its page is `/board/p/NAME` and its files are in `~/rays/NAME`.

4. Open the board from your own device through SSH and connect an AI account:

   ```sh
   ssh -N -L 127.0.0.1:5195:127.0.0.1:5195 USER@SERVER
   ```

   Open `http://127.0.0.1:5195/board/p/NAME`, choose **Connect AI**, sign in to Claude or ChatGPT (or choose **Custom URL** and enter the address and key of a relay that is already signed in), then add a project with **+**.

5. Teammate logins (optional). Add this to `~/.arpe/settings.json`, with a free port and your hostname:

   ```json
   "publicBoard": { "port": 5196, "host": "team.example.org", "teamAccounts": true }
   ```

   Restart the board (step 6) and route `https://team.example.org` to `http://127.0.0.1:5196` with your HTTPS proxy or tunnel; it must set `X-Forwarded-Proto`. Never route the owner port 5195. Then on the board: workspace folder → **People** → **Add teammate**; they sign in at `https://team.example.org/sign-in`.

6. Restart, or start after a reboot:

   ```sh
   ~/.arpe/bin/arpeh stop; RAY_NO_BROWSER=1 ~/.arpe/bin/arpeh board
   ```

## Install from a checkout

### macOS or Linux

You need Git, Bash, `curl`, and `unzip`. The installer uses Bun and sets up the local board.

```sh
git clone https://github.com/gberlian/apetown.git
cd apetown
bash install.sh
export PATH="$HOME/.arpe/bin:$PATH"
```

Run the `export` in your current terminal if `apetown` is unavailable after install. The executable is inside `~/.arpe/bin`. Open a new terminal to pick up a PATH entry installed in your shell profile.

### Windows

Use Git and PowerShell 5.1 or later.

```powershell
git clone https://github.com/gberlian/apetown.git
cd apetown
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

Open a new terminal for the `apetown` command. `arpe` is also available as an alias on both platforms.

### Create a project and an agent

1. Open the [local board](http://localhost:5195/board) or run `apetown board`.
2. Choose **New workspace** and describe what you want to build. The purpose and reply language are under **More options**.
3. Create a project and type a requirement or paste a repository URL into its branch box.
4. In the branch chat, confirm or correct the proposed goal and test. Look at the result and check before agreeing to merge.
5. Return to the branch from the sidebar to see the saved conversation. Use the workspace page for decisions and documents.

Resetting a chat clears its conversation. Its context file, project cards, and saved evidence stay available.

## Local files and commands

`~/rays` is the default workspace root. Workspace vision and purpose live in `GOALS.md`. Projects, task validators, and their evidence live under `.board/projects/`. The project branches, conversations, and turn traces are under the workspace's local Git and chat state. Open **Review changes** in a chat to inspect a committed change.

| Command | What it does |
| --- | --- |
| `apetown board` | Open the local workspace list. |
| `apetown board NAME` | Open a workspace directly. |
| `apetown list` | List local workspaces. |
| `apetown stop` | Stop the local board. |
| `apetown restore` | Restore the local board and managed sessions. |

## Troubleshooting

- If the terminal cannot find `apetown`, reopen it or export the bin directory as shown in Quick start.
- If a preview fails to load, open **Services** and inspect its status and logs.
- If the default board port is in use, install with `--port PORT` on Bash or `-Port PORT` on PowerShell. Open the URL printed by the installer.
- To uninstall while keeping your workspaces, run `bash install.sh --uninstall` or `.\install.ps1 -Uninstall`.

## License

ARPEH is released under the [MIT license](LICENSE).
