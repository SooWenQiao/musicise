import { useEffect, useRef, useState } from 'react';
import type { InstrumentId } from '../../domain/types';
import { decodeAudioFile, ensureRunning, getAudioContext } from '../../audio/context';
import { MicRecorder, RecorderError } from '../../audio/recorder';
import { encodeWav } from '../../audio/wav';
import { demoHum } from '../../audio/humSynth';
import { getSetting } from '../../library/db';
import { Icon } from '../components/Icon';
import { Waveform } from '../components/Waveform';
import { createCompositionFromAsset, defaultTitle, storeAudio } from '../analysis';
import { navigate } from '../router';
import { setWarnings } from '../handoff';

const MAX_SEC = 60;

type Captured = { buffer: AudioBuffer; blob: Blob; name: string; kind: 'recording' | 'import' };
type State =
  | { s: 'idle' }
  | { s: 'recording' }
  | { s: 'review'; cap: Captured }
  | { s: 'analyzing'; cap: Captured };

export function CreatePage({ autoSample = false }: { autoSample?: boolean }) {
  const [state, setState] = useState<State>({ s: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<number[]>(Array(24).fill(0));
  const [elapsed, setElapsed] = useState(0);
  const [preview, setPreview] = useState(0);
  const rec = useRef<MicRecorder | null>(null);
  const previewSrc = useRef<AudioBufferSourceNode | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const micBlocked = !MicRecorder.isSupported() || !MicRecorder.isAllowedHere();

  useEffect(() => () => {
    rec.current?.cancel();
    previewSrc.current?.stop();
  }, []);

  // "Try it now" from Home: run the sample hum straight through to the studio
  const autoRan = useRef(false);
  useEffect(() => {
    if (!autoSample || autoRan.current) return;
    autoRan.current = true;
    void analyse(makeDemo());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSample]);

  // Level meter + timer while recording
  useEffect(() => {
    if (state.s !== 'recording') return;
    let raf = 0;
    const tick = () => {
      const r = rec.current;
      if (r) {
        setLevel((l) => [...l.slice(1), r.level()]);
        const e = r.elapsedSec();
        setElapsed(e);
        if (e >= MAX_SEC) {
          void stopRecording();
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.s]);

  async function startRecording() {
    setError(null);
    const r = new MicRecorder();
    try {
      await r.start();
      rec.current = r;
      setElapsed(0);
      setState({ s: 'recording' });
    } catch (e) {
      setError(e instanceof RecorderError ? e.message : 'Could not start recording.');
    }
  }

  async function stopRecording() {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    try {
      const res = await r.stop();
      if (res.durationSec < 0.5) {
        setError('That was very short. Hold the button a little longer and hum a few notes.');
        setState({ s: 'idle' });
        return;
      }
      const buffer = await decodeAudioFile(await res.blob.arrayBuffer());
      setState({ s: 'review', cap: { buffer, blob: res.blob, name: defaultTitle(), kind: 'recording' } });
    } catch (e) {
      setError((e as Error).message);
      setState({ s: 'idle' });
    }
  }

  async function importFile(file: File) {
    setError(null);
    if (file.size > 100 * 1024 * 1024) {
      setError('That file is over 100 MB. Please choose a shorter recording.');
      return;
    }
    try {
      const buffer = await decodeAudioFile(await file.arrayBuffer());
      if (buffer.duration > 10 * 60) {
        setError('For now, melodies can be up to 10 minutes long. Trim the recording and try again.');
        return;
      }
      setState({ s: 'review', cap: { buffer, blob: file, name: file.name, kind: 'import' } });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function makeDemo(): Captured {
    const ctx = getAudioContext();
    const samples = demoHum(ctx.sampleRate);
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    const blob = new Blob([encodeWav([samples], ctx.sampleRate) as BlobPart], { type: 'audio/wav' });
    return { buffer, blob, name: 'Sample hum', kind: 'import' };
  }

  function useDemo() {
    setError(null);
    setState({ s: 'review', cap: makeDemo() });
  }

  async function togglePreview(buffer: AudioBuffer) {
    if (previewSrc.current) {
      previewSrc.current.stop();
      previewSrc.current = null;
      setPreview(0);
      return;
    }
    const ctx = await ensureRunning();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const t0 = ctx.currentTime;
    src.start();
    previewSrc.current = src;
    const step = () => {
      if (previewSrc.current !== src) return;
      const p = (ctx.currentTime - t0) / buffer.duration;
      setPreview(Math.min(1, p));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    src.onended = () => {
      if (previewSrc.current === src) {
        previewSrc.current = null;
        setPreview(0);
      }
    };
  }

  async function analyse(cap: Captured) {
    previewSrc.current?.stop();
    previewSrc.current = null;
    setError(null);
    setState({ s: 'analyzing', cap });
    try {
      const asset = await storeAudio(cap.blob, cap.name, cap.kind, cap.buffer.duration);
      const instrument = await getSetting<InstrumentId>('defaultInstrument', 'piano');
      try {
        const { composition, warnings } = await createCompositionFromAsset(asset, cap.buffer, instrument);
        setWarnings(composition.id, warnings);
        navigate(`studio-${composition.id}`);
      } catch (e) {
        setError(`${(e as Error).message} Your recording was still saved to your library.`);
        setState({ s: 'review', cap });
      }
    } catch (e) {
      setError((e as Error).message);
      setState({ s: 'review', cap });
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Capture an idea</h1>
          <p className="dim" style={{ margin: '6px 0 0' }}>
            Hum, sing or whistle. We'll find the notes for you.
          </p>
        </div>
      </div>

      {error && (
        <div className="notice error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      {(state.s === 'idle' || state.s === 'recording') && (
        <section className="card capture">
          <button
            disabled={micBlocked && state.s !== 'recording'}
            style={micBlocked && state.s !== 'recording' ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
            className={`rec-btn ${state.s === 'recording' ? 'recording' : ''}`}
            onClick={state.s === 'recording' ? stopRecording : startRecording}
            aria-label={state.s === 'recording' ? 'Stop recording' : 'Start recording'}
          >
            {state.s === 'recording' ? <Icon name="stop" size={52} /> : <Icon name="mic" size={56} />}
          </button>
          {state.s === 'recording' ? (
            <>
              <div className="timer" aria-live="polite">
                {elapsed.toFixed(1)}s
              </div>
              <div className="meter" aria-hidden="true">
                {level.map((v, i) => (
                  <i key={i} style={{ height: `${6 + v * 38}px` }} />
                ))}
              </div>
              <p className="dim">Tap again when you're done (up to {MAX_SEC} seconds).</p>
            </>
          ) : (
            <>
              <h2>{micBlocked ? 'Try a sample, or import a recording' : 'Tap to start humming'}</h2>
              {!MicRecorder.isSupported() && (
                <p className="notice">
                  {window.self !== window.top || !window.isSecureContext
                    ? 'Recording isn’t available in this embedded view. Open Musicise in its own tab to hum, or try the sample and import options below.'
                    : 'This browser can’t record audio. You can still import a recording.'}
                </p>
              )}
              {MicRecorder.isSupported() && !MicRecorder.isAllowedHere() && (
                <p className="notice">The microphone is blocked where this page is embedded. Open Musicise in its own browser tab to hum, or import a recording below.</p>
              )}
              <div className="row" style={{ justifyContent: 'center' }}>
                <button className="btn" onClick={() => fileInput.current?.click()}>
                  <Icon name="upload" /> Import a recording
                </button>
                <button className={`btn ${micBlocked ? 'primary' : 'ghost'}`} onClick={useDemo}>
                  <Icon name="sparkle" /> Try a sample hum
                </button>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void importFile(f);
                }}
              />
              <div className="tips">
                <div className="tip">
                  <b>One note at a time</b>A single melody works best. Use "da" or "mm" sounds.
                </div>
                <div className="tip">
                  <b>Find a quiet spot</b>Background music and chatter can confuse note detection.
                </div>
                <div className="tip">
                  <b>Don't worry about being perfect</b>You can fix any note afterwards.
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {(state.s === 'review' || state.s === 'analyzing') && (
        <section className="card" style={{ display: 'grid', gap: 18 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2>{state.cap.name}</h2>
              <span className="faint">{state.cap.buffer.duration.toFixed(1)} seconds</span>
            </div>
            <button className="btn" onClick={() => togglePreview(state.cap.buffer)} disabled={state.s === 'analyzing'}>
              <Icon name={preview > 0 ? 'stop' : 'play'} /> {preview > 0 ? 'Stop' : 'Listen back'}
            </button>
          </div>
          <Waveform buffer={state.cap.buffer} progress={preview} />
          <div className="row">
            <button className="btn primary" onClick={() => analyse(state.cap)} disabled={state.s === 'analyzing'}>
              {state.s === 'analyzing' ? <div className="spinner" style={{ width: 18, height: 18 }} /> : <Icon name="sparkle" />}
              {state.s === 'analyzing' ? 'Finding your notes…' : 'Turn into melody'}
            </button>
            <button
              className="btn ghost"
              disabled={state.s === 'analyzing'}
              onClick={() => {
                previewSrc.current?.stop();
                previewSrc.current = null;
                setPreview(0);
                setState({ s: 'idle' });
              }}
            >
              Start over
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
