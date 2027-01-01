# Thread draft (not posted)

Historical draft, not current instructions. For the current board:

![[../how-it-works.md]]

**1/7**
Apetown is a local board for coding agents. One project = one Git repo + one agent. Requirements are cards, and every card carries a one-line bash check that runs again after every turn.

[image: annotated/01-project.png]

**2/7**
A requirement is a sentence plus a command. Exit 0 passes. This one compares the version in package.json with the one on npm, and fails with the exact output: "package.json 0.23.0, npm 0.22.0". Every run is kept.

[image: annotated/06-card.png]

**3/7**
The agent works only when you send a message. No timers, no automatic retries. Tool calls show live while they run, and Stop cancels the turn but still merges what was done.

[image: annotated/02-turn-running.png]

**4/7**
At the end of each turn the board commits the agent's work, rebases its branch onto main and fast-forwards. Then every check runs against what is actually in the repo, and the cards move between Failing and Passing.

**5/7**
What the model sees is one Markdown file per chat, sent as one message. The Context window shows the whole request in three tabs, Context, Instructions and Tools, with token counts. You can read and edit all of it.

[image: annotated/03-context.png]

**6/7**
Each project has a summary page in its repo. The board serves live status as JSON (commit, published version, word count, HTTP status of each address, check counts), so a check can be one curl line against it.

[image: annotated/07-summary.png]

**7/7**
Model calls go through jsx-ai. ChatGPT handoffs are an optional skill, not part of the board. MIT licensed: github.com/gberlian/apetown
