# Continuing a project message from the personal agent

29 December 2026. Opening a message sets the destination of the personal agent’s text box. The reply appears below that message in the middle, without a second box.

Builds on:

![[../services/board.md#Messages under a project]]

## Where the words go

Open [TinyASR for voice agents](/board/p/packages?project=351fbc9e-d412-42c0-849e-636f9730fb5b&card=cae61b5f-3840-4f6a-a573-d460997dfade#turn-41965b80-372f-4886-a113-aa31cbb8c443). Check **Reply in** above the text box before sending: the project’s readers can see that follow-up. **Ask separately** keeps the question with the personal agent. A draft already in the box when you open a message starts in that separate mode.

The tree shows the five most recently active conversations per project. **Open** beside an older message or a direct link still works. The board keeps the selected exchange in the request even when it must shorten a long conversation. Each question and answer is capped at 6,000 characters in this added context, with about 24,000 characters for the thread. This change concerns typed messages on wide screens, not voice calls.

## What was verified

| Test on a separate board | Observed |
|---|---|
| Open the earlier paint question after a newer curtain question. Type “Why that colour?” on the right. | The test model required the selected exchange in the request. “It matches the teal trim.” appeared below “Use teal.” The added context excluded the curtain question. |
| Reload, return to the requirement, open another message, select the original from the tree, then use Back. | The same sidebar stayed available. The middle showed only the chosen conversation. |
| Choose **Ask separately**. | The personal agent answered; the project did not gain another message. |
| Repeat from a teammate’s account in the main project chat. | The project showed the teammate as the sender, not the owner. |
| Follow a link after moving a project. | The test first looked on the overview. Opening **Messages** first verified both the status and the destination. |

Chrome used the real board and a local model stand-in. No follow-up was sent to the real TinyASR conversation. The release check opens that link on the running board, checks the destination, closes the message and opens it again. Its result is reported separately.

## Reproducing the tests

From `board` with Bun 1.5.0:

```sh
node_modules/.bin/tsc --noEmit -p .
bun test src/message-thread.test.ts src/message-thread.browser.test.ts
for t in personal-pane chat-quotes project-items reply-embeds shared-chat moved-links; do bun test src/$t.browser.test.ts || exit 1; done
bun test src/harness/{chat-queue,workspace-message,card-messages,project-chats,resume-turns,history-search}.test.ts
```

The seven incoming changes covered history search and its memory reports, simultaneous project chats, and the Bun version used for checks. They did not change what the live status page displays. Its compiled preview returned HTTP 200.
