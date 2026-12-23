# How ARPEH works

| Part | Does |
|---|---|
| Board | One server on this computer: workspaces, projects, chats, requirement cards, Results, subscriptions |
| Services | The owner checks local previews and linked server apps. The board can transfer a running Mac preview to bgrun. Only confirmed bgrun links offer remote controls |
| Project agent | One chat per project, working in its own checkout and merging into the project's main branch |
| Checks | One bash command per requirement card, run after every turn |

A request: the owner writes on the workspace page → the board picks the project → that project's agent runs a turn → the board commits, merges and runs the checks → cards move between Inbox, Failing and Passing.

![[services/board.md]]

![[services-on-bgrun.md]]
