import { readFileSync } from "node:fs";
import path from "node:path";
import type { BgrunLike, BgrunProc } from "./service-backend";

export function serviceHost(dir: string): string {
  const { host } = JSON.parse(
    readFileSync(path.join(dir, "service-host.json"), "utf8"),
  );
  if (!validServiceHost(host)) throw Error("Invalid server.");
  return host;
}
export const validServiceHost = (host: unknown): host is string =>
  typeof host === "string" &&
  /^(?:[a-z_][a-z0-9_-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host);
export const validAccount = (user: unknown): user is string =>
  typeof user === "string" && /^[a-z_][a-z0-9_-]{0,31}$/.test(user);
export type RegisteredProcess = BgrunProc & { group: string | null };
export type RemoteBgrun = Pick<BgrunLike, "logs"> & {
  list(): Promise<RegisteredProcess[]>;
  get(name: string): Promise<RegisteredProcess | null>;
  stop(name: string): Promise<RegisteredProcess>;
  restart(name: string): Promise<RegisteredProcess>;
  history(
    name: string,
    options: { limit: number },
  ): Promise<{ at: string; event: string; pid: number | null }[]>;
};
export type ConnectBgrun = (
  dir: string,
  user: string,
  destination?: string,
) => RemoteBgrun | Promise<RemoteBgrun>;

/** One question to bgrun on a server. The SDK waits without a limit, so a server that stopped answering collected one
 * open connection per look (29 Dec). After the limit the connection is ended and the state is unknown. */
export async function askRemote(
  argv: string[],
  method: string,
  args: unknown[],
  limit = 20_000,
) {
  const child = Bun.spawn(argv, {
    stdin: Buffer.from(JSON.stringify({ method, args })),
    stdout: "pipe",
    stderr: "ignore",
    timeout: limit,
    killSignal: "SIGKILL",
  });
  const [output] = await Promise.all([
      new Response(child.stdout).text(),
      child.exited,
    ]),
    mark = "@bgrun-rpc ",
    line = output.split("\n").findLast((item) => item.startsWith(mark));
  if (!line) throw Error("bgrun on the server did not answer.");
  const answer = JSON.parse(line.slice(mark.length));
  if (!answer.ok) throw Error(answer.error);
  return answer.value;
}

/** Bun runs the source of the SDK, which the npm package of bgrun includes. */
export async function connectBgrun(
  dir: string,
  user: string,
  destination?: string,
): Promise<RemoteBgrun> {
  if (!validAccount(user)) throw Error("Invalid service account.");
  const host = destination === undefined ? serviceHost(dir) : destination;
  if (!validServiceHost(host)) throw Error("Invalid server.");
  const source = new URL(
    "./src/sdk.ts",
    import.meta.resolve("bgrun/package.json"),
  );
  const { createBgrun } = await import(source.href);
  const { sshArgv } = await import(
    new URL("./src/forward.ts", import.meta.resolve("bgrun/package.json")).href
  );
  const argv = sshArgv(host, ["bgrun", "--user", user, "--_rpc"]),
    read =
      (method: string) =>
      (...args: unknown[]) =>
        askRemote(argv, method, args);
  // Only questions are limited. A stop or restart is never cut off halfway.
  return {
    ...createBgrun({ host, user }),
    list: read("list"),
    get: read("get"),
    logs: read("logs"),
    history: read("history"),
  };
}

export function matchesProcess(
  p: RegisteredProcess | null,
  binding: { name: string; scope: string },
): p is RegisteredProcess {
  return (
    !!p &&
    p.name === binding.name &&
    p.group === binding.scope &&
    ["running", "stopped", "unknown"].includes(p.status)
  );
}
