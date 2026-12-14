# Owner onboarding in the portable board

Start the managed board using `arpe board` or the packaged `npx` entry point. In Projects, choose **+ project**, enter a name and optionally existing vision, purpose or roles, and create it. The board normalizes the name to a lowercase-hyphen slug and opens that exact project URL with its first questionnaire. Reserved names, paths and traversal are rejected. The legacy `arpe new NAME "MISSION"` and `arpe new NAME --from TEMPLATE` remain unchanged.

1. **Project onboarding:** answer vision, purpose, roles, rules, off-limits work, preferred and disliked writing examples, collaborators, completion criteria and the first concrete result. Vision, purpose, roles and first result are required. Answers are saved as a structured decision answer and individual dated Markdown insights. The corresponding blank RPM fields in `GOALS.md` are filled; existing nonblank owner fields and insights are retained.
2. **Domain discovery:** choose the domain and region, existing sources, constraints, unknowns and one research direction (source inventory, landscape mapping or evidence gaps). The scope and direction are owner-selected. The board creates an additional RPM result with three planned cards, named evidence requirements and a manual Check. All proof and check placeholders are unverified. No agent, network research, purchase, job queue or paid service starts from either questionnaire.
3. Review the result and insights. When ready, explicitly run `arpe open PROJECT-SLUG` in a terminal. This starts the already installed CLI selected by the existing managed settings, in the project directory. Claude Desktop users receive the existing manual-open instruction. Neither the board nor the installer logs in to a provider or changes billing settings. The project contains portable agent instructions for reading the saved context.

## Storage and retry

For a project `example`, the owner page is `/board/p/example?decision=project-onboarding-v1`. The two reserved IDs are `project-onboarding-v1` and `domain-discovery-v1`. They live in `decisions/pending/` as JSON, with matching `.answer.json` files. Creation returns `{ok, ray, decision, href}`. The next decision ID is returned by the successful answer API. Questionnaires are owner-only and immutable once answered; an identical normalized submission is accepted again, but a changed submission returns HTTP 409. Legacy single-choice decisions retain their previous format and behavior.

Answers are published atomically before applying insights and goals. If application fails, the response explicitly says that the answer was saved. Reopen the project or its decision inbox and use **Retry saved answers**, or resend the identical `answers` object to the owner answer API. Dated insight names, stable decision IDs, an atomic GOALS rewrite, a research-block marker and `.applied` receipts prevent duplicate materialization. A receipt means the answers were applied, not that research was completed. Owner-edited nonblank fields and existing insight files are never replaced. Do not edit or delete the stable IDs, receipts, or research marker while an application is incomplete. Local files are the source of truth; there is no external transaction or relay.

A project is staged in a hidden temporary directory before publication. A process killed during staging may leave an ignored `.onboarding-*` directory at the project root; after verifying it is not in use, it can be removed manually. Retrying creation for an existing onboarding project returns its original decision without overwriting content; an existing legacy project is not adopted. Writes reject redirected project, decision and insight directories. As with the existing local RPM editor, concurrent external filesystem editors are not globally locked; avoid editing the same file while submitting an answer.

## Offline verification

From the kit root, with Node 22.13+ already installed:

```sh
node --experimental-strip-types --disable-warning=ExperimentalWarning --test test/onboarding-flow.test.mjs
RAY_RUNTIME=node bash test/clean-install.sh
bash test/no-private.sh
node scripts/pack-check.mjs
```

On Windows, use the same Node test command, set `$env:RAY_RUNTIME='node'`, and use `test/clean-install.ps1` and `test/no-private.ps1`. No dependencies are downloaded by the onboarding tests; they use a temporary home, a local listener, and a fake agent executable. On an existing installation, stop managed sessions and reinstall explicitly before testing a changed source tree. The packaged version is bumped to trigger the normal managed upgrade path.

For optional browser verification, set `RAY_TEST_BROWSER_BIN` to an existing Chromium executable and rerun the onboarding test. The browser must permit local loopback navigation.
