import { deleteProject, moveProject } from "./workspace-admin.ts";
import { expect, test } from "bun:test";
import {
  realpathSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  lstatSync,
  renameSync,
  readdirSync,
} from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { addBoardTask, saveBoardTask } from "./board-tasks.ts";
import {
  createDeliveryProject,
  privateResultPath,
  updateDeliveryProject,
} from "./delivery-projects.ts";
import { migrateResults } from "./result-migration.ts";
import { resolveBoardAddress, resultRelative } from "./result-paths.ts";
import { branchPage } from "./project-items.ts";
import { sourceFile } from "./doc-embeds.ts";

function fixture(run: (root: string, ws: string, id: string) => void) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "results-"))),
    ws = path.join(root, "team"),
    id = crypto.randomUUID();
  try {
    mkdirSync(ws);
    writeFileSync(ws + "/GOALS.md", "# Team\n");
    run(root, ws, id);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test("legacy workspace Results move once; project and branch renames preserve files, old URLs and source references", () =>
  fixture((root, ws, id) => {
    const card = crypto.randomUUID(),
      store = ws + "/.board/projects/" + id,
      old = ws + "/.apetown/results/" + id;
    mkdirSync(store + "/tasks", { recursive: true });
    writeFileSync(
      store + "/project.json",
      JSON.stringify({
        id,
        title: "The Shop",
        expectations: [],
        createdAt: "",
      }),
    );
    const task = {
      project: id,
      id: card,
      name: "Price list",
      text: "Show prices",
      at: "",
      failures: [],
    };
    writeFileSync(store + "/tasks/" + card + ".json", JSON.stringify(task));
    mkdirSync(old + "/branches/" + card, { recursive: true });
    writeFileSync(old + "/branches/" + card + "/index.tsx", "Show prices");
    writeFileSync(old + "/parts.json", "{}");
    writeFileSync(ws + "/.apetown/other", "unrelated");
    migrateResults(root, "team");
    migrateResults(root, "team");
    const first = "results/the-shop/branches/price-list/index.tsx";
    expect(readFileSync(ws + "/" + first, "utf8")).toBe("Show prices");
    expect(lstatSync(old).isSymbolicLink()).toBe(true);
    // How other projects' feeds save: a temporary file beside the old path, then a rename over it.
    const feed = (dir: string, text: string) => {
      writeFileSync(dir + "/live.json.7", text);
      renameSync(dir + "/live.json.7", dir + "/live.json");
    };
    feed(old, "project 1");
    feed(old + "/branches/" + card, "branch 1");
    expect(readFileSync(ws + "/results/the-shop/live.json", "utf8")).toBe(
      "project 1",
    );
    expect(
      readFileSync(
        ws + "/results/the-shop/branches/price-list/live.json",
        "utf8",
      ),
    ).toBe("branch 1");
    saveBoardTask(root, "team", { ...task, name: "Summer sales" });
    updateDeliveryProject(root, "team", id, { title: "Pop-up Shop" });
    const now = ws + "/results/pop-up-shop/branches/summer-sales/index.tsx";
    expect(existsSync(ws + "/results/the-shop")).toBe(false);
    expect(existsSync(ws + "/results/pop-up-shop/branches/price-list")).toBe(
      false,
    );
    expect(readFileSync(now, "utf8")).toBe("Show prices");
    feed(old, "project 2");
    feed(old + "/branches/" + card, "branch 2");
    expect(readFileSync(ws + "/results/pop-up-shop/live.json", "utf8")).toBe(
      "project 2",
    );
    expect(
      readFileSync(
        ws + "/results/pop-up-shop/branches/summer-sales/live.json",
        "utf8",
      ),
    ).toBe("branch 2");
    expect(readFileSync(ws + "/.apetown/other", "utf8")).toBe("unrelated");
    expect(readFileSync(ws + "/results/pop-up-shop/parts.json", "utf8")).toBe(
      "{}",
    );
    expect(privateResultPath(root, "team", id, branchPage(card))).toBe(now);
    for (const [p, c] of [
      [id, card],
      ["the-shop", "price-list"],
      ["pop-up-shop", "summer-sales"],
    ])
      expect(resolveBoardAddress(root, "team", p, c)).toEqual({
        project: id,
        card,
        slug: "pop-up-shop",
        branch: "summer-sales",
      });
    for (const file of [
      first,
      `.apetown/results/${id}/branches/${card}/index.tsx`,
    ])
      expect(
        sourceFile(
          { rays: root, code: root, team: true },
          "team",
          "rays:team/" + file,
        ),
      ).toBe(now);
  }));

test("existing folders, duplicates, unsafe names and renames cannot claim another path", () =>
  fixture((root, ws, id) => {
    mkdirSync(ws + "/results/menu", { recursive: true });
    createDeliveryProject(root, "team", { id, title: "../Menu" });
    const other = crypto.randomUUID();
    createDeliveryProject(root, "team", { id: other, title: "MENU" });
    expect(resultRelative(root, "team", id)).toBe("results/menu-2");
    expect(resultRelative(root, "team", other)).toBe("results/menu-3");
    for (const [name, want] of [
      ["../Crème", "crème"],
      ["Crème", "crème-2"],
      ["***", "branch"],
      ["Доставка 1", "доставка-1"],
      ["CON", "branch-con"],
    ]) {
      const task = addBoardTask(root, "team", id, {
        id: crypto.randomUUID(),
        text: "Show prices",
        name,
      });
      expect(resultRelative(root, "team", id, "branches/" + task.id)).toBe(
        "results/menu-2/branches/" + want,
      );
    }
    mkdirSync(ws + "/results/menu-2");
    symlinkSync(root, ws + "/results/menu-2/branches", "dir");
    expect(() =>
      addBoardTask(root, "team", id, {
        id: crypto.randomUUID(),
        name: "No",
        text: "No link",
      }),
    ).toThrow(/real directories/);
  }));

test("moving and deleting a project take its old-path links along and never lose its files", () =>
  fixture((root, ws, id) => {
    const into = path.join(root, "into"),
      old = (dir: string) => dir + "/.apetown/results/" + id;
    mkdirSync(into);
    writeFileSync(into + "/GOALS.md", "# Into\n");
    for (const dir of [ws, into])
      mkdirSync(dir + "/.apetown/results", { recursive: true });
    createDeliveryProject(root, "team", { id, title: "Site" });
    const card = addBoardTask(root, "team", id, {
      id: crypto.randomUUID(),
      name: "Price list",
      text: "Show prices",
    }).id;
    mkdirSync(ws + "/results/site/branches/price-list", { recursive: true });
    writeFileSync(ws + "/results/site/branches/price-list/live.json", "1");
    migrateResults(root, "team");
    const live = (dir: string) => old(dir) + "/branches/" + card + "/live.json";
    expect(readFileSync(live(ws), "utf8")).toBe("1");
    moveProject(root, "team", id, "into");
    expect(lstatSync(old(ws), { throwIfNoEntry: false })).toBeUndefined();
    expect(readFileSync(live(into), "utf8")).toBe("1");
    const said = deleteProject(root, "into", id, "Site");
    expect(lstatSync(old(into), { throwIfNoEntry: false })).toBeUndefined();
    const [bin] = readdirSync(root + "/.deleted-projects");
    expect(said).toContain(bin!);
    expect(
      readFileSync(
        root +
          "/.deleted-projects/" +
          bin +
          "/result/branches/price-list/live.json",
        "utf8",
      ),
    ).toBe("1");
  }));
