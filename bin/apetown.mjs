#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  cpSync,
  rmSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const source = fileURLToPath(new URL("../", import.meta.url));
const env = { ...process.env };
const args = process.argv.slice(2).filter((a) => {
  if (a === "--no-open") {
    env.RAY_NO_BROWSER = "1";
    return false;
  }
  return true;
});
const managed = path.resolve(env.HOME || env.USERPROFILE || homedir(), ".arpe");
const file = path.join(managed, "settings.json");
const versionFile = path.join(managed, "npm-version");
const version = JSON.parse(
  readFileSync(path.join(source, "package.json"), "utf8"),
).version;
function run(command, args) {
  const result = spawnSync(command, args, {
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Object.assign(Error(`${command} exited ${result.status ?? 1}`), {
      exitCode: result.status ?? 1,
    });
}
function installer(args) {
  // Node's explicit TypeScript fallback cannot load TS inside node_modules.
  // Stage only the already allowlisted package, and remove it after bootstrap.
  const staging =
    env.RAY_RUNTIME === "node"
      ? mkdtempSync(path.join(tmpdir(), "apetown-source-"))
      : null;
  try {
    if (staging)
      for (const name of [
        "board",
        "templates",
        "tools",
        "install.sh",
        "install.ps1",
      ])
        cpSync(path.join(source, name), path.join(staging, name), {
          recursive: true,
        });
    const base = staging || source;
    if (process.platform === "win32")
      run("powershell.exe", [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(base, "install.ps1"),
        ...args,
      ]);
    else run("bash", [path.join(base, "install.sh"), ...args]);
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
  }
}
try {
  if (args[0] === "--help" || args[0] === "-h") {
    console.log(
      "Usage: apetown [--no-open] | open NAME | stop [NAME] | restore | uninstall [--purge] | board [NAME] | new | list | share | note | docs build|check [WORKSPACE] [REPO] | check validate COMMAND [--requirement TEXT]",
    );
  } else if (args[0] === "docs") {
    // Public documents (owner 7 Dec): build or check repository files from the workspace's sources; no install needed.
    run("bun", [
      path.join(source, "board", "src", "doc-build.ts"),
      ...args.slice(1),
    ]);
  } else if (args[0] === "check" && args[1] === "validate") {
    // The board's own answer about a requirement check, without saving or running it.
    const result = spawnSync(
      "bun",
      [path.join(source, "board", "src", "check-rule.ts"), ...args.slice(2)],
      { env, stdio: "inherit", windowsHide: true },
    );
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } else if (args[0] === "uninstall") {
    if (args.slice(1).some((a) => a !== "--purge"))
      throw Error("Usage: apetown uninstall [--purge]");
    installer(["--uninstall", ...args.slice(1)]);
  } else {
    const installed = existsSync(file);
    if (!installed && args[0] === "stop") throw Error("No installed board");
    // Refresh an older managed install on the explicit no-argument start.
    // Named commands do not silently reinstall or interrupt active sessions.
    if (
      !installed ||
      (!args.length &&
        (!existsSync(versionFile) ||
          readFileSync(versionFile, "utf8") !== version))
    ) {
      installer([]);
      writeFileSync(versionFile, version);
    }
    const s = JSON.parse(readFileSync(file, "utf8"));
    run(s.runtime, [
      ...s.runtimeArgs,
      path.join(managed, "board", "src", "arpe-cli.ts"),
      ...(args.length ? args : ["board"]),
    ]);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = error.exitCode || 1;
}
