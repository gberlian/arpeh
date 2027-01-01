/** Which lane a requirement card sits in (owner 7 Dec: GOALS.md cards ticked [x] without any check showed in Passing).
 * One rule for every place that sorts cards: the project board, the projects board and its counts, the summary page
 * starter and the agent's board_status tool.
 *  - Works (passing): the latest run of its check passed.
 *  - Does not work (failing): the latest run of its check failed.
 *  - Not built yet (unbuilt): it has only the plain words of how it will be tested, and no check of it ever passed.
 *  - Not known (unknown): its check was stopped, could not run or never ran, or nobody has said how to test it. An older
 *    result never stands in for the missing one (owner 28 Dec: a stopped check hid under Passing); taskWord says why.
 *  The GOALS.md card functions are kept for old callers; every screen reads requirement cards (plan-cards.ts).
 *    A GOALS.md card ticked done without a check stays in the Inbox with the state word "Done · no check".
 * The functions are self-contained plain JavaScript once types are stripped: the board's page scripts embed their source
 * (`${taskLane}`), so the browser sorts with the same code the server uses. Keep them free of outside references. */

/** What a person is told about a requirement: does not work, not built yet, not known, works. */
export type State = "failing" | "unbuilt" | "unknown" | "passing";
/** A GOALS.md card can also wait in the Inbox. */
export type Lane = State | "inbox";
export const DONE_NO_CHECK = "Done · no check";

/** A board task: a check script plus its last real verdict (exit 0 passed, exit 1 failed). A verdict left over after the
 * script was cleared (the owner added detail, so the check is written again) does not count as a pass. */
export function taskLane(task: {
  verdict?: { exit: number } | null;
  script?: string | null;
  error?: string | null;
  plan?: string | null;
  worked?: string | null;
  runs?: { exit: number }[] | null;
}): State {
  if (task.script && (task.error || !task.verdict)) return "unknown";
  if (task.verdict?.exit === 1) return "failing";
  if (task.verdict?.exit === 0 && task.script) return "passing";
  // What worked once is built: without a test of today it is not known.
  const built = task.worked || task.runs?.some((run) => run.exit === 0);
  return task.plan && !built ? "unbuilt" : "unknown";
}

/** Where an Inbox card's check stands, in plain words, only when it says more than the lane does (owner 8 Dec: "its
 * clear if card is in the box it doesnt have a check"): a card without a check shows nothing. */
export function taskWord(task: {
  script?: string | null;
  plan?: string | null;
  verdict?: { exit: number; at?: string } | null;
  error?: string | null;
  question?: string | null;
}): string {
  if (!task.script)
    return (
      task.plan ||
      (task.error
        ? "The test could not be written."
        : "Nobody has said yet how to test it.")
    );
  if (task.error) {
    const last = task.verdict;
    const day = last?.at
      ? " on " +
        new Date(last.at).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
        })
      : "";
    return (
      task.error.trim().replace(/[.]?$/, ".") +
      (last
        ? " It last " + (last.exit === 0 ? "passed" : "failed") + day + "."
        : "")
    );
  }
  return task.verdict ? "" : "The test has not run yet.";
}

/** A GOALS.md card: its own `check:` line and the status of that check's last run ("pass" or "fail", stale or not);
 * the [x] mark and any proof lines never make it Passing. */
export function cardLane(card: {
  check?: string | null;
  checkStatus?: string | null;
}): Lane {
  if (card.check && card.checkStatus === "fail") return "failing";
  if (card.check && card.checkStatus === "pass") return "passing";
  return "inbox";
}

/** The small state word an Inbox card shows: "Done · no check" for a card ticked done that has no check. */
export function cardLaneWord(card: {
  mark?: string;
  check?: string | null;
  checkStatus?: string | null;
}): string {
  if (card.mark !== "x") return "";
  if (!card.check) return "Done · no check";
  return card.checkStatus ? "" : "Done · check not run";
}

/** The one line a card shows under its title for its check's last run (owner 8 Dec: "bun test v1.4.3 (c6da4a4d3) - wtf is
 * this after each passing card"). Passed: the test count when the output has one ("217 tests pass"), else the last line the check printed.
 * Failed: the most telling line: the first error or assertion line, else the first failed test, else the fail count,
 * else the first line that is not noise. Version banners, file headings, passing test lines and timing lines never show;
 * the full output stays in the card's window. */
export function checkLine(
  output: string | null | undefined,
  passed: boolean,
): string {
  const lines = String(output ?? "")
    .replace(/\x1b\[[0-9;]*m/g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const noise =
    /^(bun test v\d|TAP version|# Subtest|# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b|\(pass\)|✓|ok \d|-{3}$|\.{3}$|duration_ms|1\.\.\d|note:|Learn more|Ran \d+ tests? across|\d+ expect\(\) calls|\d+ pass$|0 fail$|\d+ (filtered out|skip|todo)$|\S+\.(test|spec)\.[cm]?[jt]sx?:$|>\s|\$\s)/i;
  const tests = (count: number) =>
    count + (count === 1 ? " test passes" : " tests pass");
  if (passed) {
    for (const line of lines) {
      const count =
        line.match(/^(\d+) pass$/i)?.[1] ??
        line.match(/^# pass (\d+)$/i)?.[1] ??
        line.match(/^Tests:?\s+(\d+) passed/i)?.[1] ??
        line.match(/^(\d+) passing\b/i)?.[1];
      if (count && +count > 0) return tests(+count);
    }
    // A check that prints its own result ("arpeh.xyz serves the landing page"): the last line it printed is that result.
    // A logged exception (its quoted source, message and stack) or a lone bracket at the end of a printout is not a result.
    const trace =
      /^(at (<|async |\S+ \(|\/)|(.*: )?\d+ \||[\^~\s]+$|[[\](){},;]+$)/;
    const said =
      lines
        .filter(
          (line, i) =>
            !noise.test(line) &&
            !trace.test(line) &&
            !(/^\w*error:/i.test(line) && /^at /.test(lines[i + 1] ?? "")),
        )
        .at(-1) ?? "";
    return said.length > 160 ? said.slice(0, 159) + "…" : said;
  }
  // Source lines a failed test quotes ("14 | function run(…)", the "^" under them) are context, never the error.
  const useful = lines.filter(
    (line) =>
      !noise.test(line) && !/^\d+\s*\|/.test(line) && !/^[\^~\s]+$/.test(line),
  );
  const short = (line: string) =>
    line.length > 160 ? line.slice(0, 159) + "…" : line;
  const telling =
    useful.find((line) => /^(\w*Error|error|panic|fatal)\b/i.test(line)) ??
    useful.find((line) =>
      /\b(error|assert\w*|expected|received|exception|cannot|can't|not found|no such|denied|refused|timed? ?out|did not match|missing|ENOENT|ECONNREFUSED)\b/i.test(
        line,
      ),
    ) ??
    useful.find((line) => /^\(fail\)|^not ok\b|^✗|^×|FAIL\b/.test(line)) ??
    lines.find(
      (line) => /^[1-9]\d* fail$/i.test(line) || /^# fail [1-9]/i.test(line),
    ) ??
    useful[0];
  return telling ? short(telling) : "";
}

/** The one line under a card's title wherever cards are listed (the board, the project status the Result reads, the
 * agent's board): where an unchecked card stands, else the telling line of its check's last run. */
export function taskResult(task: {
  script?: string | null;
  plan?: string | null;
  verdict?: { exit: number; output?: string | null } | null;
  error?: string | null;
  question?: string | null;
}): string {
  if (task.question || task.error || !task.script || !task.verdict)
    return taskWord(task);
  return checkLine(task.verdict.output, task.verdict.exit === 0).replace(
    /^(PASS|FAIL):\s*/i,
    "",
  );
}

/** The lane as the agent and the starter page name it. */
export const laneTitle = (lane: Lane) =>
  lane === "passing"
    ? "Works"
    : lane === "failing"
      ? "Does not work"
      : lane === "unbuilt"
        ? "Not built yet"
        : "Not known";

/** The functions above as page-script source. */
export const CARD_LANE_JS = [
  taskLane,
  taskWord,
  checkLine,
  taskResult,
  cardLane,
  cardLaneWord,
]
  .map(String)
  .join("\n");
