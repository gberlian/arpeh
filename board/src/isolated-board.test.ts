/** The real board inside bgrun's real isolation, as on the server. Needs Linux, bubblewrap and a bgrun with approved services. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

setDefaultTimeout(240_000);
const bgrun = (file: string) =>
  new URL("./src/" + file, import.meta.resolve("bgrun/package.json"));
const possible =
  process.platform === "linux" &&
  // On GitHub it must run: without bubblewrap it fails there instead of being skipped.
  (!!process.env.CI ||
    (!!Bun.which("bwrap") && existsSync(bgrun("control.ts"))));
let end = async () => {};
afterAll(() => end());

async function until<T>(what: string, read: () => Promise<T> | T, ms = 60_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw Error("Not in time: " + what);
    await Bun.sleep(100);
  }
}
const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

test.skipIf(!possible)(
  "an isolated board restarts approved services and never takes an old number for its service",
  async () => {
    // Not under /tmp, which an isolated program does not see.
    const root = realpathSync(mkdtempSync(path.join(homedir(), "arpeh-iso-"))),
      home = path.join(root, ".bgr"),
      data = path.join(root, "data"),
      workspace = path.join(root, "workspaces", "museum"),
      asked = path.join(root, "asked"),
      parent = path.join(root, "parent"),
      port = await freePort();
    for (const dir of [
      home,
      data,
      path.join(root, "code"),
      path.join(workspace, ".board"),
    ])
      mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum");
    writeFileSync(
      path.join(data, "settings.json"),
      JSON.stringify({
        root: path.join(root, "workspaces"),
        codeRoot: path.join(root, "code"),
        port,
        sharePort: await freePort(),
        token: randomUUID(),
        runtime: process.execPath,
        runtimeArgs: [],
        ownsRoot: true,
        agent: "claude-code",
        scheduledChecks: false,
      }),
    );
    // The board's own service: it notes the board's number, then asks for the approved service as an agent's script does.
    const cli = fileURLToPath(
      new URL("./approved-service-cli.ts", import.meta.url),
    );
    writeFileSync(
      path.join(workspace, ".board", "services.json"),
      JSON.stringify([
        {
          name: "own",
          command: [
            "echo $PPID > " + parent,
            [process.execPath, cli, workspace, "restart shop"].join(" ") +
              " > " +
              asked +
              " 2>&1",
            "echo exit $? >> " + asked,
            "exec sleep 4404",
          ].join("; "),
        },
      ]),
    );
    const { createBgrun } = await import(bgrun("sdk.ts").href);
    const { stopGuard } = await import(bgrun("guard-service.ts").href);
    const runtime = await import(bgrun("runtime-context.ts").href);
    const at = { home, db: path.join(home, "bgrun.sqlite") },
      b = createBgrun(at);
    end = async () => {
      await runtime
        .withBgrunRuntime(runtime.resolveBgrunRuntime(at), () => stopGuard())
        .catch(() => {});
      for (const { name } of await b.list())
        await b.remove(name).catch(() => {});
      rmSync(root, { recursive: true, force: true });
    };
    const sleeper = (seconds: number) => ({
      argv: ["/bin/sh", "-c", "echo open; exec sleep " + seconds],
      cwd: root,
    });
    let shop = (
      await b.start({ name: "shop", group: "museum", ...sleeper(4402) })
    ).pid;
    const hidden = (
      await b.start({ name: "private", group: "museum", ...sleeper(4403) })
    ).pid;
    await b.start({
      name: "board",
      argv: [
        process.execPath,
        fileURLToPath(new URL("./server.ts", import.meta.url)),
      ],
      cwd: root,
      env: { NODE_ENV: "test", HOME: root, APETOWN_HOME: data },
      sandbox: { writable: [root], hide: [home] },
      control: ["shop"],
    });
    const url = "http://127.0.0.1:" + port;
    const answered = async () => {
      await until("the board answers", () =>
        fetch(url + "/health").then(
          (r) => r.ok,
          () => false,
        ),
      );
      await until(
        "the script's answer",
        () =>
          existsSync(asked) && readFileSync(asked, "utf8").includes("exit "),
      );
      return readFileSync(asked, "utf8");
    };
    try {
      const first = await answered();
      console.log("script inside the isolation:", first.trim());
      expect(first).toContain("shop: running");
      expect(first).toContain("exit 0");
      const after = (await b.get("shop")).pid;
      expect(after).not.toBe(shop);
      shop = after;
      expect(
        (await b.history("shop")).find(
          (r: { event: string }) => r.event === "restart_requested",
        )?.details,
      ).toEqual({ by: "board" });

      // The Services tab: only the approved service, its log and Restart.
      const html = await fetch(url + "/board/p/museum").then((r) => r.text()),
        token = JSON.parse(
          /id="board-page-data">([^<]+)/.exec(html)![1]!,
        ).token;
      const rows = await until("the approved service on the page", async () => {
        const page = await fetch(
          url + "/api/board/shared/services?project=museum",
        ).then((r) => r.json());
        const names = page.projects.flatMap(
          (p: { services: { name: string }[] }) =>
            p.services.map((s) => s.name),
        );
        return names.includes("shop") && names;
      });
      console.log("services on the page:", rows);
      expect(rows.sort()).toEqual(["own", "shop"]);
      const log = await fetch(
        url + "/api/rays/museum/services/shop/logs?stream=stdout",
      ).then((r) => r.json());
      expect(log.output).toContain("open");
      const press = (name: string) =>
        fetch(url + "/api/rays/museum/services/" + name + "/restart", {
          method: "POST",
          headers: { origin: url, "x-decision-token": token },
        });
      const pressed = await press("shop");
      expect([pressed.status, await pressed.text()]).toEqual([
        200,
        expect.stringContaining("running"),
      ]);
      expect((await b.get("shop")).pid).not.toBe(shop);
      expect((await press("private")).status).toBe(400);
      expect((await b.get("private")).pid).toBe(hidden);

      // Numbers start again inside. An old record that names the board's own number must not count as its service.
      const number = Number(readFileSync(parent, "utf8")),
        record = path.join(workspace, ".board/scratch/services/own.json");
      for (const birth of [true, false]) {
        await b.stop("board");
        const old = JSON.parse(readFileSync(record, "utf8"));
        console.log("record of the ended board:", old.pid, old.birth);
        expect(old.birth).toStartWith(old.pid + "@");
        old.birth = birth
          ? old.birth.replace(/^[0-9]+/, String(number))
          : undefined;
        writeFileSync(
          record,
          JSON.stringify({
            ...old,
            pid: number,
            startedAt: new Date(Date.now() - 3_600_000).toISOString(),
          }),
        );
        rmSync(asked);
        rmSync(parent);
        await b.restart("board");
        expect(await answered()).toContain("exit 0");
        // The same number again, now of the new board, which still runs and started its service anew.
        expect(Number(readFileSync(parent, "utf8"))).toBe(number);
        const now = JSON.parse(readFileSync(record, "utf8"));
        console.log(
          "board number",
          number,
          "again; new service",
          now.pid,
          now.birth,
        );
        expect(now.pid).not.toBe(number);
        expect(now.status).toBe("running");
        expect((await fetch(url + "/health")).ok).toBe(true);
      }
    } catch (error) {
      const logs = await b.logs("board", { lines: 60 });
      console.error("BOARD OUTPUT", logs.stdout, logs.stderr);
      if (existsSync(asked))
        console.error("SCRIPT", readFileSync(asked, "utf8"));
      throw error;
    }
  },
);
