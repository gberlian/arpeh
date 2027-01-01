# Decisions

Replaced on 1 January 2027 by:

![[../services/board.md#Answering and changing a decision]]

A decision is a question only you can answer, asked on the board instead of guessed. Every decision belongs to one project.

## What a decision holds

- A title and the question, with its context.
- One to nine options. Each option can carry a short detail and up to twelve pictures.
- Room for a note, unless the question turns it off.
- Optionally several questions in one decision, some of them with a free-text answer, and a deadline.

Each decision is a `.json` file in the workspace's `decisions` folder: `pending` while it waits, `answered` once you answer. Your answer is written into the same folder.

## Who asks

The project's agent asks with its `ask_decision` tool, for the project it is working on, and names the decision by its title in the chat. You can also add a decision yourself with **New decision** in the ⋯ menu beside the project's name, to record a choice you made elsewhere so the agent sees it.

## Answering

Open questions stand under **Needs you** on the project's page; **Decisions** there opens all of them in a window. Pick an option and add a note if the reason matters. **Dismiss** records that none of the options apply; the agent then drops the question or asks a better one.

When you answer, the project's agent gets a turn of its own (reactions are on by default) that names the decision, and it reads your answer with `decision_answer_read`. The answer stays in the files, so a later turn or a fresh chat can read it too.

## Changing your mind

Press **Change answer** in the decision window or beside the decision in the **Decisions** window. The form opens with your current answer. The agent that asked gets one message with the new and the old answer, and the earlier answers stay readable in the window with their times.
