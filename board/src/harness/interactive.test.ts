import { test, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { terminalTool, ownerTerminal, sessionPath } from "./interactive";
import { projectChatTools } from "./project-chat-agent";
test("interactive npm-like retry, private handoff, reconnect, isolation and cancellation", async () => {
  const path = sessionPath("root", "ray", "chat", randomUUID());
  const t = terminalTool(path, process.cwd());
  const history: string[] = [];
  async function call(action: string, extra: Record<string, unknown> = {}) {
    const r = await t.call({ action, ...extra });
    history.push(r.content);
    return JSON.parse(r.content);
  }
  const view = async (action = "read", session = "", input = "") =>
    await (await ownerTerminal(path, { action, session, input })).json();
  try {
    const first = await call("start", {
      command: `printf 'Wrong account. Retry?'; read choice; test "$choice" = yes || exit 3; printf '\nhttps://example.invalid/'; sleep .1; printf 'private-id\nOTP: '; read answer; echo "$answer"; exit 7`,
    });
    expect(first.output).toContain("wrong account retry?");
    const session = first.session;
    expect(
      (await t.call({ action: "send", input: "yes", session: "bad" })).isError,
    ).toBe(true);
    await call("send", { session, input: "yes" });
    await Bun.sleep(250);
    expect((await call("read")).control).toBe(true);
    expect((await view()).output).toContain("private-id");
    expect((await view()).output).toContain("OTP:");
    expect(
      (await t.call({ action: "send", session, input: "yes" })).isError,
    ).toBe(true);
    await view("send", session, "847293");
    await Bun.sleep(150);
    expect((await call("read")).result).toBe("Exit 7");
    expect(history.join("")).not.toMatch(/example|private-id|847293/);
    const next = await call("start", {
      command: `printf '%20000sReady'; read answer`,
    });
    expect((await view()).output.length).toBeLessThanOrEqual(16384);
    await view("take", next.session);
    expect((await call("read")).control).toBe(true);
    await view("interrupt", next.session);
    await Bun.sleep(250);
    expect((await call("read")).result).toBe("Cancelled");
  } finally {
    t.close();
  }
  expect((await ownerTerminal(path, { action: "read" })).status).toBe(404);
  const denied = projectChatTools(
    process.cwd(),
    "demo",
    process.cwd(),
    undefined,
    undefined,
    { ownerAccess: false },
  );
  expect(
    (
      await denied({
        id: "x",
        name: "interactive",
        args: { action: "start", command: "false" },
      })
    ).isError,
  ).toBe(true);
});
