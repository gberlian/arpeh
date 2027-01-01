/** One top bar for the board-wide pages (home, stats, decisions): the same links in the same order, the current one marked. */
import { TREE_CSS } from "./tree-style.ts";
export const PERSONAL_LINK =
  '<a href="/board/personal" data-nav-personal style="order:-1;border:1px solid var(--rule);border-radius:8px;padding:4px 10px;white-space:nowrap">Personal agent</a>';
export function boardNav(
  current: "workspaces" | "stats" | "sharing" | "",
  extra = "",
  member = false,
): string {
  const link = (href: string, key: string, label: string) =>
    '<a href="' +
    href +
    '"' +
    (current === key ? ' aria-current="page"' : "") +
    ">" +
    label +
    "</a>";
  return (
    `<style>${current === "stats" || current === "sharing" ? TREE_CSS : ""}
    .board-wide { overflow:auto; min-width:0; min-height:0; }
    .board-wide nav.top { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
    .board-wide #pick-btn { order:-2; border:0; font:inherit; font-size:18px; color:var(--text); background:none; cursor:pointer; }
    .board-shell > aside.board-tree { margin:0; padding:0; border-radius:0; border-width:0 1px 0 0; }
    /* The list has this button above Find; the bar keeps it only where the list is out of sight. */
    @media (min-width:901px) { .board-shell:not(.tree-closed) [data-nav-personal] { display:none; } }
    .board-tree .tree-list { border:0; }
    .board-tree :is(input,button) { box-sizing:border-box; }
    .board-tree button { margin:0; }
    .board-tree .dot.running { width:8px; height:8px; border-radius:50%; background:var(--busy); }
    </style><div class="board-shell"><aside id="board-tree" class="board-tree"></aside><div class="tree-veil"></div>
    <script type="module" src="/board/client/navigation.js"></script>
    <div class="board-wide"><nav class="top"><button id="pick-btn" type="button" aria-controls="board-tree" aria-label="Workspaces and projects">☰</button>` +
    PERSONAL_LINK +
    (member
      ? ""
      : link("/board/projects", "workspaces", "Home") +
        link("/board/stats", "stats", "Stats") +
        link("/board/sharing", "sharing", "Sharing")) +
    '<span class="grow"></span>' +
    extra +
    "</nav>"
  );
}
