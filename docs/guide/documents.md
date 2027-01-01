# Documents and embeds

Replaced on 1 January 2027 by:

![[../services/board.md#The tree and the pane]]

A project's documents are files in its repository: the `README.md` and the Markdown, text and `.csv` files in its `docs` folder, plus notes added on the board and files the agent published. **Documents** on the project page opens a window that lists them by their first heading, with the first lines of each.

## Reading and editing

Click a document to read it. **Edit** replaces the page with the document's own text; **Save** writes it back to the file and shows the page again. Only Markdown and text files can be edited this way, up to 2 MB.

## Embeds

A document can quote another file without copying it. Put an embed on a line of its own:

| Embed | Shows |
|---|---|
| `![[plan.md#Budget]]` | The section under the heading "Budget". |
| `![[plan.md#"exact phrase"]]` | The paragraph or list item that contains the phrase. |
| `![[src/timer.ts#L10-L20]]` | Lines 10 to 20. |
| `![[notes/meeting]]` | The whole file. `.md` is added when the name has no extension. |

An embed of a whole file starts folded under the title of the file and opens in place, in its own scrollable frame, when its header is clicked; a section, phrase or line range starts open.

Headings and phrases work in Markdown files; in code and other text files use line ranges or the whole file. Paths are relative to the document that contains the embed; `@<repository>/<path>` reads a file in one of the workspace's project repositories (see [Public documents](#public-documents)). The board reads the source each time the document opens, so an embed always shows the source's current text. Click an embed to open its source in the same reader, scrolled to the quoted lines.

An embed that cannot be resolved shows the reason in its place, for example `file not found: plan.md`.

## Public documents

A project's repository is public: on GitHub, in a release, in a printed book. It holds finished files only. A document that quotes its sources with embeds keeps its source in the private workspace, at the same path under `docs/projects/<repository>/`:

| Source in the workspace | Finished file in the repository |
|---|---|
| `docs/projects/jsx-ai/README.md` | `README.md` of the `jsx-ai` repository |
| `docs/projects/cnc-spec-book/chapters/02-frame.md` | `chapters/02-frame.md` of `cnc-spec-book` |

`<repository>` is the repository's folder name. The build replaces every embed line with a plain quote of the source's current text under one source line, such as `> cnc/cad/frame.md · Beam sizes`. The finished file starts with a one-line HTML comment saying it is built, which GitHub does not show.

In a source, an embed can point to:

| Embed | Reads |
|---|---|
| `![[../../research/frame-study.md#Result]]` | A file of the workspace, relative to the source (the workspace's own private documents). |
| `![[@cnc/cad/frame.md#Beam sizes]]` | `cad/frame.md` in the repository folder named `cnc`: a repository of one of this workspace's projects, else a folder of that name in the code folder. |

The `@<repository>/<path>` form is the only way into a repository; a relative path may not leave the workspace. The board's Documents view resolves both forms the same way. md-aio reads the relative form only.

The board builds the finished file when you save the source in the Documents view, and commits just that file in the repository. It also builds every source of the repository into the agent's checkout before each end-of-turn merge. A repository file with no source in the workspace is left alone.

In the Documents view, a repository document that has a workspace source shows a "Built from ..." line and is read-only; **Edit** opens the source.

From a terminal, in the workspace folder:

| Command | Does |
|---|---|
| `apetown docs build [workspace] [repository]` | Builds every source (or one repository's) into its repository folder. Exits 1 when an embed is broken. |
| `apetown docs check [workspace] [repository]` | Builds in memory and compares with each repository file. Exits 1 when a file is missing or stale, or an embed is broken. Writes nothing. |

Without the `apetown` command, run `bun board/src/doc-build.ts build|check [workspace] [repository]` from the arpe folder.

## Limits

Embeds read text files inside the workspaces folder, the code folder or a project's repository. They never open a folder whose name starts with a dot (such as `.git` or `.env`), a binary file or a file over 2 MB, and a link may not lead outside those folders.

## Code by name

`![[../src/file.ts#functionName]]` on a line of its own shows that function, class, constant or type from the comment above it to the end of its body, and follows it when its lines move. `#L10-L20` is for code that has no name.
