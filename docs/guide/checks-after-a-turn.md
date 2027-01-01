# Checks after a turn

Replaced on 1 January 2027 by:

![[../services/board.md#How a check runs]]

Every time a project's agent finishes a turn with a reply, the board runs all of that project's checks. It shows what failed, and it does not start another turn by itself.

## What runs

- The check of the project's result, when it has one that can run by itself.
- The check of every card in the project's plan.
- The saved check script of every card in the project's inbox.

Manual checks, which need a person's judgement, are skipped. Up to three checks run at the same time. A card's check runs in the agent's own checkout of the project, so it tests the work the agent just did.

A turn that stopped without a reply is not checked, and neither is a turn in a paused chat. Turns that ended before the board started are history and are not checked either.

## What you see

Each card moves to Works or Does not work with its new result. A card whose feature does not exist yet says Not built yet and how it will be tested; its check is written once it is built. A check that was stopped or could not run gives no result: its card moves to Not known and says why, with the last result and its date. An older pass never stands in for the missing one. Above the cards, a line counts what failed after the last turn, for example "2 of 9 checks failed after the last turn", with the time and each failing card's last line of output.

## Why no automatic retry

Within one turn the agent can already take many steps (100 by default; see Folding old turns), run the checks itself and fix what fails. A check that still fails after that is information for you. Running the same turn again rarely changes the result and spends another turn. The agent goes on when you write to it.

![[folding.md#Settings]]

## Editing a card's check

Open a card to see its check script and its last output.

- **Edit** turns the script into a text box. Save it and it runs at once. A script can be up to 24,000 characters.
- **Regenerate** throws the script away and writes a new one from the card's sentence, then runs it.
- **Write check** appears instead on a card that has no check yet.

A check is code that runs on your computer with your permissions. Read it before you trust it.
