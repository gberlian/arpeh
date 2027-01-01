import type { Settings } from "../../board/src/config.ts";
import { LOOPBACK } from "../../board/src/project-port.ts";
import { portOwner } from "../../board/src/services.ts";
import { stillRuns, processBirth } from "../../board/src/process-identity.ts";

/** Only the transition from an older Mac board needs this. Its previews already have their own groups,
 * but are still children. Let that board exit itself before the normal bgrun launcher replaces it.
 * Never give the installation token to a different listener or follow a redirect. */
export async function retireLegacyBoard(
  { port, token }: Pick<Settings, "port" | "token">,
  pid: number,
) {
  const base = `http://${LOOPBACK}:${port}`;
  const health = await fetch(base + "/health", {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!health.ok)
    throw Error("Cannot confirm the board supports independent previews.");
  if ((await health.json()).independentPreviews === true) return;
  const board = { pid, birth: processBirth(pid) };
  if (
    !board.birth ||
    !token ||
    (await portOwner(port)) !== pid ||
    !stillRuns(board)
  )
    throw Error("Cannot confirm the old board owns this port. Not restarting.");
  const response = await fetch(base + "/shutdown", {
    method: "POST",
    headers: { authorization: "Bearer " + token },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || !(await response.json()).ok)
    throw Error("Old board refused the preview handoff.");
  for (let n = 0; n < 100; n++) {
    if (!stillRuns(board)) {
      console.log("Previous board exited without stopping its preview groups.");
      return;
    }
    await Bun.sleep(100);
  }
  throw Error("The old board still has its previews. Not forcing a restart.");
}
