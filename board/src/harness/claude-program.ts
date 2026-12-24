/** Owner 25 Dec: nobody installs or updates anything for Claude. The board keeps its own copy of Anthropic's published,
 * unmodified program, checked against the registry's checksum, and signs in, asks and lists models through it. Anthropic
 * allows a Claude subscription only in its own program, so the board never handles the sign-in itself. */
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { installDir } from "../config.ts";

const DAY = 86_400_000;
const registry = () => (process.env.ARPEH_NPM_REGISTRY || "https://registry.npmjs.org").replace(/\/$/, "");
const folder = () => path.join(installDir(), "programs", "claude");
const binary = process.platform === "win32" ? "claude.exe" : "claude";
const musl = () => process.platform === "linux" && existsSync("/lib/ld-musl-" + (process.arch === "arm64" ? "aarch64" : "x86_64") + ".so.1");
const packageName = () => "@anthropic-ai/claude-code-" + process.platform + "-" + process.arch + (musl() ? "-musl" : "");

type Current = { version: string; checkedAt: number };
function current(): Current | undefined {
  try {
    const saved = JSON.parse(readFileSync(path.join(folder(), "current.json"), "utf8")) as Current;
    return /^\d+\.\d+\.\d+$/.test(saved.version) && existsSync(path.join(folder(), saved.version, binary)) ? saved : undefined;
  } catch { return undefined; }
}
function keep(saved: Current) {
  const tmp = path.join(folder(), ".current-" + randomUUID());
  writeFileSync(tmp, JSON.stringify(saved) + "\n");
  renameSync(tmp, path.join(folder(), "current.json"));
}
/** The program to run: the board's own copy, else one already on this machine. */
export function claudeProgram(): string | null {
  const own = current();
  return own ? path.join(folder(), own.version, binary) : Bun.which("claude", { PATH: process.env.PATH ?? "" });
}

async function download(url: string, integrity: string, file: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!response.ok || !response.body) throw Error("HTTP " + response.status);
  const hash = createHash("sha512"), out = await open(file, "wx", 0o600);
  try { for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) { hash.update(chunk); await out.write(chunk); } }
  finally { await out.close(); }
  if ("sha512-" + hash.digest("base64") !== integrity) throw Error("the download did not match its published checksum");
}
async function install(): Promise<string> {
  if (process.env.NODE_ENV === "test" && !process.env.ARPEH_NPM_REGISTRY) throw Error("tests download nothing");
  const said = await fetch(registry() + "/" + packageName() + "/latest", { signal: AbortSignal.timeout(15_000) });
  if (!said.ok) throw Error("HTTP " + said.status);
  const { version, dist } = await said.json() as { version?: string; dist?: { tarball?: string; integrity?: string } };
  if (!version || !/^\d+\.\d+\.\d+$/.test(version) || !dist?.tarball || !dist.integrity?.startsWith("sha512-")) throw Error("the published package could not be read");
  const target = path.join(folder(), version), before = current();
  if (before?.version !== version) {
    mkdirSync(folder(), { recursive: true, mode: 0o700 });
    const tmp = path.join(folder(), ".new-" + randomUUID());
    mkdirSync(tmp);
    try {
      await download(dist.tarball, dist.integrity, path.join(tmp, "package.tgz"));
      const unpack = Bun.spawn(["tar", "-xzf", path.join(tmp, "package.tgz"), "-C", tmp, "package/" + binary], { stdout: "ignore", stderr: "ignore" });
      if (await unpack.exited) throw Error("the package could not be unpacked");
      chmodSync(path.join(tmp, "package", binary), 0o755);
      // A copy that does not start on this machine never replaces one that does.
      const trial = Bun.spawn([path.join(tmp, "package", binary), "--version"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", signal: AbortSignal.timeout(60_000) });
      if (await trial.exited) throw Error("the program does not start on this machine");
      rmSync(target, { recursive: true, force: true });
      renameSync(path.join(tmp, "package"), target);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  keep({ version, checkedAt: Date.now() });
  // The one before stays for replies that started on it.
  for (const name of readdirSync(folder())) if (/^\d+\.\d+\.\d+$/.test(name) && name !== version && name !== before?.version) rmSync(path.join(folder(), name), { recursive: true, force: true });
  return path.join(target, binary);
}
let running: Promise<string> | undefined;
/** Brings the board's copy to the published version; a failure leaves the working copy in place. */
export const updateClaudeProgram = () => running ??= install().finally(() => { running = undefined; });

/** The program, downloaded first on a machine that has none. */
export async function claudeProgramReady(): Promise<string> {
  const have = claudeProgram();
  if (have) return have;
  try { return await updateClaudeProgram(); }
  catch (error) { throw Error("The board could not download Anthropic's program for Claude: " + (error as Error).message + ". Check the internet connection of the board's machine and try again."); }
}
/** Once a day, on a board that uses Claude. */
export async function keepClaudeProgram(used: () => boolean) {
  const own = current();
  if (own ? Date.now() - own.checkedAt < DAY : !used()) return;
  try { await updateClaudeProgram(); } catch (error) { console.error("Updating the Claude program:", (error as Error).message); }
}
