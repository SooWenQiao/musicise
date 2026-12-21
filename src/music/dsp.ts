/** Small, dependency-free DSP helpers. All functions are pure. */

/** Average all channels into one. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i];
  const k = 1 / channels.length;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/**
 * Resample with a windowed-sinc low-pass (anti-aliasing) followed by linear
 * interpolation. Good enough for pitch analysis of voice; not a mastering-grade
 * resampler.
 */
export function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  let src = input;
  if (toRate < fromRate) {
    const cutoff = (0.45 * toRate) / fromRate; // normalised to fromRate
    src = firLowpass(input, cutoff, 63);
  }
  const ratio = fromRate / toRate;
  const outLen = Math.floor(src.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const frac = x - i0;
    const a = src[i0] ?? 0;
    const b = src[i0 + 1] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/** Windowed-sinc FIR low-pass. cutoff is a fraction of the sample rate (0..0.5). */
export function firLowpass(input: Float32Array, cutoff: number, taps: number): Float32Array {
  const h = new Float32Array(taps);
  const m = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - m;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  const out = new Float32Array(input.length);
  for (let n = 0; n < input.length; n++) {
    let acc = 0;
    const start = n - m;
    for (let k = 0; k < taps; k++) {
      const idx = start + k;
      if (idx >= 0 && idx < input.length) acc += h[k] * input[idx];
    }
    out[n] = acc;
  }
  return out;
}

/** Simple one-pole DC-blocking high-pass (removes rumble / offset). */
export function highpass(input: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const a = rc / (rc + dt);
  const out = new Float32Array(input.length);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < input.length; i++) {
    const y = a * (prevY + input[i] - prevX);
    out[i] = y;
    prevX = input[i];
    prevY = y;
  }
  return out;
}

export function rms(buf: Float32Array, start = 0, end = buf.length): number {
  let s = 0;
  const n = Math.max(1, end - start);
  for (let i = start; i < end; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / n);
}

/** Peak-per-bucket summary for drawing waveforms. Returns [min,max] pairs. */
export function waveformPeaks(samples: Float32Array, buckets: number): Float32Array {
  const out = new Float32Array(buckets * 2);
  const size = samples.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * size);
    const e = Math.max(s + 1, Math.floor((b + 1) * size));
    let lo = 0;
    let hi = 0;
    for (let i = s; i < e && i < samples.length; i++) {
      const v = samples[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out[b * 2] = lo;
    out[b * 2 + 1] = hi;
  }
  return out;
}
