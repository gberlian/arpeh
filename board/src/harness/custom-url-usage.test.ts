import { expect, test } from "bun:test";
import { fakeRelay } from "../custom-url-fixture.ts";
import { answeringAccount, customUsage } from "./custom-url-usage.ts";

test("a relay row gets the email and use of each subscription behind it, and the key stays out", async () => {
  const key = "relay-key-1",
    relay = fakeRelay(key),
    asked: string[] = [];
  const here = async (provider: string, email: string) => {
    asked.push(provider + " " + email);
    return email === "own@example.org"
      ? { fiveHour: null, weekly: { percent: 41, resetsAt: 2000 } }
      : null;
  };
  const silent = { unreported: true, error: "ChatGPT reports nothing " + key };
  try {
    relay.state.accounts = [
      {
        provider: "claude",
        email: "a@example.org",
        fiveHour: { percent: 0, resetsAt: null },
        weekly: { percent: 130, resetsAt: 1000 },
      },
      { provider: "chatgpt", email: "own@example.org", ...silent },
      { provider: "chatgpt", email: "else@example.org", ...silent },
    ];
    const read: any = await customUsage({ url: relay.url, key }, here);
    expect(read.accounts).toEqual([
      {
        provider: "claude",
        email: "a@example.org",
        fiveHour: { percent: 0, resetsAt: null },
        weekly: { percent: 100, resetsAt: 1000 },
      },
      {
        provider: "codex",
        email: "own@example.org",
        fiveHour: null,
        weekly: { percent: 41, resetsAt: 2000 },
      },
      {
        provider: "codex",
        email: "else@example.org",
        fiveHour: null,
        weekly: null,
        error: "ChatGPT reports nothing [key]",
      },
    ]);
    expect(asked).toEqual(["codex own@example.org", "codex else@example.org"]);
    // A teammate's request gets no reading from this computer's own sign-ins.
    const member: any = await customUsage({ url: relay.url, key });
    expect(member.accounts[1].weekly).toBeNull();
    expect(await customUsage({ url: relay.url, key: "wrong" })).toEqual({
      error: "The key is wrong.",
    });
    relay.state.accounts = undefined;
    expect(await customUsage({ url: relay.url, key })).toEqual({
      error: "Usage is not available from this address.",
    });
  } finally {
    relay.stop();
  }
  expect(await customUsage({ url: relay.url, key })).toEqual({
    error: "This address did not answer, so its usage is unknown.",
  });
});

test("the meter shows the first subscription behind an address that can still answer", () => {
  const one = (
    email: string,
    fiveHour: number,
    weekly: number,
    error?: string,
  ) => ({
    provider: "claude" as const,
    email,
    fiveHour: { percent: fiveHour, resetsAt: null },
    weekly: { percent: weekly, resetsAt: 1000 },
    ...(error ? { error } : {}),
  });
  const full = one("full@example.org", 0, 100),
    ended = {
      ...one("ended@example.org", 0, 0, "Its paid Claude plan has ended."),
      fiveHour: null,
      weekly: null,
    },
    free = one("free@example.org", 6, 26),
    next = one("next@example.org", 1, 2);
  expect(answeringAccount([full, ended, free, next])?.email).toBe(
    "free@example.org",
  );
  expect(answeringAccount([full, ended])?.email).toBe("full@example.org");
  expect(answeringAccount([ended])).toBeUndefined();
});
