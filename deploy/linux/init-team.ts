// Run once as the unprivileged service user on a new host.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Settings } from "../../board/src/config.ts";

const [host, extra] = process.argv.slice(2);
if (extra || !host || host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host)) {
  throw Error("Supply the lowercase HTTPS hostname, without a scheme or port.");
}
const home = process.env.HOME;
if (!home || !path.isAbsolute(home)) throw Error("HOME must be the service user's absolute home path.");
if (process.getuid?.() === 0) throw Error("Run as the dedicated unprivileged service user.");
const state = path.join(home, "state"), root = path.join(home, "workspaces"), codeRoot = path.join(home, "code");
const settings: Settings = {
  root, codeRoot, port: 5195, publicBoard: { port: 5196, host, teamAccounts: true, projectAccountsOnly: true },
  token: randomUUID(), runtime: process.execPath, runtimeArgs: [], ownsRoot: true, agent: "claude-code",
  integrations: { handoffQueues: { enabled: false }, usageProxy: { enabled: false }, restarter: { enabled: false }, diskStatus: { enabled: false }, codexGate: { enabled: false }, ledger: { enabled: false }, chatAsk: { enabled: false }, openWith: "off" },
};
for (const dir of [root, codeRoot, state]) mkdirSync(dir, { recursive: true, mode: 0o700 });
writeFileSync(path.join(state, "settings.json"), JSON.stringify({ ...settings, scheduledChecks: false }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
console.log(`Owner: http://127.0.0.1:5195/board (private); teammate: https://${host}/sign-in (proxy to 127.0.0.1:5196)`);
