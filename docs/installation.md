# Installation and maintenance

Replaced on 1 January 2027 by:

![[../README.md]]

Follow the README for a managed install. The default install creates `~/rays/demo` and starts the local board at `http://localhost:5195/board`. The background process logs to `~/.arpe/board.log`. The installer leaves projects in place on upgrades. Stop active managed sessions before reinstalling.

![[../README.md]]

| Command | Action |
| --- | --- |
| `arpe new NAME "Mission"` | Create a starter project from the terminal. Use **+ project** in the board for the onboarding questionnaires. |
| `arpe board [NAME]` | Start the board if needed and open the board or one project. |
| `arpe open NAME` | Open the project board and start the configured agent. |
| `arpe stop NAME` | Stop that project’s managed session. |
| `arpe list` | List local projects. |
| `arpe restore` | Restart the board and resume active projects. Terminal support varies by platform. |

Use `--root` and `--port` at installation to set the project folder and board port. The environment variables `RAYS_ROOT` and `RAY_BOARD_PORT` set the same defaults. Select the agent with `--agent claude-code`, `--agent codex`, or `--agent claude-desktop`. PowerShell uses `-Root`, `-Port`, and `-Agent`. At launch, `RAY_AGENT_BIN` overrides the agent executable and `RAY_NO_BROWSER=1` prints the board URL without launching a browser. For offline development, `RAY_RUNTIME=node` explicitly selects Node.js 22.13 or newer.

To uninstall, run `bash install.sh --uninstall` or `.\install.ps1 -Uninstall` in the checkout. The default uninstall preserves your projects. It also removes the skills the board added to your skills folder, except any you changed. The explicit `--purge` or `-Purge` option permanently deletes the installer-created project folder, including your work.

The npm package is `arpeh`: `bunx arpeh` installs and starts the board, and running it again after a release upgrades it. The release notes describe publication. The portability notes cover runtime and platform differences.

![[release.md]]

![[../board/PORTABILITY.md]]

## Legacy demo

The legacy installer supports an independent static-site exercise with a passing build, a deliberately failing link check, and a manual review. From the repository on macOS or Linux:

```sh
bash install.sh --legacy --root ./my-rays --demo
cd my-rays
node tools/checks.mjs run
node tools/checks.mjs status
node tools/board.mjs serve .
```

On Windows use `.\install.ps1 -Legacy -Root '.\my-rays' -Demo`. Open the printed board URL. Repair the link in `demo/site/index.html` by changing `missing.html` to `about.html#purpose`, then run `node tools/checks.mjs run demo 2 --force` from `my-rays` and refresh the board. The check guide explains declarations, verdicts, and cooldowns.

![[../guides/checks.md]]

Use `node tools/screenshots.mjs` from the repository to capture the legacy exercise in Chrome, Chromium, or Edge. Set `CHROME_PATH` if automatic browser discovery fails. For captures of a managed install, run `node tools/capture-managed-board.mjs http://localhost:5195`.

For persistent team access on an independent installation, see Teammate accounts. For configuration and development verification, see Contributing.

![[team-accounts.md]]

![[../CONTRIBUTING.md]]
