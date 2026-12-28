/** The personal agent's living shape: fine rings, like those of a tree. The person's voice enters at the edge and travels
 * inward, the agent's leaves the centre and travels outward. Both are measured loudness; without sound the rings only drift. */
export type VoiceMode = "off" | "listening" | "thinking" | "speaking";
/** Loudness from 0 to 1 of the person and of the agent at this moment. */
export type VoiceLevels = { you: number; agent: number };

const RINGS = 34,
  POINTS = 144,
  /** Milliseconds a sound takes from one ring to the next. */
  STEP = 42;

const within = (value: number) => Math.min(1, Math.max(0, value || 0));
/** The root mean square of a piece of sound as loudness: quiet speech starts to show, a loud voice reaches 1. */
export const loudness = (rms: number) =>
  rms > 0 ? within((20 * Math.log10(rms) + 50) / 35) : 0;

type Rgb = [number, number, number];
function rgb(hex: string): Rgb {
  let h = hex.trim().replace("#", "");
  if (h.length < 6) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isNaN(n) ? [128, 128, 128] : [n >> 16, (n >> 8) & 255, n & 255];
}
const ink = (from: Rgb, to: Rgb, share: number, alpha: number) =>
  `rgba(${from.map((c, i) => Math.round(c + (to[i]! - c) * share)).join(",")},${alpha.toFixed(3)})`;

export function mountVoiceShape(
  canvas: HTMLCanvasElement,
  levels: () => VoiceLevels,
) {
  const pen = canvas.getContext("2d")!,
    still = matchMedia("(prefers-reduced-motion: reduce)"),
    heard = new Float32Array(RINGS + 1),
    said = new Float32Array(RINGS + 1),
    now: VoiceLevels = { you: 0, agent: 0 };
  let mode: VoiceMode = "off",
    shown = false,
    frame = 0,
    previous = 0,
    since = 0,
    turn = 0,
    coloured = -1e9;
  let colours: Record<"rest" | "text" | "you" | "agent", Rgb>;

  function readColours(at: number) {
    // A theme can change while the shape is on screen.
    if (at - coloured < 500) return;
    coloured = at;
    const style = getComputedStyle(canvas),
      of = (name: string) => rgb(style.getPropertyValue(name));
    colours = {
      rest: of("--mute"),
      text: of("--text"),
      you: of("--done"),
      agent: of("--busy"),
    };
  }
  /** The sound that has reached a ring, between two steps. */
  function at(ring: number, part: number): VoiceLevels {
    const mix = (a: number, b: number) => a + (b - a) * part;
    return {
      you: mix(heard[ring]!, heard[ring + 1]!),
      agent: mix(said[ring + 1]!, said[ring]!),
    };
  }
  function draw(time: number) {
    const size = canvas.clientWidth,
      dots = Math.min(2, devicePixelRatio || 1);
    if (!size) return;
    if (canvas.width !== Math.round(size * dots))
      canvas.width = canvas.height = Math.round(size * dots);
    readColours(time);
    pen.setTransform(dots, 0, 0, dots, 0, 0);
    pen.clearRect(0, 0, size, size);
    pen.lineJoin = "round";
    const R = size / 2,
      t = still.matches ? 0 : time / 1000,
      part = since / STEP;
    let waiting: CanvasGradient | undefined;
    if (mode === "thinking") {
      waiting = pen.createConicGradient(t * 1.5, R, R);
      waiting.addColorStop(0, ink(colours.rest, colours.text, 0, 0.22));
      waiting.addColorStop(0.55, ink(colours.rest, colours.text, 0.2, 0.35));
      waiting.addColorStop(0.97, ink(colours.rest, colours.text, 1, 1));
      waiting.addColorStop(1, ink(colours.rest, colours.text, 0, 0.22));
    }
    // Rings closer than this blur into a pattern, so a small shape has fewer.
    const skip = Math.ceil(4.5 / dots / ((R * 0.53) / (RINGS - 1)));
    for (let i = 0; i < RINGS; i += skip) {
      const far = i / (RINGS - 1);
      let { you, agent } = at(i, part);
      // Without motion the rings light up like a meter instead of moving.
      if (still.matches) {
        you = now.you > 1 - far ? 0.6 : 0;
        agent = now.agent > far ? 0.6 : 0;
      }
      const loud = Math.max(you, agent),
        base = R * (0.29 + 0.53 * far),
        own = agent > you ? colours.agent : colours.you,
        accent =
          mode === "speaking"
            ? colours.agent
            : mode === "listening"
              ? colours.you
              : own;
      pen.beginPath();
      for (let k = 0; k <= POINTS; k++) {
        const a = (k / POINTS) * Math.PI * 2;
        let r =
          base +
          R *
            0.02 *
            (0.3 + far) *
            (Math.sin(2 * a + t * 0.33 + i * 0.13) +
              0.8 * Math.sin(3 * a - t * 0.27 + i * 0.09 + 1));
        if (!still.matches) {
          r -= R * 0.06 * you * (1 + 0.9 * Math.sin(9 * a + i * 0.42 + turn));
          r += R * 0.075 * agent * (1 + 0.7 * Math.sin(5 * a - i * 0.3 + turn));
        }
        const x = R + r * Math.cos(a),
          y = R + r * Math.sin(a);
        if (k) pen.lineTo(x, y);
        else pen.moveTo(x, y);
      }
      pen.closePath();
      pen.lineWidth = Math.max(1, size / 480) * (1 + 1.3 * loud);
      pen.strokeStyle =
        waiting && loud < 0.05
          ? waiting
          : ink(
              colours.rest,
              accent,
              within((mode === "off" ? 0 : 0.55) + loud * 1.5),
              within(0.42 + 0.2 * Math.sin(far * Math.PI) + loud),
            );
      pen.stroke();
    }
  }
  function tick(time: number) {
    const past = Math.min(100, time - previous);
    previous = time;
    const goal = levels();
    for (const who of ["you", "agent"] as const) {
      const to = within(goal[who]);
      now[who] +=
        (to - now[who]) * (1 - Math.exp(-past / (to > now[who] ? 45 : 160)));
    }
    // The ripples turn with the sound, so in silence they stand.
    turn += ((now.you + now.agent) * past) / 180;
    for (since += past; since >= STEP; since -= STEP) {
      heard.copyWithin(0, 1);
      heard[RINGS] = now.you;
      said.copyWithin(1, 0);
      said[0] = now.agent;
    }
    draw(time);
    frame = requestAnimationFrame(tick);
  }
  function visible(on: boolean) {
    if (on === shown) return;
    shown = on;
    cancelAnimationFrame(frame);
    if (!on) return;
    coloured = -1e9;
    previous = performance.now();
    frame = requestAnimationFrame(tick);
  }
  return {
    visible,
    mode(next: VoiceMode) {
      mode = next;
    },
  };
}
