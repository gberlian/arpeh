import { awakeTimeout } from "./awake.ts";
import { createHmac, randomUUID } from "node:crypto";
import { createServer, request } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { installDir } from "../config.ts";
import { guardCommand, memoryReport } from "./command-guard.ts";
import { stripVTControlCharacters } from "node:util";

// Never send arbitrary subprocess bytes to a provider (including split URLs,
// unlabeled secrets or echoed input). Recognize public prompt/status phrases.
function publicLog(text: string) {
  const messages: string[] = [];
  for (const line of text.split(/[\r\n]/).slice(-80)) {
    const safe = line.replace(/\S*:\/\/\S*/g, "");
    const words = safe.match(
      /\b(?:wrong account|incorrect account|different account|not logged in|logged in|try again|retry|continue|proceed|confirm|username|select account|press enter|yes|no|y\/n|ready|waiting|done|success(?:ful)?|failed|error|denied|expired|cancelled|unauthorized|forbidden|published|installing|completed|choose|overwrite|skip|abort|[Ee]\d{3})\b/gi,
    );
    if (words)
      messages.push(
        words.map((w) => w.toLowerCase()).join(" ") +
          (safe.includes("?") ? "?" : ""),
      );
  }
  return messages.join("\n").slice(-2000);
}
type Args = Record<string, unknown>;
export function runInteractiveSession(command: string, cwd: string) {
  const win = process.platform === "win32";
  const watch = guardCommand({ title: "A terminal opened in the chat" });
  const proc = spawn("bash", ["-c", watch.before + command], {
    cwd,
    detached: !win,
    stdio: "pipe",
    env: { ...process.env, NO_COLOR: "1", TERM: "dumb", ...watch.env },
  });
  const session = randomUUID();
  let log = "",
    control = false,
    privateStep = false,
    frozen: string | undefined,
    result = "",
    stopping = false,
    revision = 0;
  function stop(force = false) {
    if (!proc.pid || result) return;
    try {
      if (win)
        spawnSync("taskkill", ["/pid", String(proc.pid), "/t", "/f"], {
          stdio: "ignore",
          timeout: 3000,
        });
      else process.kill(-proc.pid, force ? "SIGKILL" : "SIGINT");
    } catch {
      proc.kill("SIGKILL");
    }
    if (!force && !stopping) {
      stopping = true;
      setTimeout(() => stop(true), 1000).unref();
    }
  }
  const cancel = awakeTimeout(() => stop(), 600000, true);
  function finish(status: string) {
    cancel();
    result = status;
    revision++;
  }
  if (proc.pid) watch.started(proc.pid, () => stop(true));
  proc.once("error", () => finish("Launch failed"));
  proc.once("exit", () => {
    if (!win) stop(true);
  });
  proc.once("close", async (code, signal) => {
    const after = await watch.ended(code !== 0, true).catch(() => undefined);
    finish(
      after?.stopped
        ? "Stopped: " + memoryReport(after.stopped)
        : stopping
          ? "Cancelled"
          : signal
            ? "Signal " + signal
            : "Exit " + code,
    );
  });
  proc.stdin.on("error", () => {});
  for (const stream of [proc.stdout, proc.stderr])
    stream.setEncoding("utf8").on("data", (part: string) => {
      log = (log + part).slice(-16384);
      revision++;
      if (
        !privateStep &&
        /https?:\/\/|\b(?:otp|pass(?:word|code)|token|secret|2fa|one.time|verification code|authenticate|open.*browser)\b/i.test(
          stripVTControlCharacters(log),
        )
      ) {
        control = true;
        privateStep = true;
      }
    });
  function state(owner = false) {
    const text = stripVTControlCharacters(log);
    return {
      ...(owner ? { command } : {}),
      session,
      revision,
      control,
      privateStep,
      result,
      output: owner ? text : (frozen ?? publicLog(text)),
    };
  }
  function act(a: Args, owner: boolean) {
    if (a.action === "read") return state(owner);
    if (a.session !== session || result || stopping)
      throw Error("Session closed or changed");
    if (owner && a.action === "take") control = true;
    else if (owner && a.action === "return") {
      control = false;
      privateStep = false;
      log = "";
      frozen = undefined;
      revision++;
    } else if (!owner && control)
      throw Error("Owner has control. Wait using read.");
    else if (a.action === "interrupt") stop();
    else if (
      a.action === "send" &&
      owner === control &&
      typeof a.input === "string" &&
      a.input.length <= 512 &&
      !/[\r\n\0]/.test(a.input)
    ) {
      if (owner) frozen ??= publicLog(stripVTControlCharacters(log));
      proc.stdin.write(a.input + "\n");
    } else throw Error("Invalid terminal action");
    return state(owner);
  }
  return { state, act, close: () => stop(true) };
}
// Each chat worker owns its own short-lived endpoint. Neither model nor
// browser supplies a socket path. No transcript, command or input file.
// Shared only by the board and its chat workers, never inherited by shell tools.
const keyName = "ARPEH_WORKER_CHANNEL";
let secret = process.env[keyName] || "";
delete process.env[keyName];
/** The board keeps its key in its own folder: a reply outlives a board restart, and the new board still reaches its terminal. */
function channelKey() {
  if (secret) return secret;
  const file = path.join(installDir(), "worker-channel.key");
  const saved = () => {
    try {
      return readFileSync(file, "utf8").trim();
    } catch {
      return "";
    }
  };
  secret = saved();
  if (!secret) {
    secret = randomUUID();
    try {
      writeFileSync(file, secret, { flag: "wx", mode: 0o600 });
    } catch {
      secret = saved() || secret;
    }
  }
  return secret;
}
export function workerChannel() {
  return { [keyName]: channelKey() };
}
const proof = (socket: string) =>
  createHmac("sha256", channelKey())
    .update("control:" + socket)
    .digest("hex");
export function sessionPath(
  root: string,
  ray: string,
  chat: string,
  turn: string,
) {
  const key = createHmac("sha256", channelKey())
    .update(JSON.stringify([root, ray, chat, turn]))
    .digest("hex")
    .slice(0, 40);
  return process.platform === "win32"
    ? `\\\\.\\pipe\\arpeh-${key}`
    : `/tmp/arpeh-${key}/control`;
}
export function terminalTool(
  socket: string,
  cwd: string,
  signal?: AbortSignal,
) {
  let current: ReturnType<typeof runInteractiveSession> | undefined;
  let listening = false,
    closed = false;
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.authorization !== proof(socket)) throw Error();
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) throw Error();
      }
      if (!current || closed || req.method !== "POST") throw Error();
      const action = JSON.parse(body);
      if (action.action === "waiting") {
        const { control, result } = current.act({ action: "read" }, true);
        res.end(JSON.stringify({ waiting: control && !result }));
      } else res.end(JSON.stringify(current.act(action, true)));
    } catch {
      res.writeHead(409).end("{}");
    }
  });
  function close() {
    if (closed) return;
    closed = true;
    current?.close();
    if (listening) {
      server.close();
      if (socket.startsWith("/tmp/arpeh-")) {
        try {
          unlinkSync(socket);
        } catch {}
        try {
          rmdirSync(socket.slice(0, -8));
        } catch {}
      }
    }
  }
  return {
    close,
    async call(a: Args) {
      try {
        if (closed || signal?.aborted) throw Error();
        if (a.action === "start") {
          if (current && !current.state().result)
            return {
              content: "Already running. Read the current session.",
              isError: true,
            };
          if (
            typeof a.command !== "string" ||
            !a.command.trim() ||
            a.command.length > 4096
          )
            throw Error();
          if (!listening) {
            if (socket.startsWith("/tmp/"))
              mkdirSync(socket.slice(0, -8), { mode: 0o700 });
            await new Promise<void>((resolve, reject) => {
              server.once("error", reject);
              server.listen(socket, () => resolve());
            });
            listening = true;
            server.unref();
            if (signal?.aborted) {
              close();
              throw Error();
            }
            signal?.addEventListener("abort", close, { once: true });
            process.once("exit", close);
          }
          current = runInteractiveSession(a.command, cwd);
        } else if (current) current.act(a, false);
        if (!current) throw Error();
        const rev = current.state().revision;
        const end =
          Date.now() +
          (a.action === "read"
            ? Math.min(20000, Math.max(0, Number(a.wait_ms) || 0))
            : 500);
        while (
          !closed &&
          !current.state().result &&
          current.state().revision === rev &&
          Date.now() < end
        )
          await Bun.sleep(50);
        return { content: JSON.stringify(current.state()) };
      } catch {
        return {
          content:
            "Terminal unavailable or action refused. Read status; never send credentials.",
          isError: true,
        };
      }
    },
  };
}
export function ownerTerminal(socket: string, body: unknown) {
  return new Promise<Response>((resolve) => {
    const done = (text: string, status = 200) =>
      resolve(
        new Response(text, {
          status,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        }),
      );
    const req = request(
      {
        socketPath: socket,
        method: "POST",
        headers: { authorization: proof(socket) },
        agent: false,
      },
      (res) => {
        let out = "";
        res.on("data", (c) => (out += c));
        res.on("end", () => done(out, res.statusCode));
      },
    );
    req.on("error", () => done("{}", 404));
    req.setTimeout(1500, () => req.destroy());
    req.end(JSON.stringify(body));
  });
}
