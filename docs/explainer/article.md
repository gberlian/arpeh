# Apetown: one agent per project, one bash check per requirement

Historical draft, not current instructions. For the current board:

![[../how-it-works.md]]

*Draft for an X article. Not posted.*

![The project page](annotated/01-project.png)

Apetown is a local board for working with a coding agent. Each project has one Git repository and one agent. You describe what the project must do as short requirements, each requirement carries a one-line bash check, and after every turn of the agent the board runs all of the checks again. The cards then sit in Failing or Passing according to the code that is actually in the repository, not according to what the agent said it did.

The screenshot above is a running board. The project is jsx-ai, the library Apetown uses for every model call. It has twelve requirements: eight pass, one fails, three are waiting for a check. The failing one says that the version in `package.json` should be the one published on npm. It is not, yet, and the card says so with the exact output: `package.json 0.23.0, npm 0.22.0`.

## A requirement is a sentence and a command

![A requirement and its check](annotated/06-card.png)

Open a card and the check is right there: one bash command, exit code 0 for pass. This one reads the local version, asks npm for the published one and compares them. Next to it is the last output with its exit code and duration, and below it every earlier run. Other checks in the same project are `bun test` on a group of test files, so "provider failures surface as typed errors" passes only when the 42 tests behind it pass.

Checks are written by the board on request, edited by hand, or saved by the agent while it works. A check runs on your machine with your permissions, so the board shows the whole command instead of hiding it behind a label.

## The agent works only when you write

![A turn in progress](annotated/02-turn-running.png)

Nothing starts a turn except your message. There are no timers and no automatic retries: a check that still fails after a turn is information for you, not a reason to spend another turn. Within a turn the agent can take up to 100 steps by default, run the checks itself and fix what fails.

While it works, each tool call appears as it runs. Here the agent is running the whole test suite, two seconds in. If it takes 15 steps without changing a file, the board adds one line asking it to report what it found. **Stop** cancels the model call and every running command, records what ran, and still merges what the agent had already done.

Each turn also opens with the commits other people made since the agent's last turn. If someone else changed the project, the agent sees the list before it reads your message, and its instructions tell it to update the requirements and the summary page when those commits matter.

## The agent merges its own branch

The agent works in its own checkout, on its own branch. When a turn ends, the board commits what is uncommitted with the reply's first line as the message, rebases the branch onto main and fast-forwards main. The change is in your folder immediately, and then every check runs against it. If your own uncommitted edits touch the same files, the merge waits and says so in one line.

## What the model sees is one file you can read

![The Context window](annotated/03-context.png)

Each chat keeps one Markdown file. Every request is the fixed instructions, the tools, and one message holding that file followed by your new message. Earlier turns are not replayed one by one; they are folded into the file, the oldest to one line each, the newest in full. The agent keeps its own notes in a Working memory section, which it rewrites with a tool.

The Context window shows the whole request in three tabs: Context, Instructions and Tools, each with its size in tokens; a JSON switch shows every tool schema exactly as sent. Here that is 9k for the file, 2k for the instructions and 3.7k for the tools. The file can be edited by hand, and the last request is kept exactly as it was sent. The full raw history stays outside the file, and the agent can search it, so a question like "what did I say about checks last week" gets answered with quotes instead of a paraphrase.

## The summary page reports live state

![The summary page](annotated/07-summary.png)

Each project has a summary page, one HTML file in its repository that the agent keeps current. Until it writes one, the board shows a starter. The board also answers one address per project with the current state as JSON: newest commit, local and published package version, documents and word count, each address the project serves with its HTTP status, and the requirement counts. The page reads it on load, so its numbers are never stale, and a check can test the same address in one line:

```bash
curl -s ".../status?wait=1" | jq -e '.package.version == .package.published.version'
```

## The pieces

The model layer is jsx-ai: every request, including the one-message context request, is built there, and the Context window shows its exact preview. Handing long research to ChatGPT is a skill a project can switch on, not part of the board. The bell in the top bar sends a browser notification when a turn ends or its checks fail while you are looking at something else.

The loop is short. Write a requirement in a sentence. Give it a check. Send the agent a message. When the turn ends, main has its work and every card shows whether it holds.

Apetown is open source under the MIT license: github.com/gberlian/apetown
