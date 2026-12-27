<p align="center">
  <img src="docs/branding/apetown-sun.svg" width="160" alt="ARPEH sun">
</p>

# ARPEH

**Agentic Results-driven Purpose-oriented Execution Harness: a local board where you describe what a project must deliver and lead Claude or ChatGPT agents to it.**

Add a task in your own words. ARPEH writes and runs a validation. Each project has one repository and one agent: you talk to the agent in its chat, and after every turn the board runs the project's checks again.

## How it works

```mermaid
flowchart LR
    Owner[You] --> Inbox[Project inbox]
    Inbox --> Check[Board writes and runs validation]
    Check -->|Missing or incorrect| Failing[Failing]
    Owner -->|Message| Agent[Project agent]
    Agent -->|Turn ends: branch merged, checks run| Check
    Check -->|Evidence passes| Passing[Passing]
```

A **workspace** is the local folder you open on the board. Its vision, purpose, and settings apply across its projects. Select a project beneath the workspace description to see its objective, preview, and requirements. Open a requirement to read its last check output, inspect the validation script, or run the check again.

Click the workspace or project text to edit it in place. Every project gets its own Git repository and, when the workspace has an AI account, its own agent. The sidebar follows the selected project. **Code** shows the project's commits and opens their diffs. **Documents** shows excerpts and opens the full document when clicked. You can add decisions and skills directly from their tabs. The workspace header opens **Services** with status and logs.

The project preview identifies its source. A live service can supply the preview for an app. A document can render from a published Markdown path in the repository, so changes to that file show up after delivery. The agent works in its own checkout, on its own branch, and merges that branch itself: at the end of every turn the board commits the work, rebases it onto the main branch and fast-forwards main, so the change shows up in your folder at once. If your own uncommitted edits touch the same files, or main cannot fast-forward, it says so in one line and tries again after the next turn.

An **agent** is the project's chat in the sidebar, one per project. At creation you can set a role, custom system prompt, opening message, model, and which documents and skills load into its context. That context is one Markdown file per chat: open it from the chat to read or edit it, and the agent receives it as a single message at the start of each turn.

The agent works only when you send it a message; the board never starts a turn by itself. When a turn ends, the board runs every check of the project and shows the results on each card and in the project's last-turn line. A failing check is there for you to read, not a reason to spend another turn.

**Skills** add abilities to an agent and are switched on per project from **Skills** in the project's ⋯ menu. Handing long research or side jobs to ChatGPT is one such skill: install it when you want it. The board itself never hands work off.

A **task** starts in Inbox. A missing deliverable moves to Failing once the board has a runnable validation and evidence of what failed. When the project has a repository, the board commits the requirement as Markdown under `.apetown/requirements/` and the agent can use `git show` to read that change and open the saved validator before working. If the board needs more detail to write a check, it shows the problem in Inbox. Passing identifies the commit where the check succeeded.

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
3. Select **+** next to the projects to create one. Add tasks as short text in its Inbox.
4. Open **Chat** for the project's agent and send it a message. When its turn ends, its branch is merged and the project's checks run again.
5. Open a card to read its validator and the last output. Open the corresponding chat if you need to see its model steps, tool calls, or branch changes.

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
