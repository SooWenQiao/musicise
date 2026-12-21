/**
 * Playback clock maths shared by audio playback, the melody editor's playhead
 * and (later) the rhythm/exercise engines. The AudioContext clock is
 * authoritative; this module is pure so pause/resume/seek can be unit tested.
 */
export interface TransportState {
  playing: boolean;
  /** Song position (s) at the moment playback last started or was seeked/paused. */
  anchorPos: number;
  /** Audio-clock time (s) when playback last started. Only meaningful while playing. */
  anchorClock: number;
  rate: number;
}

export const stoppedTransport = (pos = 0): TransportState => ({ playing: false, anchorPos: pos, anchorClock: 0, rate: 1 });

export function positionAt(s: TransportState, clock: number): number {
  return s.playing ? s.anchorPos + (clock - s.anchorClock) * s.rate : s.anchorPos;
}

export function play(s: TransportState, clock: number): TransportState {
  return s.playing ? s : { ...s, playing: true, anchorClock: clock };
}

export function pause(s: TransportState, clock: number): TransportState {
  return s.playing ? { ...s, playing: false, anchorPos: positionAt(s, clock) } : s;
}

export function seek(s: TransportState, clock: number, pos: number): TransportState {
  return { ...s, anchorPos: Math.max(0, pos), anchorClock: clock };
}

/** Position the listener actually hears, compensating for output latency. */
export function audiblePosition(s: TransportState, clock: number, latencySec: number): number {
  return Math.max(0, positionAt(s, clock) - (s.playing ? latencySec * s.rate : 0));
}
