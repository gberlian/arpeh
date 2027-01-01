# Apetown, screen by screen

Replaced on 1 January 2027 by:

![[../how-it-works.md]]

**Summary.** Apetown is a local board where each project has one repository and one agent. You write what the project must do as short requirements; each requirement gets a one-line bash check. The agent works only when you send it a message. When its turn ends, the board merges the agent's branch into the project's main branch and runs every check again, so each card shows Failing or Passing against the code that is actually there. Everything the model receives is one editable Markdown file, which you can open and read. The screenshots below come from a running board, with project jsx-ai, the library Apetown uses to talk to models.

A 116-second walkthrough of the same screens: [apetown-explainer.mp4](apetown-explainer.mp4).

## The project page

![The project page with eight numbered callouts](annotated/01-project.png)

### 1. Vision and purpose

The top two lines belong to the workspace, the folder that holds all your projects. They say where the work is going and why. Click either line to edit it in place.

### 2. One tab per project

Each tab is a project. A project has exactly one Git repository and one agent. The **+** at the end creates a new project, and with it a new repository when it does not have one yet.

### 3. Objective and purpose

Under the project name sit its objective, the result it must reach, and its purpose, the reason that result matters. Both are plain sentences and both edit in place.

### 4. The summary page

The summary is one HTML file in the project's repository, `.apetown/index.html`. The agent writes it and keeps it current; until it does, the board shows a starter page generated from the project's live state. The icons on its corner edit the page, open it full size, or open it in a new tab.

### 5. Requirements as cards

Requirements live in three columns. **Inbox** holds requirements that have no check yet. **Write check** on a card, or **Write missing checks** above the column, has the board write one; the agent can also save a check itself. **Failing** and **Passing** hold requirements whose check has run, sorted by the last result. Each column scrolls on its own, so a long Passing list never pushes Failing off the screen. In this project, eight checks pass and one fails: the version in `package.json` is newer than the one published on npm.

### 6. The chat

The right side is the conversation with the project's one agent. Each message you send starts one turn. Under your message, the turn shows how many tools it called, how long it took and its reply. Here the agent ran the test suite once and reported 217 passing tests. The chat itself is the record of what the agent did: each finished turn carries its own duration and cost, so nothing above the message box repeats them.

### 7. Context

**Context** above the message box opens everything the model will receive on the next turn, with its size in tokens.

### 8. Notifications

The bell asks the browser once for permission, then switches notifications on and off. When a turn ends or its checks fail while the tab is hidden or another chat is on screen, a notification names the project and shows the reply's first line or the number of failed checks. Clicking it opens that chat at that turn.

### 9. The model

The select under the message box picks the model for this chat. It starts on the workspace's model; a different pick stays with the chat.

## A turn while it runs

![A turn in progress with four numbered callouts](annotated/02-turn-running.png)

### 1. Commits by others

A turn opens with the commits that reached the project's main branch since the agent's last turn, at most 30, leaving out the agent's own merges. The chat shows them as one quiet line above your message that expands on click. The agent updates the requirements and the summary page when those commits changed something meaningful.

### 2. Only your message starts a turn

The board never starts a turn by itself: no timers, no automatic retries after a failed check. The one exception is a turn cut off by a board restart, which resumes once, telling the agent what had already run.

### 3. Live tool progress

Each tool call appears while it runs, with what it is doing and for how long. The turn reads Working… until it replies. Here the agent is running the whole test suite, two seconds in. If the agent takes many steps without changing a file (15 by default), the board adds one line asking it to reply with what it found.

### 4. Stop

While a turn runs, **Stop** appears above the message box; it is the only thing there besides Context. It ends a running turn. The model call and every running command are cancelled, the turn is recorded as stopped by you with the steps that ran, and the end-of-turn merge still happens, so nothing the agent already did is lost. A turn that does not stop within 15 seconds has its whole process tree ended.

## The Context window

![The Context tab of the Context window with six numbered callouts](annotated/03-context.png)

### 1. The size of the next request

The header names the model and counts the three parts of the request: the context file, the instructions and the tools. Here that is 9k, 2k and 3.7k tokens, 15k in total.

### 2. Three tabs

**Context**, **Instructions** and **Tools** together are the whole request, exactly as the next turn will send it.

### 3. Source

The context tab shows the file rendered and read-only. **Source** switches to the Markdown itself, which you can edit and save.

### 4. Brief

Each chat keeps one Markdown file, its context file, sent to the model as one message followed by your new message. The first section, Brief, holds the chat's title, its project, the role and your standing instructions.

### 5. Working memory and older turns

Working memory is the agent's own notes, which it rewrites with a tool during a turn. Below it, older turns are folded to one line each, and the most recent turns stay in full. The agent's full raw history (your exact words, every reply, every tool input and output) is kept outside the file and can be searched.

### 6. The last request as sent

At the bottom, the last request is kept exactly as it went out, so you can compare what you think the agent saw with what it saw.

## Instructions

![The Instructions tab with two numbered callouts](annotated/04-instructions.png)

### 1. The fixed system text

Instructions is the system text the model receives on every turn of this chat, shown in full.

### 2. The agent merges its own branch

The agent works in its own checkout, on its own branch. At the end of every turn the board commits what is uncommitted, with the reply's first line as the message, rebases the branch onto the project's main branch and fast-forwards main. The change shows up in your folder at once. If your own uncommitted edits touch the same files, or main cannot fast-forward, the merge is skipped with one line under the reply and tried again after the next turn.

## Tools

![The Tools tab with five numbered callouts](annotated/05-tools.png)

### 1. Every tool the agent can call

The Tools tab lists each tool with the description the model reads.

### 2. JSON

The switch replaces the list with every tool schema as raw JSON, exactly as it goes to the model.

![The Tools tab with the JSON switch on](annotated/05b-tools-json.png)

With JSON on (1), each tool appears with its name, its description and its input schema (2), including the description of every parameter.

### 3. merge

The same merge the board does at the end of a turn, available to the agent mid-turn when it wants its work in main sooner.

### 4. History tools (message_search, turn_read, history_sql, turn_review)

The agent searches its own past chats: your exact messages, its replies and every tool call. Its instructions tell it to check a claim about the past against this history before repeating it.

### 5. Token counts

Each tool's cost in tokens, so a long description is visible as a number.

The request itself is built by jsx-ai, the library under every model call. Handing long research to ChatGPT is not built in; it is a skill you can switch on per project, like any other.

## A requirement and its check

![A requirement window with seven numbered callouts](annotated/06-card.png)

### 1. The requirement

One sentence, in your words. It edits in place; new words drop the old check and its verdict.

### 2. State and commit

The last verdict, where the check ran (the agent's checkout) and the commit it ran against.

### 3. Run check

Runs the check now, outside any turn.

### 4. The check

A check is one bash command. Exit code 0 passes, anything else fails. This one reads the version from `package.json`, asks npm for the published version, and compares them. After every turn the board runs all of the project's checks against the agent's checkout, up to three at once.

### 5. Edit and Regenerate

**Edit** turns the command into a text box; saving runs it at once. **Regenerate** throws it away and writes a new one from the sentence. A check runs on your computer with your permissions, so read it before you trust it.

### 6. Latest output

The output of the last run, its exit code and its duration.

### 7. Runs

Every run is kept with its time, verdict and duration; click one to read its output.

## The summary page

![The starter summary page with four numbered callouts](annotated/07-summary.png)

### 1. Title, objective and purpose

The starter page opens with the project's name and the two sentences from the project page.

### 2. Live status

The board answers one address per project with what the project is right now, as JSON: the newest commit, the package version and the version npm serves, the number of documents and words in the repository, each address the project serves with its HTTP status, and the requirement counts. The page reads it when it opens, so these rows are never stale. A check can test the same address in one line, for example that every address answers or that the published version matches:

```bash
curl -s ".../status?wait=1" | jq -e '.services | all(.ok)'
```

### 3. Requirements with their state

Each requirement with its last check state and when it ran.

### 4. Edit

Opens the page's HTML in an editor on the board. Saving commits only that file to the project's repository.

## The loop

You add a requirement in a sentence. The board, or the agent, writes a one-line check for it and runs it, and the card lands in Failing or Passing. You send the agent a message. It works in its own checkout with the tools above, reading one context file that you can open at any time. When the turn ends, its branch is merged into main and every check runs again, and the cards move. A check that still fails is there for you to read; nothing starts another turn until you write again.
