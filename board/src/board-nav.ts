/** One top bar for the board-wide pages (home, stats, decisions): the same links in the same order, the current one marked. */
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
    link("/board/projects", "workspaces", "Home") +
    link("/board/stats", "stats", "Stats") +
    link("/board/sharing", "sharing", "Sharing") +
    '<span class="grow"></span>' +
    extra +
    "</nav>"
  );
}
