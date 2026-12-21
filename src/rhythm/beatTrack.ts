import type { BeatMap, TempoMap, TempoSegment } from '../domain/types';
import { mixToMono, resample } from '../music/dsp';
import { median } from '../music/pitchMath';

/**
 * Beat tracking for imported songs (no external services, deterministic):
 *  1. Onset strength: log-magnitude spectral flux at ~86 frames/s.
 *  2. Global tempo: autocorrelation of the onset envelope with a perceptual
 *     prior around 120 BPM.
 *  3. Beat times: dynamic programming (Ellis, 2007) that trades onset strength
 *     against regular spacing. It follows gradual and sudden tempo changes
 *     because it only constrains neighbouring beats.
 *  4. Downbeats: the 4/4 phase whose beats carry the most onset energy.
 */
export interface BeatTrackResult {
  bpm: number;
  beats: BeatMap;
  tempo: TempoMap;
  /** 0..1, how periodic the music is. Low values: show a warning. */
  confidence: number;
}

const SR = 11025;
const FRAME = 512;
const HOP = 128;
export const FRAME_RATE = SR / HOP;
/** Log-spaced band edges (FFT bins) for the onset function. */
const BANDS = (() => {
  const edges = [1];
  for (let k = 1; k <= 12; k++) edges.push(Math.max(edges[k - 1] + 1, Math.round(Math.pow(FRAME / 2, k / 12))));
  return edges;
})();

export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j];
        const ai = im[i + j];
        const br = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const bi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ar + br;
        im[i + j] = ai + bi;
        re[i + j + len / 2] = ar - br;
        im[i + j + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export function onsetEnvelope(channels: Float32Array[], sampleRate: number): Float32Array {
  return onsetEnvelopeFromSignal(resample(mixToMono(channels), sampleRate, SR));
}

function onsetEnvelopeFromSignal(x: Float32Array): Float32Array {
  const frames = Math.max(0, Math.floor((x.length - FRAME) / HOP) + 1);
  const env = new Float32Array(frames);
  const win = new Float64Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  const bins = FRAME / 2;
  let prev = new Float64Array(bins);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  for (let f = 0; f < frames; f++) {
    const o = f * HOP;
    for (let i = 0; i < FRAME; i++) {
      re[i] = x[o + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    const mag = new Float64Array(bins);
    for (let b = 1; b < bins; b++) mag[b] = Math.log1p(1000 * Math.hypot(re[b], im[b]));
    // Flux per log-spaced band, so bass onsets (kicks) count as much as
    // broadband noise like hi-hats, which otherwise dominate by bin count.
    let flux = 0;
    for (let k = 0; k < BANDS.length - 1; k++) {
      let d = 0;
      for (let b = BANDS[k]; b < BANDS[k + 1]; b++) d += Math.max(0, mag[b] - prev[b]);
      flux += d / (BANDS[k + 1] - BANDS[k]);
    }
    env[f] = f === 0 ? 0 : flux;
    prev = mag;
  }
  // Remove slow trend (local mean over ~0.5 s), half-wave rectify, normalise
  const w = Math.round(FRAME_RATE * 0.25);
  const out = new Float32Array(frames);
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(frames - 1, i + w); j++) {
      s += env[j];
      n++;
    }
    out[i] = Math.max(0, env[i] - s / n);
    peak = Math.max(peak, out[i]);
  }
  if (peak > 0) for (let i = 0; i < frames; i++) out[i] /= peak;
  return out;
}

/** Returns beat period in frames and a periodicity confidence. */
export function estimatePeriod(env: Float32Array, minBpm = 60, maxBpm = 190, centreBpm = 120, widthOctaves = 0.9, alwaysHarmonic = false): { period: number; confidence: number } {
  const minLag = Math.floor((60 / maxBpm) * FRAME_RATE);
  const maxLag = Math.ceil((60 / minBpm) * FRAME_RATE);
  const n = env.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += env[i] * env[i];
  const ac = new Float64Array(maxLag * 2 + 2);
  for (let lag = minLag - 1; lag <= maxLag * 2 + 1; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += env[i] * env[i + lag];
    ac[lag] = s / Math.max(1, n - lag);
  }
  let best = minLag;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * FRAME_RATE) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / centreBpm) / widthOctaves) ** 2);
    // Reward lags whose double is also periodic (helps choose the beat over the 8th note)
    const harmonic = alwaysHarmonic || lag * 2 <= maxLag + 1 ? 0.5 * ac[lag * 2] : 0;
    const score = (ac[lag] + harmonic) * prior;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  // Parabolic refinement
  const a = ac[best - 1];
  const b = ac[best];
  const c = ac[best + 1];
  const den = a - 2 * b + c;
  const period = den < 0 ? best + (0.5 * (a - c)) / den : best;
  const confidence = energy > 0 ? Math.min(1, Math.max(0, ac[best] / (energy / n))) : 0;
  return { period, confidence };
}

/** `period` may be a constant or a per-frame local beat period (in frames). */
export function trackBeatsFromEnvelope(env: Float32Array, period: number | Float64Array, tightness = 100): number[] {
  const n = env.length;
  if (n === 0) return [];
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const periodAt = (t: number) => (typeof period === 'number' ? period : period[Math.min(period.length - 1, t)]);
  for (let t = 0; t < n; t++) {
    const P = periodAt(t);
    const lo = Math.round(P / 2);
    const hi = Math.round(P * 2);
    let best = 0;
    let arg = -1;
    for (let p = t - hi; p <= t - lo; p++) {
      if (p < 0) continue;
      const pen = Math.log((t - p) / P);
      const v = score[p] - tightness * pen * pen;
      if (arg < 0 || v > best) {
        best = v;
        arg = p;
      }
    }
    score[t] = env[t] + (arg >= 0 ? Math.max(0, best) : 0);
    back[t] = arg >= 0 && best > 0 ? arg : -1;
  }
  // Start backtrace from the best-scoring frame within the last period
  let end = n - 1;
  for (let t = Math.max(0, n - Math.round(periodAt(n - 1))); t < n; t++) if (score[t] > score[end]) end = t;
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]) {
    beats.push(t);
    if (back[t] < 0) break;
  }
  return beats.reverse();
}

/** Group beat intervals into tempo segments (new segment after a sustained >4 % change). */
export function tempoSegmentsFromBeats(beatTimes: number[]): TempoSegment[] {
  if (beatTimes.length < 3) return [{ startSec: 0, bpm: 120 }];
  const ibis = beatTimes.slice(1).map((t, i) => t - beatTimes[i]);
  const smooth = ibis.map((_, i) => median(ibis.slice(Math.max(0, i - 3), i + 4)));
  const segs: TempoSegment[] = [{ startSec: 0, bpm: round1(60 / smooth[0]) }];
  for (let i = 1; i < smooth.length; i++) {
    const bpm = 60 / smooth[i];
    const cur = segs[segs.length - 1].bpm;
    if (Math.abs(bpm - cur) / cur > 0.04) {
      // Require the new tempo to persist for 6 beats
      const ahead = smooth.slice(i, i + 6).map((d) => 60 / d);
      if (ahead.length >= 6 && ahead.every((b) => Math.abs(b - bpm) / bpm < 0.04)) segs.push({ startSec: round3(beatTimes[i]), bpm: round1(median(ahead)) });
    }
  }
  return segs;
}

/**
 * Local beat period per frame from 8 s windows (2 s hop), so the beat tracker
 * can follow tempo changes. Each window prefers periods near the global one
 * to avoid half/double-tempo flips.
 */
export function localPeriods(env: Float32Array, globalPeriod: number): Float64Array {
  const win = Math.round(8 * FRAME_RATE);
  const hop = Math.round(2 * FRAME_RATE);
  const n = env.length;
  const out = new Float64Array(n).fill(globalPeriod);
  if (n < win * 1.5) return out;
  const centres: number[] = [];
  const periods: number[] = [];
  const globalBpm = (60 * FRAME_RATE) / globalPeriod;
  for (let s = 0; s + win <= n; s += hop) {
    const { period } = estimatePeriod(env.subarray(s, s + win), 60, 190, globalBpm, 0.5, true);
    centres.push(s + win / 2);
    periods.push(period);
  }
  const smooth = periods.map((_, i) => median(periods.slice(Math.max(0, i - 1), i + 2)));
  for (let t = 0; t < n; t++) {
    let j = 0;
    while (j < centres.length - 1 && centres[j + 1] < t) j++;
    if (t <= centres[0]) out[t] = smooth[0];
    else if (j >= centres.length - 1) out[t] = smooth[smooth.length - 1];
    else {
      const a = (t - centres[j]) / (centres[j + 1] - centres[j]);
      out[t] = smooth[j] * (1 - a) + smooth[j + 1] * a;
    }
  }
  return out;
}

export function trackBeats(channels: Float32Array[], sampleRate: number): BeatTrackResult {
  const x = resample(mixToMono(channels), sampleRate, SR);
  const env = onsetEnvelopeFromSignal(x);
  if (env.length < FRAME_RATE * 2) throw new Error('This song is too short to find a beat (needs at least 2 seconds).');
  let total = 0;
  for (const v of env) total += v;
  if (total === 0) throw new Error('This file seems to be silent.');
  const { period, confidence } = estimatePeriod(env);
  const frames = trackBeatsFromEnvelope(env, localPeriods(env, period));
  const beats = frames.map((f) => round3((f * HOP + FRAME / 2) / SR));
  // Downbeat phase: which of the 4 positions carries the most low-frequency
  // energy just after the beat (kick drums and bass notes tend to land on "1").
  const low = lowpassEnergy(x);
  const phaseScore = [0, 0, 0, 0];
  frames.forEach((f, i) => {
    const s = f * HOP + FRAME / 2;
    let e = 0;
    for (let k = s; k < Math.min(low.length, s + 0.08 * SR); k++) e += low[k];
    phaseScore[i % 4] += e;
  });
  const phase = phaseScore.indexOf(Math.max(...phaseScore));
  const downbeats = beats.filter((_, i) => i % 4 === phase);
  const segments = tempoSegmentsFromBeats(beats);
  const bpm = round1((60 * FRAME_RATE) / period);
  return {
    bpm,
    beats: { beats, downbeats },
    tempo: { segments, timeSignature: { numerator: 4, denominator: 4 }, offsetSec: downbeats[0] ?? 0 },
    confidence,
  };
}

/** Squared output of a simple 2-pole low-pass at ~150 Hz. */
function lowpassEnergy(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length);
  const a = Math.exp((-2 * Math.PI * 150) / SR);
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    y1 = (1 - a) * x[i] + a * y1;
    y2 = (1 - a) * y1 + a * y2;
    out[i] = y2 * y2;
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
