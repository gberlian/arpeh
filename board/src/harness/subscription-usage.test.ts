import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  forgetQuota,
  noteQuota,
  parseQuota,
  subscriptionUsage,
} from "./subscription-usage.ts";

process.env.APETOWN_QUOTA_FILE =
  "/tmp/apetown-quota-test-" + process.pid + ".json";

const EVENT =
  '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1796895600,"rateLimitType":"five_hour","overageStatus":"rejected","overageDisabledReason":"org_level_disabled","isUsingOverage":false,"unifiedWindows":{"five_hour":{"utilization":0.47,"resetsAt":1796895600,"status":"allowed"},"seven_day":{"utilization":0.04,"resetsAt":1797159600,"status":"allowed"}}}}';

test("reads the 5-hour and weekly quota from a Claude Code reply", () => {
  const q = parseQuota(
    '{"type":"system"}\n' + EVENT + '\n{"type":"result"}',
    5,
  )!;
  expect(q.fiveHour).toEqual({
    key: "five_hour",
    label: "5-hour",
    percent: 47,
    resetsAt: 1796895600000,
    status: "allowed",
  });
  expect(q.weekly?.percent).toBe(4);
  expect(q.extraUsage).toEqual({
    inUse: false,
    status: "rejected",
    reason: "org_level_disabled",
  });
  expect(parseQuota('{"type":"result"}')).toBeNull();
});

test("asks Claude Code only when there is no recent reading", async () => {
  forgetQuota();
  let probes = 0;
  const probe = async () => {
    probes++;
    noteQuota(EVENT, 1000);
  };
  expect((await subscriptionUsage(probe, false, 1000))?.fiveHour?.percent).toBe(
    47,
  );
  await subscriptionUsage(probe, false, 2000);
  expect(probes).toBe(1);
  await subscriptionUsage(probe, true, 2000);
  await subscriptionUsage(probe, false, 1000 + 31 * 60_000);
  expect(probes).toBe(3);
});

test("switching the subscription forgets the previous one's reading, so the next one is asked for anew", async () => {
  forgetQuota();
  let probes = 0;
  const probe = async () => {
    probes++;
    noteQuota(EVENT.replace("0.47", probes === 1 ? "0.47" : "0.09"), 1000);
  };
  expect((await subscriptionUsage(probe, false, 1000))?.fiveHour?.percent).toBe(
    47,
  );
  forgetQuota();
  expect((await subscriptionUsage(probe, false, 1001))?.fiveHour?.percent).toBe(
    9,
  );
  expect(probes).toBe(2);
});

test("a reading made by a turn's process is kept in the shared file the board reads", () => {
  forgetQuota();
  noteQuota(EVENT, 5000, "acct");
  expect(
    JSON.parse(readFileSync(process.env.APETOWN_QUOTA_FILE!, "utf8")).acct
      .fiveHour.percent,
  ).toBe(47);
  forgetQuota("acct");
  expect(
    JSON.parse(readFileSync(process.env.APETOWN_QUOTA_FILE!, "utf8")).acct,
  ).toBeUndefined();
});

test("a refresh Claude does not answer keeps the last reading marked as failed, and drops it once every window has reset", async () => {
  forgetQuota();
  const silent = async () => null,
    weekly = 1797159600000;
  noteQuota(EVENT, 5000, "quiet");
  const kept = await subscriptionUsage(silent, true, 6000, "quiet");
  expect([kept?.at, kept?.failed, kept?.fiveHour?.percent]).toEqual([
    5000,
    true,
    47,
  ]);
  expect(
    (await subscriptionUsage(silent, false, 6000, "quiet"))?.failed,
  ).toBeUndefined();
  expect(await subscriptionUsage(silent, true, weekly + 1, "quiet")).toBeNull();
  const again = await subscriptionUsage(
    async () => noteQuota(EVENT, 7000, "quiet"),
    true,
    7000,
    "quiet",
  );
  expect([again?.at, again?.failed]).toEqual([7000, undefined]);
});
