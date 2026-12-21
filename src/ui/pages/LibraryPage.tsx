import { useEffect, useState } from 'react';
import type { AudioAsset, Composition, InstrumentId } from '../../domain/types';
import { deleteAsset, deleteComposition, getAudioBlob, getSetting, listAssets, listCompositions, renameAsset } from '../../library/db';
import { keyLabel } from '../../music/key';
import { melodyEnd } from '../../composition/editing';
import { Icon } from '../components/Icon';
import { MiniRoll } from '../components/MiniRoll';
import { createCompositionFromAsset, loadAssetBuffer } from '../analysis';
import { navigate } from '../router';
import { useToast } from '../toast';

export function LibraryPage() {
  const [songs, setSongs] = useState<Composition[] | null>(null);
  const [assets, setAssets] = useState<AudioAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<{ id: string; url: string } | null>(null);
  const toast = useToast();

  const refresh = () => {
    listCompositions().then(setSongs, (e) => setError(String(e)));
    listAssets().then(setAssets, (e) => setError(String(e)));
  };
  useEffect(refresh, []);
  useEffect(() => () => void (audioUrl && URL.revokeObjectURL(audioUrl.url)), [audioUrl]);

  async function listenTo(a: AudioAsset) {
    const blob = await getAudioBlob(a.id);
    if (!blob) return setError('That recording could not be found.');
    setAudioUrl({ id: a.id, url: URL.createObjectURL(blob) });
  }

  async function reanalyse(a: AudioAsset) {
    setBusy(a.id);
    setError(null);
    try {
      const buf = await loadAssetBuffer(a.id);
      if (!buf) throw new Error('That recording could not be found.');
      const instrument = await getSetting<InstrumentId>('defaultInstrument', 'piano');
      const { composition, warnings } = await createCompositionFromAsset(a, buf, instrument);
      sessionStorage.setItem(`warnings:${composition.id}`, JSON.stringify(warnings));
      navigate(`studio/${composition.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Library</h1>
          <p className="dim" style={{ margin: '6px 0 0' }}>
            Your songs and the original recordings they came from.
          </p>
        </div>
        <a className="btn primary" href="#/create">
          <Icon name="mic" /> New idea
        </a>
      </div>
      {error && (
        <div className="notice error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <h2 style={{ marginBottom: 12 }}>Songs</h2>
      {songs === null ? (
        <div className="spinner" />
      ) : songs.length === 0 ? (
        <div className="card empty">No songs yet. Hum something in Create and it will show up here.</div>
      ) : (
        <div className="grid grid-3">
          {songs.map((c) => {
            const notes = c.tracks[0]?.notes ?? [];
            return (
              <article key={c.id} className="card song-card">
                <MiniRoll notes={notes} />
                <h3>{c.title}</h3>
                <div className="row" style={{ gap: 6 }}>
                  <span className="chip">{melodyEnd(notes).toFixed(1)}s</span>
                  <span className="chip">{Math.round(c.tempo.segments[0]?.bpm ?? 0)} BPM</span>
                  {c.key && <span className="chip">{keyLabel(c.key)}</span>}
                </div>
                <span className="faint" style={{ fontSize: 12 }}>
                  Edited {new Date(c.updatedAt).toLocaleString()}
                </span>
                <div className="row">
                  <a className="btn small primary" href={`#/studio/${c.id}`}>
                    Open
                  </a>
                  <button
                    className="btn small ghost danger"
                    onClick={async () => {
                      if (!window.confirm(`Delete “${c.title}”? The original recording stays in your library.`)) return;
                      await deleteComposition(c.id);
                      toast('Song deleted');
                      refresh();
                    }}
                  >
                    <Icon name="trash" size={16} /> Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <h2 style={{ margin: '32px 0 12px' }}>Recordings</h2>
      {assets === null ? (
        <div className="spinner" />
      ) : assets.length === 0 ? (
        <div className="card empty">Recordings and imported audio are kept here, exactly as you made them.</div>
      ) : (
        <div className="list">
          {assets.map((a) => (
            <div key={a.id} className="list-row">
              <Icon name={a.kind === 'recording' ? 'mic' : 'upload'} />
              <div className="grow">
                <input
                  className="input"
                  defaultValue={a.name}
                  aria-label="Recording name"
                  style={{ background: 'transparent', border: 0, padding: 0, fontWeight: 600, width: '100%' }}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v && v !== a.name) {
                      await renameAsset(a.id, v);
                      toast('Renamed');
                    }
                  }}
                />
                <div className="faint" style={{ fontSize: 12 }}>
                  {a.durationSec.toFixed(1)}s · {a.kind === 'recording' ? 'Recorded' : 'Imported'} {new Date(a.createdAt).toLocaleString()}
                </div>
              </div>
              {audioUrl?.id === a.id ? (
                <audio src={audioUrl.url} controls autoPlay />
              ) : (
                <button className="btn small" onClick={() => listenTo(a)}>
                  <Icon name="play" size={16} /> Listen
                </button>
              )}
              <button className="btn small" onClick={() => reanalyse(a)} disabled={busy !== null}>
                {busy === a.id ? <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> : <Icon name="sparkle" size={16} />} New melody
              </button>
              <button
                className="btn small ghost danger"
                aria-label="Delete recording"
                onClick={async () => {
                  if (!window.confirm(`Delete the recording “${a.name}”? This can't be undone.`)) return;
                  try {
                    await deleteAsset(a.id);
                    toast('Recording deleted');
                    refresh();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
