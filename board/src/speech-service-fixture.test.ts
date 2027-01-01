// The stand-in must hear what the page really sent, or a voice test blames the page for a word it did not lose.
import { expect, test } from "bun:test";
import { KEY, speechService } from "./speech-service-fixture.ts";

test("the speech stand-in ignores a click between words and still notices a cut or repeated word", async () => {
  const fish = speechService();
  /** Levels of numbered words, each with its count of 10 ms frames. */
  const hear = async (...runs: [number, number][]) => {
    const frames = runs.flatMap(([level, n]) => Array<number>(n).fill(level)),
      wav = Buffer.alloc(44 + frames.length * 320);
    wav.writeUInt32LE(16000, 24);
    frames.forEach((level, f) => {
      for (let i = 0; i < 160; i++)
        wav.writeInt16LE(
          Math.round((level / 40) * 32768),
          44 + f * 320 + i * 2,
        );
    });
    const form = new FormData();
    form.append("audio", new Blob([wav]));
    const response = await fetch(fish.url + "/v1/asr", {
      method: "POST",
      headers: { authorization: "Bearer " + KEY },
      body: form,
    });
    return ((await response.json()) as { text: string }).text;
  };
  try {
    // Recorded on 1 January 2027 when a person spoke over the agent.
    expect(
      await hear(
        [0, 13],
        [3, 1],
        [10, 34],
        [7, 1],
        [0, 5],
        [1, 1],
        [0, 5],
        [4, 1],
        [11, 34],
        [7, 1],
        [0, 11],
        [4, 1],
        [12, 33],
        [0, 70],
      ),
    ).toBe("W10 W11 W12");
    expect(
      await hear([0, 20], [10, 34], [0, 12], [11, 10], [0, 12], [12, 34]),
    ).toBe("W10 W12");
    expect(await hear([0, 20], [11, 68], [0, 70])).toBe("W11 W11");
  } finally {
    fish.stop();
  }
});
