import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { parseChatImages, saveChatImages } from "./chat-images.ts";
import { fileList, filesToSend, readKept } from "./personal-files.ts";

function zip(entries: Record<string, string | Buffer>) {
  const parts: Buffer[] = [],
    list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.from(content as string),
      packed = deflateRawSync(raw),
      title = Buffer.from(name),
      local = Buffer.alloc(30),
      entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, title, packed);
    list.push(entry, title);
    at += 30 + title.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

function pdf(text: string) {
  const draw = "BT /F1 18 Tf 40 100 Td (" + text + ") Tj ET",
    objects = [
      "<</Type/Catalog/Pages 2 0 R>>",
      "<</Type/Pages/Kids[3 0 R]/Count 1>>",
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
      "<</Length " + draw.length + ">>\nstream\n" + draw + "\nendstream",
      "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ];
  let out = "%PDF-1.4\n";
  const places = objects.map((body, i) => {
    const place = out.length;
    out += i + 1 + " 0 obj\n" + body + "\nendobj\n";
    return place;
  });
  const table = out.length;
  out +=
    "xref\n0 6\n0000000000 65535 f \n" +
    places.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer<</Size 6/Root 1 0 R>>\nstartxref\n" +
    table +
    "\n%%EOF";
  return Buffer.from(out);
}

test("the personal agent reads the files of its own person and takes them along with a task", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-personal-files-")),
    before = process.env.APETOWN_PERSONAL_ROOT;
  process.env.APETOWN_PERSONAL_ROOT = root;
  try {
    const attach = (at: string, sent: Record<string, string | Buffer>) => {
      const images = saveChatImages(
          root,
          "owner",
          parseChatImages(
            Object.entries(sent).map(([name, content]) => ({
              name,
              mimeType: "application/octet-stream",
              data: Buffer.from(content as string).toString("base64"),
            })),
          ),
        ),
        turns = path.join(root, "owner/.board/harness/chats/one/turns");
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        path.join(turns, randomUUID() + ".json"),
        JSON.stringify({ at, images, endedAt: at }),
      );
    };
    const long = "a".repeat(30_000) + "the end";
    attach("2026-12-01T10:00:00.000Z", { "plan.md": "the old plan" });
    attach("2026-12-02T10:00:00.000Z", {
      "plan.md": "the new plan",
      "letter.docx": zip({
        "word/document.xml":
          "<w:p><w:r><w:t>Paint &amp; varnish</w:t></w:r></w:p>",
      }),
      "pack.zip": zip({
        "in/a.txt": "inside the archive",
        "b.bin": Buffer.alloc(9),
      }),
      "crane.pdf": pdf("The crane arrives on Tuesday"),
    });
    attach("2026-12-03T10:00:00.000Z", {
      "long.txt": long,
      "sums.xlsx": zip({
        "xl/sharedStrings.xml": "<sst><si><t>Total</t></si></sst>",
        "xl/worksheets/sheet1.xml":
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="C1"><v>42</v></c></row>',
      }),
    });
    const read = async (name: string, more = {}) =>
      (await readKept("owner", { name, ...more })).content;
    expect(await read("plan.md")).toContain("the new plan");
    expect(await read("plan.md (2)")).toContain("the old plan");
    expect(await read("letter.docx")).toContain("Paint & varnish");
    expect(await read("sums.xlsx")).toContain("A1: Total | C1: 42");
    expect(await read("crane.pdf")).toContain("The crane arrives on Tuesday");
    expect(await read("pack.zip")).toContain("- in/a.txt (18 bytes)");
    expect(await read("pack.zip", { part: "in/a.txt" })).toContain(
      "inside the archive",
    );
    await expect(read("pack.zip", { part: "b.bin" })).rejects.toThrow(
      "holds no text",
    );
    expect(await read("long.txt")).toContain("Goes on: from 30000 of 30007");
    expect(await read("long.txt", { from: "30000" })).toContain("the end");
    expect(fileList("owner")).toContain("- plan.md (2) ");

    const [file] = filesToSend("owner", "- plan.md");
    expect(file!.name).toBe("plan.md");
    expect(await Bun.file(file!.from!.file).text()).toBe("the new plan");
    expect(filesToSend("owner", undefined)).toEqual([]);
    // Someone else's conversation has none of them.
    expect(fileList("p-other")).toBe("");
    expect(() => filesToSend("p-other", "plan.md")).toThrow("Files here: none");
    await expect(readKept("p-other", { name: "plan.md" })).rejects.toThrow(
      "No attached file",
    );
  } finally {
    if (before === undefined) delete process.env.APETOWN_PERSONAL_ROOT;
    else process.env.APETOWN_PERSONAL_ROOT = before;
    rmSync(root, { recursive: true, force: true });
  }
});
