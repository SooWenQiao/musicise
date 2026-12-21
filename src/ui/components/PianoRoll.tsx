import { useEffect, useMemo, useRef, useState } from 'react';
import type { MusicalNote, PitchTrack, TempoMap } from '../../domain/types';
import { isBlackKey, noteName, hzToMidi } from '../../music/pitchMath';
import { beatMapFromTempo, bpmAt } from '../../music/tempo';
import { moveNote, resizeNote, MIN_DURATION } from '../../composition/editing';
import { pitchColor } from './colors';

/**
 * Beginner-friendly note editor: notes are coloured blocks on a grid, higher
 * blocks are higher notes, longer blocks last longer. Drag to move, drag the
 * right edge to lengthen, double-click empty space to add.
 */
export interface PianoRollProps {
  notes: MusicalNote[];
  tempo: TempoMap;
  pitchTrack?: PitchTrack;
  showVoice: boolean;
  snap: boolean;
  pxPerSec: number;
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onCommit: (notes: MusicalNote[]) => void;
  onAdd: (pitch: number, start: number, duration: number) => void;
  onPreview: (pitch: number) => void;
  onSeek: (sec: number) => void;
  /** Called every animation frame; returns the playhead position or null when idle. */
  getPlayhead: () => number | null;
  following: boolean;
}

const ROW = 18;
const KEYS_W = 52;
const RULER = 24;

type Drag = { id: string; mode: 'move' | 'resize'; x0: number; y0: number; start0: number; pitch0: number; dur0: number; moved: boolean };

export function PianoRoll(p: PianoRollProps) {
  const [live, setLive] = useState<MusicalNote[] | null>(null);
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<SVGLineElement>(null);
  const notes = live ?? p.notes;

  const voiceCurve = useMemo(() => {
    if (!p.pitchTrack) return [] as Array<Array<[number, number]>>;
    const segs: Array<Array<[number, number]>> = [];
    let cur: Array<[number, number]> = [];
    for (const f of p.pitchTrack.frames) {
      if (f.f0 !== null && f.confidence > 0.75) cur.push([f.time, hzToMidi(f.f0)]);
      else if (cur.length) {
        segs.push(cur);
        cur = [];
      }
    }
    if (cur.length) segs.push(cur);
    return segs.filter((s) => s.length > 3);
  }, [p.pitchTrack]);

  const { lo, hi, duration } = useMemo(() => {
    const pitches = p.notes.map((n) => n.pitch);
    let lo = pitches.length ? Math.min(...pitches) - 5 : 55;
    let hi = pitches.length ? Math.max(...pitches) + 5 : 79;
    if (hi - lo < 24) {
      const mid = Math.round((hi + lo) / 2);
      lo = mid - 12;
      hi = mid + 12;
    }
    const end = Math.max(4, ...p.notes.map((n) => n.start + n.duration), p.pitchTrack?.frames.at(-1)?.time ?? 0);
    return { lo: Math.max(21, lo), hi: Math.min(108, hi), duration: end + 3 };
    // Range only grows from committed notes so the grid does not jump mid-drag.
  }, [p.notes, p.pitchTrack]);

  const width = duration * p.pxPerSec;
  const rows = hi - lo + 1;
  const height = RULER + rows * ROW;
  const yOf = (pitch: number) => RULER + (hi - pitch) * ROW;
  const xOf = (t: number) => t * p.pxPerSec;
  const beats = useMemo(() => beatMapFromTempo(p.tempo, duration), [p.tempo, duration]);
  const downbeats = useMemo(() => new Set(beats.downbeats), [beats]);

  const snapTime = (t: number) => {
    if (!p.snap) return Math.max(0, t);
    const step = 60 / bpmAt(p.tempo, t) / 2;
    return Math.max(0, p.tempo.offsetSec + Math.round((t - p.tempo.offsetSec) / step) * step);
  };

  // Playhead animation without React re-renders
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const pos = p.getPlayhead();
      const line = playheadRef.current;
      if (line) {
        if (pos === null) line.style.display = 'none';
        else {
          line.style.display = '';
          const x = xOf(pos);
          line.setAttribute('x1', String(x));
          line.setAttribute('x2', String(x));
          const w = wrapRef.current;
          if (p.following && w && (x < w.scrollLeft || x > w.scrollLeft + w.clientWidth - KEYS_W - 40)) w.scrollLeft = Math.max(0, x - 80);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  // Start scrolled to the melody's vertical centre
  useEffect(() => {
    const w = wrapRef.current;
    if (!w || !p.notes.length) return;
    const avg = p.notes.reduce((s, n) => s + n.pitch, 0) / p.notes.length;
    w.scrollTop = Math.max(0, yOf(avg) - w.clientHeight / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pointFromEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function onNoteDown(e: React.PointerEvent, n: MusicalNote) {
    e.stopPropagation();
    const { x, y } = pointFromEvent(e);
    const right = xOf(n.start + n.duration);
    const mode = right - x < 8 ? 'resize' : 'move';
    if (e.shiftKey) {
      const next = new Set(p.selected);
      if (next.has(n.id)) next.delete(n.id);
      else next.add(n.id);
      p.onSelect(next);
    } else if (!p.selected.has(n.id)) p.onSelect(new Set([n.id]));
    drag.current = { id: n.id, mode, x0: x, y0: y, start0: n.start, pitch0: n.pitch, dur0: n.duration, moved: false };
    (e.target as Element).setPointerCapture(e.pointerId);
    p.onPreview(n.pitch);
  }

  function onMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const { x, y } = pointFromEvent(e);
    const dx = x - d.x0;
    const dy = y - d.y0;
    if (!d.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    d.moved = true;
    if (d.mode === 'move') {
      const pitch = d.pitch0 - Math.round(dy / ROW);
      const start = snapTime(d.start0 + dx / p.pxPerSec);
      const before = (live ?? p.notes).find((n) => n.id === d.id);
      if (before && before.pitch !== pitch) p.onPreview(pitch);
      setLive(moveNote(p.notes, d.id, start, pitch));
    } else {
      const endT = snapTime(d.start0 + d.dur0 + dx / p.pxPerSec);
      setLive(resizeNote(p.notes, d.id, Math.max(MIN_DURATION, endT - d.start0)));
    }
  }

  function onUp() {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && live) p.onCommit(live);
    setLive(null);
  }

  function onBackgroundDown(e: React.PointerEvent) {
    const { y, x } = pointFromEvent(e);
    if (y < RULER) {
      p.onSeek(Math.max(0, x / p.pxPerSec));
      return;
    }
    if (!e.shiftKey) p.onSelect(new Set());
  }

  function onDoubleClick(e: React.MouseEvent) {
    const { x, y } = pointFromEvent(e);
    if (y < RULER) return;
    const pitch = hi - Math.floor((y - RULER) / ROW);
    const start = snapTime(x / p.pxPerSec - (p.snap ? 0.1 : 0));
    const dur = 60 / bpmAt(p.tempo, start);
    p.onAdd(pitch, start, p.snap ? dur : 0.4);
    p.onPreview(pitch);
  }

  return (
    <div className="roll-wrap" ref={wrapRef}>
      <div className="roll" style={{ display: 'flex', width: KEYS_W + width }}>
        <svg width={KEYS_W} height={height} style={{ position: 'sticky', left: 0, zIndex: 2, background: '#141133', flex: 'none' }} aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => {
            const pitch = hi - i;
            const black = isBlackKey(pitch);
            return (
              <g key={pitch}>
                <rect x={0} y={yOf(pitch)} width={KEYS_W} height={ROW} fill={black ? '#1b1740' : '#26215a'} stroke="#100d29" />
                {(pitch % 12 === 0 || !black) && (
                  <text x={KEYS_W - 6} y={yOf(pitch) + ROW - 5} textAnchor="end" fontSize={pitch % 12 === 0 ? 11 : 9} fill={pitch % 12 === 0 ? '#f3f1ff' : '#7d77a8'} fontWeight={pitch % 12 === 0 ? 700 : 400}>
                    {noteName(pitch)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        <svg
          ref={svgRef}
          width={width}
          height={height}
          onPointerDown={onBackgroundDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onDoubleClick={onDoubleClick}
          role="application"
          aria-label="Melody editor. Double-click to add a note."
        >
          {/* rows */}
          {Array.from({ length: rows }, (_, i) => {
            const pitch = hi - i;
            return <rect key={pitch} x={0} y={yOf(pitch)} width={width} height={ROW} fill={isBlackKey(pitch) ? '#100d27' : '#15122f'} />;
          })}
          {Array.from({ length: rows }, (_, i) => (hi - i) % 12 === 0 && <line key={i} x1={0} x2={width} y1={yOf(hi - i) + ROW} y2={yOf(hi - i) + ROW} stroke="#2c2660" />)}
          {/* beat grid */}
          {beats.beats.map((b, i) => (
            <line key={i} x1={xOf(b)} x2={xOf(b)} y1={RULER} y2={height} stroke={downbeats.has(b) ? '#3a3380' : '#221d4b'} strokeWidth={downbeats.has(b) ? 1.5 : 1} />
          ))}
          {/* ruler */}
          <rect x={0} y={0} width={width} height={RULER} fill="#1a163d" style={{ cursor: 'pointer' }} />
          {beats.downbeats.map((b, i) => (
            <text key={i} x={xOf(b) + 4} y={16} fontSize={11} fill="#7d77a8">
              {i + 1}
            </text>
          ))}
          {/* the user's voice */}
          {p.showVoice &&
            voiceCurve.map((seg, i) => (
              <polyline key={i} points={seg.map(([t, m]) => `${xOf(t)},${yOf(m) + ROW / 2}`).join(' ')} fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth={1.5} strokeLinejoin="round" pointerEvents="none" />
            ))}
          {/* notes */}
          {notes.map((n) => {
            const x = xOf(n.start);
            const w = Math.max(4, xOf(n.duration));
            const y = yOf(n.pitch) + 1;
            const sel = p.selected.has(n.id);
            return (
              <g key={n.id} onPointerDown={(e) => onNoteDown(e, n)}>
                <rect className="note-rect" x={x} y={y} width={w} height={ROW - 2} rx={5} fill={pitchColor(n.pitch, sel ? 1 : 0.85)} stroke={sel ? '#fff' : 'rgba(0,0,0,0.35)'} strokeWidth={sel ? 2 : 1} />
                {w > 30 && (
                  <text x={x + 6} y={y + ROW - 6} fontSize={10} fontWeight={700} fill="#16122e" pointerEvents="none">
                    {noteName(n.pitch)}
                  </text>
                )}
                <rect className="resize-handle" x={x + w - 7} y={y} width={7} height={ROW - 2} fill="transparent" />
              </g>
            );
          })}
          <line ref={playheadRef} y1={0} y2={height} stroke="#ffd84d" strokeWidth={2} style={{ display: 'none' }} pointerEvents="none" />
        </svg>
      </div>
    </div>
  );
}
