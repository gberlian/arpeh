import { h, render } from "/board/vendor/tradjs-render.js";

// The board supplies only this branch's dates, durations and outcomes, never scripts or output.
type Run = { at: string; exit: number; ms?: number };
// The starter includes the runs. After an edit the saved page reads them on load.
declare const initialRuns: Run[];
const runs: Run[] =
  typeof initialRuns !== "undefined"
    ? initialRuns
    : await fetch(
        "../../branch-history/" +
          location.pathname.split("/").at(-2) +
          "/runs.json",
      ).then((r) => {
        if (!r.ok) throw Error("Could not load run history.");
        return r.json();
      });
const result = (exit: number) =>
  exit === 0 ? "Passed" : exit === 1 ? "Failed" : "No result";
const date = (at: string) =>
  new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const duration = (ms?: number) =>
  ms == null ? "" : ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s";
const longest = Math.max(1, ...runs.map((r) => r.ms ?? 0));
function history() {
  return (
    <section>
      <style>{`
      body { padding:14px 16px; font-size:13px; font-variant-numeric:tabular-nums; }
      header, footer { display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; }
      footer { opacity:.75; font-size:12px; }
      .bars { display:flex; gap:3px; height:56px; align-items:end; margin:12px 0 6px; border-bottom:1px solid #8886; }
      .bars i { flex:1; max-width:42px; border-radius:3px 3px 0 0; background:#888; }
      .bars i[data-exit="0"] { background:light-dark(#087968,#55c9b5); }
      .bars i[data-exit="1"] { background:light-dark(#bb482d,#ff967f); }
    `}</style>
      <header>
        <strong>Run history</strong>
        <span>
          {runs.filter((r) => r.exit === 0).length} of {runs.length} passed
        </span>
      </header>
      {runs.length ? (
        <div>
          <div class="bars" aria-label="Duration of each run, oldest first">
            {runs.map((r) => (
              <i
                key={r.at}
                data-exit={String(r.exit)}
                tabindex="0"
                title={[date(r.at), result(r.exit), duration(r.ms)]
                  .filter(Boolean)
                  .join(" · ")}
                style={
                  "height:" + Math.max(6, (100 * (r.ms ?? 0)) / longest) + "%"
                }
              />
            ))}
          </div>
          <footer>
            <span>{date(runs[0].at)}</span>
            <span>
              Latest: {result(runs.at(-1)!.exit)} {duration(runs.at(-1)!.ms)}
            </span>
          </footer>
        </div>
      ) : (
        <div>No runs yet.</div>
      )}
    </section>
  );
}
render(history(), document.getElementById("app"));
