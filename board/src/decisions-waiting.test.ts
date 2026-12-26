import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DecisionService } from "./decisions.ts";
import { createDeliveryProject } from "./delivery-projects.ts";
import { boardStatus, pendingDecisions } from "./harness/board-status.ts";
import { askDecision } from "./harness/board-tools.ts";
import { enableDeliveryAgent } from "./harness/project-chats.ts";
import { createNewProject } from "./new-project.ts";
import {
  carryLeftAnswers,
  deleteProject,
  moveProject,
  setAsideDeletedDecisions,
} from "./workspace-admin.ts";

test("only open decisions of existing projects wait for the owner", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-waiting-")),
  );
  const before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = path.join(root, ".home");
  try {
    for (const name of ["team", "other"])
      await createNewProject(
        root,
        { name, mission: "Demo", provider: "codex" },
        {
          testConnection: async () => ({ ok: true, model: "demo", detail: "" }),
        },
      );
    const site = createDeliveryProject(root, "team", {
      id: randomUUID(),
      title: "Site",
    });
    const old = createDeliveryProject(root, "team", {
      id: randomUUID(),
      title: "Old",
    });
    await enableDeliveryAgent(root, "team", site);
    const ask = (title: string, project: string) =>
      askDecision(
        path.join(root, "team"),
        {
          title,
          question: "Which?",
          options: JSON.stringify([{ key: "a", label: "A" }]),
        },
        project,
      );
    for (const title of ["Colour", "Font", "Logo"]) ask(title, site.id);
    ask("Left behind", old.id);
    const service = new DecisionService(root);
    const idOf = (title: string) =>
      service.list(["team"]).find((item) => item.decision?.title === title)!.id;
    service.answer("team", idOf("Font"), "a", "");
    service.answer("team", idOf("Logo"), "dismissed", "");
    const waiting = (ray: string) => ({
      agents: pendingDecisions(root, ray)
        .map((d) => d.title)
        .sort(),
      owner: service
        .list([ray])
        .filter((item) => item.state === "pending")
        .map((item) => item.decision!.title)
        .sort(),
    });
    const both = (...titles: string[]) => ({ agents: titles, owner: titles });
    expect(waiting("team")).toEqual(both("Colour", "Left behind"));
    const status = boardStatus(root, "team", site.id);
    expect(status).toContain("Colour");
    expect(status).not.toMatch(/Font|Logo/);

    // Deleting a project sets its decisions aside with it.
    deleteProject(root, "team", old.id, "Old");
    expect(waiting("team")).toEqual(both("Colour"));
    const bin = path.join(
      root,
      ".deleted-projects",
      readdirSync(path.join(root, ".deleted-projects"))[0]!,
    );
    const aside = path.join(bin, "decisions", "pending"),
      pending = path.join(root, "team", "decisions", "pending");
    const [file] = readdirSync(aside);
    // Moved back, it waits again; that is also what an earlier deletion left behind, and the board sets it aside once.
    renameSync(path.join(aside, file!), path.join(pending, file!));
    expect(waiting("team")).toEqual(both("Colour", "Left behind"));
    expect(setAsideDeletedDecisions(root)).toBe(1);
    expect(waiting("team")).toEqual(both("Colour"));
    expect(readdirSync(aside)).toEqual([file!]);
    expect(setAsideDeletedDecisions(root)).toBe(0);

    // A move takes every question together with its answer.
    moveProject(root, "team", site.id, "other");
    expect(
      readdirSync(pending).filter((name) => name.endsWith(".json")),
    ).toEqual([]);
    expect(
      service.list(["team", "other"]).filter((item) => item.state === "error"),
    ).toEqual([]);
    expect(waiting("other")).toEqual(both("Colour"));
    expect(
      service.list(["other"]).filter((item) => item.state === "answered"),
    ).toHaveLength(2);

    // An answer an older move left behind goes to its question; one given again there is kept apart.
    const there = path.join(root, "other", "decisions", "pending");
    const [left, twice] = readdirSync(there).filter((name) =>
      name.endsWith(".answer.json"),
    );
    renameSync(path.join(there, left!), path.join(pending, left!));
    copyFileSync(path.join(there, twice!), path.join(pending, twice!));
    expect(waiting("other").agents).toHaveLength(2);
    expect(carryLeftAnswers(root)).toBe(2);
    expect(existsSync(path.join(there, left!))).toBe(true);
    expect(readdirSync(path.join(root, "team", "decisions", "moved"))).toEqual([
      twice!,
    ]);
    expect(waiting("other")).toEqual(both("Colour"));
    expect(
      service.list(["team", "other"]).filter((item) => item.state === "error"),
    ).toEqual([]);
    expect(carryLeftAnswers(root)).toBe(0);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
