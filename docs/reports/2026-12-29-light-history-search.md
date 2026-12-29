# Light history search: memory and time before and after

2026-12-29. Searching earlier messages no longer takes more memory as the history grows, and gives the same answers as before.

## 1,000 turns, 198 MB of logs

Made-up history of about the server's size, measured on the Mac. Each call ran in a program of its own; the figure is that program's highest memory. An empty program takes about 32 MB.

| Tool | Memory before | Memory after | Time before | Time after |
|---|---|---|---|---|
| message_search, six searches | 278–466 MB | 76–85 MB | 9.8–21.1 s | 6.0–13.8 s |
| history_sql, first call (builds the index) | 152 MB | 93 MB | 29.8 s | 16.6 s |
| history_sql, next call | 140 MB | 42 MB | 28.6 s | 5.1 s |
| turn_read | 96–113 MB | 43–50 MB | 3.0–7.7 s | 0.1 s |
| turn_review | 145–158 MB | 94–101 MB | 6.8–9.5 s | 5.2–6.2 s |

All 12 answers were identical to the old ones, character for character: matches, counts, order, kinds filter and words deep inside long tool outputs.

Other work ran on the Mac during the measurements, so the times are rougher than the memory figures.

## Three times the history: 3,000 turns, 593 MB of logs

| Tool | Memory after | Time after |
|---|---|---|
| message_search, six searches | 76–84 MB | 19.6–36.0 s |
| history_sql, first call (builds the index) | 103 MB | 80.1 s |
| history_sql, next call | 41 MB | 18.5 s |
| turn_review | 102–122 MB | 42.5–43.7 s |

Measured just before the two versions of this fix were joined; the old search was not run at this size. Memory stays level, but time still grows with the history.

## Where the searches run

In each reply's own program, which ends with the reply. The board's own process does not run them, so a search neither blocks the board nor leaves its memory high.

## Not measured

The server. These figures come from the Mac.

## How it works now

![[../services/board.md#History tools]]
