import { createConnection } from "node:net";
import { DELIVERY_ID } from "./delivery-projects.ts";

export type Release = { color: string; revision: string };
export type StagingBinding = { workspace: string; project: string; socket: string };

// Administrator-supplied service environment, never a repository, page or agent setting.
export function stagingBinding(): StagingBinding | undefined {
  const { ARPEH_STAGING_WORKSPACE: workspace, ARPEH_STAGING_PROJECT: project, ARPEH_STAGING_SOCKET: socket } = process.env;
  if (workspace && project && DELIVERY_ID.test(project) && socket?.startsWith("/") && Buffer.byteLength(socket) <= 103) return { workspace, project, socket };
}

// Exactly one non-executable operation. No model-selected target, file, CSS, URL or command.
export async function publishBackground(socket: string, id: string, color: string, active: () => boolean): Promise<Release> {
  if (!DELIVERY_ID.test(id) || !/^#[0-9a-f]{6}$/.test(color)) throw Error("Invalid staging request");
  const job = { v: 1, id, action: "set_background", color };
  return new Promise((resolve, reject) => {
    const client = createConnection({ path: socket });
    const stop = () => { client.destroy(); reject(Error("No verified staging receipt")); };
    const deadline = setTimeout(stop, 20_000);
    let line = "";
    client.once("connect", () => {
      try { if (!active()) return stop(); } catch { return stop(); }
      client.write(JSON.stringify(job) + "\n");
    });
    client.once("error", stop);
    client.once("close", () => { clearTimeout(deadline); if (!line.includes("\n")) stop(); });
    client.on("data", chunk => {
      if (chunk.length > 1024 || (line += chunk.toString("utf8")).length > 1024) return stop();
      if (!line.includes("\n")) return;
      try {
        const r = JSON.parse(line);
        if (r.v !== job.v || r.id !== job.id || r.action !== job.action || r.color !== color || r.verified !== true ||
            typeof r.revision !== "string" || !/^[a-f0-9]{12,64}$/.test(r.revision)) return stop();
        resolve({ color, revision: r.revision });
        client.destroy();
      } catch { stop(); }
    });
  });
}
