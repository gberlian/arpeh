/** A file as an answer that is read from disk while it is sent. The server passes a marked answer on in pieces and
 * collects any other one first. */
import { statSync } from "node:fs";

export const STREAMED = "x-arpeh-streamed";

export function fileResponse(
  file: string,
  headers: Record<string, string>,
  range?: string | null,
) {
  const size = statSync(file).size,
    asked = /^bytes=([0-9]+)-([0-9]*)$/.exec(range ?? ""),
    from = asked ? Number(asked[1]) : 0,
    to = Math.min(size - 1, asked?.[2] ? Number(asked[2]) : Infinity);
  if (asked && from > to)
    return new Response(null, {
      status: 416,
      headers: { ...headers, "content-range": "bytes */" + size },
    });
  return new Response(Bun.file(file).slice(from, to + 1), {
    status: asked ? 206 : 200,
    headers: {
      ...headers,
      "accept-ranges": "bytes",
      "content-length": String(to + 1 - from),
      ...(asked
        ? { "content-range": "bytes " + from + "-" + to + "/" + size }
        : {}),
      [STREAMED]: "1",
    },
  });
}
