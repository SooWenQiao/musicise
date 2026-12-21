import type { PitchFrame, PitchTrack } from '../domain/types';
import { highpass, mixToMono, resample } from './dsp';

/**
 * YIN fundamental-frequency estimator (de Cheveigné & Kawahara, 2002).
 * Deterministic, dependency-free and well suited to monophonic voice such as
 * humming, singing and whistling.
 */
export interface YinOptions {
  /** Analysis rate; input is resampled to this. 16 kHz covers voice comfortably. */
  analysisRate: number;
  minHz: number;
  maxHz: number;
  /** Integration window in samples at analysisRate. */
  windowSize: number;
  hopSec: number;
  /** YIN absolute threshold on the cumulative mean normalised difference. */
  threshold: number;
}

export const DEFAULT_YIN: YinOptions = {
  analysisRate: 16000,
  minHz: 65, // ~C2, below most hummed bass notes
  maxHz: 1600, // whistling reaches ~G6
  windowSize: 512,
  hopSec: 0.01,
  threshold: 0.15,
};

export function detectPitch(
  channels: Float32Array[],
  sampleRate: number,
  opts: Partial<YinOptions> = {},
): PitchTrack {
  const o = { ...DEFAULT_YIN, ...opts };
  const mono = mixToMono(channels);
  const sr = o.analysisRate;
  const x = highpass(resample(mono, sampleRate, sr), sr, 50);

  const W = o.windowSize;
  const tauMin = Math.max(2, Math.floor(sr / o.maxHz));
  const tauMax = Math.min(Math.ceil(sr / o.minHz), W);
  const hop = Math.max(1, Math.round(o.hopSec * sr));
  const frameLen = W + tauMax + 1;
  const frames: PitchFrame[] = [];
  const d = new Float32Array(tauMax + 2);

  for (let start = 0; start + frameLen <= x.length; start += hop) {
    let energy = 0;
    for (let i = 0; i < W; i++) energy += x[start + i] * x[start + i];
    const frameRms = Math.sqrt(energy / W);
    const time = (start + W / 2) / sr;

    if (frameRms < 1e-4) {
      frames.push({ time, f0: null, confidence: 0, rms: frameRms });
      continue;
    }

    // Difference function d(tau)
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const diff = x[start + i] - x[start + i + tau];
        sum += diff * diff;
      }
      d[tau] = sum;
    }
    // Cumulative mean normalised difference d'(tau)
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      running += d[tau];
      d[tau] = running > 0 ? (d[tau] * tau) / running : 1;
    }
    // Absolute threshold: first dip below threshold, then walk to its local minimum
    let tauEst = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (d[tau] < o.threshold) {
        while (tau + 1 <= tauMax && d[tau + 1] < d[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    // Fallback: global minimum (low confidence, may be rejected later)
    if (tauEst < 0) {
      let best = tauMin;
      for (let tau = tauMin + 1; tau <= tauMax; tau++) if (d[tau] < d[best]) best = tau;
      tauEst = best;
    }
    const aperiodicity = d[tauEst];
    // Parabolic interpolation for sub-sample accuracy
    let refined = tauEst;
    if (tauEst > 1 && tauEst < tauMax) {
      const a = d[tauEst - 1];
      const b = d[tauEst];
      const c = d[tauEst + 1];
      const denom = a + c - 2 * b;
      if (denom !== 0) refined = tauEst + (a - c) / (2 * denom);
    }
    const confidence = Math.max(0, Math.min(1, 1 - aperiodicity));
    const f0 = sr / refined;
    frames.push({
      time,
      f0: f0 >= o.minHz && f0 <= o.maxHz ? f0 : null,
      confidence,
      rms: frameRms,
    });
  }
  return { hopSec: hop / sr, frames };
}
