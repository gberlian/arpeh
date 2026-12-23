// Owner 23 Dec: three test runs whose shell had been killed kept using half a core each for 85 minutes. A killed test
// cannot clean up after itself and Chrome has its own process group, so this small process watches from outside: when
// the test run ends, is killed or loses the shell that started it, everything it started is ended and its folder removed.
// What it started is known by the run's own temporary folder, which is in each child's command line or environment.
import { rmSync } from "node:fs";

const pid = Number(process.argv[2]), home = process.argv[3]!;
// Without the inherited environment, which names the folder: ps would list itself as left over.
const ps = (...args: string[]) => Bun.spawnSync(["ps", ...args], { env: { PATH: process.env.PATH } }).stdout.toString();
const kill = (target: number) => { try { process.kill(target, "SIGKILL"); } catch {} };
/** The test run's parent, or 0 when the run has ended. */
function parent() {
  const [state = "", ppid = "0"] = ps("-o", "stat=,ppid=", "-p", String(pid)).trim().split(/\s+/);
  return state.startsWith("Z") ? 0 : Number(ppid) || 0;
}
const first = parent();
if (first) {
  while (parent() === first) await Bun.sleep(1000);
  if (parent()) kill(pid);
}
for (let i = 0; i < 20; i++) {
  const left = ps("axeww", "-o", "pid=,command=").split("\n").filter(line => line.includes(home)).map(line => parseInt(line, 10)).filter(p => p > 1 && p !== process.pid);
  if (!left.length) break;
  left.forEach(kill);
  await Bun.sleep(200);
}
rmSync(home, { recursive: true, force: true });
