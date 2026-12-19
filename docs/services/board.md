# Board

## Workspace view

`/board/p/<workspace>` without a project opens the workspace view (`/board/w/<workspace>` redirects there): the project page's own layout, project cards on the left, the same chat on the right. A card slides into its project in place (the address gets `?project=`); the top bar's All projects link and the browser's Back slide out again.

![[../../board/src/client/workspace-legacy.js#setWorkspaceView]]

![[../../board/src/client/workspace-legacy.js#workspaceGridNode]]

On the workspace view, Decisions and Documents list every project's, grouped under its title. The folder path in the top bar is the open project's repository folder (the workspace folder on the workspace view) and opens its Repository window: remote, Pull, Push, branch and commits. Services and People are tabs of workspace Settings. The workspace view's cards and groups are TSX:

![[../../board/src/client/workspace-view.tsx#WorkspaceGrid]]

A card shows the working light, title, last activity, purpose, requirement counts (failing, passing, inbox), decisions waiting, documents, up to two failing requirements and the first line of the last reply.

![[../../board/src/client/workspace-view.tsx#cardFacts]]

The workspace chat is separate from the project chats: it holds only the messages sent from the workspace view and their replies. A message sent there is saved in its project's chat marked `via: "workspace"`. The time under each reply opens that turn's details (its steps and tools) from the project chat that answered it.

![[../../board/src/harness/project-chats.ts#workspaceFeed]]

![[../../board/src/client/workspace-view.tsx#workspaceGroups]]

![[../../board/src/client/workspace-view.tsx#feedChat]]


![[../../board/src/client/workspace-legacy.js#workspaceGroupNodes]]

The picker inside the message box shows Auto or the project chosen by hand.

![[../../board/src/client/workspace-legacy.js#paintWorkspaceTarget]]

A message without a chosen project is routed: a project named in the message wins; otherwise the workspace's model picks one from each project's title, purpose, expectations, newest cards and last reply; if the model fails, the project sharing the most words wins. The message then goes to that project's own chat.

![[../../board/src/workspace-chat.ts#handleWorkspaceChat]]

![[../../board/src/workspace-chat.ts#namedProject]]

![[../../board/src/workspace-chat.ts#modelRoute]]

![[../../board/src/workspace-chat.ts#scoreProjects]]

## Subscription usage

The Subscriptions window reads each signed-in subscription's 5-hour and weekly use with its reset time; Refresh usage asks again (Claude: a one-word reply on that subscription, at most once a minute; ChatGPT: its usage address).

![[../../board/src/harness/claude-code.ts#probeClaudeCodeQuotaOf]]

![[../../board/src/harness/chatgpt-usage.ts#chatGPTUsageIn]]

![[../../board/src/harness/subscription-usage.ts#subscriptionUsage]]

## Subscriptions in workspace Settings

The Subscriptions tab lists every subscription with its own 5-hour and weekly use; **+ Add subscription** signs in another one in place, **Remove** drops one.

![[../../board/src/client/subscription-usage.tsx#WorkspaceSubscriptionList]]

![[../../board/src/client/subscription-usage.tsx#usageLines]]

Each reading runs on the subscription it is for, also inside the board's own process, which is pinned to one sign-in:

![[../../board/src/harness/claude-code.ts#probeClaudeCodeQuotaOf]]
