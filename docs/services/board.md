# Board

## Home

A clean installation opens the Welcome to Arpeh project on Home. The example fills the draft without sending it. Connect a subscription, review the message and choose Send to continue in the project. Once setup is complete, Home opens with the notification stream on the left and the personal conversation on the right. **Workspaces & settings** jumps to recent workspaces and board controls below them. On a phone the stream opens first. **Chat** and the bell switch views without dropping a draft.

![[../../board/src/client/home.tsx#mountHome]]

**All** puts pending questions, recent chat replies and personal notices in time order. **Decisions** and **Chat replies** narrow the stream. Decisions already answered, assigned elsewhere or left for review after a choice was made do not appear as new questions. The sidebar and Home use the same chat snapshot and read marks. Opening a reply takes the reader to that turn. Looking at the stream does not mark a chat read or send an alert for an old reply.

![[../../board/src/notices.ts#homeActivity]]

![[../../board/src/board-tree.ts#homeReplies]]

![[../../board/src/client/notices.tsx#watchNotices]]

![[../../board/src/welcome.ts#startWelcome]]

![[../../board/src/welcome.ts#welcomeState]]

![[../../board/src/client/welcome.ts#mountWelcome]]

On Home, a new chat message or reply moves its workspace up the recent list, just like a change to its goals, readme or latest handover. The board already reads each chat to count running turns, so it needs no second pass.

![[../../board/src/harness/project-chats.ts#workspaceTurnActivity]]

![[../../board/src/projects-api.ts#withRunningTurns]]

Recent workspaces shows “now” for the first minute, then the nearest minute up to an hour.

![[../../board/src/client/page-shared.js#ago]]

## The tree and the pane

**Workspaces** above the tree opens [All workspaces](/board/workspaces). It lists every workspace, project and unarchived task the reader can open, including projects with no tasks and workspaces with no projects. Filter by name or task text, or hide tasks for a shorter project list. The page and the sidebar share one permission-filtered request. Filtering the page leaves sidebar folds alone.

![[../../board/src/projects-page.ts#workspacesPage]]

![[../../board/src/client/workspace-directory.tsx#mountDirectory]]

**Collapse all** beside Workspaces closes every workspace and project without leaving the current page. It clears Find and turns into **Expand all**. Workspaces and projects start expanded. The sidebar remembers which ones you collapse or reopen in this browser, even after a refresh. A direct link still shows its project or branch without changing that choice. **Find** can show matching projects without changing that choice. Under each project it shows every branch except archived ones, including branches with no messages. No status groups, document folders, message lists or other chats appear there. A light means work is in progress; a number counts new replies. Reading a reply clears its badge, not the branch. Returning to the same branch opens its chat again. A click opens that item without loading the page again, in another workspace too: its page fills the room beside the tree, and the person's own agent stays in the bottom right corner. A document opens beside the workspace's page. People write to their own agent and in the chat of a branch; the other pages are for reading, quoting and pressing buttons. The edge of a branch's chat can be dragged, and the browser remembers the width. Up to 900 pixels wide the personal agent opens in place of the page. On a phone the same round button opens it, ☰ opens the tree as a drawer, and the arrow at its foot opens the personal settings.

**Search all** beside Find, or ⌘ K / Ctrl K, searches this board. Type in Find to filter the tree, then press Enter to search that phrase across the workspaces you can open. Results name the workspace and project. Each link opens the original in a new tab, keeping the list and anything you were writing in the first tab. On a phone, open ☰ first.

![[../../board/src/client/global-search.tsx#mountSearch]]

The board searches on submission, not on every keystroke. It matches a literal phrase ignoring case and differences in whitespace. It reads the current workspace list, active branches, decision questions, options and latest answers, workspace documents, project text files and notes. It returns an excerpt per item. A workspace item has no project label. This does not search chats or other boards.

The text of repository and workspace documents stays in memory, ready to match. Each search checks access to every file again and reads only the files that changed. The board prepares this text shortly after it starts.

![[../../board/src/board-search.ts#searchSource]]

![[../../board/src/board-search.ts#searchBoard]]

![[../../board/src/board-search.ts#searchCollector]]

A project-only teammate has **Search** in the project header instead. Only that project's allowed documents and requirements are searched. This request, like all their project requests, goes through the isolated account handler.

A requirement has a short name of two to four words, which the tree shows. Its page has the name first and the full words under it. The agent that adds a requirement names it, or the check writer does; a person can change the name on the page. The board names the ones without:

![[../../board/src/board-tasks.ts#requirementName]]

![[../../board/src/board-validator.ts#nameRequirements]]

![[../../board/src/board-validator.ts#nameEveryRequirement]]

Each item has one page without tabs. Sections and links appear only when there is something in them.

A workspace shows **Vision** and **Purpose**, then commits from the workspace repository, not activity from its projects. A project's **Objective** and **Purpose** precede its own commits and recent changes. Both pages have one scrolling column, including on a phone. **Older commits** continues the same list. Selecting a commit opens its diff over the page. The file badges under it preview that file’s changes on hover or keyboard focus. Scroll over the badge or the preview, even while the patch loads. Click or tap a badge for the file diff. Select an underlined time to open the activity behind a change.

**⋯** beside the workspace name opens the workspace's decisions, documents, running work, projects and tools. **⋯** beside the project name opens the project’s branch cards, running work, counts, repository, services and files. Branches also open directly from the tree.

A branch is one page too. Its name, state and merge status stand on top, with **Improve** and a ⋯ menu that holds **Copy reference**, **Open in new tab** and **Delete**. Under the name stands its goal, then its test in plain words, then its document, artifact or service logs filling the rest of the left pane. Its chat stays on the right where both fit. **Script and runs** opens a window with the command, its output, the run history, **Run check** and the worktree. **What changed** beside it opens a window with what the branch's own replies did, and stands there once they did something. A failing check shows its reason under the test. Descriptions show up to ten lines before offering **Show all**. The chat stands to the right and shows what each reply changed. **Skills** is in the project's ⋯ menu.

The log belongs to the current repository. A workspace's private log is only available to its owner. A project reads the main branch, including commits made outside chat. Commits already grouped with their reply appear just once.

![[../../board/src/client/page-history.tsx#pageHistory]]

![[../../board/src/client/page-history.tsx#withCommits]]

Git paths are read together for each page and separately for commits attached to replies, which can predate that page. A preview reads only the selected path in the selected commit. A rename appears as the old path removed and the new path added.

![[../../board/src/repos-tab.ts#historyLog]]

![[../../board/src/client/overview-parts.tsx#commitLine]]

![[../../board/src/client/file-diffs.tsx#watchFileDiffs]]

![[../../board/src/client/overview-parts.tsx#historyTime]]

![[../../board/src/client/workspace-legacy.tsx#syncWorkspaceMenu]]

![[../../board/src/history-diff.ts#historyDiff]]

![[../../board/src/client/workspace-legacy.tsx#changedNode]]

A workspace has no chat beside it, so a decision, a document or the details of a change open there. Its edge can be dragged, and the browser remembers the width. **Expand** lets it fill the page: a document of a project's repository then opens as its own page with its agent's log, and any other document gets an address of its own. On a project or a branch, or where the page has less than 860 pixels, it opens in a window over the page. Unsaved words are never dropped without asking:

![[../../board/src/client/workspace-legacy.tsx#paintDock]]

![[../../board/src/client/workspace-legacy.tsx#expandPanel]]

![[../../board/src/client/workspace-legacy.tsx#dropsEdits]]

Documents and decisions belong to the workspace. **Add note** and **New decision** stand in its Documents and Decisions windows. A login limited to one project has no workspace page, so it still finds the documents on the project.

A full list opens over the page; closing it returns to the same place:

![[../../board/src/client/workspace-legacy.tsx#openList]]

![[../../board/src/client/workspace-legacy.tsx#closeList]]

![[../../board/src/client/workspace-legacy.tsx#drawOwnList]]

![[../../board/src/client/workspace-legacy.tsx#paneFits]]

![[../../board/src/client/workspace-legacy.tsx#tabStands]]

![[../../board/src/client/workspace-legacy.tsx#tabHolds]]

![[../../board/src/client/workspace-legacy.tsx#loadTabFacts]]

![[../../board/src/client/workspace-legacy.tsx#shownPane]]

**⋯** beside the workspace name opens both grids. **Needs you** counts only unanswered questions, not choices an agent already took. Each grid scrolls independently. Selecting another tile replaces the contents of the same pane.

![[../../board/src/client/workspace-legacy.tsx#workspaceRecords]]

![[../../board/src/client/overview-parts.tsx#WorkspaceRecords]]

Who is working and what changed:

![[../../board/src/client/workspace-legacy.tsx#workingNode]]

![[../../board/src/harness/project-chats.ts#projectReplies]]

In addition to Git history, What changed shows up to 40 recent replies that brought commits or have actions under them in the chat, never the message text. Each row shows all its commits, file badges and actions inline:

![[../../board/src/client/overview-parts.tsx#changeRow]]

**Show all** stands beside a section only while something in it is out of sight or left to the window:

![[../../board/src/client/workspace-legacy.tsx#partFits]]

A choice an agent already took is not a question:

![[../../board/src/decision-kind.ts#choiceTaken]]

A document opens beside the workspace, or in a window on a narrow screen. Closing it returns to the same place. The window asks before it drops unsaved changes.

Documents finds a document by its title, file name or first lines. A row shows the document's opening prose:

![[../../board/src/client/document-summary.ts#documentSummary]]

Services keeps its rows in place while their status is read again:

![[../../board/src/client/workspace-legacy.tsx#drawServices]]

Commits are listed under the day they were made, each with the reply that made it:

![[../../board/src/harness/project-chats.ts#commitsWithReplies]]

![[../../board/src/client/pane-parts.tsx#CommitList]]

Home, Decisions, Stats and Sharing have the same tree. Even in a background tab the first load brings in the list and the personal agent button. On these board-wide pages, a choice opens the workspace client. From there, workspace, project and branch choices update the right side in place. The tree scrolls only its own list to reveal a choice. The page does not dim. If the full data has not arrived, the selected name and any known project rows stand in its place. This first paint grants no editing rights.

![[../../board/src/board-nav.ts#boardNav]]

![[../../board/src/client/navigation.client.tsx#refresh]]

![[../../board/src/client/board-tree.tsx#mountTree]]

![[../../board/src/client/workspace-legacy.tsx#openingPage]]

![[../../board/src/client/workspace-legacy.tsx#openPlace]]

The tree reads workspace names and order without counting every card again. Simultaneous requests from a page share one read. The same person’s tabs can share an answer for 1.2 seconds if their access and read marks match. Writes clear that answer. Changed workspaces are rebuilt on demand; the periodic recheck of unchanged ones runs after the response, one workspace at a time. Unchanged plan mappings no longer rewrite a watched file on each process's first read.

![[../../board/src/plan-cards.ts#syncPlanCards]]

![[../../board/src/projects.ts#workspaceRows]]

![[../../board/src/board-tree.ts#boardTree]]

![[../../board/src/board-tree.ts#branchOf]]

![[../../board/src/board-tree.ts#buildBranch]]

![[../../board/src/client/board-tree.tsx#treeRows]]

A message is new until the person has its chat on screen. What each person has seen is kept on the board, so it is the same on all their devices. Replies from before they first opened the tree are not new.

![[../../board/src/read-marks.ts#unseen]]

![[../../board/src/read-marks.ts#markRead]]

![[../../board/src/board-tree.ts#forPerson]]

![[../../board/src/client/workspace-legacy.tsx#replySeen]]

One function opens every item. What was read before is drawn from memory and then refreshed, an answer for the workspace just left is dropped, and an unsent message stays with the item it was typed in.

![[../../board/src/client/workspace-legacy.tsx#openPlace]]

A plain click on a link in a reply to a workspace, project, card or topic of this board opens it in the same page, and Back returns to the chat. Another site, another board and a click with Ctrl, Cmd or Shift open as the browser opens them.

![[../../board/src/client/workspace-legacy.tsx#openChatLink]]

![[../../board/src/client/workspace-legacy.tsx#openBoardLink]]

A project's Result has the address `/board/p/<workspace>?project=<project-name>&pane=result`. It opens over the project, and closing it or Back returns to the address before it. In a reply, a link to the project that is already open, without `pane`, opens its Result too: older replies used that address for it.

![[../../board/src/client/workspace-legacy.tsx#openAskedResult]]

![[../../board/src/client/workspace-legacy.tsx#keepResultAddress]]

![[../../board/src/client/workspace-legacy.tsx#changeWorkspace]]

Resting the cursor on a row reads what it opens.

![[../../board/src/client/workspace-legacy.tsx#prefetch]]

Looking at an item creates nothing. The first message in a branch makes its chat and its worktree:

![[../../board/src/client/workspace-legacy.tsx#sendFirstCardMessage]]

The page of a requirement is drawn again when its check, runs, decisions or replies change:

![[../../board/src/client/workspace-legacy.tsx#drawCheckTab]]

Whoever writes a check also writes what it proves in plain words. For an older check the model is asked once, when someone who may edit opens its branch. Those words are shown but never used to judge a later check:

![[../../board/src/client/workspace-legacy.tsx#readTest]]

![[../../board/src/board-validator.ts#explainBoardCheck]]

![[../../board/src/board-tasks.ts#describedTest]]

## Workspace

`/board/p/<workspace>` without a project opens the workspace (`/board/w/<workspace>` redirects there). Open **⋯** beside the workspace name for decisions, documents, running work and projects.

![[../../board/src/client/workspace-legacy.tsx#workspaceGridNode]]

In their full windows, Decisions and Documents are grouped by the project they are about. Decisions of no project, or of one that no longer exists, and the documents in the workspace's own repository stand under Workspace. The folder path in the top bar is the open project's repository folder (the workspace folder on the workspace view) and opens its Repository window: remote, Pull, Push, branch and commits. Services and People are tabs of workspace Settings. The rows of the project list:

![[../../board/src/client/page-parts.tsx#ProjectRows]]

Rows are ordered with a working agent first, then by the newest activity:

![[../../board/src/client/workspace-view.tsx#byActivity]]

![[../../board/src/client/workspace-view.tsx#cardFacts]]

The workspace agent coordinates requests in the background. The workspace and project pages have no chat box. Earlier messages remain reachable through their links. The workspace agent reads the projects’ boards and sends work to the relevant agent. A branch’s own chat keeps that work with its goal, test and result.

![[../../board/src/harness/project-chats.ts#ensureWorkspaceAgent]]

![[../../board/src/harness/project-chat-prompt.ts#workspaceAgentPrompt]]

Agents work on four levels. The workspace, project and task levels are told theirs here:

![[../../board/src/harness/project-chat-prompt.ts#levelLine]]

The personal agent stands above all workspaces. Each signed-in person opens their own with the button above **Find**. On Home, Decisions, Stats and Sharing the top bar also offers it on a phone or while the list is closed; a login limited to one project has none. Its conversation is an ordinary chat in a private folder outside every workspace:

![[../../board/src/harness/personal-agent.ts#ensurePersonalAgent]]

![[../../board/src/personal-chat-routes.ts#handlePersonalChats]]

What it may see is looked up from the login each time it reads or sends something, so a withdrawn right also ends in a reply that is still waiting:

![[../../board/src/harness/personal-agent.ts#personOf]]

![[../../board/src/harness/personal-login.ts#loginOf]]

A teammate's agent signs with their name, never with the owner's rights, and answers on the AI subscriptions of their own workspace:

![[../../board/src/harness/personal-agent.ts#signedBy]]

![[../../board/src/harness/personal-login.ts#payingWorkspace]]

It answers from the state of every chat at the moment it is asked. The owner's also reads the boards connected to this one:

![[../../board/src/harness/personal-agent.ts#liveWork]]

![[../../board/src/harness/personal-agent.ts#remoteWork]]

![[../../board/src/harness/personal-agent.ts#personalAgentPrompt]]

Typed or spoken, a person can think aloud and ask for changes in the same breath. The agent takes up each clear request the first time and leaves open ideas in the conversation:

![[../../board/src/harness/conversation-rules.ts#CONVERSATION]]

When a draft may have missed a request, the agent gets one more look. A phrase alone never sends work:

![[../../board/src/harness/conversation-rules.ts#missedRequestReview]]

With every message it gets what the person wrote or decided earlier that fits. Words of teammates, agents and the board are left out:

![[../../board/src/harness/personal-agent.ts#earlierWords]]

To say what is unread or what was concluded, it searches the saved replies of the workspaces the person can open and shows the passage under each point. Searching marks nothing as read, and spoken answers leave the passages out:

![[../../board/src/harness/reply-find.ts#findReplies]]

![[../../board/src/harness/personal-agent.ts#CATCH_UP]]

![[../../board/src/harness/own-words.ts#ownMessages]]

![[../../board/src/harness/own-words.ts#ownDecisions]]

![[../../board/src/harness/own-words.ts#fitting]]

Each order quotes the person’s own words for that part. Asked whether it was done, the agent checks what it sent and passes on any part of the original request it missed, without sending the rest twice:

![[../../board/src/harness/own-words.ts#notTheirs]]

The personal agent answers questions it can resolve here. For work, including follow-ups, it must name a branch or a document to edit, or create a branch. A workspace or project alone is never enough, even on a move. The personal agent finds that item by its words, in every workspace the person can open:

![[../../board/src/harness/card-messages.ts#findCards]]

A direct reply from the personal pane requires a branch message. The board looks up the original turn again at pickup, so even a stale window cannot post to an earlier project conversation. Earlier turns remain available for search and quoting, and work already accepted keeps its queue.

Before sending work, the personal agent checks the destination workspace’s current models, effort levels and remaining usage. The owner sees the reported limits without account names. Teammates see whether a model is blocked, never the owner’s usage figures. A missing or expired reading is unknown; this lookup sends no model prompt.

Every form that passes on work names the effort `effort`. Until 2 January 2027 the field was `thinking`, and ChatGPT stopped such requests with “Request blocked.”; calls saved with the old name are still read.

![[../../board/src/harness/workspace-messages.ts#askedEffort]]

![[../../board/src/harness/delegation-choice.ts#modelChoices]]

The person’s choice takes priority. Otherwise the agent weighs the difficulty of each topic and the usage left. The choice travels with that order, including to an updated linked board. The subscription may change, not the model or effort. If every matching subscription is exhausted, the order waits. The chat keeps its own settings for later messages.

![[../../board/src/harness/personal-agent.ts#personalTool]]

![[../../board/src/harness/turn-routing.ts#turnRouter]]

When none fits, the order makes a new requirement. One that repeats an existing requirement is refused, and the similar ones are named:

![[../../board/src/harness/card-messages.ts#cardFor]]

Every 15 seconds the board checks all open orders in each person’s private folder. It rechecks a connected board at most once a minute. Completed orders return in groups of up to four when the personal conversation is free. A full group does not stop the scan:

![[../../board/src/harness/orders.ts#followOrders]]

A queued request, a paused one and a running reply with no visible progress are different. The latest turn, including a continuation, supplies the last step or streamed output and any provider hold:

![[../../board/src/harness/project-chats.ts#requestState]]

The delay threshold and the last observation survive a busy personal conversation. Loss of contact is not evidence of a stalled reply:

![[../../board/src/harness/order-watch.ts#delayMinutes]]

![[../../board/src/harness/order-watch.ts#observe]]

Only a running reply that went quiet notifies its sender, once and without a model call. Queued, paused and unreadable requests are counted but never notify. The notice opens the original order, respects current access, and disappears when progress resumes. The personal agent also sees the silent ones, to answer when asked; a warning never cancels or resends a request:

![[../../board/src/harness/order-watch.ts#watchView]]

![[../../board/src/harness/personal-agent.ts#liveState]]

An order in the wrong place is sent to the right one first and then taken back from the wrong one:

![[../../board/src/harness/orders.ts#moveOrder]]

![[../../board/src/harness/project-chats.ts#withdrawRequest]]

When the person changes their mind about an order, its words are changed or it is taken back in the place it went to:

![[../../board/src/harness/orders.ts#changeOrder]]

Files attached in this conversation open only for the person it belongs to. The personal agent has no shell, so it reads them with a tool of its own: text, PDF, Word, Excel, PowerPoint and the files of a zip archive. Pictures are shown to the model:

![[../../board/src/harness/personal-files.ts#readKept]]

A task takes along the files it names. The receiving chat, also one on a connected board, gets its own copy:

![[../../board/src/harness/personal-files.ts#filesToSend]]

A file added on the voice screen waits there and goes with the next spoken words. The window to choose a file does not end the conversation, although it covers the page on a phone. Spoken words that come with a file go to the regular agent, because the quick one cannot open files.

The personal agent also shows notifications: a decision assigned to the person, a document or decision forwarded to them, a question another person asks them, their name after an @ in a message, and messages in chats and of teammates they follow. Whoever writes in a chat follows it until they stop. A message to the personal agent that starts with a name goes to that teammate as a private message; a name inside a message for an agent calls that teammate once the message is passed on. The message is sent first and the others are told afterwards, without a model:

![[../../board/src/notices.ts#tell]]

Only the place of a message is kept. Its words, and whether the person may still read them, are looked up each time the list is shown:

![[../../board/src/notices.ts#noticesFor]]

Each board shows only its own notifications and unread count. Marking them seen or following a person affects only this board. The owner’s personal chat can still look up names on connected boards when typing @:

![[../../board/src/notices.ts#handleNotices]]

![[../../board/src/remote-notices.ts#contactsAway]]

Asked to forward a document or a decision to a teammate, the personal agent looks for it by the words of its title and passes on a reference. Only sentences the person wrote can start it or go along as a note:

![[../../board/src/forwards.ts#forwardable]]

![[../../board/src/forwards.ts#forward]]

It gives nobody new access. What the reference names, and whether the teammate may open it, are looked up each time their notifications are shown, so the notification goes when the document is deleted or their access ends:

![[../../board/src/forwards.ts#lookUp]]

![[../../board/src/forwards.ts#forwardsFor]]

The owner can also forward what is on a connected board to people with a login there:

![[../../board/src/remote-notices.ts#forwardAway]]

### One person asks another

What one person wants from another is passed on as a message from the one who asked, never as a decision. The agent of the chat first does what its tools can do, then asks for the step that is left:

![[../../board/src/harness/project-chat-prompt.ts#PEOPLE_LINE]]

Who asks is read from the saved message that started the reply. A person already named there with an @ is not told twice, and the one who asked follows the discussion from then on:

![[../../board/src/harness/ask-person.ts#askTeammate]]

![[../../board/src/forwards.ts#askPerson]]

The notification opens the discussion, where an answer typed beside a branch message stands under the question. By voice or from another page the personal agent finds the question in its live state and puts the person's own words there:

![[../../board/src/harness/personal-agent.ts#askedOf]]

![[../../board/src/harness/personal-agent.ts#passFollowUp]]

### Private messages and tasks between two people

A person writes to a teammate through their personal agent: words, files, a document or a task. Only these two can read the thread, and only while they share a whole workspace. No decision is made of it.

Typing @ in the message box offers everyone the person can write to, whatever page is open. On a card it offers the people of that workspace:

![[../../board/src/client/notices.tsx#mountMentions]]

A message that starts with @ and a name is sent to that teammate:

![[../../board/src/letters.ts#sendLetter]]

The person who got a task accepts it and marks it as done; the one who gave it is told both times:

![[../../board/src/letters.ts#markTask]]

![[../../board/src/letters.ts#lettersFor]]

The notification opens the thread over the page. **Reply** starts the answer in the personal agent's message box:

![[../../board/src/client/letters.tsx#showLetters]]

The owner reaches people of a connected board the same way:

![[../../board/src/remote-notices.ts#letterAway]]

On a screen wider than 900 pixels it is a messenger: a round button in the bottom right corner of every page opens a small window above it. The conversation is a page of its own in a frame that keeps running while the window is closed, so its draft, answers and voice go on while the page under it changes. A link in it opens on that page. On a branch's page the window and the notifications stand above the branch's own message box, so people can write in both. The button counts new notifications and an answer that came while the window was closed, and has a ring around it while a voice conversation is on:

![[../../board/src/client/personal-pane.ts#mountPersonalPane]]

Each message carries the page the person was looking at. What stands there is looked up on the board, only in workspaces this person can open, and added to the request:

![[../../board/src/harness/page-seen.ts#pageNote]]

A notification that comes while the window is closed stands above the button until it is opened or hidden:

![[../../board/src/client/notices.tsx#watchNotices]]

The button above **Find**, the arrows or the bell in the window open the full personal agent. If its window has not loaded yet, the heading and **Opening…** appear in its place. Text opens directly, without a microphone or the previous chat appearing first. The tree stays on the left, new notifications and reports of finished work scroll in the middle and the conversation stays on the right. **All notifications** opens earlier items and notification settings. On a phone the bell opens this list separately. No notification takes space in the message box or on the voice screen.

![[../../board/src/personal-screen-client.ts#PERSONAL_SCREEN_CSS]]

A page opened from there puts the window back in its corner, still open. On a narrower screen the round button opens it in place of the page. A press made before the page has finished loading is carried out as soon as it has. The address then carries `personal=1`, so Back, Forward and a reload return to it. **Voice** and **Text** only change what is shown, so a running conversation, the draft and the history stay:

![[../../board/src/client/personal-screen.ts#mountPersonalScreen]]

The rings follow measured loudness: the person's travels inward, the agent's outward. With reduced motion they light up in place:

![[../../board/src/client/voice-shape.ts#mountVoiceShape]]

![[../../board/src/client/voice-shape.ts#loudness]]

The press in the middle, or **Talk** beside the message box, starts a spoken conversation; the microphone is never opened before that. It lasts until it is ended. About 1.4 seconds without a new word end what the person says; the answer is then spoken to its last word. With the speech service, a loud sound holds the voice for a moment: a person who goes on speaking stops it, an echo or a noise does not. The voice of the browser is stopped by a press only, because the microphone cannot tell it from a person:

![[../../board/src/client/conversation.ts#createConversation]]

A quick model answers from the live state, and each sentence is voiced as soon as it is complete. What needs a tool goes to the regular agent of the same chat, and its reply is voiced when it is there:

![[../../board/src/harness/personal-talk.ts#answer]]

![[../../board/src/harness/personal-talk.ts#ask]]

![[../../board/src/harness/personal-talk.ts#handleTalk]]

With a Fish Audio key, a sentence is spoken with the voice saved as `voice` in `speech.json`. S3 Pro Free speaks it. When that model refuses or does not begin within 2.5 seconds, or the saved `speed` is not 1, the paid S3 Pro speaks the same sentence, unless the balance is down to the reserve:

![[../../board/src/fish-speech.ts#speakFish]]

Without a key, or when Fish Audio gives no sound, the browser speaks and the screen says so:

![[../../board/src/harness/personal-talk.ts#voiced]]

With `russianOnly: true` in `speech.json`, the browser reads every sentence that is not Russian:

![[../../board/src/harness/personal-talk.ts#speak]]

The screen names the reason. When Fish Audio failed, it stays beside Listening until the next answer:

![[../../board/src/client/conversation.ts#whyBrowser]]

For the last 500 answers the board keeps a playback estimate, which voice spoke, why Fish Audio did not, and the stop reason, not the conversation. The estimate counts finished sentences by length and the current sentence by audio position or browser word and timing events. It cannot tell what actually came out of a loudspeaker:

![[../../board/src/voice-answers.ts#keepVoiceAnswer]]

The owner reads the last 100 on the Stats page; a teammate login cannot open them:

![[../../board/src/voice-answers-page.ts#voiceSection]]

![[../../board/src/harness/project-chat-prompt.ts#projectMessageTool]]

Sending is instant: the message box empties and the message shows in the chat before the board answers; a failed send puts the text back. While the agent is replying the owner can still send: the sender line shows **queued**. Edit → Save replaces only the text before pickup, preserving order and attachments without interrupting the reply, and the sender line then says **edited**. Remove asks first and then takes the request out for good. The owner can edit or remove every waiting request, also one an agent sent; a teammate only their own. Compatible messages can join one turn.

![[../../board/src/harness/project-chats.ts#editQueuedMessage]]

![[../../board/src/harness/project-chats.ts#removeQueuedMessage]]

![[../../board/src/harness/project-chats.ts#startQueuedTurn]]

When the workspace agent is unavailable, a message without a chosen project is routed: a project named in the message wins; otherwise the workspace's model picks one from each project's title, purpose, expectations, newest cards and last reply; if the model fails, the project sharing the most words wins. The message then goes to that project's own chat.

The workspace agent also makes the owner's board edits itself: it creates a project (name, purpose line, starting requirements as cards), renames a project or changes its purpose, and adds, rewords or deletes a project's requirements. It asks the owner before deleting a requirement; no tool deletes a project.

![[../../board/src/harness/project-chat-prompt.ts#WORKSPACE_TOOLS]]

![[../../board/src/harness/project-chat-prompt.ts#projectEditTool]]

![[../../board/src/harness/project-chat-prompt.ts#requirementEditTool]]

![[../../board/src/workspace-chat.ts#handleWorkspaceChat]]

![[../../board/src/workspace-chat.ts#namedProject]]

![[../../board/src/workspace-chat.ts#modelRoute]]

![[../../board/src/workspace-chat.ts#scoreProjects]]

## Project at a glance

Below Objective and Purpose the project shows what works, what fails, what is in progress and what needs a decision. Open the branch count to see the parts of the product. Each part has separate counts for working, failing, not built and unknown. An interrupted check never counts as a failure or a pass. The result label distinguishes an artifact from a document or a service. “History only” means the branch has no custom artifact page.

![[../../board/src/client/project-glance.tsx#ProjectGlance]]

The workspace can group a project's branches in `results/<project-name>/parts.json`: each heading maps to an array of full branch IDs. The first heading that names a branch wins. Unlisted branches stay visible under Other branches; archived branches stay out. Without a map the sidebar stays flat. Remove the map to undo grouping without touching checks, chats or results.

![[../../board/src/project-parts.ts#projectParts]]

![[../../board/src/project-page.ts#groupRequirements]]

![[../../board/src/client/board-tree.tsx#treeRows]]

## Branches

A branch is a requirement card with everything its agent needs: purpose, check, chat, worktree and a page of its own. The owner chooses **⋯ → Branch responsibility** to assign one document, artifact or service. The branch agent can make the same assignment when the owner requests it. Changing the assignment does not change the branch, its chat, its check or its worktree, and does not delete the previous result.

![[../../board/src/branch-target.ts#branchTargets]]

![[../../board/src/client/branch-target.tsx#chooseTarget]]

A document opens in the board's reader. A service shows its logs, not its web page. The reader can switch between History, Output and Errors. Reading logs uses the same access rules as Services. A missing document or an inaccessible service never falls back to an unrelated artifact.

![[../../board/src/client/branch-target.tsx#showTarget]]

![[../../board/src/client/branch-target.tsx#followLogs]]

Above each artifact, **Open in new tab** opens just the rendered page. **Edit code** opens its source in a window for the owner. Saving writes and commits only this branch’s index.tsx and refreshes the page. If the file changed while the window was open, the editor keeps the draft rather than overwriting the newer code. Opening the starter chart does not create a file; saving a change gives that branch its own copy, which reads its run history on load.

![[../../board/src/client/workspace-legacy.tsx#editBranchArtifact]]

![[../../board/src/summary-page.ts#readBranchSource]]

![[../../board/src/summary-page.ts#saveSummaryPage]]

### Result folders and addresses

For example, the branch **Price list** of **Summer menu** opens at `/board/p/team?project=summer-menu&card=price-list`. **Open in new tab** adds `&pane=artifact`. Its source is `results/summer-menu/branches/price-list/index.tsx` in the workspace. The project page and shared assets live beside `branches`.

Changing either name moves the entire folder. Names use lowercase words separated by hyphens. Duplicate names get a number. The old name stays reserved for bookmarks. Internal IDs still identify checks, chats and worktrees; the preview inside the page keeps its old execution address so pages reading IDs and relative files keep working.

![[../../board/src/result-paths.ts#nameResults]]

![[../../board/src/result-paths.ts#resolveBoardAddress]]

![[../../board/src/client/board-tree.tsx#placeUrl]]

![[../../board/src/artifact-window.tsx#artifactWindow]]

On startup the board moves old workspace Results out of `.apetown/results` and leaves unrelated files alone. Git records clean tracked moves only. Local edits and ignored files move too but are not committed by the migration. It does not rename an attached repository or change a project’s code.

![[../../board/src/result-migration.ts#migrateResults]]

![[../../board/src/result-git.ts#trackedMove]]

Programs of other projects may still save live data under `.apetown/results/<project ID>/branches/<branch ID>`. In a workspace that had that layout, those paths are links to the named folders. The board repoints them at startup and on every rename, and Git ignores them.

![[../../board/src/result-links.ts#linkOldResults]]

Existing branches keep their artifacts until reassigned. An artifact is an index.tsx in the project's Result folder, under `branches/<branch-name>`:

![[../../board/src/project-items.ts#branchPage]]

![[../../board/src/project-items.ts#branchPages]]

The artifact should show the product result, its source and when it was read. Its check opens that same page, reads the visible values, compares them to the independent source and enforces the limits in the agreed goal or test. If a limit is missing, report the gap instead of inventing one. An unbuilt result cannot pass.

Only for an artifact, until the branch agent writes its own page, the branch shows a chart of its own run history. The board serves this starter without creating files or starting a turn. A starter is not evidence that the goal is met. It updates after a run.

![[../../board/src/outcome-starter.ts#starterBranchModule]]

![[../../board/src/templates/branch.tsx#history]]

A custom page reloads only when its file changes, not when a check or a reply arrives:

![[../../board/src/client/workspace-legacy.tsx#branchBody]]

The merge status beside the worktree comes from Git. Only one request per branch runs at a time. The page checks every ten seconds, allowing a slow read up to ninety seconds before reporting that the status is unavailable.

While the branch has something the main branch lacks, pressing the status opens the diff: its commits, its uncommitted edits and its new files. Ignored files are left out:

![[../../board/src/client/workspace-legacy.tsx#mergeNode]]

![[../../board/src/branch-diff.ts#renderBranchDiff]]

![[../../board/src/branch-diff.ts#unmergedDiff]]

![[../../board/src/client/workspace-legacy.tsx#loadMerge]]

![[../../board/src/branch-merge.ts#mergeState]]

![[../../board/src/branch-merge.ts#branchMerges]]

The chat stands beside the page where both fit. Otherwise the messages stand under the page, newest first, and the message box stays at the bottom of the window:

![[../../board/src/client/workspace-legacy.tsx#branchOpen]]

Words quoted from a branch's own messages go into its message box; words from its page go to the personal agent.

![[../../board/src/client/workspace-legacy.tsx#addQuotes]]

### A new branch prepares itself

The box and **New branch** button sit directly below the project name, outside **⋯**. Type a goal or paste a repository URL and press **New branch**. On a desktop, Enter also submits and Shift+Enter adds a line. On a phone, Enter adds a line.

![[../../board/src/client/workspace-legacy.tsx#newBranchBox]]

The new branch opens in its own chat. Its agent works there from the first second:

| Step | What the agent does | What the person does |
| --- | --- | --- |
| Goal | Opens the address, writes the name, the goal and the test, changes no files | Says yes in chat, or edits the goal on the page first |
| Build | Builds in the worktree, shows the result on the branch page, saves the check | Looks at the result, asks for changes or says yes to merging |
| Merge | Merges into the project | |

![[../../board/src/branch-stage.ts#startBranch]]

The board refuses a step when the newest message of the person came before the question or does not contain the quoted yes. The button on the page sends that yes for the open step:

![[../../board/src/branch-stage.ts#confirmStep]]

![[../../board/src/branch-stage.ts#nextMessage]]

Until the second yes the work is committed on the branch only, and its check runs in the worktree of the branch:

![[../../board/src/branch-stage.ts#waitsForYes]]

![[../../board/src/branch-stage.ts#checkFolder]]

After its first merge a branch merges at the end of every turn, like any other. Requirements added by an agent do not go through these steps.

A branch whose goal and test no person agreed to, such as one made before these steps existed, goes to the first step when its own agent writes the test:

![[../../board/src/branch-stage.ts#prepareAgain]]

![[../../board/src/branch-stage.ts#branchMerged]]

### Archive or restore a branch

Choose **⋯ → Archive** on the branch or its project card. Stop or finish pending work first. The requirement, check history, chat and worktree stay together. **Archived branches → Restore** on the project brings them back.

![[../../board/src/client/workspace-legacy.tsx#changeBranch]]

![[../../board/src/board-tasks.ts#archiveBoardTask]]

The task record controls whether checks and messages can run. Sidebar, agent history and direct links follow the same rule, including for older chats attached to that branch.

![[../../board/src/board-tasks.ts#archivedTopic]]

![[../../board/src/harness/project-chats.ts#activeChat]]

### Delete a branch

**Delete** stands on a branch's page and in its ⋯ menu in the project's list, for whoever may manage the board. It asks first, then removes the requirement with its check and runs for everyone. The branch's messages and worktree stay on disk; unmerged changes stay out of the project.

![[../../board/src/client/workspace-legacy.tsx#confirmBranchDelete]]

![[../../board/src/board-tasks.ts#deleteBoardTask]]

While the branch's agent works or has a message waiting, the board refuses:

![[../../board/src/board-tasks.ts#refuseWorkingBranch]]

### Periodic review of a project's branches

A branch can keep a periodic review of another project, also one in another workspace. Every five minutes the board looks whether a review is due:

![[../../board/src/harness/branch-reviews.ts#followBranchReviews]]

It reads only finished replies that no earlier review covered. Without new ones no model is called. A review that broke off is made again after an hour:

![[../../board/src/harness/branch-reviews.ts#newTurns]]

![[../../board/src/harness/branch-reviews.ts#nextLook]]

The board collects project context, each available opening and follow-up prompt, messages, call summaries and replies in a temporary private file. It filters known credential patterns, not arbitrary secrets. Never put credentials into messages. The review starts in the branch that keeps it, without the owner's access to other workspaces:

![[../../board/src/harness/branch-reviews.ts#reviewEvidence]]

![[../../board/src/harness/branch-reviews.ts#withoutSecrets]]

Schedules are opt-in owner records outside workspace repositories, under `.branch-reviews/<destination workspace>/` in the workspace root. The board does not discover new sources automatically. To stop, remove the corresponding schedule or archive the destination card. An unfinished run or a report missing any new turn reference does not advance coverage. Reports contain the analysis, not the packet, and are workspace documents. Only the owner can open the schedule or the review's tool output:

![[../../board/src/harness/review-schedules.ts#saveBranchReview]]

![[../../board/src/harness/branch-reviews.ts#runState]]

![[../../board/src/harness/project-chats.ts#isPeriodicReview]]

![[../../board/src/harness/branch-reviews.ts#branchReviewView]]

## Documents of a project

A document is a text file in the project's repository; it opens from a link or the workspace’s Documents. Projects have no artifacts. Older Result links still work, but only branches show their own rendered pages.

![[../../board/src/project-items.ts#projectItems]]

Each has an agent of its own, with its own log, queue and checkout. The log stands under the item's page and has no message box:

![[../../board/src/client/workspace-legacy.tsx#logOnly]]

A turn also starts with the button on the item (**Improve**, **Fix** for a branch whose check fails, **Build** for one not built yet) or with a request from the personal agent or another agent:

![[../../board/src/client/workspace-legacy.tsx#improveOpenItem]]

![[../../board/src/harness/project-chats.ts#openItemTopic]]

![[../../board/src/harness/project-chat-prompt.ts#topicItem]]

The page of a document is drawn again when its file changed, but not while someone edits it:

![[../../board/src/client/workspace-legacy.tsx#drawItemPage]]

## Chats of a project and its cards

A project row opens its page, which marks its replies as read. The page has no messages: people talk to its branches. A branch opens its own page with its chat. The index retains older chats for links and read marks without giving them sidebar rows.

![[../../board/src/board-tree.ts#otherChats]]

![[../../board/src/client/workspace-legacy.tsx#ownRowChat]]

Each chat has its own history, context, draft, queue, branch and checkout. The address of any chat but the project's own carries `topic=<id>`, and everyone who can open the project sees all its messages; Mine or Everyone applies to the project's own chat.

Unsent text stays in this browser. The text of a sent message stays saved until the board confirms it: a page opened before that asks the chat whether it arrived, then empties the box, or keeps the text to send again under the same ID.

![[../../board/src/client/workspace-legacy.tsx#settleSentDraft]]

Choose a card on the project page to open its branch and chat.

![[../../board/src/harness/project-chats.ts#openCardTopic]]

![[../../board/src/harness/project-chats.ts#createProjectTopic]]

Every request in a card's chat carries the card's words, check and last result as they are at that moment.

![[../../board/src/harness/project-chat-prompt.ts#topicCard]]

Turns inside a chat run in order. Chats of one project run side by side up to a limit set by the computer's memory; a message over it waits and starts when one finishes.

![[../../board/src/harness/project-chats.ts#TOPICS_AT_ONCE]]

The same capacity applies to handoffs between agents across workspaces. Direct and urgent requests bypass this additional guard, not the per-project limit. Each minute the board retries held chats, urgent ones first, then in waiting order. Finishing a reply can also start a waiting sibling earlier.

![[../../board/src/harness/reply-limit.ts#REPLIES_AT_ONCE]]

![[../../board/src/harness/reply-limit.ts#admitReply]]

![[../../board/src/harness/project-chats.ts#resumeHeldEverywhere]]

![[../../board/src/harness/project-chats.ts#startWaitingTopics]]

Working copies of one repository are made one at a time, because git can refuse one while another is half made.

![[../../board/src/harness/project-chats.ts#addWorktree]]

![[../../board/src/harness/agent-merge.ts#withRepositoryLock]]

Merges into one repository run one at a time, each rebased onto the latest main branch. A conflict merges nothing: the chat shows the files, and its next turn starts by resolving them.

![[../../board/src/harness/agent-merge.ts#withMergeLock]]

![[../../board/src/client/topics.tsx#topicNotes]]

## Subscription usage

The Subscriptions window reads each signed-in subscription's 5-hour and weekly use with its reset time; Refresh usage asks again (Claude: a one-word reply on that subscription, at most once a minute; ChatGPT: its usage address, with one direct renewal if the sign-in expired). When Claude does not answer, the last reading stays with the words "Could not read it again" and the time it was made; once all its windows have reset it is no longer shown.

![[../../board/src/harness/claude-code.ts#probeClaudeCodeQuotaOf]]

![[../../board/src/harness/chatgpt-usage.ts#chatGPTUsageIn]]

![[../../board/src/harness/chatgpt-usage.ts#usageOfHome]]

![[../../board/src/harness/chatgpt-account.ts#accountRequest]]

![[../../board/src/harness/subscription-usage.ts#subscriptionUsage]]

## The usage label and its subscriptions window

The label (such as "5h 0% · week 100%") stands next to Context where a chat is open and in the top bar on every other page. Without a reading it says "Subscriptions". Teammates without Full access do not see it.

Each branch has its own model and effort. With a chat open the label shows the subscription that answers that chat's model, on every other page the one that answers the model chosen there. While a page is opening it says "5h … · week …" until it knows which chat is open, so it never shows the other provider's figures first. The board works it out in the order the next turn asks them:

The same list drives the meter, a turn and the queue. A current per-account model list rules out a subscription that lacks the model. When the provider has not supplied a current list, it can still answer. A custom URL must list the model explicitly.

![[../../board/src/harness/model-catalog.ts#offersModel]]

![[../../board/src/harness/chat-models.ts#turnProfiles]]

![[../../board/src/harness/turn-routing.ts#askedSubscriptions]]

![[../../board/src/harness/branch-usage.ts#branchUsage]]

After a change of model or subscription the label is cleared at once and waits for the new reading:

![[../../board/src/client/workspace-legacy.tsx#loadQuota]]

![[../../board/src/client/workspace-legacy.tsx#refreshSubscriptionQuota]]

![[../../board/src/client/workspace-legacy.tsx#drawQuotaButton]]

![[../../board/src/client/workspace-legacy.tsx#placeQuota]]

A click opens one window. At the top stand the model and effort of this branch, the same choice as in the message box: it alone decides between Claude and GPT. Below are the limits of the subscription that answers, then those that have this model in the order they are asked, then those of the other provider. **Ask first** changes only that order for the workspace. **+ Add subscription** signs in another one in place, **Remove** drops one.

![[../../board/src/client/workspace-legacy.tsx#openSubscriptionWindow]]

![[../../board/src/client/subscription-usage.tsx#WorkspaceSubscriptionList]]

![[../../board/src/client/subscription-usage.tsx#usageLines]]

When a custom URL answers a branch, the meter shows one of the subscriptions listed behind it, named by its email in the window. The address does not say which one answers, so the board takes it from our relay's order:

![[../../board/src/harness/custom-url-usage.ts#answeringAccount]]
![[../../board/src/harness/branch-usage.ts#readingOf]]

Each reading runs on the subscription it is for, also inside the board's own process, which is pinned to one sign-in:

![[../../board/src/harness/claude-code.ts#probeClaudeCodeQuotaOf]]

## Claude without installing anything

Anthropic allows a Claude subscription only in its own program. The board downloads that program unmodified, checks it against its published checksum, keeps it in its own data folder and updates it once a day and on Refresh models. Sign-in, replies, quota and model lists go through it.

![[../../board/src/harness/claude-program.ts#claudeProgram]]

![[../../board/src/harness/claude-program.ts#install]]

![[../../board/src/harness/claude-program.ts#keepClaudeProgram]]

## ChatGPT sign-in with a one-time code

ChatGPT's normal sign-in page returns to the computer that runs the board. A teammate, or the owner on another device, gets a one-time code instead:

![[../../board/src/client/subscriptions.tsx#ChatGPTCodeSignIn]]

![[../../board/src/harness/subscriptions.ts#startSubscriptionSignIn]]

The board closes a sign-in after 10 minutes. Open sign-ins are listed with the running turns, so a restart waits for them:

![[../../board/src/harness/subscriptions.ts#openSignIns]]

A restart that comes anyway ends the sign-in: the window says so and offers a new code, and the next start removes the unfinished subscription.

![[../../board/src/harness/subscriptions.ts#clearInterruptedSignIns]]

## Which ChatGPT account answers

The destination workspace decides the order, even when another agent sent the request. Its chosen GPT login is asked first, otherwise the board default, then the other authorized accounts, then custom URLs that have the model. A request for a Claude model never comes here.

![[../../board/src/harness/chat-models.ts#profiles]]

The board sends Responses requests itself. Its own ChatGPT plan uses the public endpoint. Accounts added by device sign-in use their own ChatGPT endpoint and account ID. Neither runs the Codex CLI to answer, renew, read quota or list models. The device sign-in itself can still launch the provider’s login command. No account token is sent to a custom URL.

![[../../board/src/harness/chatgpt-account.ts#renew]]

A delegated request confirms the requested model, not a promise about which model will answer. Chat shows the actual model and connection. Turn details explains why a switch happened. Archived CLI turns keep their original labels.

## Interrupted ChatGPT answers

When the connection drops, ChatGPT reports a failure or its server returns a 5xx error, the board asks for the same step again after 2, 15 and 60 seconds, then stops the turn with Continue. The request already holds every finished tool result, so no tool runs twice. A stop, a refusal, a content filter and a used-up quota are not retried here.

![[../../board/src/harness/chatgpt-responses.ts#createChatGPTPlanCall]]

## When the computer sleeps

Sleep counts towards no limit: not the 10 minutes a model may stay silent, not the turn limit, not the limit of a command. Timers and the ordinary clock go on while a Mac sleeps, so these limits use a clock that stands still. On Windows that clock goes on too, and sleep still counts there.

![[../../board/src/harness/awake.ts#clock]]
![[../../board/src/harness/awake.ts#awakeTimeout]]

When the connection to the model fails after waking, or stays quiet for 90 seconds, the board asks for that step again. It waits those 90 seconds because a closed Mac wakes for about a minute every 15 minutes, and an answer asked for then would be lost again.

![[../../board/src/harness/awake.ts#silence]]
![[../../board/src/harness/awake.ts#acrossSleep]]

The chat and Turn details say how long the computer slept. The board does not keep it awake.

## Memory of commands and programs they leave running

Every command of a reply, a terminal in the chat or a requirement check is watched together with all programs it starts. Real memory counts, including what was moved to swap; reserved addresses do not.

| | All commands of all replies together | One command |
|---|---|---|
| Linux, the board's service has a memory limit | That limit less 700 MB, at least 40% of it | 80% of the shared amount |
| Mac, or no limit on the service | Half of the computer's memory | 80% of the shared amount |
| Windows | Not limited | Not limited |

![[../../board/src/harness/command-guard.ts#commandLimits]]

A command over its limit is stopped with everything it started. When all commands together are over, the largest one is stopped. So is the largest one above 250 MB when less than 250 MB is left for the board and all commands, of the computer's memory or of the limit on the board's service. A build or test waits up to ten minutes while the running ones leave no room.

![[../../board/src/harness/command-guard.ts#memoryLeft]]

![[../../board/src/harness/command-guard.ts#groupLeft]]

![[../../board/src/harness/command-guard.ts#measure]]

![[../../board/src/harness/command-guard.ts#waitForRoom]]

Memory is read several times a second, so a program that grows faster can pass the limit for a moment. On Linux the kernel then ends that program before the board; a Mac has no such order.

What a command leaves running is named to the agent and ends with the reply, also when it ignores a polite stop. Services of bgrun, a release of the board and apps opened on the Mac go on. While bgrun does not say which programs are its services, nothing is ended and the board asks again within a minute. The board ends what a stopped or dead reply left within a minute.

![[../../board/src/harness/command-guard.ts#find]]

![[../../board/src/harness/command-guard.ts#endPrograms]]

![[../../board/src/harness/command-guard.ts#sweep]]

A reply that continues after a restart is told which commands were open and whether memory had run out.

![[../../board/src/harness/command-guard.ts#openCommandsNote]]

## Context and cache between turns

The branch receives its own requirement and pending decisions instead of the project’s recent requirements and all its open decisions.

![[../../board/src/project-agent-context.ts#projectAgentContext]]

Each chat has one context file: its working memory, a summary of earlier turns and a record of each turn. The model's provider reuses a request only up to its first difference, so what changes between turns stands after that file:

![[../../board/src/harness/opening-blocks.ts#withFacts]]

For Claude Code the file is sent in blocks and its end is marked for the cache, for one hour. A checkpoint, or folding old turns, changes the file itself, so the next turn stores it anew.

![[../../board/src/harness/opening-blocks.ts#openingBlocks]]

Claude Code's own snapshot of the folder's Git status is switched off, because every changed file made the whole context count as new:

![[../../board/src/harness/claude-code.ts#runClaudeCode]]

## Shortening a long turn

Near the model's context limit, tool output from earlier steps is replaced by one line each. The size is the model's own count of the last request where it reports one, else the readable text; encrypted reasoning is left out. It happens only when it frees at least a twentieth of the limit, stays out of the chat and shows as one line in turn details.

![[../../board/src/harness/context-fold.ts#shouldFold]]

## Following up on unfinished work

![[../../board/src/harness/follow-through.ts#FOLLOW_THROUGH]]

In a chat, a short follow-up from the same sender can trigger one review of a draft that puts off an available diagnostic. It uses the current turn’s remaining steps and tools; the board never runs a command or approves a retry on the sender’s behalf.

![[../../board/src/harness/follow-through.ts#followThrough]]

## Turn details

Every step shows its comment, its tools, each tool's command and output, with nothing folded.

On the left, a chapter list names each step (its number, tool count and the first line of its comment) with one row per tool; a click jumps the window to that step or tool at once and marks exactly the step clicked, the last one included; while scrolling, the step being read is marked. Step comments and tool titles wrap onto more lines instead of being cut off, and steps are separated by spacing and a thin rule, with no colored stripe.

![[../../board/src/client/workspace-legacy.tsx#wireTraceChapters]]

Copy reference works as soon as the window opens. The summary and the step list come first; a step's commands, output and pictures load five steps at a time as they are reached, and its raw request and response only when Raw shows that step. A load that fails says why and offers Retry.

Raw shows the sanitized Responses request while the model is answering, then the response and tool activity. Each running step has a private snapshot until the finished trace takes over. The open window checks for changes every 1.5 seconds. Waiting, unavailable and over-limit payloads have distinct messages. Teammates do not get raw payloads of owner turns.

![[../../board/src/harness/project-chats.ts#projectChatTurnDetails]]

![[../../board/src/harness/trace-privacy.ts#traceValue]]

![[../../board/src/client/workspace-legacy.tsx#openTurnDetails]]

For the owner, plain links, Markdown links and Sent to links to another board keep its address, port, project and turn. The destination board checks access.

![[../../board/src/session-chat-render.ts#createChatMarkdown]]

On the same board a turn link opens the same window for the turn its request started, over the current page. A request that has not started yet says so and opens when it does.

![[../../board/src/client/workspace-legacy.tsx#openSentTurn]]

A turn on a connected board is read through this board; a board that is not connected keeps the normal link.

![[../../board/src/remote-turn.ts#remoteTurn]]

![[../../board/src/harness/project-chats.ts#projectChatTurnDetails]]

## Tool arguments that do not parse

A backslash JSON does not escape is read as a plain backslash; arguments that still do not parse (a response cut off mid-call) go back to the model as that tool's error, and the turn goes on.

![[../../board/src/harness/claude-code.ts#parseToolArgs]]

## Delete workspace

Settings, General, Delete workspace, enabled once the workspace's name is typed, moves its folder into `.deleted-workspaces` beside the other workspaces (moving it back restores it) and takes it off the list. It refuses while an agent there is replying.

![[../../board/src/workspace-delete.ts#deleteWorkspace]]

## Agent tools across workspaces

In a turn the owner started, message_search, turn_read, history_sql and turn_review reach another local workspace: by its name in workspace, or by a pasted board link (/board/p/<workspace>#turn-<id>) given to turn_read (or as message_search's pattern), which opens that turn in its own workspace. Other turns stay in their own workspace.

![[../../board/src/harness/history-search.ts#historyAcross]]

workspace_directory answers with the current workspace's folder, projects, repositories and Results plus the other workspaces' names; another workspace's details come only when its name is given.

## Pictures in chat replies

A Markdown picture in a reply is drawn from the first of its sources that loads: the chat's own checkout, where its agent saves screenshots, then the project's repository or Result, then the workspace's files. When none loads, its alt text stays as plain text, never a stray "!" or a link.

![[../../board/src/session-chat-render.ts#createChatMarkdown]]

![[../../board/src/client/workspace-legacy.tsx#chatImageSources]]

## Pictures in turn details and what a turn produced
A picture a tool returns (view_image) is kept with its step and shows in turn details; a click shows it full size.

![[../../board/src/harness/chat-images.ts#keepToolImages]]

Under a reply, links name what its turn produced: decisions asked or read, documents and Result files changed (a branch's page only when a step of the turn names that branch, because other branches write theirs at the same time), requests sent to other projects' agents or other workspaces (a click opens the turn the request started in the same tab, and Back returns).

![[../../board/src/harness/turn-produced.ts#turnProduced]]

Sent to shows the state of the request, not the recipient. The line under each badge shows only the model the destination actually used. It stays hidden until the model is known. Replied means an answer arrived, not that a release went live. Go to message follows the request’s own board link.

![[../../board/src/harness/project-chats.ts#linkedState]]

![[../../board/src/client/sent-status.ts#watchSent]]

![[../../board/src/client/workspace-legacy.tsx#openSentTurn]]

![[../../board/src/client/workspace-legacy.tsx#producedNode]]

Requirements the turn added, reworded, deleted or gave another check are listed too, one link per card. The chat carries only the card and what happened to it; its status is read from the board's own list each time that list changes, and a click opens the card's window in the same tab, also for another project's card.

![[../../board/src/harness/requirement-changes.ts#changedCards]]

![[../../board/src/client/workspace-legacy.tsx#producedRequirementNode]]

![[../../board/src/client/workspace-legacy.tsx#refreshProducedRequirements]]

Links never point into hidden folders, installed dependencies or build output (node_modules, dist, build, android/app/build); a turn that changed more than five documents shows the first five and "N more".

![[../../board/src/harness/generated-paths.ts#generatedDir]]

![[../../board/src/harness/generated-paths.ts#outsideOwnFiles]]

A merge whose branch adds such a folder that main does not track yet stops, and the agent's next turn starts by removing it from git and adding it to .gitignore. A build folder kept on purpose is allowed by a line !<folder>/ in .gitignore.

![[../../board/src/harness/agent-merge.ts#addedGeneratedDirs]]

## File explorer

The folder path in the top bar is a button: inside a project it names the project's repository, on the workspace view the workspace folder, and a click opens a read-only explorer of that folder. The left side is a folder tree (folders first, `.git` and `node_modules` left out); a file opens on the right with line numbers and highlight.js colouring, Markdown rendered with a Source toggle, images as images, binary files and files over 1 MB as a one-line notice. highlight.js is built at server start and loaded by the browser only when the explorer first shows a file.

![[../../board/src/client/file-explorer.tsx#openFileExplorer]]

The server answers only the owner, and only inside that folder: a path with `..`, a symlink leading out, or a part named `.git` or `node_modules` is "Not found".

![[../../board/src/repo-files.ts#insideRepo]]

![[../../board/src/repo-files.ts#readView]]

![[../../board/src/repo-files.ts#repoFilesResponse]]

## Document downloads

The document window's action row, beside Copy reference, holds Download .md and Download PDF on every tab. Download .md saves the stored file byte for byte under its own file name; a chat attachment that is Markdown is saved under its .md name and its path is given to the agent like any other file.

A source reference never opens a dot-folder (.git, .board, .env), with one exception for old links in replies: the workspace’s former `.apetown/results/` folder. Current links point into `results/`. Teammates stay inside their workspace. Code opens with the file explorer's colouring and a picture opens as the picture.

![[../../board/src/doc-embeds.ts#withinOr]]

![[../../board/src/doc-embeds.ts#resultsOf]]

![[../../board/src/doc-embeds.ts#documentDownload]]

## Delete a document

**Delete** in the document window and on a document's own page asks first, then removes the document for everyone. It stands on every Markdown, text and CSV document, published files and notes included. It is there for whoever may edit documents on the board; teammates read them.

![[../../board/src/client/document-tabs.tsx#mountDocumentTabs]]

The deletion is a commit of its own, so History keeps the text. A copy also stays in the workspace's `.board/deleted-documents`, because Git may not have the last edit. A public document goes together with its source, and a book with all its chapters.

![[../../board/src/doc-delete.ts#deleteDocuments]]

![[../../board/src/doc-delete.ts#documentPair]]

When Git refuses the commit, the document is put back:

![[../../board/src/doc-delete.ts#deleteCommitted]]

## Files attached in a chat

Every chat accepts up to four files of up to 200 MB each: the owner's chat, a whole-workspace teammate's chat, a project-only teammate's chat and the conversation with the personal agent. Each file is checked and saved under its own extension; a picture's bytes must match its type.

The limits stand in one place:

![[../../board/src/chat-image-limits.ts]]

The page sends a file in parts as soon as it is attached. After a lost connection or a board restart it goes on from the last byte the board has:

![[../../board/src/client/file-upload.ts#uploadFile]]

The board checks the free disk first and writes each part to disk as it arrives. An upload nobody sends is removed after a day:

![[../../board/src/harness/file-uploads.ts#handleUploads]]

![[../../board/src/harness/file-uploads.ts#append]]

![[../../board/src/harness/file-uploads.ts#sweepUploads]]

The message names the upload, and only the person who uploaded a file can send it:

![[../../board/src/harness/chat-images.ts#parseChatImages]]

A picture that is too large for a model goes to it as a smaller copy; the original stays for download:

![[../../board/src/harness/file-uploads.ts#smaller]]

Downloads are read from disk while they are sent:

![[../../board/src/file-response.ts#fileResponse]]

Deleting a message deletes its files, unless another message of the chat still has them. A bulk removal by the workspace agent keeps them, because it can be restored:

![[../../board/src/harness/project-chats.ts#dropFiles]]

An agent with a shell gets each saved file's path:

![[../../board/src/harness/chat-images.ts#chatFileNote]]

A project-only teammate's agent has no shell, so it gets a text file's contents in the message, and any other file by name:

![[../../board/src/harness/chat-images.ts#chatFileContents]]

A refused file says why under the message box: over the limit (before anything is sent), too many files, a wrong picture type or too little free disk.

## Workspace agent: rename, move, delete

The workspace agent renames its workspace once its own turn has ended, deletes a project only with the project's confirmed name, and moves a project with its repository, cards, chat, decisions and Result to another workspace of this board. The old workspace address forwards to the new name, and the new name becomes the workspace's display name, so the side panel, switcher, header, teammate sign-in and message labels all show it.

![[../../board/src/workspace-admin.ts#renameWorkspace]]

![[../../board/src/workspace-admin.ts#moveProject]]

![[../../board/src/workspace-admin.ts#deleteProject]]

A deleted project's decisions go with it into the board's deleted-projects folder, in the same folders, so moving them back restores them. On start the board does this for projects deleted earlier too, and takes an answer an earlier move left behind to its question.

![[../../board/src/workspace-admin.ts#setAsideDeletedDecisions]]

![[../../board/src/workspace-admin.ts#carryLeftAnswers]]

## One login, one workspace

A teammate login belongs to one workspace. A host name under publicBoard.hosts is tied to one workspace: only that workspace's logins sign in there, and a teammate's tree lists only that workspace.

![[../../board/src/team-routes.ts#teamAccess]]

## Full access for a teammate

The owner sets a login's access in Settings › People: one project, the whole workspace, or **Full access**. Full access opens the workspace's own settings, subscriptions, people, projects, cards and services. The server decides each request:

![[../../board/src/people.ts#memberMay]]

Only the owner gives or removes Full access. A login that also opens other workspaces cannot have it, and shell commands for checks stay with the owner.

A subscription added by a teammate carries its workspace's name from the first save. Other workspaces, the board default and the relay do not use it:

![[../../board/src/team-subscriptions.ts#teamSubscriptions]]

![[../../board/src/harness/custom-urls.ts#visibleCustomUrls]]

A rename takes the subscriptions along, and a deleted workspace keeps them under its folder name in the deleted folder:

![[../../board/src/harness/subscriptions.ts#moveWorkspaceSubscriptions]]

These limits cover the board's pages and requests. Shell commands run by a teammate's project agent use the board's own system account and are not isolated from its files.

## Connected apps

![[../connected-apps.md]]

The public listener answers these addresses before the normal sign-in. An app's key works at `/mcp` only and is never a board session:

![[../../board/src/app-sign-in.tsx#AppSignIn]]

An app is named by the web address of its description. That address is read only after the person has signed in, and never from a private network:

![[../../board/src/app-description.ts#describeApp]]

![[../../board/src/app-description.ts#returnAddress]]

![[../../board/src/app-description.ts#publicAddress]]

Only digests of keys are stored. Each use asks again whether the login and its password still stand:

![[../../board/src/connected-apps.ts#ConnectedApps]]

The personal agent and connected apps share one rule for what a login opens:

![[../../board/src/team-accounts.ts#opensWhole]]

The read-only tools and the MCP side:

![[../../board/src/app-context.ts#contextTools]]

![[../../board/src/app-context.ts#contextServer]]

## Messages to other workspaces

A workspace agent (or a project agent in a turn the owner started) sends a request to another workspace's agent or one of its projects, on this Mac or on a board listed in the data folder's remote-boards.json (the server board through the SSH bridge, http://127.0.0.1:5195). The receiving chat shows `[from <workspace> workspace agent]`; the sender's reply links to the turn it started.

![[../../board/src/harness/workspace-messages.ts#sendToWorkspace]]

![[../../board/src/harness/workspace-messages.ts#readWorkspace]]

## Document changes under a reply and History

A merge records which files it added and deleted and its commits; a document link says Added, Edited or Deleted and opens History with that turn's commits selected. Code saved as text (`*.ts.txt`) is never a document.

![[../../board/src/harness/project-chats.ts#changeKinds]]

![[../../board/src/doc-history.ts#documentHistory]]

**Open this version** in History shows the whole document as it stood at that commit: what the commit removed is crossed out in place, what it added is green. **Older** and **Newer** step through the versions, **Next change** goes to the next mark, **All versions** returns to the list. An embed stays the line it is, because the file it names has changed since.

![[../../board/src/doc-history.ts#documentVersion]]

![[../../board/src/doc-book.ts#versionHtml]]

![[../../board/src/doc-changes.ts#markChanges]]

## Read tab, PDF and transclusions

A document opens in Read. The server renders it once, with its transclusions and pictures inside:

![[../../board/src/doc-book.ts#readingHtml]]

It is one text to scroll, with its contents beside it. The headings divide it into pages, which the ← and → keys and the bar under the text step through:

![[../../board/src/client/document-reader.tsx#splitPages]]

![[../../board/src/client/document-reader.tsx#mountReader]]

The text scrolls the same way in the window and in the page of a document: the reader keeps to the height of either. In the page, scrolling past the end of the text goes on to the log of the document's agent.

The reading font, Source Serif 4, is served by the board; the person's document font, size, spacing and width override it:

![[../../board/src/reader-style.ts#READING_FONTS]]

| Line in a document | Read and the PDF show |
|---|---|
| `![[part.md]]` | the document in a frame titled with its first heading, which the body then leaves out |
| `![[x.jpg]]`, `![](x.png)` | the picture, relative to the document that names it, inside embedded documents too |
| `![[site/page.html]]` | the page itself in a sandboxed frame |
| `![[site/page.html#show]]`, `![[site/page.html#L10-L20]]` | that code |

In Read a frame folds: whole documents, long code and nested frames start folded. The PDF prints everything open.

![[../../board/src/doc-book.ts#expandEmbeds]]

![[../../board/src/doc-book.ts#separateEmbedLines]]

![[../../board/src/doc-embeds.ts#withoutTitle]]

![[../../board/src/doc-embeds.ts#servePage]]

Download PDF prints this page:

![[../../board/src/doc-book.ts#printHtml]]

## Workspace theme

The sidebar separates the shared theme from personal language and reading preferences saved for this workspace in this browser. Workspace settings apply to everyone in that workspace.

The arrow opens personal app settings. A click inside keeps them open; a click outside closes them. The planner’s **New chat** and **Manage subscriptions** windows follow the same rule as workspace settings, without needing a Services button.

![[../../board/src/personal-sidebar.ts#client]]

![[../../board/src/client/workspace-legacy.tsx#showNewChat]]

Append `?theme=light` to open without overrides, then choose Restore Light. Preview affects only this tab.

![[../../board/src/themes.ts#safeCSS]]

![[../../board/src/themes.ts#setWorkspaceTheme]]

![[../../board/src/theme-client.js#workspaceEditor]]
![[../../board/src/themes.ts#themeFor]]

## Check writer

A requirement that is not built yet gets a test plan. When an agent submits a new command, the board compares it with the requirement and the original plan independently. No review, no save. A negative verdict is final for that submission. The reviewer uses the workspace’s authorized subscriptions that offer its model, including eligible custom URLs, before trying another model. Review is separate from the branch model: it can use other models from either provider. A selected custom endpoint stays pinned and an explicit review model stays fixed. If the reviewers have no quota, the agent records the failed submission and finishes recording the other tools in that step. Only this request waits for reviewer quota; an available chat model cannot release it early. At reset or on subscription change the agent resumes with the proposed check and the instruction to recheck whether it is still needed. The board never runs an unreviewed command from history.

![[../../board/src/card-actions.ts#saveTaskCheck]]

![[../../board/src/board-validator.ts#easierCheck]]

![[../../board/src/harness/check-review.ts#reviewCall]]

![[../../board/src/board-validator.ts#checkFromAnswer]]

## Custom URL subscriptions

**Custom URL** is a subscription made of an address and a key: the models run on the subscriptions signed in behind that address. It is offered in the subscriptions window, in Board settings and on the Connect account page. Claude models use Anthropic Messages, GPT models use OpenAI Responses.

Nothing is saved before the address lists its models and answers one short request:

![[../../board/src/custom-url-routes.ts#saveCustomUrl]]
![[../../board/src/harness/custom-url-call.ts#testCustomUrl]]
![[../../board/src/harness/custom-urls.ts#customAddress]]

The key stays in `subscriptions/custom-urls.json` (0600) in the private installation folder; the page gets only the name, the address and the providers. A redirect is refused:

![[../../board/src/harness/custom-urls.ts#saveCustomUrls]]
![[../../board/src/harness/custom-url-call.ts#stay]]

Its row shows the email and the 5-hour and weekly use of each subscription behind the address, when the address lists them at `/v1/accounts`, as our relay does. For a ChatGPT sign-in whose limits the relay cannot read, the owner sees this computer's reading of the same account:

![[../../board/src/harness/custom-url-usage.ts#customUsage]]
![[../../board/src/harness/custom-url-usage.ts#usageHere]]
![[../../board/src/client/subscription-usage.tsx#usageLines]]

Chat turns choose it like any other subscription (see Waiting for quota). Its limit is kept per model. The check writer and connection test use the selected connection:

![[../../board/src/harness/model-call.ts#modelCall]]
![[../../board/src/harness/custom-url-call.ts#callCustomUrl]]

A workspace can use a signed-in Claude subscription together with a custom URL that serves only GPT, or the other way round. Such a URL is chosen for its own provider; the other choice and the workspace's model stay. One that serves both is chosen for both:

![[../../board/src/harness/subscriptions.ts#useSubscription]]

When the signed-in subscriptions have no quota left, a turn goes on through a custom URL that has the model, unless the workspace is not granted it:

![[../../board/src/harness/chat-models.ts#turnProfiles]]

Choosing one in a workspace keeps the current model when the address offers it:

![[../../board/src/custom-url-routes.ts#connectCustomUrl]]

![[../../board/src/client/subscription-usage.tsx#CustomUrlForm]]

![[../../board/src/projects-page.ts#connectPage]]

## New project folders

![[../../board/src/project-repository.ts#workspaceFolderName]]

## Interface language

The language switch translates only what changed, and nothing while the page is in English.

## A workspace theme reaches open pages

Every open page of a workspace reads its shared theme every 4 s, and when it comes back into view, and takes up a change someone else made without a reload.

![[../../board/src/theme-client.js#L152-L185]]

## Shared chats and models

A person writes to their personal agent and in the chat of a branch. The other pages have no message box, and no page has tabs. A project's page shows its purpose, its links, its branches and what changed. A document of a project's repository is one page with its agent's log under it, the newest turn first.

A login limited to one project has no personal agent. It keeps the chat and the tabs, and both panes stand side by side from 1200 px:

![[../../board/src/client/workspace-legacy.tsx#paintProjectTabs]]

**Chat messages** in the sidebar settings chooses Mine or Everyone. The browser keeps the choice for each person across projects, reloads and board restarts. **Mine** filters the existing chat for each teammate and the server owner. **Everyone** shows all authorized turns. A direct turn link reveals its target. Both views keep the same busy state, queue and conversation. Solo boards show all turns.

![[../../board/src/client/workspace-legacy.tsx#chatAudience]]

Teammates limited to the same project share one conversation. While a reply is being written, **Send** is off for all of them and the board refuses a second message:

![[../../board/src/scoped-project.tsx#room]]

### Earlier messages and branch replies

Branch chats are on by default. For a board-wide rollback only, start the board with `ARPEH_BRANCH_CHATS=0` and reload the page. This restores the workspace and project composers on their original histories without copying any messages. It does not let a personal agent forward new work there. Remove the setting or use `1` to return to branch chats.

![[../../board/src/client/workspace.client.tsx#mount]]

A project page has no link to its earlier messages. **Open** beside a message in a log and a `#turn-` link both open its conversation, oldest first. A link to a follow-up opens the same conversation and highlights that exchange.

![[../../board/src/harness/project-chats.ts#newestMessages]]

![[../../board/src/message-thread.ts#threadOf]]

Only a branch message can be a reply destination. On a screen wider than 900 pixels **Reply in** above the personal agent’s text box names that branch. **Ask separately** uses the ordinary personal agent instead. An existing draft stays separate when a message opens. The voice conversation is unchanged.

![[../../board/src/client/workspace-legacy.tsx#showDestination]]

![[../../board/src/client/workspace-legacy.tsx#chatMessageFor]]

The personal agent passes the typed reply to the original branch without asking a model to guess where it belongs. The board checks workspace access, the stored project and the actual branch again. A teammate keeps their own identity. The queue keeps follow-ups separate. The original agent gets the selected exchange and recent replies before the new question.

![[../../board/src/harness/personal-agent.ts#passFollowUp]]

![[../../board/src/harness/project-chats.ts#threadNote]]

![[../../board/src/message-thread.ts#threadText]]

### The place in the chat

The chat follows its newest line until the reader scrolls up, and a redraw keeps the place they scrolled to.

![[../../board/src/client/workspace-legacy.tsx#readerMoved]]

![[../../board/src/client/workspace-legacy.tsx#logDrawn]]

### Reconnecting during a turn

![[../../board/src/client/workspace-legacy.tsx#loadParallelChat]]

![[../../board/src/client/workspace-legacy.tsx#drawAgentState]]

![[../../board/src/harness/project-chats.ts#resumeInterruptedTurns]]

On Linux the system counts the programs it ended for memory. When Claude was killed and that count grew during the request, the reply names memory as the cause, not the sign-in, and continues like any other reply that broke off.

![[../../board/src/harness/claude-code.ts#MemoryOut]]
![[../../board/src/harness/project-chats.ts#killedLately]]

The same function continues a reply whose program ended while the board kept running. Nothing is started while the disk is full. A message sent then is saved, says in the chat why it waits, and starts within a minute of there being room:

![[../../board/src/harness/project-chats.ts#diskFull]]

A picture that was deleted after the agent viewed it does not stop the turn. The model is told that it is gone:

![[../../board/src/harness/chatgpt-responses.ts#imageParts]]

The chat picker groups Claude and GPT and offers the newest revision of each family that any signed-in subscription this workspace may use lists, also when its quota is used up. A sign-in check that does not answer keeps its last result. **Refresh models** rebuilds the list. An older selection stays visible in its chat; refreshing never rewrites a chat, a thinking level or a past turn. Choosing a model changes this chat only; a model sent with an agent request applies only to that request. Queued requests with overrides or different authors stay separate.

![[../../board/src/harness/chat-models.ts#chatModels]]
![[../../board/src/harness/model-catalog.ts#subscriptionLists]]
![[../../board/src/current-models.ts#currentModels]]

A chat saved on the Ultra level is sent on Maximum, the highest level ChatGPT accepts. The first reply that does so says it in the chat, every one in Turn details:

![[../../board/src/harness/provider.ts#responsesEffort]]

The chat shows the reason and code of a request ChatGPT refuses. The same turn never sends it to that model again:

| Refused | What happens |
|---|---|
| Before the turn did anything | Asked once on another model with quota; the chat names both models and the reason |
| After finished steps | The turn stops and keeps its work; **Continue** goes on from there |
| Because of its content | The turn stops; nothing is reworded or sent to another model |

![[../../board/src/harness/model-fetch.ts#RefusedRequest]]

![[../../board/src/harness/chatgpt-responses.ts#refusal]]

![[../../board/src/client/model-menu.ts#fillModelMenu]]

The menu lists models only. Subscriptions are managed in the window under the usage label. Existing documents linked under replies open in Read; History selects the turn’s changes. Deleted documents open directly in History.

![[../../board/src/harness/answering.ts#answeringSubscriptions]]
![[../../board/src/harness/project-chats.ts#startQueuedTurn]]

## Short replies and dated documents

![[../../board/src/harness/document-reply.ts#SHORT_REPLY]]

![[../../board/src/harness/document-reply.ts#RESULT_DOCUMENT]]

The agent of a project saves such a document in the repository of the workspace:

![[../../board/src/harness/document-reply.ts#workspaceDocuments]]

![[../../board/src/harness/project-chats.ts#noteWorkspaceDocuments]]

A finished reply that is too long or holds a table goes back to its agent once, except for explicit requests such as “Put the full table here in chat”. Nothing is cut off. The personal agent reports the work of the agent that wrote the document.

![[../../board/src/harness/depth-review.ts#lengthReview]]

The workspace agent writes its own findings as documents under docs/ in its checkout. When its reply ends, only dated reports and research are merged into the workspace's repository and linked under the reply; any other file it changed stays behind.

![[../../board/src/harness/project-chats.ts#mergeChatProjects]]

A report and the one it replaces embed each other. The Read tab opens each of them once; the inner reference is a link.

![[../../board/src/doc-book.ts#expandEmbeds]]

## Who sent a message

![[../../board/src/harness/message-sender.ts#messageSender]]

![[../../board/src/harness/message-sender.ts#forwardedFrom]]

## Quoting a message

Select words on a page, in a document or in a message and press **Quote** (or Q), or press **Quote** beside a whole message. Quote takes the selection at the instant of the press, even if the selection grew after the button appeared. The quote goes into the personal agent’s message box at the cursor. Quotes from a branch’s own messages go into that branch’s box. Type a comment directly under each quote, or move the cursor to insert a quote before a comment already written. Remove it with × or Backspace at the start of its comment. The browser keeps the quotes and their places with the draft.

![[../../board/src/client/message-box.tsx#createMessageBox]]

![[../../board/src/client/chat-quotes.tsx#wordsIn]]

![[../../board/src/client/chat-quotes.tsx#mountQuoteButton]]

The page names the turn and the words. The board reads the writer and the time from the stored turn, accepts only turns of the same chat and marks words it cannot find in the original.

![[../../board/src/harness/chat-quotes.ts#settleQuotes]]

A quote for the personal agent names the page it was taken from. A message is read again from its own chat, only when this person can open it; words selected on a page are kept as selected:

![[../../board/src/harness/page-seen.ts#quoteSources]]

Quotes are stored beside the text, so they never count as the person’s own words. Each quote keeps its place when a message is sent or edited in the queue. The agent receives the same order, with the quoted material marked separately from the person’s comments. Older messages without positions keep their original order.

![[../../board/src/chat-quote-text.ts#joinParts]]

![[../../board/src/chat-quote-text.ts#settleParts]]

![[../../board/src/client/workspace-legacy.tsx#placedNodes]]

![[../../board/src/chat-quote-text.ts#withQuotes]]

A quote in a sent message leads back to the original, which is loaded when it is not among the newest messages.

![[../../board/src/client/workspace-legacy.tsx#openQuoted]]

![[../../board/src/client/workspace-legacy.tsx#showOriginal]]

![[../../board/src/client/chat-quotes.tsx#showQuoted]]

## Showing a reply of another chat

A message can show a reply of another chat, whole or a part, in a frame that folds. A person selects words and presses **In another chat**, presses it beside a whole reply, or puts a message link on a line of its own. The list offers branches, because people write only in branches and to their personal agent; a draft already in the chosen branch stays:

![[../../board/src/client/reply-pick.ts#pickPlace]]

An agent writes the link and a few words of the part:

![[../../board/src/reply-embed-ref.ts#replyRef]]

The message is stored with the link and line numbers only, so no word of the other chat stands in it:

![[../../board/src/reply-embeds.ts#settleReplies]]

![[../../board/src/reply-passage.ts#placeOf]]

The words are read from the saved reply each time a frame comes into view, after the board has checked that this reader may open that workspace. A long passage arrives without its words until it is unfolded. A removed reply, a passage that is not there and a closed workspace are each named in the frame:

![[../../board/src/reply-embeds.ts#shownReply]]

![[../../board/src/client/reply-frames.ts#mountReplyFrames]]

The agent that receives the message reads the words as material, within the access of the person who wrote it:

![[../../board/src/reply-embeds.ts#repliesForAgent]]

![[../../board/src/harness/reply-access.ts#replyReader]]

Conversations with a personal agent lie outside every workspace, so no link reaches them. Replies of another board are not shown; the frame links to the original.

## Continuing a stopped request

A shared turn link opens the source project. **Continue** uses its saved progress; **Retry** is for a request with no tool work. Both create a follow-up as the signed-in sender, never with more access than the original. Mine and Everyone change visibility only. Check the latest reply instead if the chat has moved on.

![[../../board/src/harness/project-chats.ts#linkedChat]]
![[../../board/src/harness/project-chats.ts#workspaceFeed]]
![[../../board/src/harness/project-chats.ts#continuationMessage]]

Partial tool calls of an interrupted response are discarded and completed steps stay in the request. Stop and quota do not trigger this retry.

![[../../board/src/harness/chatgpt-responses.ts#createChatGPTPlanCall]]

## Waiting for quota

Owner, 1 January 2027: the board chooses the subscription for the model, never the provider. The subscription asked first in this workspace gets the first call of each new turn, including requests sent by another agent. When it reaches its quota, the turn tries every other subscription authorized for this workspace that has the same model, at the same thinking level, custom URLs last. It stays on the working one for the rest of the turn, without changing the order. With no workspace choice the board default is asked first, so switching it takes effect at each chat's next turn; only when neither is signed in with this model does Claude prefer the last account the chat used.

A host can restrict the pool in its private `subscriptions/routing.json`: `{"*":{"codex":["own"],"claude":[]},"velenie":{"claude":["own","profile-id"]}}`. Use only profile IDs from owner Settings. With this file present, only listed board accounts are allowed. Accounts added inside a workspace stay available there and nowhere else.

![[../../board/src/harness/chat-models.ts#profiles]]

When a provider reports that the quota is used up, only the unanswered model call is repeated, never a finished tool:

1. Another subscription with the same model. Chat does not announce a quota switch; the reason is in Turn details.
2. The newest model of the nearest size that has quota, from the same provider. Chat shows only the name of the model that answered; Turn details explains the change. The explanation counts connections blocked by quota for the requested model, not distinct subscriptions: a relay may share accounts with other connections. The next request starts on the chat's own model again.
3. A limit that ends within two minutes is waited out inside the turn.
4. Otherwise the turn leaves the chat and goes back to its place in the queue. Messages on the same model wait with it; messages on other models start.

A model that does not work (a server error, no connection, a program that ended without an answer) is replaced in the same way, by the next model of the same provider that answers. A program that broke off is asked once more first, a ChatGPT server error once more after 2 seconds; only when no other model works is ChatGPT asked again with longer waits. When none answers, the turn ends with what the chosen model said. A ChatGPT sign-in that declines one model is still asked for the backups; one that must be renewed is asked for none.

![[../../board/src/harness/turn-routing.ts#notAnswering]]

A request to slow down, or a refusal while the provider shows quota left, never changes the model: it is asked again after 5, 20 and 60 seconds, then the message waits in the queue for 5 minutes. Only a reset time the provider named is kept for other turns.

The chat, project and personal agent name the provider of the waiting messages, not the chat default. A Claude wait says nothing about ChatGPT quota, or vice versa. The chat and project show the next reset in the viewer’s time zone. **Switch model** runs the waiting messages on another model. **Stop** ends them for good. They start by themselves at the reset, or as soon as a subscription changes. On each minute scan the board also rechecks confirmed quota waits against the same authorized accounts and backup models as a new turn. If another route is available, the original message can run without waiting for the old reset. This check does not send a prompt. A slowdown keeps its own retry time. A provider without a reset time is tried again after 30 minutes.

![[../../board/src/harness/chat-models.ts#comparableModels]]
![[../../board/src/harness/project-chats.ts#parkForQuota]]
![[../../board/src/harness/project-chats.ts#queueState]]
![[../../board/src/harness/project-chats.ts#resumeQuotaWaits]]
![[../../board/src/harness/project-chats.ts#scanQuotaWaits]]
![[../../board/src/harness/turn-routing.ts#availableForTurn]]
![[../../board/src/harness/project-chats.ts#switchWaitingModel]]
![[../../board/src/harness/project-chats.ts#stopWaitingForQuota]]
![[../../board/src/client/workspace-legacy.tsx#quotaWaitNode]]

![[../../board/src/harness/turn-routing.ts#turnRouter]]
![[../../board/src/harness/turn-routing.ts#activeDeadline]]

A quota reading never shows more than 100%: Claude counts the request that crossed the limit in full.

## Urgent messages

A message its sender called urgent starts before everything else that waits in that chat and project. A running reply is not cut off.

## The way of working of a workspace

What stands in `docs/how-we-work.md` of a workspace folder is given to the personal agent of everyone who can open that workspace, to its workspace agent and to the agents of its projects. It is read again for each reply.

![[../../board/src/workspace-rules.ts#workspaceRules]]

## Requests between projects

In a turn the owner started, a project's agent sends another project of the workspace a request with project_message, labelled "[<project> project's agent]". A sender label already in the text is not repeated. With card, the request starts in the chat of that requirement, also in the same project.

![[../../board/src/harness/workspace-messages.ts#withoutSenderLabels]]
![[../../board/src/harness/project-chat-prompt.ts#PASS_ON_LINE]]

Every agent keeps a record of the requests it sent, in its own chat folder, and can change only those. A request sent in a turn with the owner's rights is changed only in a turn with the same rights:

![[../../board/src/harness/sent-requests.ts#sentTool]]

The agents are told to change the waiting request instead of sending a correction after it:

![[../../board/src/harness/project-chat-prompt.ts#SENT_LINE]]

The state of a request is read where it landed. What cannot be read is reported as not known, never as waiting:

![[../../board/src/harness/sent-requests.ts#sentState]]

An edit and the start of a request take the same lock, so a request either starts with the new words or its sender hears that it has started:

![[../../board/src/harness/project-chats.ts#changeRequest]]

A started reply is stopped only when the sender asks for it and the reply answers nothing else. The corrected words stand first in the queue before the stop:

![[../../board/src/harness/project-chats.ts#stopRequest]]

A connected board must confirm the change by name. An older board, which cannot, never counts as changed:

![[../../board/src/harness/sent-requests.ts#askChange]]
![[../../board/src/harness/project-chat-prompt.ts#DECIDED_LINE]]

## The state of a requirement

![[../../board/src/card-lane.ts#taskLane]]

![[../../board/src/card-lane.ts#taskWord]]

A later failure replaces a pass, except in a checkout that does not have the work that passed yet.

![[../../board/src/board-tasks.ts#lacksPassedWork]]

## What a check may run

| Requirement | Check |
|---|---|
| A feature | The action and its expected result, written in the command |
| The tests pass | The whole suite, without a file or a name filter |

Test files, test runners, package test scripts and script files are refused before they run, whoever saves the check: the owner, an agent, the check writer or a plan line. A refused draft goes back to the check writer once with the reason. A check saved before the rule keeps running until it is replaced.

`apetown check validate '<command>' --requirement '<text>'` gives the same answer without saving.

![[../../board/src/check-rule.ts#checkRefusal]]

![[../../board/src/check-rule.ts#isAboutTestsPassing]]

![[../../board/src/board-tasks.ts#saveBoardTask]]

## How a check runs

Finished replies share one automatic check slot across all projects and workspaces. Each chat rejoins the queue after one check, not after its whole project. Run check still works independently. The owner can see the active count, queue and peak since startup in `turnChecks` on `/api/board/running-turns`.

![[../../board/src/turn-checks.ts#inLane]]

When catching up, the same scan can cover multiple replies with one fresh set of results for the same project at the same clean Git revision. No earlier pass is reused. Different revisions, uncommitted changes and later replies get their own checks. Each chat records the outcome; each card records only actual runs.

![[../../board/src/turn-checks.ts#startTurnChecks]]

![[../../board/src/turn-checks.ts#cleanHead]]

A result command, like a card command, has its children tracked even when they leave its process group. If the service manager cannot identify protected services, cleanup waits for the next sweep rather than risk ending one.

![[../../board/src/run-collect.ts#runCollect]]

A check runs on the Bun that runs the board, also when another version stands first in PATH. After 40 seconds it is stopped and counts as could not run.

![[../../board/src/board-tasks.ts#runBoardValidation]]

## A check always says what it found

The check writer ends every check with a readable line, on a pass and on a failure; a run that printed nothing is recorded with a line saying so and its exit code.

## Models for new workspaces

Settings › Models has Refresh models and, under it, the model and thinking level new workspaces start on: one for Claude, one for GPT. They are kept for the whole board; existing workspaces keep their own model.

![[../../board/src/harness/model-defaults.ts#BUILT_IN_DEFAULTS]]

![[../../board/src/harness/model-defaults.ts#saveModelDefaults]]

Refresh models asks every signed-in Claude and ChatGPT subscription for its own list and shows each list in full under the button. A list that cannot be read keeps its last result. The chat menu shows the newest model of each kind.

![[../../board/src/harness/chat-models.ts#refreshSubscriptionModels]]

![[../../board/src/harness/model-catalog.ts#subscriptionList]]

A refresh that reads no models says so next to the button.

![[../../board/src/harness/codex-models.ts#accountModels]]

## Presentations, research and design

A project agent matches its effort to the request:

![[../../board/src/harness/project-chat-prompt.ts#depthLine]]

A workspace agent passes such a request on as a brief:

![[../../board/src/harness/project-chat-prompt.ts#BRIEF_LINE]]

Two skills for this work ship with the board and are on for every project:

![[../../board/src/bundled-skills/presentation/SKILL.md]]

![[../../board/src/bundled-skills/research/SKILL.md]]

The board recognises this work by the opening of the message and has the agent look at it once more before its reply goes out:

![[../../board/src/harness/depth-review.ts#depthKind]]

![[../../board/src/harness/depth-review.ts#depthReview]]

Every agent answers questions about the outside world from sources:

![[../../board/src/harness/project-chat-prompt.ts#RESEARCH_LINE]]

An answer to such a question that opened no outside source goes back once:

![[../../board/src/harness/depth-review.ts#outsideReview]]

A source counts as opened only when the search or page read ran and returned something:

![[../../board/src/harness/depth-review.ts#openedSource]]

![[../../board/src/harness/depth-review.ts#commandsRun]]

![[../../board/src/harness/depth-review.ts#gaveSomething]]

A researched reply that gives the agent's own view, or a number or advice without a link, goes back once too:

![[../../board/src/harness/depth-review.ts#opinionReview]]

What counts as an own view and as a sentence without a source:

![[../../board/src/harness/depth-review.ts#ownView]]

![[../../board/src/harness/depth-review.ts#unsourced]]

What counts as such a question, by whole words:

![[../../board/src/harness/depth-review.ts#outsideQuestion]]

## What an agent learns from earlier turns

The board lists the calls that failed in a chat's newest six finished turns, merged when the same failure repeats, with the later call of the same purpose that worked. The list goes into the agent's context with every request, and older turns drop out by themselves.

![[../../board/src/harness/turn-lessons.ts#recentLessons]]

![[../../board/src/harness/turn-lessons.ts#firstErrorLine]]

turn_review gives a turn, a project's chats or a whole workspace in one page: totals, repeated failures, slowest calls, repeated identical calls, then each turn with its failed calls and their first error line. Longer reviews page with offset.

![[../../board/src/harness/history-search.ts#historyReview]]

Decisions a project asked that still wait for the owner are listed in its agent's context; the answer arrives as the chat's next message by itself. An answer or a dismissal ends the waiting.

![[../../board/src/project-agent-context.ts#waitingDecisions]]

![[../../board/src/harness/board-status.ts#pendingDecisions]]

The agent's instructions give the exact Result address, the document address pattern and the starter Result file.

![[../../board/src/harness/project-chat-prompt.ts#resultHelp]]

A project's preview address serves committed pptx, docx, xlsx, odp, odt, ods, zip, pdf and epub files as downloads. Uncommitted files, dot folders and node_modules stay closed.

![[../../board/src/delivery-projects.ts#downloadTypes]]

## Workspace header

The workspace page shows Vision and Purpose only when they have text; a click edits them there. Settings > General edits both, empty or not. They are saved in the workspace's GOALS.md.

![[../../board/src/client/workspace-legacy.tsx#workspaceBriefInputs]]

## Public address

A project's public address and the commit live there come only from the records the cloudflare-host skill's publish command writes, one `<host>.json` per address, in the folders below (the Mac board's setting `publishedDirs`; by default the install's `published` folder and the server's `/var/lib/arpeh/published`).

![[../../board/src/published-apps.ts#publishedDirs]]

The project page watches each record and release result, so a new live version or a failed release shows the next time it reads the project.

![[../../board/src/published-apps.ts#publishedFiles]]

![[../../board/src/published-apps.ts#projectPublished]]

An address with its own release process on this server, such as VelenieBot's, is published by that process alone. The board shows the reason when its last run failed:

![[../../board/src/published-apps.ts#releaseOf]]

The agent's opening context carries the addresses. The agent publishes a finished change once its tests pass, except where such a process does it:

![[../../board/src/published-apps.ts#publishedContext]]

The project page shows each address beside Objective and Purpose, a "site is behind" notice with Publish when main is newer (Publish asks the project's agent to publish), and the last failed release of an address with its own release process:

![[../../board/src/client/workspace-legacy.tsx#publishedNode]]

## History tools

An agent has four history tools, one job each. message_search finds words in earlier messages, replies and tool results and leaves out what the turn's context already holds: the current turn, and every message and reply quoted whole under Previous turns. It says how many it left out; include_context shows them. Tool outputs of earlier turns (the context keeps only their sizes) and turns summarized under Earlier stay searchable. history_sql never drops rows: its events table has an in_context column instead. turn_read opens one turn, turn_review reviews turns.

A search reads one turn at a time and keeps only the newest matches it will show, so its memory does not grow with the length of the history. turn_review keeps only its counts and the short lines it can print, and older history is read row by row. The time of each turn is kept in the index, so numbering the turns reads only the files that changed.

![[../../board/src/harness/history-search.ts#historyText]]
![[../../board/src/harness/history-search.ts#eventsInOrder]]
![[../../board/src/harness/history-search.ts#turnsInOrder]]
![[../../board/src/harness/history-search.ts#inContextTest]]
![[../../board/src/harness/history-search.ts#historyTool]]
![[../../board/src/harness/project-chat-prompt.ts#historyTools]]

## New workspace dialog

**+ New workspace** under the tree, the home page button and the old link /board/projects?new=1 open one dialog over the current page. Cancel, Escape and Back close it and leave the chat, scroll position and draft as they were. A board without workspaces shows the same form on the page itself.

![[../../board/src/client/new-workspace.tsx#openNewWorkspace]]

![[../../board/src/client/new-workspace.tsx#onPop]]

The name comes from the answer to What do you want to build? until the owner edits it.

![[../../board/src/client/new-workspace.tsx#workspaceName]]

![[../../board/src/client/new-workspace.tsx#mountForm]]

![[../../board/src/new-project.ts#createNewProject]]

## Creating a workspace and moving a project

The workspace agent creates a workspace with workspace_create, only when the owner asks, through the New workspace form's code; it starts on the default model from Settings. project_move refuses while the project's agent is replying or has waiting messages. It carries the project's cards (their checks' board addresses rewritten), chats, decisions, documents, Result and the state of its running previews, which keep running. A record of the move makes the old links forward: the project page, its documents, its Result and API addresses, a link to one message, also when it names only the old workspace, and a workspace_message naming the old workspace.

In a message the owner typed in a workspace's own chat, project_move also takes projects from another workspace into that one, one or all. All are checked before the first moves. workspace_archive sets the source aside once it has no projects, running replies or waiting messages. A teammate's message and a message forwarded from another workspace have neither.

![[../../board/src/workspace-admin.ts#moveWorkspaceProjects]]

![[../../board/src/workspace-admin.ts#archiveWorkspace]]

![[../../board/src/workspace-admin.ts#moveProject]]
![[../../board/src/workspace-admin.ts#movedProjectLocation]]
![[../../board/src/workspace-admin.ts#renamedWorkspaceLocation]]

## Git commands of the board

The board runs its git commands one after another. On Bun 1.2.21 the end of a finished command is sometimes never reported. The board then stops waiting about a second after the process is gone. A command that only reads is asked once more; a fetch, merge or push counts as failed and is not repeated.

![[../../board/src/run-file.ts#runFile]]

![[../../board/src/git-queue.ts#READS]]

![[../../board/src/git-queue.ts#next]]

After **Pull** or **Push**, both buttons stay busy until the Repository window has read the new counts. It shows the result beside those counts. An older read cannot replace them, even if it finishes last. Changing the main branch also discards any earlier read.

![[../../board/src/client/workspace-legacy.tsx#projectCodeNodes]]

A Repository or Skills window that gets no answer within 8 seconds says so and offers **Retry**.

### Local work and server review

The owner pairs the two projects in `repository-links.json` in each installation’s private data directory. Each entry has `side` (`local` or `server`), `board` (a configured remote board name) and matching `local` and `server` records: workspace, project ID, title, repository folder and branch. Only the local entry needs `origin`, the exact Git URL of that server folder. The optional local `retiredTip` is a preserved commit: on their next turn clean chat checkouts still at that exact commit start a new branch instead of replaying the retired history.

![[../../board/src/repository-link.ts#repositoryLink]]

**Pull** takes the linked server’s current main only by fast-forward. **Push for review** checks the two boards agree on both projects and that the local branch includes shared main. It sends just that committed tip to a staging ref over Git. No conversation or working directory is copied.

![[../../board/src/repository-link.ts#linkedTransfer]]

The private server board checks the base again under the project merge lock, pulls into a review branch without force, verifies the result and records the local branch list. Retry the same Push if the confirmation was interrupted. A conflicting review stays intact. Review, merging and any automatic release on shared main remain separate.

![[../../board/src/repository-link.ts#receiveReview]]

The local board reads the server’s current branches. The server labels the local branches as a snapshot at Push. A failed read does not mean the repositories match.

![[../../board/src/repository-link.ts#linkView]]

![[../../board/src/repository-link.ts#repositoryPosition]]

![[../../board/src/client/workspace-legacy.tsx#loadProjectDetail]]

## Bun version

| Bun | Leaving a page while it is still loading |
|---|---|
| 1.2.21, 1.2.23 | can crash the whole board |
| 1.5.0 | no crash in repeated tests |

Run the board on Bun 1.5.0 or newer.

![[../../board/src/leave-loading-page.browser.test.ts]]

## What an open chat loads

An open page asks for its chat every 2 seconds. The board keeps each finished turn’s row in memory until one of its files changes. The chat sends step labels, status, timing and references, but no tool inputs or outputs, not even previews. A decision or merge link carries the destination, not the log that produced it.

![[../../board/src/harness/project-chats.ts#turnRow]]

![[../../board/src/harness/project-chats.ts#chatEvents]]

![[../../board/src/harness/project-chats.ts#turnMergeCommit]]

![[../../board/src/harness/turn-produced.ts#turnProduced]]

A turn's model, time and token use are kept in a small file beside its trace, so the trace is read only when the turn is opened:

![[../../board/src/harness/project-chats.ts#traceFacts]]

Opening a running command shows its elapsed time, time limit and last 400 lines (up to 32,000 characters). After a sleep of the computer it says that the limit counts time awake. The output follows new lines unless you scroll up. The final result replaces it when the command ends. The inline interactive terminal keeps its separate owner-only controls and connection.

![[../../board/src/harness/turn-progress.ts#LiveOutput]]

Between steps the line above the message box shows how long the model has been thinking and the tokens it has produced so far, as plain text (owner, 10 December 2026). Written text and tool requests count as one token per four characters. Claude also reports an estimate of its thinking. ChatGPT's thinking counts only when it is sent as text.

![[../../board/src/harness/claude-code.ts#readOutput]]

![[../../board/src/harness/chatgpt-responses.ts#completedResponse]]

![[../../board/src/harness/project-chats.ts#chatThinking]]

![[../../board/src/harness/project-chats.ts#saveProgress]]

![[../../board/src/client/live-command.ts#watchCommand]]

![[../../board/src/harness/project-chats.ts#projectChatTool]]

An answer cut off partway counts as a failed load and is never kept. A slow load continues while data keeps arriving, and only one chat load runs at a time:

![[../../board/src/client/workspace-legacy.tsx#pollJson]]

## Tests end their own processes

Every test run gets its own temporary folder and a watcher. When the run ends, is killed or loses the shell that started it, the watcher ends everything the run started and removes the folder:

![[../../board/test-reaper.ts#L7-L27]]

## Enter on a touch screen

In the chat box, the requirement box, a card's words and the New workspace form, Enter adds a line on a phone or tablet and only the button sends. On a computer Enter sends and Shift+Enter adds a line, at any window width.

![[../../board/src/client/touch.ts#enterAddsLine]]

## Dictating a message or a decision answer

The chat box and every answer field in the decision window use one microphone, so starting a recording in one field ends the one in another. The recording lasts until the microphone is pressed again, the page is left, the text is changed by hand, or 10 minutes pass without a new word. Send pressed while speaking waits for the last words.

![[../../board/src/client/dictation.ts#createDictation]]

The page sends the microphone to the board in numbered pieces. A piece the board did not confirm is sent again, and after a board restart the unfinished phrase is too.

![[../../board/src/client/microphone.ts#openMicrophone]]

![[../../board/src/dictation-routes.ts#handleDictation]]

The board passes the audio to Fish Audio through the voice-jsx-ai package. A recording of up to 5 minutes is read once more as a whole when it ends. In a spoken conversation the live words are used instead, and the board waits up to 3 seconds for the last of them only while a phrase is unfinished or sound followed the last finished one.

![[../../board/src/dictation-routes.ts#finish]]

The browser's own recognition takes over without a key, when Fish Audio refuses, when the key may not read the balance, when `speech.json` has `dictation: false`, or when the account has no more than the reserve left for the bots that share it. The line under the field then says browser recognition, and the words already dictated stay.

![[../../board/src/dictation-routes.ts#creditOf]]

The owner saves the key in Settings › Models › Dictation. It is kept in `speech.json` in the board's installation folder. A key without the permission to read the balance is saved once it has spoken one word.

![[../../board/src/dictation-routes.ts#handleSpeechService]]

## Answering and changing a decision

A decision linked in chat opens over that chat. The linked workspace controls access, receives the answer and keeps the questionnaire draft. Links to other boards use normal browser navigation.

Submitting an answer, to one question or several, keeps the page: the decision closes and its tile shows the answer. Workspace setup opens its next questions in the same pane. An answer that could not be saved stays open with the reason.

![[../../board/src/session-chat-render.ts#boardDecision]]

One limit covers the text of a whole answer, on the board, on a shared link and on the server. Text over it stays in the field and holds the button.

![[../../board/src/decision-limits.ts#overAnswerLimit]]

![[../../board/src/client/workspace-legacy.tsx#checkAnswerLength]]

**Change answer** opens the same form with the current answer in it. The replaced answers stay in the answer's own file under `earlier`.

![[../../board/src/decisions.ts#record]]

The chat that asked gets one message with the new and the old answer:

![[../../board/src/chat-decisions.ts#answerMessage]]

The personal agent sees every open decision of the workspaces its person can open. It puts an answer into one only with sentences that person wrote, and never into a decision that is already answered.

A shared link collects answers until the decision is answered; a guest cannot change theirs.

## Putting a new version live

From the chat's checkout, after merging:

`bun scripts/rollout/start.ts --what "<what changed>" --check <live check file>`

| Live check on the Mac board | Branch `server-ready` on GitHub |
|---|---|
| Passed | Moves forward to exactly that commit |
| Failed, skipped or not finished | Stays where it was |
| Passed, but the board folder held another commit or uncommitted changes | Stays where it was |
| Passed, but the push failed | Stays where it was; the report in the chat gives the error |
| Passed, started with `--mac-only` | Stays where it was; nothing is sent to GitHub, for when GitHub refuses the push |

The server installs from `server-ready`, never from `master`.

![[../../scripts/rollout/ready.ts#rollout]]

![[../../scripts/rollout/ready.ts#liveCheck]]

![[../../scripts/rollout/ready.ts#markReady]]

![[../../scripts/rollout/start.ts#start]]

![[../../scripts/rollout/ready.ts#rolloutEnv]]

![[../../scripts/rollout/ready.ts#boardFolder]]

![[../../scripts/rollout/start.ts#run]]

## Checks on GitHub

| Push to | What runs |
|---|---|
| `master` | Release (the install and repository checks on Windows, Mac and Linux, then the npm upload) and the board tests |
| `server-ready` | The board tests; its commit already passed through `master` |
| Another branch, or a pull request | The install checks, the repository checks and the board tests |

When GitHub has no free Mac it cancels the job after 15 minutes, before any step ran. `retry-unassigned.yml` then asks again, up to three times. A job that started and failed is not retried.

The board tests also run the real board isolated by bgrun on Linux. That test needs bubblewrap and is skipped on a Mac; on GitHub it fails when it cannot run.

![[../../board/src/isolated-board.test.ts]]

## Restarting the board

The rollout does these steps itself.

| Step | Command, from the main checkout |
|---|---|
| Wait with chats open, then briefly hold new turns | `bun board/src/wait-idle.ts --port 5197 --timeout 7200 --hold` |
| Exit 0: restart | The Mac launcher replaces `arpeh-board` under bgrun after the preview handoff below. |
| The restart failed: start what waited | `bun board/src/wait-idle.ts --release` |

On a Mac that still runs an older bgrun, the release moves it to 4.3.2 in place of the ordinary restart. No agent may be replying then: the release waits up to 45 minutes for such a moment, and when only the chat that started it still replies, it holds new turns for up to 5 minutes. Without that moment, or on battery below 40%, the board restarts as usual and the next release tries again.

![[../../scripts/rollout/bgrun-upgrade.ts#upgradeBgrun]]

![[../../scripts/rollout/bgrun-upgrade.ts#finishUpgrade]]

On the Mac a running reply goes on across the restart and is not waited for: it runs outside the processes of the board, and the new board finds it, its Stop and its open terminal again. Open sign-ins finish first. On Linux and Windows the restart also waits for running replies. Meanwhile idle chats start immediately. Updates included in the same restart share it and run their own checks. Only when nothing is left to wait for does the board close admission and check again. If work appeared it reopens immediately. During the handoff a new request waits in its chat, marked **The board is updating. Your message is saved and will start by itself.**, and the restarted board starts it with the same sender, model and files. The hold ends by itself after 30 seconds.

![[../../board/src/harness/hand-over.ts#handOver]]

![[../../board/src/harness/interactive.ts#channelKey]]

![[../../board/src/harness/restart-hold.ts#holdTurns]]

![[../../board/src/harness/project-chats.ts#stepAside]]

![[../../board/src/harness/project-chats.ts#resumeHeldTurns]]

## Server services on the Mac

A Mac board update leaves the preview at its address, with the same process, unsaved state and logs. This is not a backup: stopping or changing the preview, a crash or a Mac reboot can still lose unsaved work.

A separate process group alone is not enough: bgrun stops descendants too. Each Mac preview starts outside the board’s process tree like a running reply. The service manager checks its saved process number, start time and command and reconnects on the next scan. The manager still handles crashes and explicit stops.

![[../../board/src/services.ts#independentPreviews]]

For the first rollout from an older Mac board, the launcher verifies the listener and asks that board to exit by itself. Its existing preview groups then belong to neither board. If the old process cannot be confirmed or does not exit, the rollout stops rather than killing its children. Later rollouts use the normal bgrun restart.

![[../../scripts/rollout/preview-handoff.ts#retireLegacyBoard]]

The board can hand one running Mac preview to bgrun without stopping it. Before the first restart, it can hand the same process back.

![[../services-on-bgrun.md#Mac]]

**Services** checks the Mac and server separately. **Outdated link** means a successful check found no exact match. **Unknown** means no reliable state was received, also when bgrun itself could not read the state of the service. It is never shown as stopped. Neither allows controls. **Manage** opens live output, errors and state-specific controls for linked bgrun apps. Stop and Restart ask for confirmation.

A row starts with the service's name, then where it runs. During a check the rows stay in place and only what changed in them is drawn, so a click is not lost. The time of the newest check stands once at the top; a row shows its own only when it is more than a minute older.

![[../../board/src/client/workspace-legacy.tsx#serviceInfo]]

![[../../board/src/client/workspace-legacy.tsx#servicesNodes]]

![[../../board/src/client/workspace-legacy.tsx#loadServices]]

![[../../board/src/client/workspace-legacy.tsx#serviceKey]]

![[../../board/src/client/workspace-legacy.tsx#openService]]

**Public · live** is an app published with the publish command. Its publishing record names the project and version, and the board asks the address itself whether it answers. It leads the list; a **Local Mac preview · for development** stays below it. An app that also has a server row at the same address shows its version there.

![[../../board/src/published-services.ts#publishedServices]]

![[../../board/src/published-services.ts#publicAnswer]]

![[../../board/src/client/workspace-legacy.tsx#foldPublished]]

A port forward runs no app on the Mac. It becomes **Private link** in the server row with the same project and port, or a **Private link to server** row when no such row exists.

![[../../board/src/services-tab.ts#forwardedPort]]

![[../../board/src/client/workspace-legacy.tsx#foldForwards]]

`service-bindings.json` in the private installation folder links workspace, project ID and unique binding ID to a server service. The service name is exact, not inferred from a port. `site` is an optional public HTTPS origin. `serverOnly` blocks local previews even during disconnection.

| Link | Meaning |
|---|---|
| `manager: legacy` | Temporary status only, through the installation's `service-host.json` (`host`: SSH destination). No app commands. |
| `manager: arpeh` or `bgrun` without transport | Old read-only bridge into the server workspace named by `scope`. |
| `manager: bgrun`, `transport: sdk` | Set `user` to the Linux account and `scope` to the bgrun group. The SDK uses private SSH to the deployment destination, otherwise the default in `service-host.json`. No fallback to another server, account, CLI or board on failure. |

![[../../board/src/service-routes.ts#serviceRoutes]]

![[../../board/src/remote-services.ts#ServiceBinding]]

![[../../board/src/remote-services.ts#serviceBindings]]

**Board update pending** means the running board is older than its saved link. **Needs a board update** means the link needs a version that is not on this machine yet.

![[../../board/src/remote-services.ts#updateRow]]

![[../../board/src/board-version.ts#boardUpdatePending]]

Only the private owner listener accepts these requests. Actions require same-origin POST, confirmation of the displayed service identity and a fresh group, name and state check. The browser never supplies an SSH destination, command or environment. The board does not retry an uncertain mutation.

![[../../board/src/remote-services.ts#remoteServices]]

![[../../board/src/client/workspace-legacy.tsx#remoteServiceAction]]

![[../../board/src/remote-services.ts#remoteServiceResponse]]

![[../../board/src/remote-services.ts#safeLogTail]]

Owner agents see the assignment before acting. `board_status` reads the current server state on demand.

![[../../board/src/remote-services.ts#remoteServiceHint]]

![[../../board/src/remote-services.ts#remoteStatusText]]

## Uninstalling

The board records the skills it copied and takes back only those that are unchanged.

![[../../board/src/seeded-skills.ts#noteSeededSkills]]

![[../../board/src/seeded-skills.ts#removeSeededSkills]]

It then leaves the service manager's list, and removes that program's folder only when it was created for this board and lists nothing else.

![[../../board/src/service.ts#forgetBoard]]

## Interactive scripts

In a direct owner chat, the terminal appears under the starting interactive call. A status poll keeps its own row in the step tree, without a second terminal. Sign in privately there, never in a chat message. On exit only the status remains while the turn runs. **Take over** blocks agent input. Verify the script and site before using the displayed URL in your browser or sending an OTP. **Return to agent** clears the visible output. **Cancel script** interrupts the process. Sessions stop after ten minutes or when the turn ends.

Only line-oriented scripts are supported, not full-screen terminal apps or externally started shells. The board records the public command, ordinary agent inputs and recognized status phrases, not private input or the raw stream. This does not prevent a script itself from saving what it receives. Only run trusted scripts. Processes sharing the board's OS account are not sandboxed.

![[../../board/src/harness/interactive.ts#runInteractiveSession]]

![[../../board/src/harness/interactive.ts#terminalTool]]

![[../../board/src/client/terminal.tsx#watchTerminal]]

## Decision assignments

Choose **Assign to** on an open decision. Only current workspace members are eligible. Assignment never changes who can answer. The bar keeps its place while the assignments load, so the answers under it never move under a click. **Sound on** enables a chime for new assignments while the board is open, subject to notification settings and browser audio permission.

![[../../board/src/assignments.ts#assignments]]

![[../../board/src/client/assignments.tsx#watchAssignments]]

## Files

**Files** lists message attachments, not authored Documents. Search by filename, download, or jump to the original turn. A project-only login sees only its own project conversation.

![[../../board/src/harness/project-chats.ts#chatUploads]]

![[../../board/src/client/uploads.tsx#showUploads]]

## Quote images

In **Read**, select text and choose **Quote as image**, or choose **Quote image** beside a heading. Copy or download the current PNG; use the arrows for longer passages. Rendering stays in the browser.

![[../../board/src/client/quote.tsx#quoteActions]]

![[../../board/src/client/quote.tsx#quoteLines]]

![[../../board/src/client/quote.tsx#quotePreview]]
