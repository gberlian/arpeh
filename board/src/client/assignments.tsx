/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
type State = {
  me: string;
  people: { id: string; name: string }[];
  items: { id: string; title: string; to: string; event: string }[];
};
const url = (ray: string) =>
  "/api/rays/" + encodeURIComponent(ray) + "/assignments";
const key = (ray: string, me: string) => "assignment-sound:" + ray + ":" + me;
let audio: AudioContext | undefined;
export function enable() {
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch {}
}
function sound(ray: string, me: string, strip = false) {
  const pref = key(ray, me),
    on = localStorage.getItem(pref) === "on",
    muted =
      localStorage.getItem("apetown-notify") === "off" ||
      ("Notification" in window && Notification.permission === "denied");
  return (
    <button
      id={strip ? "assignment-sound" : "decision-sound"}
      type="button"
      aria-pressed={String(on)}
      title={
        muted
          ? "Assignment sound muted by notification settings"
          : "Chime for new assignments"
      }
      onClick={(e: Event) => {
        if (!on) enable();
        localStorage.setItem(pref, on ? "off" : "on");
        window.dispatchEvent(new Event("assignment-pref"));
      }}
    >
      {" "}
      {muted ? "Muted" : on ? "Sound on" : "Sound off"}
    </button>
  );
}
export function chime(pref: string, event: string) {
  const play = () => {
    if (
      !audio ||
      audio.state !== "running" ||
      localStorage.getItem(pref) !== "on" ||
      localStorage.getItem("apetown-notify") === "off" ||
      ("Notification" in window && Notification.permission === "denied")
    )
      return;
    const seen = pref + ":heard",
      recent = JSON.parse(localStorage.getItem(seen) || "[]");
    if (recent.includes(event)) return;
    localStorage.setItem(seen, JSON.stringify([...recent.slice(-99), event]));
    const note = audio.createOscillator(),
      gain = audio.createGain(),
      at = audio.currentTime;
    note.frequency.value = 740;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.08, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.36);
    note.connect(gain).connect(audio.destination);
    note.start();
    note.stop(at + 0.37);
  };
  if (navigator.locks) void navigator.locks.request(pref, play);
  else play();
}
export function watchAssignments(ray: string, open: (id: string) => void) {
  const host = document.getElementById("assigned-strip")!;
  let previous: Set<string> | undefined,
    busy = false,
    state: State | undefined;
  function paint() {
    if (!state) return;
    const { me, items } = state,
      mine = items.filter((x) => x.to === me);
    host.hidden = !mine.length;
    render(
      <>
        <strong>Assigned to you · {mine.length}</strong>
        <div>
          {mine.map((x) => (
            <button
              key={x.id}
              type="button"
              data-assigned={x.id}
              onClick={() => open(x.id)}
            >
              {x.title}
            </button>
          ))}
        </div>
        {sound(ray, me, true)}
      </>,
      host,
    );
  }
  async function poll() {
    if (busy) return;
    busy = true;
    const at = ray;
    try {
      const r = await fetch(url(ray), {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (at !== ray) return;
      if (!r.ok) {
        host.hidden = true;
        return;
      }
      const next: State = await r.json();
      if (at !== ray) return;
      const mine = next.items.filter((x) => x.to === next.me);
      if (previous && next.me === state?.me)
        for (const x of mine)
          if (!previous.has(x.event)) chime(key(ray, next.me), x.event);
      previous = new Set(mine.map((x) => x.event));
      state = next;
      paint();
    } catch {
    } finally {
      busy = false;
      if (at !== ray) void poll();
    }
  }
  const unlock = () => {
    if (state && localStorage.getItem(key(ray, state.me)) === "on") enable();
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  for (const event of ["storage", "assignment-pref"])
    window.addEventListener(event, paint);
  window.addEventListener("assignment-changed", poll);
  void poll();
  setInterval(poll, 2500);
  return {
    /** The page opened another workspace in place. */
    follow(next: string) {
      ray = next;
      previous = undefined;
      state = undefined;
      host.hidden = true;
      void poll();
    },
  };
}
export function assignPicker(
  parent: HTMLElement,
  ray: string,
  id: string,
  token: () => string,
) {
  const host = document.createElement("div");
  host.className = "assign-picker";
  render(null, host);
  parent.prepend(host);
  // Drawn at once, idle until read: a late bar would push the answers down under a click.
  let current: State = { people: [], items: [], me: "" },
    loaded = false;
  function paint() {
    const { people, items, me } = current;
    if (!host.isConnected) {
      window.removeEventListener("assignment-pref", paint);
      return;
    }
    render(
      <>
        <label>
          Assign to{" "}
          <select
            aria-label="Assign to"
            onChange={(e: Event) => {
              const el = e.target as HTMLSelectElement;
              el.disabled = true;
              void load(el.value);
            }}
          >
            <option value="">Unassigned</option>
            {people.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.id === me ? " (you)" : ""}
              </option>
            ))}
          </select>
        </label>
        {sound(ray, me)}
      </>,
      host,
    );
    const field = host.querySelector("select")!;
    field.value = items.find((x) => x.id === id)?.to || "";
    field.disabled = !loaded;
    host.inert = !loaded;
  }
  async function load(to?: string) {
    try {
      const r = await fetch(url(ray), {
        cache: "no-store",
        ...(to === undefined
          ? {}
          : {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-decision-token": token(),
              },
              body: JSON.stringify({ id, to }),
            }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      current = data;
      loaded = true;
      paint();
      if (to !== undefined)
        window.dispatchEvent(new Event("assignment-changed"));
      else window.addEventListener("assignment-pref", paint);
    } catch (e) {
      host.textContent = String(e);
    }
  }
  paint();
  void load();
}
