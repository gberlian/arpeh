import {
  serviceLogs,
  servicesStatus,
  type ServiceManager,
  type ServiceSpec,
} from "./services.ts";

/** What Arpeh needs from whatever runs a project's services; ownership, permissions and the tab stay in Arpeh. */
export type BackendRow = {
  name: string;
  running: boolean;
  pid: number | null;
  port: number | null;
};
export interface ServiceBackend {
  readonly kind: "manager" | "bgrun";
  start(
    ray: string,
    spec: ServiceSpec,
    ctx: { cwd: string; port: number | null; stdout: string; stderr: string },
  ): Promise<BackendRow>;
  stop(ray: string, name: string): Promise<BackendRow>;
  restart(ray: string, name: string): Promise<BackendRow>;
  list(ray: string): Promise<BackendRow[]>;
  logs(
    ray: string,
    name: string,
    stream: "stdout" | "stderr",
    lines?: number,
  ): Promise<string[]>;
}

/** The current manager, unchanged: the default. */
export class ManagerBackend implements ServiceBackend {
  readonly kind = "manager" as const;
  private m: ServiceManager;
  constructor(m: ServiceManager) {
    this.m = m;
  }
  private row = (
    n: string,
    s: { pid: number | null; status: string },
    port: number | null,
  ): BackendRow => ({
    name: n,
    running: s.status === "running",
    pid: s.pid,
    port,
  });
  async start(ray: string, spec: ServiceSpec) {
    return this.row(spec.name, await this.m.startService(ray, spec.name), null);
  }
  async stop(ray: string, name: string) {
    return this.row(name, await this.m.stop(ray, name), null);
  }
  async restart(ray: string, name: string) {
    return this.row(name, await this.m.restart(ray, name), null);
  }
  async list(ray: string) {
    const r = await servicesStatus(this.m.projectDir(ray));
    return r.services.map((s) => ({
      name: s.name,
      running: s.status === "running",
      pid: s.pid,
      port: s.port,
    }));
  }
  async logs(
    ray: string,
    name: string,
    stream: "stdout" | "stderr",
    lines = 100,
  ) {
    return serviceLogs(this.m.projectDir(ray), name, stream, lines);
  }
}

/** The part of the bgrun SDK Arpeh uses (bgrun/src/sdk.ts), so a fake can stand in for tests. */
export type BgrunProc = {
  name: string;
  /** unknown: bgrun could not read its state. It is never shown as stopped. */
  status: "running" | "stopped" | "unknown";
  pid: number | null;
  ports: number[];
};
export type BgrunLike = {
  start(o: {
    name: string;
    command: string;
    cwd?: string;
    detached?: boolean;
    group?: string;
    env?: Record<string, string>;
    stdout?: string;
    stderr?: string;
  }): Promise<BgrunProc>;
  restart(name: string): Promise<BgrunProc>;
  stop(name: string): Promise<BgrunProc>;
  list(o?: { group?: string }): Promise<BgrunProc[]>;
  logs(
    name: string,
    o?: { lines?: number },
  ): Promise<{ stdout: string; stderr: string }>;
};

/** Off by default; used only once bgrun 4.3.0 passes on macOS and Linux. One bgrun name per project and service. */
export class BgrunBackend implements ServiceBackend {
  readonly kind = "bgrun" as const;
  private b: BgrunLike;
  constructor(b: BgrunLike) {
    this.b = b;
  }
  static id = (ray: string, name: string) => `${ray}.${name}`;
  private row = (n: string, p: BgrunProc): BackendRow => ({
    name: n,
    running: p.status === "running",
    pid: p.pid,
    port: p.ports[0] ?? null,
  });
  async start(
    ray: string,
    spec: ServiceSpec,
    ctx: { cwd: string; port: number | null; stdout: string; stderr: string },
  ) {
    const env = {
      ...(ctx.port ? { PORT: String(ctx.port) } : {}),
      ...(spec.env ?? {}),
    };
    return this.row(
      spec.name,
      await this.b.start({
        name: BgrunBackend.id(ray, spec.name),
        group: ray,
        detached: true,
        command: spec.command,
        cwd: ctx.cwd,
        env,
        stdout: ctx.stdout,
        stderr: ctx.stderr,
      }),
    );
  }
  async stop(ray: string, name: string) {
    return this.row(name, await this.b.stop(BgrunBackend.id(ray, name)));
  }
  async restart(ray: string, name: string) {
    return this.row(name, await this.b.restart(BgrunBackend.id(ray, name)));
  }
  async list(ray: string) {
    const p = BgrunBackend.id(ray, "");
    return (await this.b.list())
      .filter((x) => x.name.startsWith(p))
      .map((x) => this.row(x.name.slice(p.length), x));
  }
  async logs(
    ray: string,
    name: string,
    stream: "stdout" | "stderr",
    lines = 100,
  ) {
    return (await this.b.logs(BgrunBackend.id(ray, name), { lines }))[stream]
      .split("\n")
      .filter(Boolean);
  }
}

/** Per-service choice; anything not listed stays on the manager. */
export function pickBackend(
  choice: Record<string, "manager" | "bgrun">,
  ray: string,
  name: string,
  backends: { manager: ServiceBackend; bgrun?: ServiceBackend },
): ServiceBackend {
  return choice[`${ray}/${name}`] === "bgrun" && backends.bgrun
    ? backends.bgrun
    : backends.manager;
}
