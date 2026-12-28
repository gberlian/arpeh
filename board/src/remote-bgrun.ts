import { readFileSync } from "node:fs";
import path from "node:path";
import type { BgrunLike, BgrunProc } from "./service-backend";

export function serviceHost(dir: string): string {
  const { host } = JSON.parse(
    readFileSync(path.join(dir, "service-host.json"), "utf8"),
  );
  if (
    typeof host !== "string" ||
    !/^(?:[a-z_][a-z0-9_-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host)
  )
    throw Error("Invalid server.");
  return host;
}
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
) => RemoteBgrun | Promise<RemoteBgrun>;

/** Bun runs the source of the SDK, which the npm package of bgrun includes. */
export async function connectBgrun(
  dir: string,
  user: string,
): Promise<RemoteBgrun> {
  if (!validAccount(user)) throw Error("Invalid service account.");
  const host = serviceHost(dir);
  const source = new URL(
    "./src/sdk.ts",
    import.meta.resolve("bgrun/package.json"),
  );
  const { createBgrun } = await import(source.href);
  return createBgrun({ host, user });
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
