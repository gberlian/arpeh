import { expect, mock, test } from "bun:test";
import * as fs from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { handleUploads, stagedFile, sweepUploads } from "./file-uploads.ts";

test("an upload arrives in parts, belongs to one person and is removed when nobody sends it", async () => {
  const home = fs.mkdtempSync(path.join(tmpdir(), "arpeh-uploads-")),
    before = process.env.APETOWN_HOME,
    real = { ...fs };
  process.env.APETOWN_HOME = home;
  let person = "ann";
  const server = createServer(async (req, res) => {
    const r = await handleUploads(
      req,
      req.url!,
      person,
      req.headers.origin === "same",
    );
    res.writeHead(r.status).end(await r.text());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const at =
      "http://127.0.0.1:" +
      (server.address() as AddressInfo).port +
      "/api/board/uploads",
    post = async (route: string, body = "", origin = "same") => {
      const r = await fetch(at + route, {
        method: "POST",
        body,
        headers: { origin },
      });
      return { status: r.status, ...((await r.json()) as any) };
    },
    announce = (name: string, size: number) =>
      post("", JSON.stringify({ name, size, mimeType: "" }));
  try {
    expect((await post("", "{}", "elsewhere")).status).toBe(403);
    expect(await announce("film.mp4", 201 * 1024 * 1024)).toMatchObject({
      status: 413,
      error: "film.mp4 is too large. A file can be up to 200 MB.",
    });
    expect((await announce("empty.txt", 0)).status).toBe(400);
    const { id } = await announce("notes.md", 10);
    expect(await post("/" + id + "/0", "hello")).toMatchObject({
      received: 5,
      ready: false,
    });
    expect(stagedFile(id, "ann")).toBeUndefined();
    // A part sent twice is not written twice; the answer says where to go on.
    expect(await post("/" + id + "/0", "hello")).toMatchObject({
      received: 5,
      ready: false,
    });
    person = "bob";
    expect((await post("/" + id + "/5", "thief")).status).toBe(404);
    person = "ann";
    expect(await post("/" + id + "/5", "world")).toMatchObject({
      received: 10,
      ready: true,
    });
    expect(stagedFile(id, "bob")).toBeUndefined();
    const file = stagedFile(id, "ann")!;
    expect(file).toMatchObject({ name: "notes.md", ext: "md" });
    expect(fs.readFileSync(file.from.file, "utf8")).toBe("helloworld");
    const more = (await announce("more.txt", 4)).id;
    expect((await post("/" + more + "/0", "longer")).status).toBe(400);
    const cancelled = (await announce("cancelled.txt", 4)).id;
    await post("/" + cancelled + "/cancel");
    expect(fs.existsSync(path.join(home, "uploads", cancelled))).toBe(false);
    // Two hours later the sent one is gone, a day later also the one nobody continued.
    const age = (hours: number) => {
      const then = new Date(Date.now() - hours * 3600_000);
      for (const one of fs.readdirSync(path.join(home, "uploads")))
        for (const name of fs.readdirSync(path.join(home, "uploads", one)))
          fs.utimesSync(path.join(home, "uploads", one, name), then, then);
      sweepUploads();
      return fs.readdirSync(path.join(home, "uploads"));
    };
    expect(age(2)).toEqual([more]);
    expect(age(25)).toEqual([]);
    mock.module("node:fs", () => ({
      ...real,
      statfsSync: () => ({ bavail: 300_000, bsize: 4096 }),
    }));
    expect(await announce("large.zip", 190 * 1024 * 1024)).toMatchObject({
      status: 507,
      error:
        "The computer that runs this board has too little free disk space for large.zip (190 MB). It was not uploaded.",
    });
  } finally {
    mock.module("node:fs", () => real);
    server.close();
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
