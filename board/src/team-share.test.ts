import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { TeamAccounts } from "./team-accounts.ts";

test("one login opens a second workspace and loses only that workspace when revoked there", async () => {
  const accounts = new TeamAccounts(mkdtempSync(path.join(tmpdir(), "share-")));
  await accounts.add("one", { name: "Sam", username: "sam", password: "temporary-1" });
  accounts.share("two", "sam");
  const shared = accounts.list("two");
  expect(shared.map(a => a.username)).toEqual(["sam"]);
  expect(shared[0]!.also).toEqual(["two"]);
  expect(() => accounts.share("two", "sam")).toThrow();
  expect(() => accounts.share("two", "nobody")).toThrow();
  accounts.revoke("two", shared[0]!.id);
  expect(accounts.list("two")).toEqual([]);
  expect(accounts.list("one").length).toBe(1);
});
