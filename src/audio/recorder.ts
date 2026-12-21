import { ensureRunning } from './context';

/**
 * Microphone recorder built on MediaRecorder. Voice-processing features that
 * distort pitch analysis (auto gain, noise suppression) are turned off; echo
 * cancellation stays off too because we only record, never monitor.
 */
export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationSec: number;
}

export type RecorderErrorCode = 'unsupported' | 'denied' | 'no-device' | 'failed';

export class RecorderError extends Error {
  constructor(public readonly code: RecorderErrorCode, message: string) {
    super(message);
    this.name = 'RecorderError';
  }
}

function pickMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const c of candidates) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c;
  return '';
}

export class MicRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private levelBuf: Float32Array<ArrayBuffer> | null = null;

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  }

  /** False when the page is embedded somewhere that blocks the microphone (e.g. a sandboxed iframe). */
  static isAllowedHere(): boolean {
    const d = document as Document & { featurePolicy?: { allowsFeature(f: string): boolean }; permissionsPolicy?: { allowsFeature(f: string): boolean } };
    const policy = d.permissionsPolicy ?? d.featurePolicy;
    try {
      return policy ? policy.allowsFeature('microphone') : true;
    } catch {
      return true;
    }
  }

  async start(): Promise<void> {
    if (!MicRecorder.isSupported()) throw new RecorderError('unsupported', 'Recording is not supported in this browser.');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
    } catch (e) {
      const name = (e as DOMException).name;
      if (name === 'NotAllowedError' || name === 'SecurityError')
        throw new RecorderError('denied', 'Microphone access was blocked. Allow it in your browser’s site settings. If Musicise is embedded in another page, open it in its own tab, or import a recording instead.');
      if (name === 'NotFoundError') throw new RecorderError('no-device', 'No microphone was found.');
      throw new RecorderError('failed', 'Could not start the microphone.');
    }
    const ctx = await ensureRunning();
    this.source = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.levelBuf = new Float32Array(this.analyser.fftSize);
    this.source.connect(this.analyser);

    const mimeType = pickMimeType();
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.recorder.start(250);
    this.startedAt = performance.now();
  }

  /** Current input level 0..1 (RMS, lightly scaled for display). */
  level(): number {
    if (!this.analyser || !this.levelBuf) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let s = 0;
    for (const v of this.levelBuf) s += v * v;
    return Math.min(1, Math.sqrt(s / this.levelBuf.length) * 4);
  }

  elapsedSec(): number {
    return this.recorder ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  async stop(): Promise<RecordingResult> {
    const rec = this.recorder;
    if (!rec) throw new RecorderError('failed', 'Not recording.');
    const done = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
    rec.stop();
    await done;
    const durationSec = this.elapsedSec();
    const mimeType = rec.mimeType || 'audio/webm';
    this.cleanup();
    return { blob: new Blob(this.chunks, { type: mimeType }), mimeType, durationSec };
  }

  cancel(): void {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    this.cleanup();
  }

  private cleanup() {
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.analyser = null;
    this.source = null;
  }
}
