/** An isolated board sees neither bgrun's list nor other programs. bgrun answers its main program only, and only about
 * services approved for it. Replies and their commands are other programs, so they leave a request in their workspace's
 * folder and the board passes it on. */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { atomicWrite } from "./harness/tasks.ts";

export type ApprovedService = {
  name: string;
  group: string | null;
  status: "running" | "stopped";
  pid: number | null;
  ports: number[];
  startedAt: string | null;
  cwd: string;
};
export type ApprovedControl = {
  list(): Promise<ApprovedService[]>;
  logs(
    name: string,
    options: { lines: number },
  ): Promise<{ stdout: string; stderr: string }>;
  restart(name: string): Promise<ApprovedService>;
};
export type ApprovedAction = "status" | "restart" | "logs";
type Request = { action: ApprovedAction; name: string; expires: number };
type Answer = { ok: boolean; text: string };

const ACTIONS = ["status", "restart", "logs"];
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const folderOf = (workspace: string) =>
  path.join(workspace, ".board", "scratch", "service-requests");

/** Answers one request. `belongs` keeps a workspace to its own services. */
export async function answerRequest(
  control: ApprovedControl,
  request: Request,
  belongs: (service: ApprovedService) => boolean,
): Promise<Answer> {
  const { action, name } = request;
  if (!ACTIONS.includes(action) || typeof name !== "string" || !NAME.test(name))
    return { ok: false, text: "Ask for status, restart or logs of a service." };
  try {
    const found = (await control.list()).find((s) => s.name === name);
    if (!found || !belongs(found))
      return {
        ok: false,
        text: "No approved service " + name + " in this workspace.",
      };
    if (action === "logs") {
      const { stdout, stderr } = await control.logs(name, { lines: 100 });
      return { ok: true, text: [stdout, stderr].filter(Boolean).join("\n") };
    }
    const now = action === "restart" ? await control.restart(name) : found;
    return {
      ok: now.status === "running",
      text: now.name + ": " + now.status + ", started " + now.startedAt,
    };
  } catch (error) {
    return { ok: false, text: (error as Error).message };
  }
}

/** One look at a workspace's folder. Returns when what it found is answered. */
export async function passOnRequests(
  workspace: string,
  control: ApprovedControl,
  belongs: (service: ApprovedService) => boolean,
) {
  const folder = folderOf(workspace);
  if (!existsSync(folder)) return;
  await Promise.all(
    readdirSync(folder)
      .filter((file) => /^[-a-f0-9]{36}[.]json$/.test(file))
      .map(async (file) => {
        const full = path.join(folder, file);
        let request: Request | undefined;
        try {
          request = JSON.parse(readFileSync(full, "utf8"));
        } catch {}
        // Taken before it is carried out: a board that restarts meanwhile never repeats a restart.
        rmSync(full, { force: true });
        if (!request || !(request.expires > Date.now())) return;
        const answer = await answerRequest(control, request, belongs);
        atomicWrite(full.replace(/json$/, "answer"), JSON.stringify(answer));
      }),
  );
}

/** For a reply or a command it runs. Throws with the reason when the board did not do it. */
export async function askBoard(
  workspace: string,
  action: ApprovedAction,
  name: string,
  { takeMs = 15_000, answerMs = 200_000 } = {},
): Promise<string> {
  const folder = folderOf(workspace),
    file = path.join(folder, randomUUID() + ".json"),
    reply = file.replace(/json$/, "answer"),
    asked = Date.now();
  mkdirSync(folder, { recursive: true });
  atomicWrite(file, JSON.stringify({ action, name, expires: asked + takeMs }));
  for (;;) {
    if (existsSync(reply)) {
      const answer = JSON.parse(readFileSync(reply, "utf8")) as Answer;
      rmSync(reply, { force: true });
      if (!answer.ok) throw Error(answer.text);
      return answer.text;
    }
    const waited = Date.now() - asked;
    if (waited > takeMs && existsSync(file)) {
      rmSync(file, { force: true });
      throw Error("The board did not take the request. Nothing was done.");
    }
    if (waited > answerMs)
      throw Error(
        "The board has not confirmed it. Read the status before you repeat it.",
      );
    await Bun.sleep(100);
  }
}
