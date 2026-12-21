import { useEffect, useState } from 'react';
import type { InstrumentId } from '../../domain/types';
import { INSTRUMENTS } from '../../audio/synth';
import { getSetting, setSetting } from '../../library/db';
import { useToast } from '../toast';

export function SettingsPage() {
  const [instrument, setInstrument] = useState<InstrumentId>('piano');
  const [usage, setUsage] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    getSetting<InstrumentId>('defaultInstrument', 'piano').then(setInstrument);
    navigator.storage?.estimate?.().then((e) => setUsage(`${((e.usage ?? 0) / 1_048_576).toFixed(1)} MB used`));
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <div className="grid" style={{ maxWidth: 680 }}>
        <section className="card">
          <h2>Sound</h2>
          <label className="field" style={{ marginTop: 14 }}>
            Instrument for new melodies
            <select
              className="select"
              value={instrument}
              onChange={async (e) => {
                const v = e.target.value as InstrumentId;
                setInstrument(v);
                await setSetting('defaultInstrument', v);
                toast('Saved');
              }}
            >
              {INSTRUMENTS.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.emoji} {i.name}
                </option>
              ))}
            </select>
          </label>
        </section>
        <section className="card">
          <h2>Privacy and storage</h2>
          <p className="dim">Your recordings and songs are stored only in this browser on this device. Nothing is uploaded. Clearing your browser's site data will remove them.</p>
          {usage && <span className="chip">{usage}</span>}
        </section>
        <section className="card">
          <h2>How note detection works</h2>
          <p className="dim">
            Musicise listens for the main pitch of your voice every 10 milliseconds, then groups steady stretches into notes. It works best with one clear note at a time, in a quiet room, with your mouth about a hand's width from the microphone.
          </p>
          <p className="dim" style={{ marginBottom: 0 }}>
            Current limits: one melody line only (no chords or full songs with accompaniment yet), very fast or sliding notes can merge, and the beat is estimated from your timing, so free-flowing hums get a best-guess tempo.
          </p>
        </section>
      </div>
    </div>
  );
}
