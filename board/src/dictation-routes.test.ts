// The end of a recording waits for the speech service only while a word can still be on its way.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "./config.ts";
import { handleDictation } from "./dictation-routes.ts";
import { KEY, speechService } from "./speech-service-fixture.ts";

/** Levels of numbered words, each with its count of 10 ms frames. */
function sound(...runs: [number, number][]) {
  const frames = runs.flatMap(([level, n]) => Array<number>(n).fill(level)),
    pcm = new Int16Array(frames.length * 160);
  frames.forEach((level, f) =>
    pcm.fill(Math.round((level / 40) * 32768), f * 160, (f + 1) * 160),
  );
  return new Uint8Array(pcm.buffer);
}

test("finished words come back at once and a word spoken last is still waited for", async () => {
  const fish = speechService();
  writeFileSync(
    path.join(installDir(), "speech.json"),
    JSON.stringify({ key: KEY, url: fish.url }),
  );
  const send = async (
    id: string,
    at: number,
    pcm: Uint8Array<ArrayBuffer>,
    more: Record<string, string> = {},
  ): Promise<any> =>
    (
      await handleDictation(
        new Request(
          "http://board/?" +
            new URLSearchParams({ id, at: String(at), rate: "16000", ...more }),
          { method: "POST", body: pcm },
        ),
        "owner",
        true,
      )
    ).json();
  const none = new Uint8Array(0),
    end = { end: "1", quick: "1" };
  /** Two words and a pause, once the service has finished the phrase. */
  const spoken = async () => {
    const id = crypto.randomUUID(),
      pcm = sound([0, 20], [1, 34], [0, 12], [2, 34], [0, 70]);
    let answer = await send(id, 0, pcm);
    for (let i = 0; i < 100 && answer.sealed !== "w1 w2"; i++) {
      await Bun.sleep(20);
      answer = await send(id, pcm.length, none);
    }
    expect(answer.sealed).toBe("w1 w2");
    return { id, size: pcm.length };
  };
  try {
    const done = await spoken(),
      began = performance.now();
    expect(await send(done.id, done.size, sound([0, 30]), end)).toEqual({
      state: "done",
      text: "w1 w2",
    });
    expect(performance.now() - began).toBeLessThan(1000);

    const late = await spoken();
    expect(
      (await send(late.id, late.size, sound([0, 12], [4, 34]), end)).text,
    ).toBe("w1 w2 w4");
    expect(
      (await send(crypto.randomUUID(), 0, sound([0, 20], [3, 34]), end)).text,
    ).toBe("w3");
  } finally {
    fish.stop();
  }
}, 20_000);
