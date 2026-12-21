import { useEffect, useState } from 'react';
import type { Composition } from '../../domain/types';
import { listCompositions } from '../../library/db';
import { Icon } from '../components/Icon';
import { MiniRoll } from '../components/MiniRoll';

export function HomePage() {
  const [recent, setRecent] = useState<Composition[] | null>(null);
  useEffect(() => {
    listCompositions().then((c) => setRecent(c.slice(0, 3)), () => setRecent([]));
  }, []);

  return (
    <div className="page">
      <section className="card hero">
        <p className="chip" style={{ marginBottom: 14 }}>
          <Icon name="sparkle" size={14} /> No music skills needed
        </p>
        <h1>
          Hum a tune. <span>Hear it become music.</span>
        </h1>
        <p className="dim" style={{ maxWidth: 560, fontSize: 17 }}>
          Sing, hum or whistle the melody stuck in your head. Musicise picks out the notes, lets you tidy them up, and plays them back on a real-sounding instrument.
        </p>
        <div className="row" style={{ marginTop: 18 }}>
          <a className="btn primary" href="#create-sample">
            <Icon name="sparkle" /> Try it now with a sample hum
          </a>
          <a className="btn" href="#create">
            <Icon name="mic" /> Hum your own
          </a>
          <a className="btn" href="#exercise-quick">
            <Icon name="exercise" /> 1-minute desk workout
          </a>
        </div>
        <div className="flow" aria-label="What you can do">
          {['Capture', 'Create', 'Compose', 'Collect', 'Exercise'].map((s) => (
            <span className="step live" key={s}>
              {s}
            </span>
          ))}
          {['Play', 'Share'].map((s) => (
            <span className="step" key={s} title="Coming later">
              {s} · soon
            </span>
          ))}
        </div>
      </section>

      <section style={{ marginTop: 32 }}>
        <div className="page-head" style={{ marginBottom: 14 }}>
          <h2>Recent songs</h2>
          {recent && recent.length > 0 && (
            <a href="#library" className="btn ghost small">
              See all
            </a>
          )}
        </div>
        {recent === null ? (
          <div className="spinner" />
        ) : recent.length === 0 ? (
          <div className="card empty">Your songs will appear here after your first hum.</div>
        ) : (
          <div className="grid grid-3">
            {recent.map((c) => (
              <a key={c.id} className="card song-card" href={`#studio-${c.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                <MiniRoll notes={c.tracks[0]?.notes ?? []} />
                <h3>{c.title}</h3>
                <span className="faint" style={{ fontSize: 13 }}>
                  {c.tracks[0]?.notes.length ?? 0} notes · edited {new Date(c.updatedAt).toLocaleDateString()}
                </span>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
