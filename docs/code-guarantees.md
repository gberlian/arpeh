# Code guarantees

## Enforced now

| Guarantee | Covers | Enforced by |
|---|---|---|
| Strict type-check, 0 errors | 280 server files | `cd board && bun run check:types`, run by a requirement card after every turn |
| Strict type-check, 0 errors | 20 browser files | `bun run check:client`, same card |
| No silent fall-through in `switch`; `override` is explicit | server files | compiler options |
| Bun and Node APIs are typed | server files | `@types/bun` pinned to 1.2.21, the Bun the board runs on |
| The embed parser has types | `vendor/md-embed.js` | `vendor/md-embed.d.ts` |
| All tests pass | 277 tests | `cd board && bun test` |
| A check's own exit code decides its verdict | requirement cards | no `\| tail` after a test command |

Before 16 Dec the server files were never type-checked: 1,657 errors without Bun's types, 66 strict errors with them.

## Defects the strict check found

| Defect | Effect | Now |
|---|---|---|
| The project-only teammate chat passed the thinking level under a name the ChatGPT call never reads | the level a workspace chose was ignored for those teammates | passed where the call reads it |
| The short project listing returned an object where a list of documents is declared | none today (no reader), a crash for the first reader | returns an empty list |
| Reading an embed's parts without first ruling out a parse error | none today (guarded by hand) | the compiler requires the guard |
| Three requirement checks could pass without proving anything | one had matched 0 tests since its test was renamed, hidden by `\| tail`; one more was hidden the same way; one printed nothing | first deleted with its retired feature (invite links), the other two repaired |

## Decisions taken

| Decision | Reason |
|---|---|
| `strict` for all server code at once, not file by file | 66 errors: small enough to fix in one pass, and a partial check lets new files escape |
| Fix by narrowing (`"error" in parsed`), not by `any` or `!` | the compiler then keeps the guard in place |
| Type the vendored parser with a declaration file instead of converting it | the file stays identical to md-aio's, so updates remain a copy |
| One `taskResult` function gives a card's result line to the board, the status the Result page reads and the agent's board | three places built it separately and only failing cards had it |
| A passing card shows the last line its check printed when there is no test count | 20 of 66 passing checks print their own result and showed nothing |

## Decisions offered

| # | Option | Errors to fix | Catches | Recommendation |
|---|---|---|---|---|
| 1 | `noImplicitReturns` | 13 | a function that returns a value on one path and nothing on another | yes, next |
| 2 | `noUnusedLocals`, `noUnusedParameters` | 34 | dead variables and parameters | yes, next |
| 3 | `noUncheckedIndexedAccess` | 96 | `list[i]` and `record[key]` used as if always present, the usual cause of `undefined is not an object` | yes, in two passes |
| 4 | `exactOptionalPropertyTypes` | 180 | `{ field: undefined }` where the field should be absent | no: highest cost, least found |
| 5 | Remove `@ts-nocheck` from `doc-book.ts` and `personal-sidebar.ts` | 64 | everything, in the two files exempt today | yes |
| 6 | Replace explicit `any` in non-test code | 147 uses | wrong shapes of JSON read from disk and from providers | yes, starting with files read from disk |
| 7 | Convert `client/workspace-legacy.js` (5,552 lines, unchecked JavaScript) to typed modules | not measured | the largest part of the board with no type-check at all | yes, one window at a time |
| 8 | Type-check the Result starter template | 2 | a starter that every new project copies | yes |
| 9 | Run both type-checks and `bun test` in GitHub CI | 0 | a push that breaks them; CI runs only the earlier kit's tests today | yes |
