import { useEffect, useRef } from 'react';
import type { ExerciseRoutine, RhythmMap } from '../../domain/types';
import { sectionAt } from '../../exercise/session';

/**
 * Falling-cue lanes drawn on a canvas. The position comes from the audio clock
 * every frame (getPos), so the visuals never drift from the music.
 */
export function ExerciseStage({ routine, map, beats, getPos, lookahead }: { routine: ExerciseRoutine; map: RhythmMap; beats: number[]; getPos: () => number; lookahead: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d')!;
    let raf = 0;
    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const laneIndex = new Map(routine.lanes.map((l, i) => [l.id, i]));

    const draw = () => {
      const pos = getPos();
      const n = routine.lanes.length;
      const pad = 14;
      const laneW = (w - pad * 2) / n;
      const judgeY = h * 0.84;
      const yOf = (t: number) => judgeY - ((t - pos) / lookahead) * judgeY;

      g.clearRect(0, 0, w, h);
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#120f2e');
      bg.addColorStop(1, '#1b1446');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      routine.lanes.forEach((lane, i) => {
        const x = pad + i * laneW;
        const grad = g.createLinearGradient(0, 0, 0, judgeY);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, hexA(lane.color, 0.14));
        g.fillStyle = grad;
        g.fillRect(x + 3, 0, laneW - 6, judgeY);
        g.strokeStyle = hexA(lane.color, 0.45);
        g.lineWidth = 1.5;
        g.strokeRect(x + 3, -2, laneW - 6, judgeY + 2);
      });

      // Beat lines
      g.lineWidth = 1;
      for (const b of beats) {
        if (b < pos - 0.2 || b > pos + lookahead) continue;
        const y = yOf(b);
        g.strokeStyle = 'rgba(255,255,255,0.07)';
        g.beginPath();
        g.moveTo(pad, y);
        g.lineTo(w - pad, y);
        g.stroke();
      }

      // Cues
      for (const e of map.events) {
        if (e.time + e.duration < pos - 0.35 || e.time > pos + lookahead) continue;
        const lanesIdx = e.lanes.map((l) => laneIndex.get(l) ?? 0);
        const y = yOf(e.time);
        const passed = e.time + e.duration < pos;
        lanesIdx.forEach((li) => {
          const lane = routine.lanes[li];
          const x = pad + li * laneW + laneW * 0.12;
          const bw = laneW * 0.76;
          if (e.duration > 0) {
            const yEnd = yOf(e.time + e.duration);
            const top = Math.max(-10, yEnd);
            const bottom = Math.min(judgeY, y);
            if (bottom > top) {
              g.fillStyle = hexA(lane.color, passed ? 0.12 : 0.35);
              roundRect(g, x + bw * 0.25, top, bw * 0.5, bottom - top, 8);
              g.fill();
            }
          }
          if (y <= judgeY + 20) {
            g.shadowColor = lane.color;
            g.shadowBlur = passed ? 0 : 16;
            g.fillStyle = passed ? hexA(lane.color, 0.25) : lane.color;
            roundRect(g, x, y - 11, bw, 22, 8);
            g.fill();
            g.shadowBlur = 0;
            g.fillStyle = 'rgba(20,16,46,0.75)';
            g.fillRect(x + bw / 2 - 12, y - 1.5, 24, 3);
          }
        });
        if (lanesIdx.length > 1 && y <= judgeY + 20) {
          const xs = lanesIdx.map((li) => pad + li * laneW + laneW / 2);
          g.strokeStyle = 'rgba(255,255,255,0.65)';
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(Math.min(...xs) + laneW * 0.38, y);
          g.lineTo(Math.max(...xs) - laneW * 0.38, y);
          g.stroke();
        }
        // Hit flash at the line
        const since = pos - e.time;
        if (since >= 0 && since < 0.28) {
          lanesIdx.forEach((li) => {
            const lane = routine.lanes[li];
            const cx = pad + li * laneW + laneW / 2;
            g.fillStyle = hexA(lane.color, 0.5 * (1 - since / 0.28));
            g.beginPath();
            g.ellipse(cx, judgeY, laneW * 0.45 * (0.6 + since * 2), 16 + since * 40, 0, 0, Math.PI * 2);
            g.fill();
          });
        }
      }

      // Judgement line + lane labels
      g.shadowColor = '#ffd84d';
      g.shadowBlur = 14;
      g.strokeStyle = '#ffd84d';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(4, judgeY);
      g.lineTo(w - 4, judgeY);
      g.stroke();
      g.shadowBlur = 0;
      routine.lanes.forEach((lane, i) => {
        const x = pad + i * laneW;
        g.strokeStyle = lane.color;
        g.lineWidth = 2;
        roundRect(g, x + 8, judgeY + 10, laneW - 16, h - judgeY - 18, 8);
        g.stroke();
        g.fillStyle = lane.color;
        g.font = '700 15px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(lane.label, x + laneW / 2, judgeY + 10 + (h - judgeY - 18) / 2);
      });

      // Rest overlay
      const sec = sectionAt(map, pos);
      if (sec?.kind === 'rest') {
        g.fillStyle = 'rgba(15,13,36,0.55)';
        g.fillRect(0, 0, w, judgeY);
        g.fillStyle = '#f3f1ff';
        g.textAlign = 'center';
        g.font = '800 30px system-ui, sans-serif';
        g.fillText('Rest', w / 2, judgeY * 0.42);
        g.font = '600 18px system-ui, sans-serif';
        g.fillStyle = '#b2acd9';
        g.fillText(`Breathe · ${Math.ceil(sec.end - pos)}s`, w / 2, judgeY * 0.42 + 34);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [routine, map, beats, getPos, lookahead]);

  return <canvas ref={ref} className="stage" aria-label="Movement lanes" />;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
