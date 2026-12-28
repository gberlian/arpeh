/** Sends an attached file to the board in parts while the person writes. After a lost connection it goes on from what the
 * board already has. */
import { UPLOAD_PART_BYTES } from "../chat-image-limits.ts";

const ROUTE = "/api/board/uploads";
/** A request without any progress is given up after this long, and the upload after this long without a new byte, ms. */
const STALLED = 60_000,
  GIVE_UP = 5 * 60_000;
type Told = { id?: string; received: number; ready?: boolean; error?: string };
/** The board said no; asking again would not help. */
class Refused extends Error {}
class Gone extends Error {}

export function uploadFile(file: File, mimeType: string) {
  const name = file.name || "The file";
  let id = "",
    removed = false,
    going = false,
    begunAgain = false,
    request: XMLHttpRequest | undefined,
    wake = () => {},
    running: Promise<string> | undefined;

  // Only this older request tells how much of a part has left.
  const ask = (
    method: string,
    route: string,
    body?: Blob | string,
    progress?: (bytes: number) => void,
  ) =>
    new Promise<Told>((done, fail) => {
      const r = (request = new XMLHttpRequest());
      let silent: ReturnType<typeof setTimeout> | undefined;
      const alive = () => {
        clearTimeout(silent);
        silent = setTimeout(() => r.abort(), STALLED);
      };
      r.open(method, ROUTE + route);
      r.responseType = "json";
      r.upload.onprogress = (event) => {
        alive();
        progress?.(event.loaded);
      };
      r.onload = () => {
        const told = r.response as Told | null;
        if (r.status === 200 && told) done(told);
        else if (r.status === 404) fail(new Gone());
        else if (r.status === 403)
          fail(
            new Refused("Reload the page and sign in again to attach files."),
          );
        else if (r.status === 507 || (r.status >= 400 && r.status < 500))
          fail(
            new Refused(
              told?.error || name + " was not accepted (" + r.status + ").",
            ),
          );
        else fail(Error());
      };
      r.onerror = r.onabort = () => fail(Error());
      r.onloadend = () => clearTimeout(silent);
      alive();
      r.send(body ?? null);
    });

  async function run() {
    let news = Date.now(),
      pause = 1000,
      lost = !!id;
    for (;;) {
      try {
        if (removed)
          throw new Refused(name + " was removed. Nothing was sent.");
        if (!id) {
          const { size } = file;
          id = (await ask("POST", "", JSON.stringify({ name, size, mimeType })))
            .id!;
          up.sent = 0;
        } else if (lost) {
          const told = await ask("GET", "/" + id);
          up.sent = told.received;
          if (told.ready) return id;
        }
        lost = false;
        for (;;) {
          const from = up.sent;
          up.state = "uploading";
          up.changed();
          const told = await ask(
            "POST",
            "/" + id + "/" + from,
            file.slice(from, from + UPLOAD_PART_BYTES),
            (bytes) => {
              up.sent = Math.min(file.size, from + bytes);
              up.changed();
            },
          );
          up.sent = told.received;
          news = Date.now();
          pause = 1000;
          if (told.ready) return id;
        }
      } catch (error) {
        if (removed || error instanceof Refused) throw error;
        if (error instanceof Gone) {
          if (begunAgain)
            throw new Refused(name + " did not arrive. Attach it again.");
          begunAgain = true;
          id = "";
          continue;
        }
        // A file that was changed or deleted meanwhile fails like a lost connection.
        await file
          .slice(0, 1)
          .arrayBuffer()
          .catch(() => {
            throw new Refused(
              name + " can no longer be read. Attach it again.",
            );
          });
        if (Date.now() - news > GIVE_UP)
          throw Error(
            "The connection was lost while " +
              name +
              " was uploading. Send again to go on from there.",
          );
        lost = true;
        up.state = "waiting";
        up.changed();
        await new Promise<void>((next) => {
          wake = next;
          setTimeout(next, pause);
          window.addEventListener("online", () => next(), { once: true });
        });
        pause = Math.min(pause * 2, 10_000);
      }
    }
  }

  const up = {
    /** Bytes that have left this page. */
    sent: 0,
    state: "uploading" as "uploading" | "waiting" | "ready" | "failed",
    changed: () => {},
    /** The upload's ID once the board has the whole file. After a failure it goes on from there. */
    ready: () =>
      (running ??= run().then(
        (whole) => {
          up.state = "ready";
          up.changed();
          return whole;
        },
        (error) => {
          running = undefined;
          up.state = "failed";
          up.changed();
          throw error;
        },
      )),
    /** The message that names it is on its way, so leaving the page must not remove it. */
    goes() {
      going = true;
    },
    cancel() {
      removed = true;
      request?.abort();
      wake();
      if (id && !going) navigator.sendBeacon(ROUTE + "/" + id + "/cancel");
    },
  };
  up.ready().catch(() => {});
  return up;
}
