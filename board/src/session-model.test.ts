import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseModelCatalog, discoverModels, savedModel, saveModel } from "./session-model.ts";

test("model choices are provider supplied, deduplicated, not a board alias list", () => {
  assert.deepEqual(parseModelCatalog({models:[{id:"provider:future-model",name:"A model",provider:"example"},{id:"provider:future-model"},{id:"bad\nvalue"}]}),
    [{id:"provider:future-model",name:"A model",provider:"example"}]);
  assert.deepEqual(parseModelCatalog({data:[{id:"a-real-id",display_name:"Provider name"}]}),[{id:"a-real-id",name:"Provider name"}]);
  assert.throws(() => parseModelCatalog({}));
});
test("discovery never invents options when the provider fails", async () => {
  const request = (async () => new Response("unavailable",{status:503})) as unknown as typeof fetch;
  await assert.rejects(discoverModels("http://localhost/catalog",request),/503/);
});
test("exact discovered model ID is saved only for the chosen project", () => {
  const root = mkdtempSync(path.join(tmpdir(), "board-model-"));
  try {
    const first = path.join(root, "first"), second = path.join(root, "second");
    saveModel(first, "provider:future-model");
    assert.equal(savedModel(first),"provider:future-model");
    assert.equal(savedModel(second),"default");
    saveModel(first, "default"); assert.equal(savedModel(first),"default");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
