import { createConnection } from "node:net";
import { DELIVERY_ID } from "./delivery-projects.ts";

export type Release = { color?: string; files?: string[]; revision: string };
export type StagingBinding = { workspace: string; project: string; socket: string; source: boolean; result?: string };

// Only an HTTPS root, never a URL with a path, login or query carrying credentials.
export function resultOrigin(raw?: string): string | undefined {
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && url.href === url.origin + "/" && /^[a-z0-9.-]+$/i.test(url.hostname)) return url.origin;
  } catch { /* No valid Result configured. */ }
}

// Administrator-supplied service environment, never a repository, page or agent setting.
export function stagingBinding(): StagingBinding | undefined {
  const { ARPEH_STAGING_WORKSPACE: workspace, ARPEH_STAGING_PROJECT: project, ARPEH_STAGING_SOCKET: socket } = process.env;
  if (workspace && project && DELIVERY_ID.test(project) && socket?.startsWith("/") && Buffer.byteLength(socket) <= 103) return { workspace, project, socket, result: resultOrigin(process.env.ARPEH_STAGING_RESULT_URL), source: process.env.ARPEH_STAGING_MODE === "source" };
}

// Exactly one non-executable operation. No model-selected target, file, CSS, URL or command.
export async function publishBackground(socket: string, id: string, color: string, active: () => boolean): Promise<Release> {
  if (!DELIVERY_ID.test(id) || !/^#[0-9a-f]{6}$/.test(color)) throw Error("Invalid staging request");
  const job = { v: 1, id, action: "set_background", color };
  const r = await exchange(socket, job, active, 1024);
  if (r.color !== color || r.verified !== true || typeof r.revision !== "string" || !/^[a-f0-9]{12,64}$/.test(r.revision)) throw Error("No verified color");
  return { color, revision: r.revision };
}

export function exchange(socket: string, job: {v: number; id: string; action: string}, active: () => boolean, limit = 256_000): Promise<Record<string, unknown>> {
  const frame = JSON.stringify(job) + "\n";
  if (Buffer.byteLength(frame) > 128_000) throw Error("Oversized request");
  return new Promise((resolve, reject) => {
    const client = createConnection({ path: socket });
    const stop = () => { client.destroy(); reject(Error("No verified staging receipt")); };
    const deadline = setTimeout(stop, job.v === 2 ? 45_000 : 20_000);
    let line = "", bytes = 0;
    client.once("connect", () => {
      try { if (!active()) return stop(); } catch { return stop(); }
      client.write(frame);
    });
    client.once("error", stop);
    client.once("close", () => { clearTimeout(deadline); if (!line.includes("\n")) stop(); });
    client.setEncoding("utf8");
    client.on("data", chunk => {
      if ((bytes += Buffer.byteLength(chunk)) > limit) return stop();
      line += chunk;
      if (!line.includes("\n")) return;
      try {
        const r = JSON.parse(line);
        if (r.v !== job.v || r.id !== job.id || r.action !== job.action) return stop();
        resolve(r);
        client.destroy();
      } catch { stop(); }
    });
  });
}
