/** Owner 6 Dec: one-off (and safe to rerun) migration to context files. For every chat of every workspace under the
 * rays root it backs up the chat's files, gives a project's chat its project's current title, and writes the chat's
 * context.md from the chat's stored turns and the workspace's old one-agent conversation (.board/harness/turns.jsonl),
 * compacted by code: tool output cut to one line per call, the newest turns in full, older ones summarized.
 *
 *   bun src/harness/migrate-chat-context.ts [raysRoot] [--dry-run] [--rebuild <chat id>]... [--rebuild-all]
 *
 * A chat that already has a context file is left alone unless it is rebuilt; a rebuild moves the old file into the
 * backup first. */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
} from "node:fs";
import path from "node:path";
import { getBoardProject } from "../delivery-projects.ts";
import { contextPath } from "./chat-context.ts";
import {
  CHAT_ID,
  getProjectChat,
  projectChatFolder,
  readChatContext,
  syncProjectChatTitle,
} from "./project-chats.ts";
import { parseContextFile } from "jsx-ai";

export type MigrationRow = {
  ray: string;
  chat: string;
  title: string;
  action: "written" | "rebuilt" | "kept";
  retitled?: string;
  chars: number;
  turns: number;
  backup?: string;
};

export function migrateChatContexts(
  root: string,
  options: {
    dryRun?: boolean;
    rebuild?: (id: string) => boolean;
    stamp?: string;
  } = {},
) {
  const stamp = options.stamp ?? new Date().toISOString().replace(/[:.]/g, "-");
  const rows: MigrationRow[] = [];
  for (const ray of readdirSync(root)) {
    const chats = path.join(root, ray, ".board", "harness", "chats");
    if (!existsSync(chats)) continue;
    for (const id of readdirSync(chats).filter((name) => CHAT_ID.test(name))) {
      if (!existsSync(path.join(chats, id, "chat.json"))) continue;
      const dir = projectChatFolder(root, ray, id);
      let chat = getProjectChat(root, ray, id);
      const exists = existsSync(contextPath(dir));
      const rebuild = exists && !!options.rebuild?.(id);
      let projectTitle: string | undefined;
      if (chat.projectId && !chat.topic) {
        try {
          projectTitle = getBoardProject(root, ray, chat.projectId).title;
        } catch {}
      }
      const retitled =
        projectTitle && projectTitle !== chat.title ? projectTitle : undefined;
      if (exists && !rebuild && !retitled) {
        const text = readFileSync(contextPath(dir), "utf8");
        rows.push({
          ray,
          chat: id,
          title: chat.title,
          action: "kept",
          chars: text.length,
          turns: parseContextFile(text).turns.length,
        });
        continue;
      }
      const backup = path.join(
        root,
        ray,
        ".board",
        "harness",
        "context-backup",
        stamp,
        id,
      );
      if (!options.dryRun) {
        mkdirSync(backup, { recursive: true });
        for (const name of ["chat.json", "context.md", "working-memory.json"]) {
          if (existsSync(path.join(dir, name)))
            copyFileSync(path.join(dir, name), path.join(backup, name));
        }
        if (retitled) syncProjectChatTitle(root, ray, id, retitled);
        // A retitled chat starts again from its new brief; its turns and the old conversation are folded in again.
        if (exists && (rebuild || retitled))
          renameSync(
            contextPath(dir),
            path.join(backup, "context.replaced.md"),
          );
        chat = getProjectChat(root, ray, id);
      }
      const text = options.dryRun ? "" : readChatContext(root, ray, id);
      rows.push({
        ray,
        chat: id,
        title: retitled ?? chat.title,
        action: exists ? "rebuilt" : "written",
        retitled,
        chars: text.length,
        turns: parseContextFile(text).turns.length,
        backup: options.dryRun ? undefined : backup,
      });
    }
  }
  return rows;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const root =
    args.find((arg) => !arg.startsWith("--") && !CHAT_ID.test(arg)) ??
    "C:/Rays";
  const rebuildIds = new Set(
    args.flatMap((arg, i) => (args[i - 1] === "--rebuild" ? [arg] : [])),
  );
  const rows = migrateChatContexts(root, {
    dryRun: args.includes("--dry-run"),
    rebuild: (id) => args.includes("--rebuild-all") || rebuildIds.has(id),
  });
  for (const row of rows)
    console.log(
      [
        row.ray,
        row.chat.slice(0, 8),
        row.action,
        row.retitled ? 'retitled "' + row.retitled + '"' : "",
        row.chars + " chars",
        row.turns + " turn records",
        row.title,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  console.log(rows.length + " chats");
}
