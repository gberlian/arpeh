/** Chooses the chat in which a reply is shown: a workspace, a project or, once something is typed, a requirement. */
import type { TreeWorkspace } from "../board-tree-types.ts";

export type Place = { ray: string; project: string; card: string };
const MOST = 40;

export function pickPlace(
  list: TreeWorkspace[],
  here: Place,
  /** Where people write only in branches, a project or a workspace has no message box to put the reply in. */
  branchesOnly = false,
): Promise<Place | null> {
  const rows = list.flatMap((workspace) => [
    {
      name: workspace.name,
      where: "Workspace",
      to: { ray: workspace.ray, project: "", card: "" },
    },
    ...workspace.projects.flatMap((project) => [
      {
        name: project.title,
        where: workspace.name,
        to: { ray: workspace.ray, project: project.id, card: "" },
      },
      ...project.cards.map((card) => ({
        name: card.name || card.text.slice(0, 90),
        where: workspace.name + " / " + project.title,
        to: { ray: workspace.ray, project: project.id, card: card.id },
      })),
    ]),
  ]);
  const dialog = document.createElement("dialog"),
    title = document.createElement("h2"),
    find = document.createElement("input"),
    items = document.createElement("div");
  dialog.className = "reply-pick";
  title.textContent = "Show it in which chat?";
  find.type = "search";
  find.placeholder = branchesOnly
    ? "Find a requirement"
    : "Find a project or requirement";
  find.setAttribute("aria-label", find.placeholder);
  items.className = "reply-pick-list";
  dialog.append(title, find, items);
  let chosen: Place | null = null;
  const paint = () => {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = rows.filter(
      ({ name, where, to }) =>
        (branchesOnly ? !!to.card : words.length || !to.card) &&
        !(
          to.ray === here.ray &&
          to.project === here.project &&
          to.card === here.card
        ) &&
        words.every((word) =>
          (name + " " + where).toLowerCase().includes(word),
        ),
    );
    const most = words.length || branchesOnly ? MOST : hits.length;
    items.replaceChildren(
      ...hits.slice(0, most).map((row) => {
        const button = document.createElement("button"),
          where = document.createElement("small");
        button.type = "button";
        button.setAttribute("data-no-translate", "");
        where.textContent = row.where;
        button.append(row.name, where);
        button.onclick = () => {
          chosen = row.to;
          dialog.close();
        };
        return button;
      }),
    );
    if (!hits.length) items.textContent = "Nothing found.";
  };
  find.oninput = paint;
  find.onkeydown = (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    items.querySelector("button")?.click();
  };
  dialog.onkeydown = (event) => event.stopPropagation();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  paint();
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(chosen);
    };
  });
}
