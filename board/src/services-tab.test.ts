import { expect, test } from "bun:test";
import { forwardedPort, servicesFor } from "./services-tab.ts";

test("Services tab keeps the project's own processes, running first", () => {
  const dirs = ["C:\\Work\\alpha", "C:\\Src\\lib"];
  const rows = servicesFor("alpha", dirs, [
    { name: "board", status: "running", directory: "C:\\Src\\board", command: "bun src/server.ts" },
    { name: "lib-worker", status: "stopped", directory: "C:\\Src\\lib", command: "bun worker.ts" },
    { name: "alpha-watch", status: "running", directory: "C:\\Temp", command: "bun x.ts" },
    { name: "alphabet", status: "running", directory: "C:\\Temp", command: "bun y.ts" },
    { name: "runner", status: "running", directory: "C:\\Temp", command: "bun C:/Work/alpha/tools/run.ts" },
    { name: "libx", status: "running", directory: "C:\\Src\\library", command: "bun z.ts" },
  ]);
  expect(rows.map(r => r.name)).toEqual(["alpha-watch", "runner", "lib-worker"]);
  expect(servicesFor("../x", dirs, [])).toEqual([]);
});

test("a port forward names the server port it leads to; an app or another ssh command does not", () => {
  expect(forwardedPort("exec ssh -N -o BatchMode=yes -o ConnectTimeout=10 -L 127.0.0.1:$PORT:127.0.0.1:42745 root@192.0.2.1")).toBe(42745);
  expect(forwardedPort('exec ssh -NT -o BatchMode=yes -L "127.0.0.1:$PORT:127.0.0.1:3010" root@192.0.2.1')).toBe(3010);
  expect(forwardedPort("/usr/bin/ssh -N -L 8080:localhost:80 host")).toBe(80);
  for (const command of ["bun server.ts", "ssh host uptime", "ssh -L 8080:localhost:80 host bun app.ts", undefined]) expect(forwardedPort(command)).toBeUndefined();
});
