/** The microphone as 16-bit mono PCM in pieces of about an eighth of a second. */
const WORKLET = `registerProcessor('pcm16', class extends AudioWorkletProcessor {
  constructor() { super(); this.piece = new Int16Array(2048); this.n = 0; }
  process(inputs) {
    const channel = inputs[0][0];
    if (channel) for (const x of channel) {
      const v = Math.max(-1, Math.min(1, x));
      this.piece[this.n++] = v < 0 ? v * 32768 : v * 32767;
      if (this.n === this.piece.length) { this.port.postMessage(this.piece.slice().buffer); this.n = 0; }
    }
    return true;
  }
})`;

export type Microphone = {
  rate: number;
  /** Root mean square of the last moment of sound; 0 once closed. */
  level(): number;
  close(): void;
};

/** Call it inside the press of the button: phones give the microphone and sound only there. */
export async function openMicrophone(
  heard: (pcm: Uint8Array) => void,
  lost: () => void,
): Promise<Microphone> {
  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 16000 });
  } catch {
    context = new AudioContext();
  }
  void context.resume().catch(() => {});
  let stream: MediaStream | undefined,
    open = true;
  const close = () => {
    open = false;
    stream?.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => {});
  };
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    let source: MediaStreamAudioSourceNode;
    try {
      source = context.createMediaStreamSource(stream);
    } catch {
      // Some browsers cannot join a 16 kHz context to a microphone of another rate.
      void context.close().catch(() => {});
      context = new AudioContext();
      source = context.createMediaStreamSource(stream);
    }
    const now = context;
    now.onstatechange = () => {
      if (now.state !== "closed" && now.state !== "running")
        void now.resume().catch(() => {});
    };
    void now.resume().catch(() => {});
    const address = URL.createObjectURL(
      new Blob([WORKLET], { type: "text/javascript" }),
    );
    try {
      await now.audioWorklet.addModule(address);
    } finally {
      URL.revokeObjectURL(address);
    }
    const node = new AudioWorkletNode(now, "pcm16", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    node.port.onmessage = (event) => heard(new Uint8Array(event.data));
    const mute = now.createGain();
    mute.gain.value = 0;
    const meter = now.createAnalyser();
    meter.fftSize = 1024;
    const wave = new Float32Array(meter.fftSize);
    source.connect(meter).connect(node).connect(mute).connect(now.destination);
    for (const track of stream.getTracks())
      track.addEventListener("ended", lost);
    return {
      rate: now.sampleRate,
      level() {
        if (!open) return 0;
        meter.getFloatTimeDomainData(wave);
        return Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
