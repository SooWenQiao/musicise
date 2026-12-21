import { describe, expect, it } from 'vitest';
import { audiblePosition, pause, play, positionAt, seek, stoppedTransport } from './transport';

describe('transport clock', () => {
  it('tracks position across play, pause, resume and seek', () => {
    let s = stoppedTransport();
    expect(positionAt(s, 100)).toBe(0);
    s = play(s, 10);
    expect(positionAt(s, 12.5)).toBeCloseTo(2.5);
    s = pause(s, 13);
    expect(positionAt(s, 50)).toBeCloseTo(3); // frozen while paused
    s = play(s, 50);
    expect(positionAt(s, 51)).toBeCloseTo(4);
    s = seek(s, 51, 10);
    expect(positionAt(s, 52)).toBeCloseTo(11);
    s = seek(s, 52, -5);
    expect(positionAt(s, 52)).toBe(0);
  });

  it('compensates for output latency only while playing', () => {
    const s = play(stoppedTransport(5), 0);
    expect(audiblePosition(s, 1, 0.05)).toBeCloseTo(5.95);
    expect(audiblePosition(pause(s, 1), 1, 0.05)).toBeCloseTo(6);
  });
});
