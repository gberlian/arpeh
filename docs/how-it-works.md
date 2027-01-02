# How ARPEH works

| Part | Does |
|---|---|
| Board | One server on this computer. The sidebar lists workspaces, projects and all unarchived branches. Click **Workspaces** above the tree to see them on a full page. Workspaces and projects start expanded. Close them individually or with **Collapse all**; they stay closed after a refresh. The selected page opens in the middle. A workspace shows vision, purpose and its own repository commits. A project shows objective, purpose, branch status, work in progress, decisions that need the reader, and commits and changes. Expand the branch count to see product parts, checks and result types. Each has one scrolling column; ⋯ beside the workspace or project name opens its controls. Each entry shows all its commits and file badges, followed by one action per line. Recent changes show elapsed time; hover for the exact time. Scroll a diff over its file badge or inside the preview, or tap the badge to open it. A branch has its chat on the right. Home shows waiting decisions, chat replies and other notifications on the left, with the personal agent on the right. On workspace, project and branch pages the same conversation opens in the bottom right corner. Search all beside Find opens matching decisions, documents, branches, projects and workspaces across this board, limited to what the person can open. The button above Find opens the same private conversation from any page. Open the full personal agent for notifications in the middle and the conversation on the right, directly in the chosen Text or Voice view. |
| Services | The owner checks local previews and linked apps on different servers. Mac previews stay online through board updates. Transferring one to bgrun is optional. Only confirmed bgrun links offer remote controls |
| Project agent | Coordinates the project in the background. People write in a branch chat or to their personal agent. Each document in a project's repository also has an agent of its own: a button or a request from the personal agent starts it, and people follow its log, which has no message box. Each chat or log has its own history, queue and checkout; up to six per project work at once on a computer with 8 GB of memory (three with 4 GB, twelve with 16 GB or more) and merge one at a time into the project's main branch |
| Connected apps | A teammate approves an outside app with their own login. The app then reads, through MCP, the projects that login opens, and changes nothing |
| Branch agent | The unit of work under a project: a feature, metric or experiment with its own purpose, one document, artifact or service log on the left with the check above it, chat on the right, context, and worktree with its merge status. Above the artifact, **Edit code** opens its source for the owner and **Open in new tab** opens just the artifact. Board links and workspace Result folders follow project and branch names; renaming moves the files and keeps old links working. |
| Check | One inline command verifies the visible result against its source and any agreed limits. Earlier checks may still verify behavior without opening the artifact. An independent reviewer must accept a changed command from an agent before it runs |

A request passed from another agent also waits if other workspaces are using the available places. A direct message or urgent request bypasses this extra wait. The board counts running replies and places reserved while starting one, not the contents of those messages.

![[../board/src/harness/reply-limit.ts#admitReply]]

## Project skills

The project menu lists skills the board can give its agents. A project can override the defaults. An enabled skill supplies the instructions for a particular kind of work; it does not grant access to a workspace or a login.

![[../board/src/project-skills.ts#projectSkills]]

## Messages and work

Select words and press **Quote** to put them at the cursor in the message box. The sent message and the agent keep each quote beside its comment.

![[../board/src/chat-quote-text.ts#withQuotes]]

In the personal chat, the agent passes each clear request to its branch, even when it comes in the middle of thinking aloud. What the person is still considering stays in the conversation.

For each task the personal agent checks the destination’s remaining usage and chooses a model and effort to suit the work, unless the person named them. The board automatically finds a subscription for that model. If all matching subscriptions run out, the request waits rather than switching between Claude and GPT.

Each board keeps its notifications and unread count separate. You can still send a message to another board and open the reply there.

The board checks delegated requests even when the personal agent is busy. A request that is only queued, paused or waiting for quota stays silent. A running one without visible progress for five minutes appears in the sender’s Notifications with the original words and a link. The warning clears on progress; an answer, a failure or a stop comes back separately as a report.

![[../board/src/harness/order-watch.ts#watchView]]

When you open a branch message, the personal agent names the conversation before sending a follow-up there. Links to earlier workspace and project messages are for reading and quoting. Typing beside one keeps your message with your personal agent.

When one person wants something from another, the agent does what it can itself and passes the rest on as a message from the one who asked, not as a decision. It opens the discussion it came from; the answer stands there and the one who asked is told.

![[../board/src/harness/personal-agent.ts#passFollowUp]]

Two people write to each other privately through their personal agents, with files, a document or a task. The one who gave a task is told when it is accepted and when it is done.

A workspace can keep its way of working in `docs/how-we-work.md`; every agent there follows it with everyone.

A request: the owner writes in a branch's chat, or to their personal agent, which answers or passes the work on, or presses the button on a branch or document → that agent runs a turn (a workspace agent sends the work to the projects concerned) → the board commits, merges and runs the automatic turn checks one at a time across all chats → each branch says Works, Does not work, Not built yet or Not known.

An archived branch leaves the sidebar, checks and agent context. Nobody can message it until it is restored from **Archived branches** in its project.

A new branch: a person pastes an address or writes what it is for into the box below the project name and presses **New branch** → its chat opens and its agent prepares the name, the goal and the test → the person confirms → the agent builds and shows the result on the branch page → the person agrees to merge → it is merged into the project.

On a paired project, **Repository → Push for review** sends the local project’s committed work to the linked server. The server pulls the exact commit into its review branch, not into the live branch. The two branches and their commits are visible in Repository and in each task’s context.

A periodic review: the board collects the new messages and prompts of a project's branches → the branch that keeps the review reads them → it reports what the harness can do better.

Each branch has its own model and effort. The board tries authorized subscriptions for that model, including matching custom URLs, without switching between Claude and GPT. If none can answer, it can try a backup model from the same provider. Chat shows what changed and why. A request refused before work starts can be tried once on another model from that provider; refused content is never retried. A queued message can resume as soon as a matching subscription has quota. If the independent check reviewer runs out of quota, only the submission waits. The agent resumes from its recorded work at the reset or when subscriptions change.

![[services/board.md]]

![[services-on-bgrun.md]]

## Formatting before a commit

This Mac's Arpeh checkout uses `tools/hooks` as Git's hooks directory. Prettier formats staged source files. A syntax error or a partially staged source file stops the commit. Other clones need their own Git configuration. A failed commit at the end of a chat turn does not start another turn.

![[../tools/hooks/pre-commit#L1-L17]]

## Diamond reply scan

Diamond reads each original file’s line endings once per repository revision. Each comparison gets the file counts, summary and patch from one Git process to fit the hook’s 7.5-second scan limit on Windows.

![[../tools/diamond.mjs#buildBranch]]

![[../tools/diamond.mjs#diffStats]]
