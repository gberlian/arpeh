/** A stand-in relay that follows the contract, and a board on a machine with no AI sign-in at all. */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const levels = {
  supported: true,
  low: { supported: true },
  medium: { supported: true },
  high: { supported: true },
  xhigh: { supported: true },
  max: { supported: true },
};
const capabilities = {
  effort: levels,
  thinking: { supported: true, types: { adaptive: { supported: true } } },
};
export const COMMAND = "printf 'CUSTOM-URL-%s' $((40+2))";
type Refusal = { status: number; message: string; retryAfter?: number };
type Seen = { path: string; model?: string; body: any };
export function fakeRelay(
  key: string,
  ids = ["claude-opus-5-6", "claude-haiku-5-5", "gpt-6.3-astra"],
) {
  const seen: Seen[] = [],
    state: {
      refuse?: Refusal;
      refuseList?: Refusal;
      accounts?: object[];
    } = {};
  const problem = (r: Refusal) =>
    Response.json(
      { type: "error", error: { type: "api_error", message: r.message } },
      {
        status: r.status,
        headers: r.retryAfter ? { "retry-after": String(r.retryAfter) } : {},
      },
    );
  const sse = (events: any[]) =>
    new Response(
      events
        .map(
          (e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n",
        )
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const at = new URL(request.url).pathname;
      if (
        (request.headers.get("x-api-key") ??
          request.headers.get("authorization")?.replace("Bearer ", "")) !== key
      )
        return problem({ status: 401, message: "The relay key is wrong." });
      if (at === "/v1/models") {
        seen.push({ path: at, body: null });
        return state.refuseList
          ? problem(state.refuseList)
          : Response.json({
              data: ids.map((id) => ({
                type: "model",
                id,
                display_name: id,
                ...(id.startsWith("claude") ? { capabilities } : {}),
              })),
              has_more: false,
            });
      }
      if (at === "/v1/accounts")
        return state.accounts
          ? Response.json({ accounts: state.accounts })
          : problem({ status: 404, message: "Unknown relay address." });
      const body: any = await request.json();
      seen.push({ path: at, model: body.model, body });
      if (state.refuse) return problem(state.refuse);
      if (at === "/v1/messages") {
        const last = JSON.stringify(body.messages.at(-1)),
          wantsTool =
            body.tools?.some((t: any) => t.name === "run") &&
            !last.includes("tool_result");
        const text = last.includes("tool_result")
          ? last.includes("CUSTOM-URL-42")
            ? "The command printed CUSTOM-URL-42."
            : "The command printed nothing."
          : /route one message/.test(JSON.stringify(body.system ?? ""))
            ? '{"project":"one","reason":"named"}'
            : "OK";
        const block = wantsTool
          ? { type: "tool_use", id: "toolu_1", name: "run", input: {} }
          : { type: "text", text: "" };
        const delta = wantsTool
          ? {
              type: "input_json_delta",
              partial_json: JSON.stringify({
                description: "Print a marker",
                command: COMMAND,
              }),
            }
          : { type: "text_delta", text };
        return sse([
          {
            type: "message_start",
            message: {
              id: "m",
              type: "message",
              role: "assistant",
              model: body.model,
              content: [],
              usage: { input_tokens: 10, output_tokens: 1 },
            },
          },
          { type: "content_block_start", index: 0, content_block: block },
          { type: "content_block_delta", index: 0, delta },
          { type: "content_block_stop", index: 0 },
          {
            type: "message_delta",
            delta: { stop_reason: wantsTool ? "tool_use" : "end_turn" },
            usage: { output_tokens: 5 },
          },
          { type: "message_stop" },
        ]);
      }
      if (at === "/v1/responses") {
        const input = JSON.stringify(body.input),
          done = input.includes("function_call_output"),
          wantsTool =
            !done && JSON.stringify(body.tools ?? []).includes('"run"');
        const output = wantsTool
          ? [
              {
                type: "function_call",
                id: "f",
                call_id: "call_1",
                namespace: "apetown",
                name: "run",
                arguments: JSON.stringify({
                  description: "Print a marker",
                  command: COMMAND,
                }),
              },
            ]
          : [
              {
                type: "message",
                role: "assistant",
                content: [
                  {
                    type: "output_text",
                    text: done
                      ? input.includes("CUSTOM-URL-42")
                        ? "The command printed CUSTOM-URL-42."
                        : "The command printed nothing."
                      : "OK",
                  },
                ],
              },
            ];
        return sse([
          ...output.map((item, i) => ({
            type: "response.output_item.done",
            output_index: i,
            item,
          })),
          {
            type: "response.completed",
            response: {
              status: "completed",
              output,
              usage: { input_tokens: 10, output_tokens: 5 },
            },
          },
        ]);
      }
      return problem({ status: 404, message: "Unknown relay address." });
    },
  });
  return {
    url: "http://127.0.0.1:" + server.port,
    seen,
    state,
    stop: () => server.stop(true),
  };
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
export type FreshBoard = Awaited<ReturnType<typeof freshBoard>>;
export async function freshBoard() {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "custom-url-"))),
    port = await freePort(),
    origin = "http://127.0.0.1:" + port;
  const [root, data, code, home, bin] = [
    "workspaces",
    "data",
    "code",
    "home",
    "bin",
  ].map((name) => path.join(dir, name)) as [
    string,
    string,
    string,
    string,
    string,
  ];
  for (const folder of [root, data, code, home, bin]) mkdirSync(folder);
  writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({
      root,
      codeRoot: code,
      port,
      token: randomUUID(),
      runtime: process.execPath,
      runtimeArgs: [],
      ownsRoot: true,
      agent: "claude-code",
      scheduledChecks: false,
    }),
  );
  // Asking whether someone is signed in is allowed and answers no; any other use of either command is recorded.
  writeFileSync(path.join(data, "welcome.pending"), "");
  const used = path.join(dir, "cli-used");
  for (const cli of ["claude", "codex"])
    writeFileSync(
      path.join(bin, cli),
      '#!/bin/sh\ncase "$1" in auth) echo \'{"loggedIn":false}\'; exit 0;; --version) echo 0.0.0; exit 0;; esac\necho "$0 $*" >> "' +
        used +
        '"\nexit 97\n',
      { mode: 0o755 },
    );
  const log = path.join(dir, "board.log");
  const child = Bun.spawn(
    [process.execPath, new URL("./server.ts", import.meta.url).pathname],
    {
      stdout: Bun.file(log),
      stderr: Bun.file(log + ".err"),
      env: {
        NODE_ENV: "test",
        HOME: home,
        USERPROFILE: home,
        PATH: bin + ":/usr/bin:/bin",
        APETOWN_HOME: data,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "t@local",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "t@local",
      },
    },
  );
  const logs = () =>
    [log, log + ".err"]
      .map((f) => (existsSync(f) ? readFileSync(f, "utf8") : ""))
      .join("\n");
  const stop = async () => {
    child.kill();
    await child.exited;
    rmSync(dir, { recursive: true, force: true });
  };
  for (let i = 0; ; i++) {
    if (
      await fetch(origin + "/health").then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 150 || child.exitCode !== null) {
      const said = logs();
      await stop();
      throw Error("The test board did not start: " + said.slice(-800));
    }
    await Bun.sleep(100);
  }
  const page = await (await fetch(origin + "/board/projects")).text(),
    token = JSON.parse(/id="board-page-data"[^>]*>([^<]+)/.exec(page)![1]!)
      .token as string;
  const post = async (route: string, body: object) => {
    const response = await fetch(origin + route, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        "x-decision-token": token,
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, text: await response.text() };
  };
  /** Files that hold the text, except the one private file the key belongs in. */
  const holding = (text: string) =>
    (readdirSync(dir, { recursive: true, withFileTypes: true }) as any[])
      .filter((f) => f.isFile())
      .map((f) => path.join(f.parentPath ?? f.path, f.name))
      .filter(
        (f) =>
          !f.endsWith("custom-urls.json") && readFileSync(f).includes(text),
      )
      .map((f) => path.relative(dir, f));
  const turn = async (ray: string, text: string, ms = 30_000) => {
    const project = randomUUID(),
      id = randomUUID();
    const made = await post("/api/rays/" + ray + "/projects", {
      id: project,
      title: "Sample",
      repository: { kind: "new" },
    });
    if (made.status !== 201) throw Error("Project: " + made.text);
    const sent = await post(
      "/api/rays/" + ray + "/projects/" + project + "/chat",
      { id, text },
    );
    if (sent.status !== 202) throw Error("Message: " + sent.text);
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(150)) {
      const file = (
        readdirSync(path.join(root, ray, ".board", "harness", "chats"), {
          recursive: true,
        }) as string[]
      ).find((f) => f.endsWith(path.join("turns", id + ".json")));
      const saved =
        file &&
        (() => {
          try {
            return JSON.parse(
              readFileSync(
                path.join(root, ray, ".board", "harness", "chats", file),
                "utf8",
              ),
            );
          } catch {
            return null;
          }
        })();
      if (saved && (saved.answer || saved.error || saved.endedAt))
        return saved as { answer?: string; error?: string; model?: string };
    }
    throw Error("The turn did not finish: " + logs().slice(-600));
  };
  return {
    dir,
    root,
    data,
    origin,
    post,
    turn,
    holding,
    logs,
    stop,
    cliUsed: () => (existsSync(used) ? readFileSync(used, "utf8") : ""),
  };
}
