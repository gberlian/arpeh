# Board

## Workspace view

`/board/p/<workspace>` without a project opens the workspace view (`/board/w/<workspace>` redirects there): the project page's own layout, project cards on the left, the same chat on the right. A card slides into its project in place (the address gets `?project=`); the top bar's All projects link and the browser's Back slide out again.

![[../../board/src/client/workspace-legacy.js#setWorkspaceView]]

![[../../board/src/client/workspace-legacy.js#workspaceGridNode]]

On the workspace view, Decisions and Documents list every project's, grouped under its title, and Repo shows the workspace repository.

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
