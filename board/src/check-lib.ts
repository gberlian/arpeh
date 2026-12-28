/** The check library for a task's validate.ts (owner, 2 Dec): helpers that behave the same on Windows, macOS and Linux
 * and fail with one plain sentence. Use:
 *
 *   import { check, waitForPage, expectTimeNear } from "<board>/src/check-lib.ts";
 *   await check(async () => { expectTimeNear(await waitForPage("/"), 2); });
 *
 * check() prints "ok: ..." for each step that held and ends with one line: PASS (exit 0), FAIL: why (exit 1) or
 * CANNOT CHECK: why (exit 2, the check itself could not run: no browser, no project folder, a bad argument). A check that
 * used judge() ends "PASS (judged)" and leaves judged.json in the working folder, so the board can tell a judged pass
 * from a measured one. The project is found from BOARD_PROJECT or by walking up from the working folder to the folder
 * that holds .board (a task runs in <project>/.board/tasks/<id>). */
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { ensurePort, readPort, LOOPBACK } from "./project-port.ts";
import {
  serviceAlive,
  portListening,
  readSpecs,
  readState,
  logTail,
  logFile,
} from "./services.ts";

export class CheckFailure extends Error {
  readonly kind: "fail" | "cannot";
  constructor(message: string, kind: "fail" | "cannot" = "fail") {
    super(message);
    this.kind = kind;
    this.name = "CheckFailure";
  }
}
/** The outcome is wrong. */
export function fail(message: string): never {
  throw new CheckFailure(message, "fail");
}
/** The check itself cannot run (not the work's fault). */
export function cannot(message: string): never {
  throw new CheckFailure(message, "cannot");
}
export function expect(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

let quiet = false;
const ok = (what: string) => {
  if (!quiet) console.log(`ok: ${what}`);
};
export const setQuiet = (q: boolean) => {
  quiet = q;
};

// ---------- the project ----------
export function projectDir(start = process.cwd()): string {
  if (process.env.BOARD_PROJECT) return path.resolve(process.env.BOARD_PROJECT);
  let d = path.resolve(start);
  for (;;) {
    if (path.basename(d) !== ".board" && existsSync(path.join(d, ".board")))
      return d;
    const up = path.dirname(d);
    if (up === d)
      cannot(
        `no project folder (one that holds .board) above ${start}; set BOARD_PROJECT`,
      );
    d = up;
  }
}

/** The project's stable local port (assigned once, stored in .board/port; services get it as PORT). */
export function projectPort(): number {
  return readPort(projectDir()) ?? ensurePort(projectDir());
}

/** A path like "/api/time" on the project's port, or a full http(s) URL as given. */
export function pageUrl(p: string): string {
  if (/^https?:\/\//i.test(p)) return p;
  return `http://${LOOPBACK}:${projectPort()}${p.startsWith("/") ? p : "/" + p}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const why = (e: unknown) => {
  const m =
    e instanceof Error
      ? e.cause instanceof Error
        ? e.cause.message
        : e.message
      : String(e);
  return /ECONNREFUSED|Unable to connect|refused/i.test(m)
    ? "connection refused: nothing listens there"
    : m;
};

// ---------- pages ----------
const ENT: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
export function htmlText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, "")
    .replace(
      /<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|p|div|li|tr|h[1-6])\b[^>]*>/gi,
      "\n",
    )
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(
            e[1]?.toLowerCase() === "x"
              ? parseInt(e.slice(2), 16)
              : Number(e.slice(1)),
          )
        : (ENT[e.toLowerCase()] ?? m),
    )
    .replace(/[ \t\r]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
const asText = (body: string, type: string) =>
  /html/i.test(type) || /^\s*<(!doctype|html|body|div|p|h\d)/i.test(body)
    ? htmlText(body)
    : body;

/** Waits until the page answers 2xx/3xx (and contains the text, when given); returns its readable text. */
export async function waitForPage(
  p: string,
  opts: { timeout?: number; contains?: string | RegExp } = {},
): Promise<string> {
  const url = pageUrl(p),
    until = Date.now() + (opts.timeout ?? 30_000);
  let last = "no answer yet";
  for (;;) {
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(5000),
        redirect: "follow",
      });
      const text = asText(await r.text(), r.headers.get("content-type") ?? "");
      if (r.status >= 400)
        last = `it answered HTTP ${r.status}: ${text.slice(0, 200)}`;
      else if (
        opts.contains &&
        !(typeof opts.contains === "string"
          ? text.includes(opts.contains)
          : opts.contains.test(text))
      )
        last = `it answered but does not show ${String(opts.contains)}; it shows: ${text.slice(0, 300)}`;
      else {
        ok(`${url} answered HTTP ${r.status}`);
        return text;
      }
    } catch (e) {
      last = why(e);
    }
    if (Date.now() >= until)
      fail(
        `${url} did not answer within ${Math.round((opts.timeout ?? 30_000) / 1000)} s (${last})`,
      );
    await sleep(500);
  }
}

/** The page's readable text (HTML turned into lines); fails when it does not answer 2xx/3xx. */
export async function pageText(p: string): Promise<string> {
  const url = pageUrl(p);
  let r: Response;
  try {
    r = await fetch(url, {
      signal: AbortSignal.timeout(15_000),
      redirect: "follow",
    });
  } catch (e) {
    fail(`${url} did not answer (${why(e)})`);
  }
  const text = asText(await r.text(), r.headers.get("content-type") ?? "");
  if (r.status >= 400)
    fail(`${url} answered HTTP ${r.status}: ${text.slice(0, 200)}`);
  ok(`${url} answered HTTP ${r.status}`);
  return text;
}

/** Finds clock times (14:05, 2:05 pm, 14:05:09, ISO stamps) in the text; passes when one is within `minutes` of now
 * (local time or UTC). */
export function expectTimeNear(
  text: string,
  minutes = 2,
  now = new Date(),
): string {
  const found: { shown: string; min: number[] }[] = [];
  for (const m of text.matchAll(
    /(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)/g,
  )) {
    const t = Date.parse(m[1]!);
    if (!isNaN(t))
      found.push({ shown: m[1]!, min: [Math.abs(t - now.getTime()) / 60_000] });
  }
  for (const m of text
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)?/g, " ")
    .matchAll(/\b(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*([ap]\.?m\.?)?/gi)) {
    let h = Number(m[1]);
    const mi = Number(m[2]),
      s = Number(m[3] ?? 0),
      ap = m[4]?.toLowerCase();
    if (h > 23) continue;
    if (ap) {
      if (h > 12) continue;
      h = (h % 12) + (ap.startsWith("p") ? 12 : 0);
    }
    const shown = h * 60 + mi + s / 60;
    const diff = (ref: number) => {
      const d = Math.abs(shown - ref) % 1440;
      return Math.min(d, 1440 - d);
    };
    found.push({
      shown: m[0].trim(),
      min: [
        diff(now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60),
        diff(
          now.getUTCHours() * 60 +
            now.getUTCMinutes() +
            now.getUTCSeconds() / 60,
        ),
      ],
    });
  }
  const pad = (n: number) => String(n).padStart(2, "0"),
    clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (!found.length)
    fail(
      `no clock time on the page (expected one near ${clock}); it shows: ${text.slice(0, 200)}`,
    );
  const hit = found.find((f) => Math.min(...f.min) <= minutes);
  if (!hit)
    fail(
      `the page shows ${found
        .map((f) => f.shown)
        .slice(0, 5)
        .join(
          ", ",
        )}, but the time now is ${clock} (more than ${minutes} min apart)`,
    );
  ok(`the page shows ${hit.shown}, within ${minutes} min of ${clock}`);
  return hit.shown;
}

// ---------- commands ----------
function shell(): [string, (c: string) => string[]] {
  if (process.platform !== "win32") return ["/bin/sh", (c) => ["-c", c]];
  const bash = "C:/Program Files/Git/bin/bash.exe";
  return existsSync(bash)
    ? [bash, (c) => ["-c", c]]
    : [process.env.ComSpec || "cmd.exe", (c) => ["/d", "/s", "/c", c]];
}
export function runCommand(
  cmd: string,
  opts: { cwd?: string; timeout?: number } = {},
): Promise<{ exit: number; output: string }> {
  const [exe, args] = shell();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("JSX_AI_")),
  );
  return new Promise((resolve) => {
    const p = spawn(exe, args(cmd), {
      cwd: opts.cwd ?? projectDir(),
      env,
      windowsHide: true,
    });
    let out = "";
    const add = (b: Buffer) => {
      out += b.toString("utf8");
      if (out.length > 200_000) out = out.slice(-100_000);
    };
    p.stdout.on("data", add);
    p.stderr.on("data", add);
    const t = setTimeout(() => {
      p.kill();
      out += "\n(timed out)";
    }, opts.timeout ?? 600_000);
    p.on("close", (code) => {
      clearTimeout(t);
      resolve({ exit: code ?? 1, output: out });
    });
    p.on("error", (e) => {
      clearTimeout(t);
      resolve({ exit: 127, output: `could not start: ${e.message}` });
    });
  });
}
/** Runs a test command (default cwd: the project folder); fails with the output tail when it exits non-zero. */
type TestOptions = { cwd?: string; timeout?: number };
export function runTests(
  command: string,
  options?: TestOptions,
): Promise<string>;
export function runTests(cwd: string, command: string): Promise<string>;
export async function runTests(
  commandOrCwd: string,
  options: TestOptions | string = {},
): Promise<string> {
  const legacy = typeof options === "string";
  const cmd = legacy ? options : commandOrCwd;
  const opts = legacy ? { cwd: commandOrCwd } : options;
  if (
    typeof cmd !== "string" ||
    !cmd.trim() ||
    (path.isAbsolute(cmd) && existsSync(cmd) && statSync(cmd).isDirectory())
  )
    cannot(
      'runTests expects a command, for example runTests("bun test", { cwd: projectDir() }).',
    );
  if (
    legacy &&
    (typeof opts.cwd !== "string" ||
      !path.isAbsolute(opts.cwd) ||
      !existsSync(opts.cwd) ||
      !statSync(opts.cwd).isDirectory())
  )
    cannot(
      "runTests expected an existing absolute directory as its first argument.",
    );
  const r = await runCommand(cmd, opts);
  if (r.exit !== 0)
    fail(`tests failed: \`${cmd}\` exited ${r.exit}\n${r.output.slice(-3000)}`);
  ok(`\`${cmd}\` passed`);
  return r.output;
}

// ---------- services and links ----------
/** The project's service is declared, its process is alive and (when it has a port) something answers on it. */
export async function serviceRunning(
  name: string,
): Promise<{ pid: number; port: number | null }> {
  if (typeof name !== "string" || !name.trim())
    cannot("serviceRunning expects the declared service name.");
  const dir = projectDir();
  let specs;
  try {
    specs = readSpecs(dir);
  } catch (e) {
    fail(
      `.board/services.json is invalid: ${e instanceof Error ? e.message : e}`,
    );
  }
  const spec = specs.find((s) => s.name === name);
  if (!spec)
    fail(
      `service ${name} is not declared in .board/services.json (declared: ${specs.map((s) => s.name).join(", ") || "none"})`,
    );
  const st = readState(dir, name);
  const tail = () => logTail(logFile(dir, name), 8).join("\n");
  if (st?.wanted === "down") fail(`service ${name} is stopped`);
  if (!st?.pid || !serviceAlive(st))
    fail(
      `service ${name} is not running${st?.lastExit ? ` (last exit: ${st.lastExit})` : ""}\n${tail()}`,
    );
  const port = spec.env?.PORT ? Number(spec.env.PORT) : readPort(dir);
  if (port && !(await portListening(port, 2000)))
    fail(
      `service ${name} runs (pid ${st.pid}) but nothing answers on port ${port}\n${tail()}`,
    );
  ok(
    `service ${name} runs (pid ${st.pid}${port ? `, port ${port} answers` : ""})`,
  );
  return { pid: st.pid, port: port ?? null };
}

/** The link answers below HTTP 400 (redirects followed). */
export async function linkAnswers(
  url: string,
  opts: { timeout?: number } = {},
): Promise<number> {
  const u = pageUrl(url);
  let r: Response;
  try {
    r = await fetch(u, {
      signal: AbortSignal.timeout(opts.timeout ?? 15_000),
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 board-check" },
    });
  } catch (e) {
    fail(`${u} does not answer (${why(e)})`);
  }
  if (r.status >= 400) fail(`${u} answered HTTP ${r.status}`);
  ok(`${u} answers HTTP ${r.status}`);
  return r.status;
}

// ---------- supplied files and outside reports ----------
/** A file the worker supplied: searched in OUTPUT/files, OUTPUT (the argument validate.ts gets) and the project folder,
 * or taken as given when absolute. Returns its text. */
export function readSupplied(file: string, output = process.argv[2]): string {
  const tries = path.isAbsolute(file)
    ? [file]
    : [
        ...(output
          ? [path.resolve(output, "files", file), path.resolve(output, file)]
          : []),
        path.join(projectDir(), file),
      ];
  const f = tries.find((t) => existsSync(t) && statSync(t).isFile());
  if (!f)
    fail(
      `the file ${file} was not supplied (looked in ${tries.map((t) => t.split(path.sep).join("/")).join(", ")})`,
    );
  const text = readFileSync(f, "utf8");
  if (!text.trim()) fail(`the supplied file ${file} is empty`);
  ok(`${file} supplied (${text.length} chars)`);
  return text;
}

const at = (o: any, dotted: string) =>
  dotted.split(".").reduce((v, k) => (v == null ? undefined : v[k]), o);
/** A report from outside (a URL that returns JSON, a JSON file, a JSON string or an object), optionally checked:
 * {"summary.failed": 0, "score": (v) => v >= 90}. Returns the parsed report. */
export async function outsideReport(
  src: string | object,
  expectations: Record<string, unknown | ((v: any) => boolean)> = {},
): Promise<any> {
  let report: any,
    label = typeof src === "string" ? src.slice(0, 120) : "report";
  if (typeof src === "object") report = src;
  else if (/^https?:\/\//i.test(src) || src.startsWith("/")) {
    if (src.startsWith("/") && existsSync(src))
      report = JSON.parse(readFileSync(src, "utf8"));
    else {
      const u = pageUrl(src);
      let r: Response;
      try {
        r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        fail(`the report at ${u} did not answer (${why(e)})`);
      }
      const body = await r.text();
      if (r.status >= 400) fail(`the report at ${u} answered HTTP ${r.status}`);
      try {
        report = JSON.parse(body);
      } catch {
        fail(`the report at ${u} is not JSON: ${body.slice(0, 200)}`);
      }
    }
  } else if (/^\s*[[{]/.test(src)) {
    try {
      report = JSON.parse(src);
    } catch (e) {
      fail(
        `the report is not valid JSON: ${e instanceof Error ? e.message : e}`,
      );
    }
  } else if (existsSync(src)) {
    try {
      report = JSON.parse(readFileSync(src, "utf8"));
    } catch (e) {
      fail(`the report file ${src} is not valid JSON`);
    }
  } else fail(`no report at ${src}`);
  for (const [k, want] of Object.entries(expectations)) {
    const v = at(report, k);
    const good =
      typeof want === "function"
        ? !!(want as (v: any) => boolean)(v)
        : JSON.stringify(v) === JSON.stringify(want);
    if (!good)
      fail(
        `the report's ${k} is ${JSON.stringify(v)}${typeof want === "function" ? ", which does not pass the test" : `, expected ${JSON.stringify(want)}`}`,
      );
    ok(`report ${k} = ${JSON.stringify(v)}`);
  }
  if (!Object.keys(expectations).length) ok(`report from ${label} read`);
  return report;
}

// ---------- browser ----------
export function findChrome(): string {
  const env = process.env.CHROME_PATH || process.env.HARNESS_CHROME;
  if (env && existsSync(env)) return env;
  const local = process.env.LOCALAPPDATA ?? "",
    pf = process.env.ProgramFiles ?? "C:/Program Files",
    pf86 = process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)";
  const list =
    process.platform === "win32"
      ? [
          `${pf}/Google/Chrome/Application/chrome.exe`,
          `${pf86}/Google/Chrome/Application/chrome.exe`,
          `${local}/Google/Chrome/Application/chrome.exe`,
          `${local}/Chromium/Application/chrome.exe`,
          `${pf86}/Microsoft/Edge/Application/msedge.exe`,
          `${pf}/Microsoft/Edge/Application/msedge.exe`,
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/snap/bin/chromium",
            "/usr/bin/microsoft-edge",
          ];
  const f = list.find((p) => p && existsSync(p));
  if (!f)
    cannot("no Chrome, Chromium or Edge found; install one or set CHROME_PATH");
  return f;
}

type Step =
  | {
      kind: "press" | "click" | "hover" | "type" | "wait" | "waitFor";
      arg: string | number;
    }
  | { kind: "clickAt"; arg: [number, number] };
export class BrowserCheck {
  private steps: Step[] = [];
  readonly target: string;
  readonly opts: { width?: number; height?: number };
  constructor(target: string, opts: { width?: number; height?: number } = {}) {
    this.target = target;
    this.opts = opts;
  }
  press(key: string) {
    this.steps.push({ kind: "press", arg: key });
    return this;
  }
  click(selector: string) {
    this.steps.push({ kind: "click", arg: selector });
    return this;
  }
  hover(selector: string) {
    this.steps.push({ kind: "hover", arg: selector });
    return this;
  }
  /** A click at a point of the window, for example beside an open dialog. */
  clickAt(x: number, y: number) {
    this.steps.push({ kind: "clickAt", arg: [x, y] });
    return this;
  }
  type(text: string) {
    this.steps.push({ kind: "type", arg: text });
    return this;
  }
  wait(ms: number) {
    this.steps.push({ kind: "wait", arg: ms });
    return this;
  }
  waitFor(selector: string) {
    this.steps.push({ kind: "waitFor", arg: selector });
    return this;
  }
  private async session<T>(fn: (page: any) => Promise<T>): Promise<T> {
    let puppeteer: any;
    try {
      puppeteer = (await import("puppeteer-core")).default;
    } catch {
      cannot("puppeteer-core is not installed next to the board");
    }
    const browser = await puppeteer.launch({
      executablePath: findChrome(),
      headless: true,
      args: [
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-scrollbars",
        "--disable-gpu",
      ],
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({
        width: this.opts.width ?? 1280,
        height: this.opts.height ?? 900,
      });
      const url = /^https?:|^file:/i.test(this.target)
        ? this.target
        : pageUrl(this.target);
      try {
        await page.goto(url, { waitUntil: "networkidle2", timeout: 30_000 });
      } catch (e) {
        fail(`the browser could not open ${url} (${why(e)})`);
      }
      for (const s of this.steps) {
        if (s.kind === "press") await page.keyboard.press(String(s.arg));
        else if (s.kind === "type") await page.keyboard.type(String(s.arg));
        else if (s.kind === "wait") await sleep(Number(s.arg));
        else if (s.kind === "clickAt")
          await page.mouse.click(s.arg[0], s.arg[1]);
        else {
          try {
            await page.waitForSelector(String(s.arg), { timeout: 10_000 });
          } catch {
            fail(`${String(s.arg)} did not appear on ${url}`);
          }
          if (s.kind === "click") await page.click(String(s.arg));
          if (s.kind === "hover") await page.hover(String(s.arg));
        }
      }
      if (this.steps.length) await sleep(150);
      return await fn(page);
    } finally {
      await browser.close();
    }
  }
  /** The page's visible text after the steps. */
  async text(): Promise<string> {
    const t: string = await this.session((p) =>
      p.evaluate(() => document.body?.innerText ?? ""),
    );
    ok(`browser read ${this.target} (${t.length} chars)`);
    return t;
  }
  /** Read a value from the page after the configured browser steps. */
  async evaluate<T>(read: () => T): Promise<T> {
    if (typeof read !== "function")
      cannot("browser.evaluate expects a function that reads the page.");
    return this.session((page) => page.evaluate(read));
  }
  /** A PNG of the page after the steps; returns its path (default: shots/ in the working folder). */
  async screenshot(file?: string): Promise<string> {
    const f = path.resolve(
      file ??
        path.join(
          "shots",
          `${new Date().toISOString().replace(/[:.]/g, "-")}.png`,
        ),
    );
    mkdirSync(path.dirname(f), { recursive: true });
    await this.session((p) => p.screenshot({ path: f }));
    ok(`screenshot ${f.split(path.sep).join("/")}`);
    return f;
  }
}
export function browser(
  target: string,
  opts: { width?: number; height?: number } = {},
) {
  if (typeof target !== "string" || !target.trim())
    cannot(
      "browser expects a page URL. Call .text() or .screenshot() to run the browser check.",
    );
  return new BrowserCheck(target, opts);
}

// ---------- judged checks ----------
export type JudgeAnswer = { question: string; yes: boolean; why: string };
export type Asker = (
  system: string,
  user: string,
  image?: { path: string; mimeType: string },
) => Promise<string>;
let judged: JudgeAnswer[] = [];

async function askReviewRole(
  system: string,
  user: string,
  image?: { path: string; mimeType: string },
): Promise<string> {
  const dir = projectDir();
  const { readConfig, callOptions } = await import("./harness/provider.ts");
  const { customInUse, modelCall } = await import("./harness/model-call.ts");
  const { readRoles } = await import("./harness/roles.ts");
  const harness = readConfig(path.dirname(dir), path.basename(dir));
  let review: any;
  try {
    review = readRoles(dir).review;
  } catch {}
  const model =
    review?.provider === "claude" && review.model
      ? review.model
      : "claude-sonnet-5-6";
  // A workspace whose custom URL offers only GPT models is reviewed by its own model, not by a Claude login on this computer.
  const workspace = path.basename(dir),
    gptOnly =
      harness?.provider === "codex" &&
      customInUse("codex", workspace) &&
      !customInUse("claude", workspace);
  const cfg = gptOnly
    ? harness
    : ({
        provider: "claude",
        auth: harness?.provider === "claude" ? harness.auth : "relay",
        model,
      } as const);
  const opts = callOptions(cfg);
  const { jsx } = (await import("jsx-ai/jsx-runtime")) as any;
  const prompt = jsx("prompt", {
    children: [
      jsx("system", { children: system }),
      jsx("message", {
        role: "user",
        ...(image
          ? {
              attachments: [
                { type: "image", path: image.path, mimeType: image.mimeType },
              ],
            }
          : {}),
        children: user,
      }),
    ],
  });
  const r = await modelCall(cfg, workspace)(prompt, opts);
  return String(r?.text ?? "");
}

/** Asks the project's review role (Claude Sonnet unless the project's review role names another Claude model) yes/no
 * questions about a file (text, or a PNG/JPEG screenshot). Fails on any "no"; a pass is marked judged. */
export async function judge(
  questions: string[],
  file: string,
  opts: { ask?: Asker } = {},
): Promise<JudgeAnswer[]> {
  if (!Array.isArray(questions) || !questions.length)
    cannot("judge needs at least one question");
  const f = path.isAbsolute(file)
    ? file
    : existsSync(path.resolve(file))
      ? path.resolve(file)
      : path.join(projectDir(), file);
  if (!existsSync(f)) fail(`judge: the file ${file} does not exist`);
  const ext = path.extname(f).toLowerCase();
  const image =
    ext === ".png"
      ? "image/png"
      : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : null;
  const system = `You are the review role of a project board. You judge one piece of work strictly and honestly: answer yes only when the work clearly satisfies the question. Reply with JSON only: {"answers":[{"n":1,"yes":true,"why":"one short sentence"}, ...]}, one entry per question, in order.`;
  const body = image
    ? `The work is the attached image (${path.basename(f)}).`
    : `The work is the file ${path.basename(f)}:\n\n<<<\n${readFileSync(f, "utf8").slice(0, 120_000)}\n>>>`;
  const user = `${body}\n\nQuestions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`;
  let text: string;
  try {
    text = await (opts.ask ?? askReviewRole)(
      system,
      user,
      image ? { path: f, mimeType: image } : undefined,
    );
  } catch (e) {
    cannot(
      `the review role did not answer: ${e instanceof Error ? e.message : e}`,
    );
  }
  const m = text.match(/\{[\s\S]*\}/);
  let parsed: any;
  try {
    parsed = JSON.parse(m?.[0] ?? "");
  } catch {
    cannot(`the review role's answer is not JSON: ${text.slice(0, 200)}`);
  }
  const rows: any[] = Array.isArray(parsed?.answers) ? parsed.answers : [];
  const answers = questions.map((q, i) => {
    const a = rows.find((r) => Number(r?.n) === i + 1) ?? rows[i];
    return {
      question: q,
      yes: a?.yes === true,
      why: String(a?.why ?? "no answer"),
    };
  });
  for (const a of answers)
    console.log(`judged: ${a.question} -> ${a.yes ? "yes" : "no"} (${a.why})`);
  judged.push(...answers);
  const no = answers.filter((a) => !a.yes);
  if (no.length)
    fail(
      `the review role says no: ${no.map((a) => `${a.question} (${a.why})`).join("; ")}`,
    );
  return answers;
}

// ---------- the runner ----------
export type Outcome = {
  status: "pass" | "fail" | "cannot";
  message: string;
  judged: boolean;
  exit: 0 | 1 | 2;
};
/** Runs a check body and returns the outcome without exiting (tests, composition). */
export async function runCheck(
  body: () => unknown | Promise<unknown>,
): Promise<Outcome> {
  judged = [];
  try {
    if (typeof body !== "function" || body.length > 0)
      cannot(
        "check expects a callback with no arguments. Import helpers directly from check-lib.ts.",
      );
    await body();
    const j = judged.length > 0;
    if (j)
      try {
        writeFileSync(
          path.resolve("judged.json"),
          JSON.stringify(
            { at: new Date().toISOString(), answers: judged },
            null,
            2,
          ) + "\n",
        );
      } catch {}
    return {
      status: "pass",
      message: j ? "PASS (judged)" : "PASS",
      judged: j,
      exit: 0,
    };
  } catch (e) {
    if (e instanceof CheckFailure)
      return e.kind === "cannot"
        ? {
            status: "cannot",
            message: `CANNOT CHECK: ${e.message}`,
            judged: false,
            exit: 2,
          }
        : {
            status: "fail",
            message: `FAIL: ${e.message}`,
            judged: false,
            exit: 1,
          };
    if (
      e instanceof TypeError ||
      e instanceof ReferenceError ||
      e instanceof SyntaxError
    )
      return {
        status: "cannot",
        message: `CANNOT CHECK: ${e.message}`,
        judged: false,
        exit: 2,
      };
    return {
      status: "fail",
      message: `FAIL: the check threw ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`,
      judged: false,
      exit: 1,
    };
  }
}

/** The entry point of a validate.ts: runs the body, prints PASS / FAIL / CANNOT CHECK and exits 0 / 1 / 2. */
export async function check(
  body: () => unknown | Promise<unknown>,
): Promise<never> {
  const o = await runCheck(body);
  console.log(o.message);
  process.exit(o.exit);
}
Object.assign(check, {
  projectDir,
  projectPort,
  pageUrl,
  waitForPage,
  pageText,
  expectTimeNear,
  runTests,
  runCommand,
  browser,
  serviceRunning,
  linkAnswers,
  readSupplied,
  outsideReport,
  judge,
  expect,
  fail,
  cannot,
});
