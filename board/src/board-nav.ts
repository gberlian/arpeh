/** One top bar for the board-wide pages (home, stats, decisions): the same links in the same order, the current one marked. */
/** These pages have no tree, so the personal agent's button stands first in their bar, also before the settings gear added later. */
export const PERSONAL_LINK =
  '<a href="/board/personal" data-nav-personal style="order:-1;border:1px solid var(--rule);border-radius:8px;padding:4px 10px;white-space:nowrap">Personal agent</a>';
export function boardNav(
  current: "workspaces" | "stats" | "sharing" | "",
  extra = "",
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
    '<nav class="top">' +
    PERSONAL_LINK +
    link("/board/projects", "workspaces", "Home") +
    link("/board/stats", "stats", "Stats") +
    link("/board/sharing", "sharing", "Sharing") +
    '<span class="grow"></span>' +
    extra +
    "</nav>"
  );
}
