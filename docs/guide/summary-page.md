# Project status page

The Result panel shows the project's status page: `.apetown/results/<project id>/index.tsx` in the workspace's private repository. It brings together live checks, delivery status and the project's apps. Each app runs as a project service and can have its own iframe on the page.

## From day one

Until the agent writes its own page, the board shows a starter in its place. It is generated each time it is opened, so it always shows the current states, and nothing is written into the repository. It shows:

- the project's title, its result line and its purpose;
- the requirements, each with its state (Works, Does not work, Not built yet, Not known) and when it last ran;
- a frame and an open link for each app service;
- the repository's files (`index.html`, `README.md`, documents in `docs`), each opening in a new tab.

## Who writes it

The project's agent starts from the board's starter and keeps the result page committed. The starter uses the TradJS client renderer for live status and requirements. To run two apps, call `serve_preview` with a stable name and start command for each. The board assigns each service a port and lists it under Services beside Workspace settings. The status endpoint supplies each service's label and URL. Images used by the status page can sit beside it.

## What the outcome shows

The Result panel opens the project's status page and uses the starter until that file exists. A page in the project repository's own `.apetown/` folder is shown only as a fallback. Open an app or file from the page itself.

## Live status

The board answers one address per project with what the project is right now, as JSON:

```
GET /api/rays/<workspace>/projects/<project>/status
```

From the summary page itself the same address is `../../status` (the page is served at `.../projects/<project>/preview/.apetown/index.html`). It reports:

| Field | What it holds |
|---|---|
| `commit` | the repository's newest commit: `short`, `hash`, `at`, `subject`, `branch` |
| `package` | `name` and `version` from `package.json`, and `published.version`: the version npm serves as latest (`null` when not published or not looked up yet; a private package is never looked up) |
| `documents` | `count` of Markdown files in the repository (ignored files left out) and the `words` in them |
| `services` | each project service and published app address, with `label`, `url`, HTTP `status`, `ok` and `ms` |
| `requirements` | `total`, `inbox`, `failing`, `passing`, `unbuilt`, `unknown`, and each card's `text`, `lane`, `state`, last `exit` and `at`. A check without a result has the state `unknown`, and a requirement that is not built has `unbuilt`; the `lane` of both stays `inbox` and they are counted there too, so a page that knows only three lanes never shows it as passing |
| `turnChecks` | the checks that ran after the agent's last turn |

The board never waits on the network for it: npm answers are kept for 30 minutes and address checks for 30 seconds, refreshed in the background, so the first call after a restart may report them as `null`. Add `?wait=1` to wait for fresh ones.

The starter fetches the status on load. To customize it, write JSX in that `index.tsx`. Apetown compiles the module for the browser, including relative imports of other `.tsx` files beside it. The default HTML shell supplies an `#app` element. To replace the shell, put an `index.html` beside it with `<script type="module" src="./index.tsx"></script>`.

```tsx
import { Fragment, h, render } from "/board/vendor/tradjs-render.js";

const response = await fetch("../../status");
if (response.ok) {
  const status = await response.json();
  render(<dl><dt>Latest commit</dt><dd>{status.commit?.subject}</dd></dl>,
    document.getElementById("app"));
}
```

A standalone app can use its own TradJS routes and run as a named project service. Apetown can show the app in the Result and link to its address from Services. Tailscale Serve is optional. With `BOARD_TAILNET=1` and a configured Tailscale client, Apetown's service manager publishes the services on the network. Teammates need access to that network.

### Checks against the status

Because the page reports what the project is, a requirement's check can often be one line against the same address:

```bash
curl -s "http://127.0.0.1:5195/api/rays/<workspace>/projects/<project>/status?wait=1" | jq -e '.services | all(.ok)'
curl -s ".../status?wait=1" | jq -e '.package.version == .package.published.version'
curl -s ".../status" | jq -e '.documents.words > 20000'
```

## Scripts

The page’s scripts and JSX modules run in the browser and can fetch live status when it loads. Scripts from other addresses never load, it may connect only to the board, and it cannot submit forms. It loads its own files from the repository plus images, media and frames from web addresses. The board frames it as its own address, so a site that allows only the board to frame it still loads inside the page. Every dot-folder in the repository other than `.apetown` stays closed to it.

## Opening it

The summary sits beside the project's brief at the top of the project. ⤢ opens it in the board's reader at full size, ↗ in a new tab, and ✎ opens the JSX or HTML source.
