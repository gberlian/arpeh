# How ARPEH works

| Part | Does |
|---|---|
| Board | One server on this computer. Its page has a tree of workspaces, projects and requirement cards on the left, and the chat and tabs of the selected one on the right |
| Services | The owner checks local previews and linked server apps. The board can transfer a running Mac preview to bgrun. Only confirmed bgrun links offer remote controls |
| Project agent | Works in the project's chat, which has General and any number of named topics, each about a requirement card or none. Each topic has its own history, queue and checkout; up to three work at once and merge one at a time into the project's main branch |
| Checks | One bash command per requirement card, run after every turn |

A request: the owner writes in the chat of a workspace, a project or a card → that agent runs a turn (a workspace agent sends the work to the projects concerned) → the board commits, merges and runs the checks → cards move between Inbox, Failing and Passing.

![[services/board.md]]

![[services-on-bgrun.md]]

## Formatting before a commit

This Mac's Arpeh checkout uses `tools/hooks` as Git's hooks directory. Prettier formats staged source files. A syntax error or a partially staged source file stops the commit. Other clones need their own Git configuration. A failed commit at the end of a chat turn does not start another turn.

![[../tools/hooks/pre-commit#L1-L17]]

## Diamond reply scan

Diamond reads each original file’s line endings once per repository revision. Each comparison gets the file counts, summary and patch from one Git process to fit the hook’s 7.5-second scan limit on Windows.

![[../tools/diamond.mjs#buildBranch]]

![[../tools/diamond.mjs#diffStats]]
