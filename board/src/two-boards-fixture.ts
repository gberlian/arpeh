/** Two throwaway boards, connected like this computer's board and the server. Agents, queues and boards are the real
 * programs; only the model is played: it calls the tools written down for it, or keeps working until it is released. */
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

export const plansOf = (dir: string) => path.join(dir, "home", "plans");
function prepare(dir: string, away: boolean) {
  const root = path.join(dir, "workspaces"),
    team = path.join(root, "team", ".board"),
    plans = plansOf(dir);
  mkdirSync(plans, { recursive: true });
  writeFileSync(
    path.join(team, "harness.json"),
    JSON.stringify({
      provider: "claude",
      auth: "oauth",
      model: "claude-opus-5-6",
      effort: "high",
      workflow: "delivery",
    }),
  );
  if (away) {
    const board = path.join(root, "away", ".board");
    mkdirSync(board, { recursive: true });
    writeFileSync(path.join(root, "away", "GOALS.md"), "# Away");
    for (const file of ["harness.json", "model-catalog.json"])
      copyFileSync(path.join(team, file), path.join(board, file));
  }
  const model = path.join(dir, "model.ts"),
    block = path.join(dir, "block.ts");
  writeFileSync(
    model,
    `import { existsSync, readFileSync, writeFileSync } from "node:fs";
if (process.argv[2] === "auth") {
  console.log('{"loggedIn":true}');
  process.exit();
}
const prompt = await Bun.stdin.text(), last = (marks) => prompt.match(marks)?.at(-1);
const plan = last(/plan-[0-9a-f]{8}/g), hold = last(/hold-[0-9a-f]{8}/g), at = ${JSON.stringify(plans + path.sep)};
let calls = [];
if (plan) {
  if (!existsSync(at + plan + ".done")) {
    calls = JSON.parse(readFileSync(at + plan, "utf8"));
    writeFileSync(at + plan + ".done", "");
  }
} else if (hold) while (!existsSync(at + hold)) await Bun.sleep(40);
const text = calls.length ? "Working on it." : "Done.";
console.log(JSON.stringify({ type: "result", is_error: false, result: text, structured_output: { text, calls } }));
`,
  );
  writeFileSync(
    path.join(dir, "bin", "claude"),
    `#!/bin/sh
exec "${process.execPath}" "${model}" "$@"
`,
    { mode: 0o755 },
  );
  writeFileSync(
    block,
    'const real = globalThis.fetch; globalThis.fetch = Object.assign(async (input, init) => { if (/openai[.]com|chatgpt[.]com|anthropic[.]com/.test(String(input?.url ?? input))) throw Error("blocked in tests"); return real(input, init); }, { preconnect() {} });',
  );
  return { BUN_OPTIONS: "--preload=" + block };
}

async function until<T>(
  what: string,
  look: () => Promise<T | undefined | false>,
): Promise<T> {
  for (const end = Date.now() + 25_000; ;) {
    const found = await look();
    if (found) return found;
    if (Date.now() > end) throw Error("Waited in vain: " + what);
    await Bun.sleep(50);
  }
}
async function poster(owner: string, ray: string) {
  const html = await fetch(owner + "/board/p/" + ray).then((r) => r.text()),
    token = JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
  return async (route: string, body: object) => {
    const r = await fetch(owner + "/api/rays/" + ray + route, {
      method: "POST",
      headers: {
        origin: owner,
        "x-decision-token": token,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const data = (await r.json()) as any;
    if (!r.ok) throw Error(route + ": " + JSON.stringify(data));
    return data;
  };
}
/** One project and its chat, as its owner sees it. */
async function place(owner: string, ray: string, project: string) {
  const post = await poster(owner, ray),
    chat = (await post("/projects/" + project + "/enable", {})).id as string;
  const view = () =>
    fetch(owner + "/api/rays/" + ray + "/chats/" + chat).then((r) =>
      r.json(),
    ) as Promise<any>;
  return {
    project,
    chat,
    view,
    /** The owner writes in this chat. */
    async say(text: string) {
      const id = randomUUID();
      await post("/chats/" + chat, { id, text });
      return id;
    },
    waiting: async () =>
      (await view()).waiting.map((m: any) => m.text) as string[],
    working: (text: string) =>
      until("work on " + text, async () => {
        const now = await view();
        return now.busy && now.turns.at(-1).text.includes(text);
      }),
    /** Every request that started here, in order, once nothing runs or waits. */
    received: async () =>
      (
        await until("the end of all work", async () => {
          const now = await view();
          return !now.busy && !now.waiting.length && now;
        })
      ).turns.map((t: any) => t.text) as string[],
  };
}
type Team = Parameters<Parameters<typeof withTeam>[0]>[0];

export async function withTwoBoards(
  run: (boards: {
    near: Team;
    far: Team;
    /** A project on the first board and one on the connected board, in its workspace away. */
    site: Awaited<ReturnType<typeof place>>;
    infra: Awaited<ReturnType<typeof place>>;
    /** The first board's workspace agent calls these tools in one turn; what each answered. */
    agent: (
      ...calls: [string, Record<string, unknown>?][]
    ) => Promise<string[]>;
    /** Words that keep a reply working until they are released. */
    hold: () => string;
    release: (hold: string) => void;
  }) => Promise<void>,
  farTeam: typeof withTeam = withTeam,
) {
  await withTeam(
    (near) =>
      farTeam(
        async (far) => {
          writeFileSync(
            path.join(near.dir, "data", "remote-boards.json"),
            JSON.stringify([{ name: "server", url: far.owner }]),
          );
          const id = randomUUID();
          await (
            await poster(far.owner, "away")
          )("/projects", {
            id,
            title: "infra",
            repository: { kind: "new" },
          });
          const post = await poster(near.owner, "team"),
            turns = path.join(
              near.board,
              "harness",
              "chats",
              near.agent.id,
              "turns",
            );
          await run({
            near,
            far,
            site: await place(near.owner, "team", near.project),
            infra: await place(far.owner, "away", id),
            hold: () => "hold-" + randomUUID().slice(0, 8),
            release: (hold) => {
              for (const { dir } of [near, far])
                writeFileSync(path.join(plansOf(dir), hold), "");
            },
            async agent(...calls) {
              const plan = "plan-" + randomUUID().slice(0, 8),
                turn = randomUUID();
              writeFileSync(
                path.join(plansOf(near.dir), plan),
                JSON.stringify(
                  calls.map(([name, args = {}]) => ({
                    name,
                    args: JSON.stringify(args),
                  })),
                ),
              );
              await post("/chats/" + near.agent.id, {
                id: turn,
                text: "Do " + plan,
              });
              const ended = await until(
                "the workspace agent's reply",
                async () => {
                  const now = JSON.parse(
                    readFileSync(path.join(turns, turn + ".json"), "utf8"),
                  );
                  return (now.answer !== undefined || now.error) && now;
                },
              );
              if (ended.error) throw Error(ended.error);
              const events = readFileSync(
                path.join(turns, turn + ".jsonl"),
                "utf8",
              )
                .split(String.fromCharCode(10))
                .filter(Boolean)
                .map((line) => JSON.parse(line));
              return events
                .filter(
                  (e) =>
                    e.kind === "start" &&
                    calls.some(([name]) => name === e.name),
                )
                .map((e) =>
                  String(
                    events.find((x) => x.kind === "end" && x.id === e.id)
                      ?.output,
                  ),
                );
            },
          });
        },
        { prepare: (dir) => prepare(dir, true) },
      ),
    { prepare: (dir) => prepare(dir, false) },
  );
}
/** The ID a sent request was given. */
export const requestId = (answer = "") =>
  /[(]turn ([0-9a-f-]{36})[)]/.exec(answer)?.[1] ?? "no request: " + answer;
