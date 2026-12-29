# Memory of the history search on the server

2026-12-29. New: peaks measured on the server itself, before and after the rewrite of the search.

Builds on:

![[2026-12-29-light-history-search.md]]

## Peak memory of the whole program

| Version | What ran on the server | Peak |
|---|---|---|
| 25e3652 (old) | Real replies that called message_search | 453-477 MB |
| 25e3652 (old) | Real replies that did not | 56-132 MB |
| fd34b8f (new) | Word searches, made-up 165 MB history | 69-71 MB |
| fd34b8f (new) | turn_review of all chats, same history | 61 MB |
| fd34b8f (new) | Building the search index, same history | 65 MB |

The new rows measure the search alone, not a whole reply. No conversation was opened: the old rows are process figures and counts of tool calls.

## When memory runs out

If the system ends Claude for memory, the reply names memory as the cause instead of the sign-in and continues by itself. The board gives up after three deaths. Tested with a stand-in for Claude and for the system's kill counter, not with a real kill.

## Not verified

- A real reply that searches on the updated server.
- A real memory kill of Claude.
