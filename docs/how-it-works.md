# How ARPEH works

| Part | Does |
|---|---|
| Board | One server on this computer. Its page has a tree of workspaces, projects and requirement cards on the left, the page and chat of the selected one in the middle and the person's own agent on the right |
| Services | The owner checks local previews and linked apps on different servers. The board can transfer a running Mac preview to bgrun. Only confirmed bgrun links offer remote controls |
| Project agent | Works in the project's own chat and in a chat for each requirement card, all opened from the tree. Each chat has its own history, queue and checkout; up to three work at once and merge one at a time into the project's main branch |
| Connected apps | A teammate approves an outside app with their own login. The app then reads, through MCP, the projects that login opens, and changes nothing |
| Checks | One command per card. An independent reviewer must accept a changed command from an agent before it runs |

A request: the owner writes in the chat of a workspace, a project or a card → that agent runs a turn (a workspace agent sends the work to the projects concerned) → the board commits, merges and runs the checks → each card says Works, Does not work, Not built yet or Not known.

Claude tries the destination workspace’s preferred sign-in first. When it runs out of quota, other authorized Claude accounts get the same model and thinking level before the board tries a different model. GPT requests go directly through the destination workspace’s selected ChatGPT subscription or custom URL. A request the provider refuses before any work was done is asked once on another model; refused content is not. Chat shows which model answered and why it changed.

![[services/board.md]]

![[services-on-bgrun.md]]

## Formatting before a commit

This Mac's Arpeh checkout uses `tools/hooks` as Git's hooks directory. Prettier formats staged source files. A syntax error or a partially staged source file stops the commit. Other clones need their own Git configuration. A failed commit at the end of a chat turn does not start another turn.

![[../tools/hooks/pre-commit#L1-L17]]

## Diamond reply scan

Diamond reads each original file’s line endings once per repository revision. Each comparison gets the file counts, summary and patch from one Git process to fit the hook’s 7.5-second scan limit on Windows.

![[../tools/diamond.mjs#buildBranch]]

![[../tools/diamond.mjs#diffStats]]
