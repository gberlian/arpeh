# Board

## Workspace page

Switching workspace opens `/board/w/<workspace>`: projects on the left (agent light, failing / passing / inbox counts, Open, Result, Message), one chat in the middle.

![[../../board/src/workspace-page.ts#workspaceHomePage]]

The chat shows the newest turns of every project's chat, oldest first.

![[../../board/src/harness/project-chats.ts#workspaceFeed]]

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
