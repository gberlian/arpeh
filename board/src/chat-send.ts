/** Local Claude inbox transport. Protocol reference (unofficial):
 * https://github.com/Danielrp551/claudio/blob/main/docs/protocol.md
 * https://github.com/mikekelly/cc-peer/blob/main/docs/PROTOCOL.md
 * https://github.com/S3cur3Th1sSh1t/claudemessaging (Windows key canonicalization).
 */
import { isAlive as alive, type Alive } from "./process-identity.ts";
import {
  existsSync,
  appendFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import type { BoardConfig } from "./config.ts";
import { sameOrigin, editingEnabled, writeGuard } from "./goal-write.ts";
import { validRay } from "./session-chat.ts";
import {
  answer,
  classify,
  leanEnabled,
  record,
  type LeanOptions,
} from "./lean-reply.ts";
import { projectProvider, savedModel } from "./session-model.ts";

export type ChatSession = {
  pid: number;
  sessionId: string;
  cwd: string;
  messagingSocketPath: string;
  procStart?: string;
  pidDomain?: string;
  peerProtocol?: number;
  kind?: string;
};
const normalize = (s: string) =>
  s.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const names = (dir: string) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
export const sessionRegistryDir = () =>
  process.env.CLAUDE_SESSIONS_DIR ??
  path.join(homedir(), ".claude", "sessions");
export function findSessions(
  dir: string,
  cwd: string,
  isAlive: Alive = alive,
): ChatSession[] {
  return names(dir).flatMap((name) => {
    if (!/^\d+\.json$/.test(name)) return [];
    try {
      const s = JSON.parse(
        readFileSync(path.join(dir, name), "utf8"),
      ) as ChatSession;
      if (
        !Number.isSafeInteger(s.pid) ||
        s.pid <= 0 ||
        name !== `${s.pid}.json` ||
        !isAlive(s.pid, { at: statSync(path.join(dir, name)).mtimeMs }) ||
        typeof s.cwd !== "string" ||
        normalize(s.cwd) !== normalize(cwd) ||
        typeof s.sessionId !== "string" ||
        !/^[a-z0-9-]{8,80}$/i.test(s.sessionId) ||
        (s.kind && s.kind !== "interactive")
      )
        return [];
      return [s];
    } catch {
      return [];
    }
  });
}
export function pipePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const p = value.replace(/^uds:/, "");
  return /^\\\\\.\\pipe\\(?:LOCAL\\)?cc-msg-[a-f0-9]{8,64}$/i.test(p)
    ? p
    : null;
}
export function peerToken(
  dir: string,
  s: ChatSession,
  pipe: string,
): string | null {
  const hash = createHash("sha256").update(pipe.toLowerCase()).digest("hex");
  try {
    const file = path.join(dir, `${s.pid}.${hash}.key`);
    if (!lstatSync(file).isFile()) return null;
    const key = JSON.parse(readFileSync(file, "utf8"));
    const keyStart = key.procStartFt ?? key.procStart;
    if (
      !s.procStart ||
      String(keyStart) !== String(s.procStart) ||
      (s.pidDomain && key.pidDomain && key.pidDomain !== s.pidDomain)
    )
      return null;
    return typeof key.peerToken === "string" &&
      /^[a-f0-9]{32}$/i.test(key.peerToken)
      ? key.peerToken
      : null;
  } catch {
    return null;
  }
}
export function messageFrames(
  token: string,
  text: string,
  sessionId: string,
): string {
  // No fabricated sender endpoint or permission attestation. Receiver may hold for approval.
  return (
    JSON.stringify({ type: "auth", token }) +
    "\n" +
    JSON.stringify({
      msgV: 1,
      msg_id: "cc-msg-" + randomUUID().replace(/-/g, ""),
      type: "user",
      priority: "next",
      session_id: sessionId,
      message: {
        role: "user",
        content:
          '<cross-session-message from-name="ray-board">\n' +
          text +
          "\n</cross-session-message>",
      },
    }) +
    "\n"
  );
}
/** Only connection failures are safe to retry via a file; after connect delivery is ambiguous. */
export function writePipe(
  pipe: string,
  frames: string,
): Promise<"written" | "unavailable" | "uncertain"> {
  return new Promise((resolve) => {
    let connected = false,
      done = false;
    const socket = createConnection(pipe);
    const finish = (result: "written" | "unavailable" | "uncertain") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(
      () => finish(connected ? "uncertain" : "unavailable"),
      5000,
    );
    socket.on("error", () => finish(connected ? "uncertain" : "unavailable"));
    socket.on("close", () => finish(connected ? "uncertain" : "unavailable"));
    socket.on("connect", () => {
      connected = true;
      socket.end(frames, () => finish("written"));
    });
  });
}
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
function contained(parent: string, child: string) {
  const relative = path.relative(parent, child);
  return (
    !!relative &&
    relative !== ".." &&
    !relative.startsWith(".." + path.sep) &&
    !path.isAbsolute(relative)
  );
}
function saveFallback(root: string, text: string, now: Date) {
  const plans = path.join(root, "plans");
  mkdirSync(plans, { recursive: true });
  if (!contained(root, realpathSync(plans)))
    throw Error("unsafe plans directory");
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const file = path.join(plans, `${date}-from-board-chat.md`);
  try {
    if (!lstatSync(file).isFile() || !contained(root, realpathSync(file)))
      throw Error("unsafe plan file");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  appendFileSync(
    file,
    `\n\n## Board chat — ${now.toISOString()}\n\n${text}\n`,
    { encoding: "utf8", flag: "a" },
  );
  return `plans/${path.basename(file)}`;
}
export type ChatSendOptions = {
  lean?: LeanOptions | false;
  sessionsDir?: string;
  inboxDir?: string;
  isAlive?: (pid: number) => boolean;
  transport?: typeof writePipe;
  now?: () => Date;
  sessionPageToken?: (token: string) => boolean;
};
/** Best-effort direct message to a ray's live session (no fallback file). Owner 26 Nov: a board decision
 * answer should reach the session at once, not at its next wake. */
export async function notifySession(
  raysRoot: string,
  ray: string,
  text: string,
): Promise<boolean> {
  try {
    const cwd = path.join(raysRoot, ray),
      dir = sessionRegistryDir();
    const sessions = findSessions(dir, cwd);
    if (sessions.length !== 1) return false;
    const s = sessions[0]!;
    // Owner 27 Nov ("wtf"): pipe messages pop an approval prompt in the terminal. Use the wake-hook inbox, like board chat.
    if (/^[0-9a-f-]{36}$/i.test(s.sessionId)) {
      const inbox =
        process.env.PHONE_INBOX_DIR ??
        path.join(homedir(), ".claude", "phone-inbox");
      mkdirSync(inbox, { recursive: true });
      appendFileSync(
        path.join(inbox, s.sessionId + ".jsonl"),
        JSON.stringify({ text, at: new Date().toISOString(), from: "board" }) +
          String.fromCharCode(10),
      );
      return true;
    }
    if (!(s.peerProtocol === undefined || s.peerProtocol === 1)) return false;
    const pipe = pipePath(s.messagingSocketPath),
      token = pipe && peerToken(dir, s, pipe);
    if (!pipe || !token) return false;
    return (
      (await writePipe(pipe, messageFrames(token, text, s.sessionId))) ===
      "written"
    );
  } catch {
    return false;
  }
}
function switching(ray: string): boolean {
  try {
    const dir =
      process.env.RAY_RESTARTS_DIR ?? path.join(homedir(), ".ray-restarts");
    const st = JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8"))
      ?.rays?.[ray];
    return ["opening-successor", "awaiting-confirm", "closing-old"].includes(
      st?.phase,
    );
  } catch {
    return false;
  }
}
export async function handleChatSend(
  req: Request,
  config: BoardConfig,
  remoteAddress: string | undefined,
  options: ChatSendOptions = {},
): Promise<Response> {
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  if (
    ![
      [127, 0, 0, 1].join("."),
      "::1",
      "::ffff:" + [127, 0, 0, 1].join("."),
    ].includes(remoteAddress ?? "") ||
    !editingEnabled(config) ||
    process.env.RAY_BOARD_DEMO === "1" ||
    process.env.RAY_BOARD_DEMO === "true"
  )
    return json({ error: "local only or disabled" }, 403);
  const denied = writeGuard(req, config, true);
  if (denied) return denied;
  if (!sameOrigin(req)) return json({ error: "same origin required" }, 403);
  const ray =
    /^\/api\/rays\/([a-z0-9_-]+)\/chat$/i.exec(
      new URL(req.url).pathname,
    )?.[1] ?? "";
  if (!validRay(ray)) return json({ error: "bad ray" }, 400);
  const body = await req.json().catch(() => null);
  const text = body?.text;
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 16000 ||
    text.includes("\0")
  )
    return json({ error: "invalid message" }, 400);
  let root: string;
  const cwd = path.join(config.raysRoot, ray);
  try {
    root = realpathSync(cwd);
    if (
      !contained(realpathSync(config.raysRoot), root) ||
      !statSync(root).isDirectory()
    )
      throw Error();
  } catch {
    return json({ error: "unknown or unsafe ray" }, 404);
  }
  // The Sessions page explicitly targets a live registry entry. Use the board's
  // existing page token and write guards; never redirect it to a lean reply,
  // another session or a project-level fallback plan.
  const selected = body.session !== undefined;
  if (selected) {
    if (!options.sessionPageToken?.(req.headers.get("x-decision-token") ?? ""))
      return json({ error: "invalid page token; reload Sessions" }, 403);
    if (
      typeof body.session !== "string" ||
      !/^[a-z0-9-]{8,80}$/i.test(body.session)
    )
      return json({ error: "invalid Claude Code session" }, 409);
  }
  // Owner 30 Nov: a project on our own harness (.board/harness.json) gets the message in its inbox; the harness
  // combines everything that arrived into its next turn. No Claude Code session is involved.
  if (!selected && existsSync(path.join(root, ".board", "harness.json"))) {
    // 2 Dec: scripts/verify-chat.ts sends a probe through the real page every 10 min. It travels the whole send path but
    // is recorded in probes.jsonl instead of the inbox, so it never starts an agent turn (each probe cost a turn).
    if (/^verify-chat probe \S+ [0-9a-f]{6}$/.test(text.trim())) {
      const { harnessDir } = await import("./harness/inbox.ts");
      mkdirSync(harnessDir(config.raysRoot, ray), { recursive: true });
      appendFileSync(
        path.join(harnessDir(config.raysRoot, ray), "probes.jsonl"),
        JSON.stringify({ at: new Date().toISOString(), text: text.trim() }) +
          "\n",
      );
      return json(
        { ok: true, mode: "harness", message: "Sent · probe recorded" },
        202,
      );
    }
    const { enqueue, pending } = await import("./harness/inbox.ts");
    const { runTurn, isRunning } = await import("./harness/runner.tsx");
    enqueue(config.raysRoot, ray, {
      at: new Date().toISOString(),
      kind: "owner",
      text,
    });
    const busy = isRunning(ray);
    if (!busy)
      setTimeout(() => {
        void runTurn(config.raysRoot, ray);
      }, 50); // answer the owner first, then build the turn
    const queued = pending(config.raysRoot, ray).length;
    return json(
      {
        ok: true,
        mode: "harness",
        message: busy
          ? `Queued · joins the next turn (${queued} waiting)`
          : "Sent · the harness is working on it",
      },
      202,
    );
  }
  // Only use a model that was already saved by the provider-filtered model endpoint.
  const provider = projectProvider(root),
    saved = savedModel(root, provider);
  const model =
    typeof body?.model === "string" &&
    body.model !== "default" &&
    body.model === saved
      ? saved
      : undefined;
  // Owner 27 Nov: the gate is written when a handover is asked for, long before a successor exists; the old
  // session keeps working and must keep getting the owner's messages. Block only while sessions are switching.
  if (existsSync(path.join(root, ".restart-gate.json")) && switching(ray))
    return json(
      {
        error:
          "the session is switching to its successor; try again in a minute",
      },
      409,
    );
  // Owner 29 Nov 15:10: a question is answered by a short session carrying only the board context; orders and any
  // failure go to the working session as before, so a message is never lost.
  if (
    !selected &&
    options.lean !== false &&
    leanEnabled(root) &&
    classify(text) === "question"
  ) {
    const at = (options.now ?? (() => new Date()))().toISOString();
    try {
      const a = await answer(root, text, {
        ...(options.lean || {}),
        ...(provider === "claude" && model ? { model } : {}),
      });
      try {
        record(root, {
          at,
          message: text,
          kind: "question",
          reply: a.text,
          inputTokens: a.inputTokens,
          cacheReadTokens: a.cacheReadTokens,
          cacheWriteTokens: a.cacheWriteTokens,
          costUsd: a.costUsd,
          contextTokens: a.contextTokens,
        });
      } catch {}
      return json(
        {
          ok: true,
          mode: "lean",
          reply: a.text,
          costUsd: a.costUsd,
          message: a.text,
        },
        200,
      );
    } catch (e) {
      try {
        record(root, {
          at,
          message: text,
          kind: "question",
          error: String(e).slice(0, 200),
        });
      } catch {}
    }
  }
  const dir = options.sessionsDir ?? sessionRegistryDir();
  let sessions = findSessions(dir, cwd, options.isAlive);
  if (selected) {
    sessions = sessions.filter((s) => {
      try {
        return (
          s.sessionId === body.session &&
          path.relative(root, realpathSync(s.cwd)) === ""
        );
      } catch {
        return false;
      }
    });
    if (sessions.length !== 1)
      return json({ error: "selected session ended or is ambiguous" }, 409);
  } else if (sessions.length > 1)
    return json(
      {
        error:
          "multiple live sessions for this ray; close the extra session first",
      },
      409,
    );
  const s = sessions[0];
  let reason = "no live compatible session";
  // Owner 27 Nov: pipe messages are held for approval in the terminal. The owner's own words from the local board
  // go to the session's wake-hook inbox instead, which the Stop hook delivers as the owner's next message.
  if (s && /^[0-9a-f-]{36}$/i.test(s.sessionId) && !options.transport) {
    try {
      const inbox =
        options.inboxDir ??
        process.env.PHONE_INBOX_DIR ??
        path.join(homedir(), ".claude", "phone-inbox");
      mkdirSync(inbox, { recursive: true });
      appendFileSync(
        path.join(inbox, s.sessionId + ".jsonl"),
        JSON.stringify({
          text,
          at: new Date().toISOString(),
          from: "board",
          ...(model ? { model } : {}),
        }) + String.fromCharCode(10),
      );
      return json(
        {
          ok: true,
          mode: "inbox",
          session: s.sessionId,
          message:
            "Sent · the session gets it after the command it is running.",
        },
        202,
      );
    } catch {
      reason = "inbox write failed";
    }
  }
  if (s && (s.peerProtocol === undefined || s.peerProtocol === 1)) {
    const pipe = pipePath(s.messagingSocketPath);
    const token = pipe && peerToken(dir, s, pipe);
    if (pipe && token) {
      const result = await (options.transport ?? writePipe)(
        pipe,
        messageFrames(token, text, s.sessionId),
      );
      if (result !== "unavailable")
        return json(
          {
            ok: result === "written",
            mode: result === "written" ? "submitted" : "uncertain",
            session: s.sessionId,
            message:
              result === "written"
                ? "Submitted to pipe; delivery is unconfirmed and may require terminal approval."
                : "Delivery uncertain; check the transcript before retrying.",
          },
          result === "written" ? 202 : 502,
        );
      reason = "pipe unavailable";
    } else reason = "missing compatible local pipe or peer key";
  }
  if (selected) return json({ error: "Not sent: " + reason }, 503);
  try {
    return json(
      {
        ok: true,
        mode: "fallback",
        file: saveFallback(root, text, (options.now ?? (() => new Date()))()),
        reason,
      },
      202,
    );
  } catch {
    return json({ error: "could not save fallback plan" }, 500);
  }
}
