/** What an outside app says about itself at the web address it uses as its name (OAuth Client ID Metadata Document).
 * The address comes from outside, so it is read only for a signed-in person and never from a private network. */
import { lookup } from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { z } from "zod";
import type { App } from "./connected-apps.ts";

const inside = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  inside.addSubnet(net, bits, "ipv4");
const outside6 = new BlockList();
outside6.addSubnet("2000::", 3, "ipv6");
// Ranges that carry an IPv4 address inside, and the documentation range.
for (const [net, bits] of [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const)
  inside.addSubnet(net, bits, "ipv6");
export const publicAddress = (address: string) =>
  isIP(address) === 4
    ? !inside.check(address, "ipv4")
    : isIP(address) === 6 &&
      outside6.check(address, "ipv6") &&
      !inside.check(address, "ipv6");

const HOST = /^(?=.{4,253}$)[a-z0-9-]+(?:[.][a-z0-9-]+)+$/;
export class AppError extends Error {}
export type Load = (url: URL) => Promise<string>;
const MOST = 32_768;

export const loadDescription: Load = (url) =>
  new Promise((done, fail) => {
    const request = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        headers: {
          accept: "application/json",
          "user-agent": "oauth-client-metadata",
        },
        signal: AbortSignal.timeout(6000),
        // The address that was checked is the address that is used.
        lookup: (host, _options, found) =>
          lookup(host, { all: true }, (error, all) => {
            const good = error ? [] : all;
            if (!good.length || good.some((at) => !publicAddress(at.address)))
              return found(error ?? Error("Not a public address"), "", 4);
            if ((_options as { all?: boolean }).all)
              return (found as any)(null, good);
            found(null, good[0]!.address, good[0]!.family);
          }),
      },
      (response) => {
        if (response.statusCode !== 200) {
          response.destroy();
          return fail(Error("It answered " + response.statusCode));
        }
        const parts: Buffer[] = [];
        let size = 0;
        response.on("data", (part: Buffer) => {
          size += part.length;
          if (size > MOST) {
            response.destroy();
            fail(Error("Its description is too long"));
          } else parts.push(part);
        });
        response.on("end", () => done(Buffer.concat(parts).toString("utf8")));
        response.on("error", fail);
      },
    );
    request.on("error", fail);
    request.end();
  });

const Description = z.object({
  client_id: z.string(),
  client_name: z.string().max(200),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(20),
  grant_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
});
export type Described = App & { host: string; returns: string[] };

export async function describeApp(
  id: string,
  load: Load = loadDescription,
): Promise<Described> {
  const url = URL.canParse(id) ? new URL(id) : null;
  if (
    !url ||
    id.length > 500 ||
    url.href !== id ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname === "/" ||
    !HOST.test(url.hostname) ||
    isIP(url.hostname)
  )
    throw new AppError(
      "This app did not say who it is with a public https address.",
    );
  let text: string;
  try {
    text = await load(url);
  } catch {
    throw new AppError(
      "The description of this app at " + url.hostname + " could not be read.",
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {}
  const read = Description.safeParse(raw),
    name = read.data?.client_name
      .replace(/[\p{C}\s]+/gu, " ")
      .trim()
      .slice(0, 60);
  if (!read.success || read.data.client_id !== id || !name)
    throw new AppError(
      "The description of this app at " + url.hostname + " is not valid.",
    );
  if ((read.data.token_endpoint_auth_method ?? "none") !== "none")
    throw new AppError(
      "This app wants to prove itself in a way Arpeh does not support.",
    );
  return {
    id,
    name,
    host: url.hostname,
    renews: !!read.data.grant_types?.includes("refresh_token"),
    returns: read.data.redirect_uris,
  };
}

const LOCAL = ["localhost", "127.0.0.1"];
/** Where the person goes back to: exactly an address the app listed; on this device only its port may differ. */
export function returnAddress(app: Described, wanted: string) {
  const url = URL.canParse(wanted) ? new URL(wanted) : null;
  if (!url || url.hash || url.username || url.password) return null;
  const local = url.protocol === "http:" && LOCAL.includes(url.hostname);
  if (!local && !(url.protocol === "https:" && HOST.test(url.hostname)))
    return null;
  const same = (listed: string) => {
    if (listed === wanted) return true;
    if (!local || !URL.canParse(listed)) return false;
    const at = new URL(listed);
    at.port = url.port;
    return at.href === url.href;
  };
  return app.returns.some(same) ? { url, local } : null;
}
