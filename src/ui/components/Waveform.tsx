import { useEffect, useRef } from 'react';
import { waveformPeaks } from '../../music/dsp';

export function Waveform({ buffer, progress = 0, height = 96 }: { buffer: AudioBuffer; progress?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    c.width = w * dpr;
    c.height = height * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const buckets = Math.max(10, Math.floor(w / 3));
    const peaks = waveformPeaks(buffer.getChannelData(0), buckets);
    let max = 0.01;
    for (const v of peaks) max = Math.max(max, Math.abs(v));
    const mid = height / 2;
    for (let b = 0; b < buckets; b++) {
      const x = b * 3;
      const lo = (peaks[b * 2] / max) * mid * 0.95;
      const hi = (peaks[b * 2 + 1] / max) * mid * 0.95;
      g.fillStyle = b / buckets < progress ? '#ff7ab8' : '#5b4fa8';
      g.fillRect(x, mid - hi, 2, Math.max(1, hi - lo));
    }
  }, [buffer, progress, height]);
  return <canvas ref={ref} className="waveform" style={{ height }} aria-label="Recording waveform" />;
}
