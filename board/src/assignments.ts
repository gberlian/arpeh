import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
} from "node:fs";
import path from "node:path";
import type { DecisionService } from "./decisions";
import type { TeamAccounts } from "./team-accounts";

// Assignments are reminders, never grants. Check the current membership and decision on each read and write.
export function assignments(
  root: string,
  ray: string,
  accounts: TeamAccounts,
  decisions: DecisionService,
  me: string,
  change?: unknown,
) {
  const people = [
    { id: "owner", name: "Owner" },
    ...accounts
      .list(ray)
      .filter((m) => !m.projectId)
      .map(({ id, name }) => ({ id, name })),
  ];
  const file = path.join(root, ray, ".board", "assignments.json");
  const saved: Record<
    string,
    { to: string; event: string; by?: string; at?: string }
  > = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const fail = (error: string) => Response.json({ error }, { status: 409 });
  const eligible = (to: string) => people.some((m) => m.id === to);
  if (!eligible(me)) return fail("Workspace access changed.");
  const { id, to } = (change ?? {}) as { id: string; to: string };
  if (
    change !== undefined &&
    (typeof id !== "string" ||
      !/^d-[\w-]+$/.test(id) ||
      !(to === "" || eligible(to)))
  )
    return fail("Select a workspace member.");
  const ids = Object.keys(saved);
  if (id && !ids.includes(id)) ids.push(id);
  const open = ids.length
    ? decisions
        .list([ray], ids)
        .filter(
          (x) => x.state === "pending" && x.decision && ids.includes(x.id),
        )
    : [];
  if (change !== undefined) {
    if (!open.some((d) => d.id === id))
      return fail("This decision is no longer open.");
    if (!to) delete saved[id];
    else if (saved[id]?.to !== to)
      saved[id] = {
        to,
        event: crypto.randomUUID(),
        by: me,
        at: new Date().toISOString(),
      };
    for (const key of ids)
      if (!open.some((x) => x.id === key) || !eligible(saved[key]?.to ?? ""))
        delete saved[key];
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + "." + crypto.randomUUID();
    writeFileSync(tmp, JSON.stringify(saved), { mode: 0o600 });
    renameSync(tmp, file);
  }
  const items = open.flatMap((d) => {
    const row = saved[d.id];
    return row && eligible(row.to)
      ? [{ id: d.id, title: d.decision!.title, ...row }]
      : [];
  });
  return Response.json(
    { me, people, items },
    { headers: { "cache-control": "private, no-store" } },
  );
}
