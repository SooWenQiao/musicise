import type { MusicalNote } from '../../domain/types';
import { pitchColor } from './colors';

/** Small read-only melody thumbnail. */
export function MiniRoll({ notes }: { notes: MusicalNote[] }) {
  if (!notes.length) return <div className="mini-roll" />;
  const end = Math.max(...notes.map((n) => n.start + n.duration));
  const lo = Math.min(...notes.map((n) => n.pitch)) - 1;
  const hi = Math.max(...notes.map((n) => n.pitch)) + 1;
  const W = 300;
  const H = 54;
  const rowH = H / Math.max(6, hi - lo + 1);
  return (
    <svg className="mini-roll" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" aria-hidden="true">
      {notes.map((n) => (
        <rect key={n.id} x={(n.start / end) * W} width={Math.max(2, (n.duration / end) * W - 1)} y={H - (n.pitch - lo + 1) * rowH - (H - (hi - lo + 1) * rowH) / 2} height={Math.max(3, rowH - 1)} rx={2} fill={pitchColor(n.pitch)} />
      ))}
    </svg>
  );
}
