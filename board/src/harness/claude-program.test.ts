import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { claudeCodeModels } from "./claude-code.ts";
import { claudeProgram, claudeProgramReady, updateClaudeProgram } from "./claude-program.ts";

test("a machine without Claude Code gets the board's own checked copy, which lists the models and updates by itself", async () => {
  if (process.platform === "win32") return;
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-claude-")), keys = ["APETOWN_HOME", "PATH", "ARPEH_NPM_REGISTRY"], before = keys.map(k => process.env[k]);
  let version = "2.1.1", broken = false;
  const pack = () => {
    const from = path.join(dir, "src-" + version); mkdirSync(path.join(from, "package"), { recursive: true });
    const file = path.join(from, "package", "claude"), models = [{ value: "opus", resolvedModel: "claude-opus-" + version.split(".").join("-"), displayName: "Opus" }];
    writeFileSync(file, "#!/bin/sh\nif [ \"$1\" = --version ]; then echo " + version + "; exit; fi\ncat >/dev/null\necho '" + JSON.stringify({ type: "control_response", response: { request_id: "apetown-models", subtype: "success", response: { models } } }) + "'\n");
    chmodSync(file, 0o755);
    execFileSync("tar", ["-czf", path.join(from, "p.tgz"), "-C", from, "package"]);
    return readFileSync(path.join(from, "p.tgz"));
  };
  const files: ReturnType<typeof Bun.serve> = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req): Response {
    const name = new URL(req.url).pathname;
    if (name.startsWith("/file/")) return new Response(broken ? "other bytes" : readFileSync(path.join(dir, name.slice(6) + ".tgz")));
    writeFileSync(path.join(dir, "asked"), name);
    const saved = path.join(dir, version + ".tgz"); if (!existsSync(saved)) writeFileSync(saved, pack());
    return Response.json({ version, dist: { tarball: new URL("/file/" + version, req.url).href, integrity: "sha512-" + createHash("sha512").update(readFileSync(saved)).digest("base64") } });
  } });
  try {
    process.env.APETOWN_HOME = path.join(dir, "data"); process.env.PATH = "/usr/bin:/bin"; process.env.ARPEH_NPM_REGISTRY = "http://127.0.0.1:" + files.port;
    expect(claudeProgram()).toBeNull();
    const [one, two] = await Promise.all([claudeProgramReady(), claudeProgramReady()]);
    expect(one).toBe(two); expect(one).toStartWith(path.join(dir, "data"));
    expect(readFileSync(path.join(dir, "asked"), "utf8")).toContain(process.platform + "-" + process.arch);
    expect((await claudeCodeModels()).map(m => m.id)).toEqual(["claude-opus-2-1-1"]);
    version = "2.1.2"; broken = true;
    await expect(updateClaudeProgram()).rejects.toThrow("checksum");
    expect(claudeProgram()).toBe(one);
    broken = false; await updateClaudeProgram();
    expect((await claudeCodeModels()).map(m => m.id)).toEqual(["claude-opus-2-1-2"]);
    expect(existsSync(one)).toBe(true);
    version = "2.1.3"; await updateClaudeProgram();
    expect(existsSync(one)).toBe(false);
  } finally {
    keys.forEach((k, i) => { if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]; });
    files.stop(true); rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
