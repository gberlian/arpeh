// Owner 31 Dec: each branch has its own worktree with a status of how it is merged or not.
import { expect, test } from "bun:test";
import { mergeState } from "./branch-merge.ts";

test("the merge status of a branch in plain words", () => {
  const state = (input: Partial<Parameters<typeof mergeState>[0]>) => {
    const { state, line } = mergeState({
      main: "main",
      ahead: 0,
      behind: 0,
      changed: 0,
      mergedBefore: true,
      ...input,
    });
    return state + " | " + line;
  };
  expect(state({})).toBe("merged | Merged into main");
  expect(state({ behind: 2 })).toBe(
    "merged | Merged into main; main has 2 newer commits",
  );
  expect(state({ mergedBefore: false })).toBe("empty | Nothing to merge yet");
  expect(state({ ahead: 1, changed: 3 })).toBe(
    "open | Not merged: 1 commit, 3 uncommitted files",
  );
  expect(state({ ahead: 1, conflict: ["door.ts"] })).toBe(
    "conflict | Not merged: conflicts with main in door.ts",
  );
  // A conflict that was resolved and merged since is over.
  expect(state({ conflict: ["door.ts"] })).toBe("merged | Merged into main");
});
