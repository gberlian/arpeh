/** What the harness context says about checks, the project's port and its services. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensurePort, LOOPBACK } from "../project-port.ts";
import { serviceAlive, readSpecs, readState } from "../services.ts";

/** Absolute import path of the check library, with forward slashes (works in a validate.ts on every OS). */
export const CHECK_LIB = path
  .resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "check-lib.ts")
  .split(path.sep)
  .join("/");

export const CHECK_GUIDE = `Import only the helpers you use from "${CHECK_LIB}" in validate.ts.
- await check(async () => { expect(condition, "specific failure"); }) records the verdict and exits.
- await runTests("bun test", { cwd }) runs the whole suite, only for a requirement that the tests pass.
- await waitForPage(url, { contains: "expected text", timeout: 5000 }) verifies a reachable page.
- await browser(url, { width: 390, height: 844 }).evaluate(() => document.documentElement.scrollWidth <= innerWidth) returns a browser assertion result for expect().
- Browser checks can chain click(selector), hover(selector), clickAt(x, y), type(text), press(key), waitFor(selector), or wait(ms) before evaluate(), text(), or screenshot(file). Each terminal call opens a fresh page and replays the steps.
- await serviceRunning(name) gives the verified service pid and port. projectPort() gives the workspace default.
Other helpers include pageText, expectTimeNear, linkAnswers, readSupplied, outsideReport, and judge.`;

/** Deterministic: the port and each declared service with up/down (no log text, so the prompt cache holds). */
export function servicesLine(root: string): string {
  let port: number | string;
  try {
    port = ensurePort(root);
  } catch (e) {
    port = `none (${e instanceof Error ? e.message : e})`;
  }
  let specs: ReturnType<typeof readSpecs> = [];
  try {
    specs = readSpecs(root);
  } catch (e) {
    return `Project port: ${port}. services.json is invalid: ${e instanceof Error ? e.message : e}`;
  }
  const rows = specs.map((s) => {
    const state = readState(root, s.name);
    const status =
      state?.wanted === "down"
        ? "stopped"
        : serviceAlive(state)
          ? "running"
          : "down";
    return `- ${s.name}: ${status} · PORT=${s.env?.PORT || port} · ${s.command} (${s.cwd || "."})`;
  });
  const address =
    typeof port === "number"
      ? ` (http://${LOOPBACK}:${port}/, default PORT for services)`
      : "";
  return `Workspace port: ${port}${address}. Declare long-running services with service_add, set env.PORT for a separate listener, and check it with service_status.\nServices:\n${rows.join("\n") || "none"}`;
}
