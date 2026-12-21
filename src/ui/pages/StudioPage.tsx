import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Composition, InstrumentId, MelodyVariant, MusicalNote } from '../../domain/types';
import { ensureRunning } from '../../audio/context';
import { Player } from '../../audio/player';
import { INSTRUMENTS, previewNote, renderNotes } from '../../audio/synth';
import { encodeWav } from '../../audio/wav';
import { addNote, createHistory, deleteNotes, melodyEnd, pushHistory, redo, retime, transpose, undo, type History } from '../../composition/editing';
import { keyLabel } from '../../music/key';
import { notesToMidi } from '../../music/midi';
import { VARIANT_LABELS, cloneNotes } from '../../music/transcribe';
import { getComposition, listCompositions, saveComposition } from '../../library/db';
import { Icon } from '../components/Icon';
import { PianoRoll } from '../components/PianoRoll';
import { MiniRoll } from '../components/MiniRoll';
import { downloadBytes, loadAssetBuffer, safeFilename } from '../analysis';
import { useToast } from '../toast';
import { takeWarnings } from '../handoff';

type Listen = 'instrument' | 'voice' | 'both';

/** Hosts like Claude artifacts sandbox the page and refuse .mid/.wav downloads. */
const exportBlocked = typeof window !== 'undefined' && ('claude' in window || /claude/i.test(location.hostname));

const sameMelody = (a: MusicalNote[], b: MusicalNote[]) =>
  a.length === b.length && a.every((n, i) => n.pitch === b[i].pitch && Math.abs(n.start - b[i].start) < 1e-6 && Math.abs(n.duration - b[i].duration) < 1e-6);

export function StudioPage({ id }: { id?: string }) {
  if (!id) return <StudioPicker />;
  return <Studio id={id} />;
}

function StudioPicker() {
  const [items, setItems] = useState<Composition[] | null>(null);
  useEffect(() => {
    listCompositions().then(setItems, () => setItems([]));
  }, []);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Studio</h1>
        <a className="btn primary" href="#create">
          <Icon name="mic" /> New idea
        </a>
      </div>
      {items === null ? (
        <div className="spinner" />
      ) : items.length === 0 ? (
        <div className="card empty">
          <p>The studio is where you shape a melody. Start by humming one.</p>
          <a className="btn primary" href="#create">
            Capture an idea
          </a>
        </div>
      ) : (
        <div className="grid grid-3">
          {items.map((c) => (
            <a key={c.id} className="card song-card" href={`#studio-${c.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
              <MiniRoll notes={c.tracks[0]?.notes ?? []} />
              <h3>{c.title}</h3>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Studio({ id }: { id: string }) {
  const toast = useToast();
  const [comp, setComp] = useState<Composition | null | undefined>(undefined);
  const [hist, setHist] = useState<History<MusicalNote[]>>(createHistory([]));
  const [title, setTitle] = useState('');
  const [instrument, setInstrument] = useState<InstrumentId>('piano');
  const [bpm, setBpm] = useState(100);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [listen, setListen] = useState<Listen>('instrument');
  const [voiceBuf, setVoiceBuf] = useState<AudioBuffer | null>(null);
  const [voiceErr, setVoiceErr] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [snap, setSnap] = useState(true);
  const [showVoice, setShowVoice] = useState(true);
  const [zoom, setZoom] = useState(140);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [posText, setPosText] = useState('0:00.0');
  const player = useRef<Player>(new Player());
  const notes = hist.present;

  // Load
  useEffect(() => {
    let cancelled = false;
    getComposition(id).then(async (c) => {
      if (cancelled) return;
      if (!c) return setComp(null);
      setComp(c);
      setHist(createHistory(c.tracks[0]?.notes ?? []));
      setTitle(c.title);
      setInstrument(c.tracks[0]?.instrument ?? 'piano');
      setBpm(c.tempo.segments[0]?.bpm ?? 100);
      setSavedSnapshot(snapshot(c.title, c.tracks[0]?.instrument ?? 'piano', c.tempo.segments[0]?.bpm ?? 100, c.tracks[0]?.notes ?? []));
      setWarnings(takeWarnings(c.id));
      if (c.sourceAssetId) {
        try {
          const b = await loadAssetBuffer(c.sourceAssetId);
          if (!cancelled) setVoiceBuf(b);
          if (!b) setVoiceErr(true);
        } catch {
          setVoiceErr(true);
        }
      }
    });
    const p = player.current;
    p.onEnded = () => setPlaying(false);
    return () => {
      cancelled = true;
      p.stop();
    };
  }, [id]);

  const originalBpm = comp?.tempo.segments[0]?.bpm ?? bpm;
  const tempoChanged = Math.abs(originalBpm - bpm) > 1e-6;
  const tempo = useMemo(
    () => (comp ? { ...comp.tempo, segments: [{ startSec: 0, bpm }], offsetSec: comp.tempo.offsetSec * (originalBpm / bpm) } : null),
    [comp, bpm, originalBpm],
  );

  const dirty = comp ? snapshot(title, instrument, bpm, notes) !== savedSnapshot : false;

  // Keep the player in sync with what is on screen
  useEffect(() => {
    if (!comp) return;
    const sel = notes.filter((n) => selected.has(n.id));
    const loopRegion = loop ? (sel.length ? { start: Math.min(...sel.map((n) => n.start)), end: Math.max(...sel.map((n) => n.start + n.duration)) } : { start: 0, end: melodyEnd(notes) }) : null;
    const useVoice = listen !== 'instrument' && voiceBuf;
    player.current.setSource({
      notes: listen === 'voice' ? undefined : notes,
      instrument,
      buffer: useVoice ? voiceBuf : null,
      bufferVolume: listen === 'both' ? 0.8 : 1,
      duration: Math.max(melodyEnd(notes), useVoice ? voiceBuf!.duration : 0) + 0.2,
      loop: loopRegion,
    });
  }, [comp, notes, instrument, listen, voiceBuf, loop, selected]);

  // Position readout (low frequency)
  useEffect(() => {
    const t = setInterval(() => {
      const s = player.current.position();
      setPosText(`${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`);
    }, 100);
    return () => clearInterval(t);
  }, []);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const commit = useCallback((next: MusicalNote[]) => setHist((h) => pushHistory(h, next)), []);

  async function togglePlay() {
    const p = player.current;
    if (p.playing) {
      p.pause();
      setPlaying(false);
    } else {
      await p.play();
      setPlaying(true);
    }
  }

  function stop() {
    player.current.stop();
    setPlaying(false);
  }

  async function save() {
    if (!comp) return;
    const next: Composition = {
      ...comp,
      title: title.trim() || 'Untitled idea',
      tempo: tempo!,
      tracks: [{ ...(comp.tracks[0] ?? { id: 'melody', name: 'Melody', volume: 1 }), instrument, notes }],
    };
    const saved = await saveComposition(next);
    setComp(saved);
    setTitle(saved.title);
    setSavedSnapshot(snapshot(saved.title, instrument, bpm, notes));
    toast('Saved to your library');
  }

  function applyVariant(v: MelodyVariant) {
    const factor = originalBpm / bpm;
    commit(factor === 1 ? cloneNotes(v.notes) : retime(cloneNotes(v.notes), factor));
    setSelected(new Set());
  }

  function changeBpm(next: number) {
    const clamped = Math.max(40, Math.min(240, Math.round(next)));
    if (clamped === bpm) return;
    commit(retime(notes, bpm / clamped));
    setBpm(clamped);
  }

  const preview = useCallback(
    (pitch: number) => {
      void ensureRunning().then((ctx) => previewNote(ctx, instrument, pitch));
    },
    [instrument],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setHist((h) => (e.shiftKey ? redo(h) : undo(h)));
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        setHist(redo);
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
        e.preventDefault();
        commit(deleteNotes(notes, selected));
        setSelected(new Set());
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && selected.size) {
        e.preventDefault();
        const st = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
        const next = transpose(notes, selected, st);
        commit(next);
        const first = next.find((n) => selected.has(n.id));
        if (first) preview(first.pitch);
      } else if (e.key === ' ') {
        e.preventDefault();
        void togglePlay();
      } else if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (comp === undefined)
    return (
      <div className="page">
        <div className="spinner" />
      </div>
    );
  if (comp === null)
    return (
      <div className="page">
        <div className="card empty">
          <p>We couldn't find that song. It may have been deleted.</p>
          <a className="btn" href="#library">
            Go to library
          </a>
        </div>
      </div>
    );

  const activeVariant = comp.variants.find((v) => sameMelody(tempoChanged ? retime(v.notes, originalBpm / bpm) : v.notes, notes))?.kind;

  return (
    <div className="page" style={{ maxWidth: 1400 }}>
      <div className="page-head" style={{ alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <input className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Song title" />
          <div className="row" style={{ marginTop: 6 }}>
            {comp.key && <span className="chip" title={`Confidence ${(comp.key.confidence * 100).toFixed(0)}%`}>Key: {keyLabel(comp.key)}</span>}
            <span className="chip">{notes.length} notes</span>
            <span className="chip">{melodyEnd(notes).toFixed(1)}s</span>
            {dirty ? <span className="chip soon">Unsaved changes</span> : <span className="chip">Saved</span>}
          </div>
        </div>
        <div className="row">
          {exportBlocked ? (
            <span className="chip" title="This view doesn't allow file downloads">MIDI / WAV export: open the full app</span>
          ) : (
            <>
              <button className="btn" onClick={() => downloadBytes(notesToMidi(notes, tempo!, { name: title, program: 0 }), `${safeFilename(title)}.mid`, 'audio/midi')} disabled={!notes.length}>
            <Icon name="download" /> MIDI
              </button>
              <button
            className="btn"
            disabled={!notes.length}
            onClick={async () => {
              const buf = await renderNotes(notes, instrument);
              downloadBytes(encodeWav([buf.getChannelData(0)], buf.sampleRate), `${safeFilename(title)}.wav`, 'audio/wav');
            }}
          >
            <Icon name="download" /> WAV
              </button>
            </>
          )}
          <button className="btn primary" onClick={save} disabled={!dirty}>
            <Icon name="save" /> Save
          </button>
        </div>
      </div>

      {warnings.map((w) => (
        <div key={w} className="notice" style={{ marginBottom: 10 }}>
          {w}
        </div>
      ))}

      {comp.variants.length > 0 && (
        <section style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 8 }}>Choose a starting version</h3>
          <div className="versions" role="radiogroup" aria-label="Melody versions">
            {comp.variants.map((v) => (
              <button key={v.kind} role="radio" aria-checked={activeVariant === v.kind} className={`version ${activeVariant === v.kind ? 'active' : ''}`} onClick={() => applyVariant(v)}>
                <b>{VARIANT_LABELS[v.kind].title}</b>
                <small>{VARIANT_LABELS[v.kind].description}</small>
              </button>
            ))}
          </div>
          {!activeVariant && <p className="faint" style={{ fontSize: 13, margin: '8px 0 0' }}>You've edited the melody. Picking a version replaces your edits (you can undo).</p>}
        </section>
      )}

      <div className="toolbar" style={{ marginBottom: 10 }}>
        <button className="btn icon primary" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} disabled={!notes.length && !voiceBuf}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <button className="btn icon" onClick={stop} aria-label="Stop">
          <Icon name="stop" />
        </button>
        <span className="pos" aria-label="Position">
          {posText}
        </span>
        <button className={`btn small ${loop ? 'toggled' : ''}`} onClick={() => setLoop((l) => !l)} aria-pressed={loop} title="Loop the selected notes, or the whole melody">
          <Icon name="loop" size={16} /> Loop
        </button>
        <div className="sep" />
        <label className="row" style={{ gap: 6, fontSize: 13 }}>
          Hear
          <select className="select" value={listen} onChange={(e) => setListen(e.target.value as Listen)} aria-label="What to hear">
            <option value="instrument">Instrument</option>
            <option value="voice" disabled={!voiceBuf}>
              My voice
            </option>
            <option value="both" disabled={!voiceBuf}>
              Both
            </option>
          </select>
        </label>
        <select className="select" value={instrument} onChange={(e) => setInstrument(e.target.value as InstrumentId)} aria-label="Instrument">
          {INSTRUMENTS.map((i) => (
            <option key={i.id} value={i.id}>
              {i.emoji} {i.name}
            </option>
          ))}
        </select>
        <div className="sep" />
        <span style={{ fontSize: 13 }} className="dim">
          Speed
        </span>
        <button className="btn small" onClick={() => changeBpm(bpm - 5)} aria-label="Slower">
          −
        </button>
        <span className="pos" style={{ minWidth: 64, textAlign: 'center' }}>
          {bpm} BPM
        </span>
        <button className="btn small" onClick={() => changeBpm(bpm + 5)} aria-label="Faster">
          +
        </button>
        <div className="sep" />
        <button className="btn icon" onClick={() => setHist(undo)} disabled={!hist.past.length} aria-label="Undo">
          <Icon name="undo" />
        </button>
        <button className="btn icon" onClick={() => setHist(redo)} disabled={!hist.future.length} aria-label="Redo">
          <Icon name="redo" />
        </button>
        <button
          className="btn icon danger"
          onClick={() => {
            commit(deleteNotes(notes, selected));
            setSelected(new Set());
          }}
          disabled={!selected.size}
          aria-label="Delete selected notes"
        >
          <Icon name="trash" />
        </button>
        <div className="sep" />
        <button className={`btn small ${snap ? 'toggled' : ''}`} onClick={() => setSnap((s) => !s)} aria-pressed={snap} title="Snap notes to the beat grid">
          Snap
        </button>
        <button className={`btn small ${showVoice ? 'toggled' : ''}`} onClick={() => setShowVoice((s) => !s)} aria-pressed={showVoice} disabled={!comp.pitchTrack || tempoChanged}>
          Show my voice
        </button>
        <button className="btn icon" onClick={() => setZoom((z) => Math.max(40, z / 1.4))} aria-label="Zoom out">
          <Icon name="zoomOut" />
        </button>
        <button className="btn icon" onClick={() => setZoom((z) => Math.min(600, z * 1.4))} aria-label="Zoom in">
          <Icon name="zoomIn" />
        </button>
      </div>

      {tempoChanged && listen !== 'instrument' && <div className="notice" style={{ marginBottom: 10 }}>You've changed the speed, so your voice recording will no longer line up with the notes.</div>}
      {voiceErr && <div className="notice" style={{ marginBottom: 10 }}>The original recording for this song couldn't be loaded, so only the instrument can play.</div>}

      <PianoRoll
        notes={notes}
        tempo={tempo!}
        pitchTrack={tempoChanged ? undefined : comp.pitchTrack}
        showVoice={showVoice}
        snap={snap}
        pxPerSec={zoom}
        selected={selected}
        onSelect={setSelected}
        onCommit={commit}
        onAdd={(pitch, start, duration) => {
          const r = addNote(notes, pitch, start, duration);
          commit(r.notes);
          setSelected(new Set([r.id]));
        }}
        onPreview={preview}
        onSeek={(t) => void player.current.seekTo(t)}
        getPlayhead={() => (player.current.playing || player.current.position() > 0 ? player.current.position() : null)}
        following={playing}
      />
      <div className="legend" style={{ marginTop: 10 }}>
        <span className="swatch" style={{ color: 'rgba(255,255,255,0.6)' }}>Your voice</span>
        <span className="swatch" style={{ color: '#ffd84d' }}>Playhead</span>
        <span>
          <span className="kbd">Double-click</span> add · <span className="kbd">Drag</span> move · drag right edge to lengthen · <span className="kbd">↑↓</span> pitch · <span className="kbd">Del</span> remove · <span className="kbd">Space</span> play · <span className="kbd">Ctrl Z</span> undo · <span className="kbd">Shift-click</span> select several
        </span>
      </div>
    </div>
  );
}

function snapshot(title: string, instrument: string, bpm: number, notes: MusicalNote[]): string {
  return JSON.stringify([title, instrument, bpm, notes.map((n) => [n.pitch, n.start, n.duration, n.velocity])]);
}
