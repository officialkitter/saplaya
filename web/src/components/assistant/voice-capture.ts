/**
 * Records one spoken sentence and stops by itself when the person stops talking.
 * The result is 16 kHz mono WAV, small enough to send quickly and readable by the transcriber in
 * any language (a browser's own speech recognition only understands one chosen language).
 */

export type CaptureResult = { audio: Blob; seconds: number } | null;

type Options = {
  /** 0 to 1, for the moving orb. */
  onLevel?: (level: number) => void;
  /** Called once speech starts. */
  onSpeech?: () => void;
  /** Cancels and throws the recording away. */
  signal?: AbortSignal;
  /** Ends the recording now and keeps it (the person tapped stop). */
  endSignal?: AbortSignal;
  /** Silence after speech that ends the sentence. */
  silenceMs?: number;
  /** Give up when nobody speaks for this long. */
  waitMs?: number;
  maxMs?: number;
};

const TARGET_RATE = 16_000;

export function canCapture() {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  return typeof navigator.mediaDevices?.getUserMedia === 'function' && !!(w.AudioContext || w.webkitAudioContext);
}

function downsample(chunks: Float32Array[], rate: number) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const input = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) { input.set(chunk, offset); offset += chunk.length; }
  if (rate === TARGET_RATE) return input;
  const ratio = rate / TARGET_RATE;
  const output = new Float32Array(Math.floor(length / ratio));
  for (let i = 0; i < output.length; i += 1) {
    // Average the samples that fall into each output sample (a simple low-pass).
    const start = Math.floor(i * ratio);
    const end = Math.min(length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j];
    output[i] = sum / Math.max(1, end - start);
  }
  return output;
}

function wav(samples: Float32Array) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i += 1) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function captureUtterance({ onLevel, onSpeech, signal, endSignal, silenceMs = 900, waitMs = 7000, maxMs = 25_000 }: Options = {}): Promise<CaptureResult> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const AudioContextClass = (window as any).AudioContext ?? (window as any).webkitAudioContext;
  const context: AudioContext = new AudioContextClass();
  if (context.state === 'suspended') await context.resume().catch(() => {});
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const started = performance.now();
  let noise = 0.01;
  let calibrated = 0;
  let speechAt = 0;
  let lastVoice = 0;
  let voicedMs = 0;

  return new Promise<CaptureResult>((resolve) => {
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
      onLevel?.(0);
      // Too little speech to be a request (a cough or a click).
      if (!keep || !speechAt || voicedMs < 250) return resolve(null);
      const samples = downsample(chunks, context.sampleRate);
      resolve({ audio: wav(samples), seconds: samples.length / TARGET_RATE });
    };
    signal?.addEventListener('abort', () => finish(false), { once: true });
    endSignal?.addEventListener('abort', () => finish(true), { once: true });

    processor.onaudioprocess = (event) => {
      const data = event.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(data));
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      const now = performance.now();
      const frameMs = (data.length / context.sampleRate) * 1000;
      // The first ~250 ms set the room's noise level.
      if (calibrated < 3) { noise = calibrated === 0 ? rms : (noise + rms) / 2; calibrated += 1; }
      const threshold = Math.max(0.015, noise * 2.6);
      onLevel?.(Math.min(1, rms / (threshold * 4)));
      if (rms > threshold) {
        if (!speechAt) { speechAt = now; onSpeech?.(); }
        lastVoice = now;
        voicedMs += frameMs;
      } else if (!speechAt) {
        // Slowly follow the background while nobody speaks.
        noise = noise * 0.95 + rms * 0.05;
      }
      // Keep a little audio before speech starts, drop the long silence.
      if (!speechAt && chunks.length > 6) chunks.shift();
      if (speechAt && now - lastVoice > silenceMs) finish(true);
      else if (!speechAt && now - started > waitMs) finish(false);
      else if (now - started > maxMs) finish(true);
    };
    source.connect(processor);
    // Some browsers only run the processor when it is connected to the output; it outputs silence.
    processor.connect(context.destination);
  });
}
