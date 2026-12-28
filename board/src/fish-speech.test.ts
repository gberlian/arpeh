import { expect, setSystemTime, test } from "bun:test";
import { speakFish } from "./fish-speech.ts";
import type { Credit } from "./dictation-routes.ts";
import { KEY, speechService } from "./speech-service-fixture.ts";

test("S3 Pro speaks free first, and a sentence the free model does not speak goes once to the paid one", async () => {
  const fish = speechService(),
    own = { key: KEY, url: fish.url, voice: "a".repeat(32) };
  let paid = 0,
    credit: Credit = "ready";
  const say = async (text: string, more = {}) =>
    (
      await speakFish(
        { ...own, ...more },
        text,
        new AbortController().signal,
        async () => credit,
        (dollars) => (paid += dollars),
      )
    ).model;
  try {
    expect(await say("Первое.")).toBe("s3-pro-free");
    expect(paid).toBe(0);
    // The free model is silent: the same sentence is spoken by the paid one, once.
    fish.control.free = 0;
    let began = performance.now();
    expect(await say("Второе.")).toBe("s3-pro");
    expect(performance.now() - began).toBeLessThan(4500);
    expect(paid).toBeCloseTo((13 * 15) / 1_000_000, 9);
    // The next sentence does not wait for it again.
    began = performance.now();
    expect(await say("Третье.")).toBe("s3-pro");
    expect(performance.now() - began).toBeLessThan(1500);
    expect(fish.control.spoken).toEqual(["Первое.", "Второе.", "Третье."]);
    // Later it is tried beside the paid one, and speaks again once it answers.
    fish.control.free = 200;
    setSystemTime(new Date(Date.now() + 11 * 60_000));
    expect(await say("Четвёртое.")).toBe("s3-pro");
    for (let i = 0; i < 50 && !fish.control.spoken.includes("Да."); i++)
      await Bun.sleep(20);
    await Bun.sleep(100);
    expect(await say("Пятое.")).toBe("s3-pro-free");
    // Another pace exists only on the paid model.
    expect(await say("Шестое.", { speed: 1.1 })).toBe("s3-pro");
    expect(fish.control.asked.at(-1)!.speed).toBe(1.1);
    // The credit kept for the bots is not spent, and the reason is told.
    fish.control.free = 429;
    credit = "low";
    const before = paid;
    await expect(say("Седьмое.")).rejects.toMatchObject({ status: 402 });
    expect(paid).toBe(before);
    expect(fish.control.spoken).not.toContain("Седьмое.");
  } finally {
    setSystemTime();
    fish.stop?.();
  }
}, 30_000);
