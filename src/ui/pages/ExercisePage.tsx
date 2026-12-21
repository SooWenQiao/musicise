import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AudioAsset, Composition, Difficulty, ExerciseRoutine, RhythmMap } from '../../domain/types';
import { decodeAudioFile } from '../../audio/context';
import { Player } from '../../audio/player';
import { listAssets, listCompositions } from '../../library/db';
import { DIFFICULTIES, generateRhythmMap } from '../../exercise/choreography';
import { ROUTINES, getRoutine } from '../../exercise/routines';
import { cuesPassed, currentOrNextEvent, laneActivation, musicFromComposition, musicFromImport, poseFor, sectionAt, starterGroove, type SessionMusic } from '../../exercise/session';
import { Icon } from '../components/Icon';
import { ExerciseStage } from '../components/ExerciseStage';
import { GuideFigure } from '../components/GuideFigure';
import { ensureBeatAnalysis, loadAssetBuffer, storeAudio } from '../analysis';

type MusicChoice = { kind: 'starter' } | { kind: 'song'; id: string } | { kind: 'import'; id: string };
type Phase = { p: 'setup' } | { p: 'preparing' } | { p: 'session'; music: SessionMusic; map: RhythmMap; buffer: AudioBuffer | null } | { p: 'done'; music: SessionMusic; map: RhythmMap; elapsed: number };

const LENGTHS = [1, 3, 5];
const LOOKAHEAD: Record<Difficulty, number> = { gentle: 3, steady: 2.4, energetic: 1.9 };
const COUNT_IN = 3; // seconds of silence before the music starts

export function ExercisePage({ quickStart = false }: { quickStart?: boolean }) {
  const [phase, setPhase] = useState<Phase>({ p: 'setup' });
  const [routineId, setRoutineId] = useState(ROUTINES[0].id);
  const [difficulty, setDifficulty] = useState<Difficulty>('steady');
  const [minutes, setMinutes] = useState(3);
  const [choice, setChoice] = useState<MusicChoice>({ kind: 'starter' });
  const [songs, setSongs] = useState<Composition[]>([]);
  const [imports, setImports] = useState<AudioAsset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const routine = getRoutine(routineId);

  const refresh = () => {
    listCompositions().then(setSongs, () => {});
    listAssets().then((a) => setImports(a.filter((x) => x.kind === 'import')), () => {});
  };
  useEffect(refresh, []);

  // "Quick workout" from Home: seated feet, starter groove, 1 minute
  const quickRan = useRef(false);
  useEffect(() => {
    if (!quickStart || quickRan.current) return;
    quickRan.current = true;
    setMinutes(1);
    void start({ kind: 'starter' }, 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickStart]);

  async function importSong(file: File) {
    setError(null);
    try {
      const buffer = await decodeAudioFile(await file.arrayBuffer());
      const asset = await storeAudio(file, file.name.replace(/\.[a-z0-9]+$/i, ''), 'import', buffer.duration);
      refresh();
      setChoice({ kind: 'import', id: asset.id });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function start(pick: MusicChoice = choice, mins: number = minutes) {
    setError(null);
    setPhase({ p: 'preparing' });
    try {
      const target = mins * 60;
      let music: SessionMusic;
      let buffer: AudioBuffer | null = null;
      if (pick.kind === 'starter') music = starterGroove(target);
      else if (pick.kind === 'song') {
        const c = songs.find((s) => s.id === pick.id);
        if (!c || !(c.tracks[0]?.notes.length ?? 0)) throw new Error('That song has no notes yet.');
        music = musicFromComposition(c, target);
      } else {
        const asset = imports.find((a) => a.id === pick.id);
        if (!asset) throw new Error('That song could not be found.');
        setStatus('Loading the song…');
        buffer = await loadAssetBuffer(asset.id);
        if (!buffer) throw new Error('That song could not be loaded.');
        setStatus('Finding the beat…');
        const a = await ensureBeatAnalysis(asset, buffer);
        if (a.beats.beats.length < 16) throw new Error("We couldn't find a steady beat in this song. Try one with a clear rhythm.");
        music = musicFromImport(asset.name, asset.id, buffer.duration, a.beats, a.bpm, target);
      }
      // Shift everything by the count-in so the first cue isn't instant
      const shifted: SessionMusic = {
        ...music,
        durationSec: music.durationSec + COUNT_IN,
        beats: { beats: music.beats.beats.map((b) => b + COUNT_IN), downbeats: music.beats.downbeats.map((b) => b + COUNT_IN) },
        notes: music.notes?.map((n) => ({ ...n, start: n.start + COUNT_IN })),
      };
      const map = generateRhythmMap({ routine, beats: shifted.beats, durationSec: shifted.durationSec, difficulty, seed: Date.now() % 100000 });
      setPhase({ p: 'session', music: shifted, map, buffer });
    } catch (e) {
      setError((e as Error).message);
      setPhase({ p: 'setup' });
    } finally {
      setStatus('');
    }
  }

  if (phase.p === 'session')
    return <Session routine={routine} difficulty={difficulty} music={phase.music} map={phase.map} buffer={phase.buffer} onExit={(elapsed) => setPhase({ p: 'done', music: phase.music, map: phase.map, elapsed })} />;

  if (phase.p === 'done') {
    const done = cuesPassed(phase.map, phase.elapsed);
    return (
      <div className="page">
        <div className="card capture" style={{ maxWidth: 620, margin: '40px auto' }}>
          <div className="brand-mark" style={{ width: 64, height: 64, borderRadius: 20 }}>
            <Icon name="sparkle" size={32} />
          </div>
          <h1>{phase.elapsed >= phase.map.durationSec - 0.5 ? 'Session complete' : 'Session ended'}</h1>
          <p className="dim" style={{ margin: 0 }}>
            {routine.name} to “{phase.music.title}”
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <span className="chip">{formatTime(Math.min(phase.elapsed, phase.map.durationSec) - COUNT_IN)} active</span>
            <span className="chip">{done} movements guided</span>
            <span className="chip">{phase.map.bpm} BPM</span>
          </div>
          <p className="faint" style={{ fontSize: 13 }}>
            Musicise shows the moves; it doesn't track whether you did them.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={() => start()}>
              Go again
            </button>
            <button className="btn" onClick={() => setPhase({ p: 'setup' })}>
              Change settings
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Move to music</h1>
          <p className="dim" style={{ margin: '6px 0 0' }}>
            Pick a workout and a song. Moves fall down the lanes; do each one as it reaches the yellow line.
          </p>
        </div>
      </div>
      {error && (
        <div className="notice error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <h3 style={{ marginBottom: 10 }}>1. Workout</h3>
      <div className="versions" role="radiogroup" aria-label="Workout" style={{ marginBottom: 22 }}>
        {ROUTINES.map((r) => (
          <button key={r.id} role="radio" aria-checked={r.id === routineId} className={`version ${r.id === routineId ? 'active' : ''}`} onClick={() => setRoutineId(r.id)}>
            <div className="row" style={{ gap: 6, marginBottom: 4 }}>
              {r.lanes.map((l) => (
                <span key={l.id} style={{ width: 10, height: 10, borderRadius: 3, background: l.color, display: 'inline-block' }} />
              ))}
              <span className="faint" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {r.posture}
              </span>
            </div>
            <b>{r.name}</b>
            <small>{r.tagline}</small>
          </button>
        ))}
      </div>

      <h3 style={{ marginBottom: 10 }}>2. Music</h3>
      <div className="list" style={{ marginBottom: 22 }} role="radiogroup" aria-label="Music">
        <MusicRow selected={choice.kind === 'starter'} onSelect={() => setChoice({ kind: 'starter' })} title="Starter groove" meta="Built in · 100 BPM" />
        {songs.map((s) => (
          <MusicRow key={s.id} selected={choice.kind === 'song' && choice.id === s.id} onSelect={() => setChoice({ kind: 'song', id: s.id })} title={s.title} meta={`Your song · ${Math.round(s.tempo.segments[0]?.bpm ?? 0)} BPM · loops to fill the session`} />
        ))}
        {imports.map((a) => (
          <MusicRow key={a.id} selected={choice.kind === 'import' && choice.id === a.id} onSelect={() => setChoice({ kind: 'import', id: a.id })} title={a.name} meta={`Imported · ${formatTime(a.durationSec)}${a.beatAnalysis ? ` · ${Math.round(a.beatAnalysis.bpm)} BPM` : ' · beat found on start'}`} />
        ))}
        <div>
          <button className="btn small" onClick={() => fileInput.current?.click()}>
            <Icon name="upload" size={16} /> Import a song from this device
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importSong(f);
            }}
          />
        </div>
      </div>

      <div className="row" style={{ gap: 28, alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h3 style={{ marginBottom: 10 }}>3. Intensity</h3>
          <div className="row" role="radiogroup" aria-label="Intensity">
            {(Object.keys(DIFFICULTIES) as Difficulty[]).map((d) => (
              <button key={d} role="radio" aria-checked={d === difficulty} className={`btn small ${d === difficulty ? 'toggled' : ''}`} onClick={() => setDifficulty(d)} title={DIFFICULTIES[d].description}>
                {DIFFICULTIES[d].label}
              </button>
            ))}
          </div>
          <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>
            {DIFFICULTIES[difficulty].description}
          </p>
        </div>
        <div>
          <h3 style={{ marginBottom: 10 }}>4. Length</h3>
          <div className="row" role="radiogroup" aria-label="Length">
            {LENGTHS.map((m) => (
              <button key={m} role="radio" aria-checked={m === minutes} className={`btn small ${m === minutes ? 'toggled' : ''}`} onClick={() => setMinutes(m)}>
                {m} min
              </button>
            ))}
          </div>
          {choice.kind === 'import' && <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>Imported songs end when the song ends.</p>}
        </div>
      </div>

      <div className="notice" style={{ marginBottom: 18, maxWidth: 720 }}>
        General activity guidance, not medical advice or therapy. Move within a comfortable range and stop if anything hurts or you feel unwell.
      </div>
      <button className="btn primary" onClick={() => start()} disabled={phase.p === 'preparing'} style={{ padding: '12px 26px', fontSize: 17 }}>
        {phase.p === 'preparing' ? <div className="spinner" style={{ width: 18, height: 18 }} /> : <Icon name="play" />}
        {phase.p === 'preparing' ? status || 'Preparing…' : 'Start workout'}
      </button>
    </div>
  );
}

function MusicRow({ selected, onSelect, title, meta }: { selected: boolean; onSelect: () => void; title: string; meta: string }) {
  return (
    <button role="radio" aria-checked={selected} className={`list-row version ${selected ? 'active' : ''}`} onClick={onSelect} style={{ textAlign: 'left' }}>
      <Icon name="wave" />
      <div className="grow">
        <b>{title}</b>
        <div className="faint" style={{ fontSize: 12 }}>
          {meta}
        </div>
      </div>
    </button>
  );
}

function Session({ routine, difficulty, music, map, buffer, onExit }: { routine: ExerciseRoutine; difficulty: Difficulty; music: SessionMusic; map: RhythmMap; buffer: AudioBuffer | null; onExit: (elapsed: number) => void }) {
  const player = useMemo(() => new Player(), []);
  const [paused, setPaused] = useState(false);
  const [clicks, setClicks] = useState(true);
  const [hud, setHud] = useState({ pos: 0, act: {} as Record<string, number>, cue: '', cueLane: '', active: false, section: map.sections[0], pose: routine.movements[0].pose });

  // Audio: notes or song buffer (delayed by the count-in), plus beat clicks
  useEffect(() => {
    let silentLead: AudioBuffer | null = null;
    if (buffer) {
      // Prepend count-in silence so the buffer lines up with the shifted beats
      const lead = Math.round(COUNT_IN * buffer.sampleRate);
      const len = Math.min(buffer.length, Math.round((music.durationSec - COUNT_IN) * buffer.sampleRate));
      silentLead = new AudioBuffer({ length: lead + len, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
      for (let c = 0; c < buffer.numberOfChannels; c++) silentLead.getChannelData(c).set(buffer.getChannelData(c).subarray(0, len), lead);
    }
    player.setSource({
      notes: music.notes,
      instrument: music.instrument,
      buffer: silentLead,
      duration: music.durationSec,
      clicks: clicks ? { beats: music.beats.beats, downbeats: music.beats.downbeats, volume: buffer ? 0.25 : 0.45 } : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clicks]);

  useEffect(() => {
    player.onEnded = () => onExit(music.durationSec);
    void player.play();
    return () => player.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // HUD at ~20 fps (the lanes themselves are drawn every frame from the clock)
  useEffect(() => {
    const t = setInterval(() => {
      const pos = player.position();
      const cur = currentOrNextEvent(map, pos);
      const mv = cur ? routine.movements.find((m) => m.id === cur.event.movementId) : undefined;
      const holdingEnded = cur?.active && cur.event.duration > 0 && pos > cur.event.time + cur.event.duration;
      setHud({
        pos,
        act: laneActivation(map, pos),
        cue: mv ? (holdingEnded ? mv.releaseCue ?? 'Release' : mv.cue) : '',
        cueLane: cur?.event.lanes[0] ?? '',
        active: !!cur?.active,
        section: sectionAt(map, pos),
        pose: poseFor(routine, cur?.event),
      });
    }, 50);
    return () => clearInterval(t);
  }, [player, map, routine]);

  const getPos = useCallback(() => player.position(), [player]);

  const togglePause = async () => {
    if (player.playing) {
      player.pause();
      setPaused(true);
    } else {
      await player.play();
      setPaused(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        e.preventDefault();
        void togglePause();
      } else if (e.key === 'Escape') onExit(player.position());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const countIn = hud.pos < COUNT_IN ? Math.ceil(COUNT_IN - hud.pos) : 0;
  const progress = Math.min(1, hud.pos / map.durationSec);
  const laneColor = routine.lanes.find((l) => l.id === hud.cueLane)?.color ?? '#fff';
  const sectionLabel = hud.section ? { warmup: 'Warm-up', work: hud.section.label, rest: 'Rest', cooldown: 'Cool-down' }[hud.section.kind] : '';

  return (
    <div className="exercise">
      <header className="ex-hud">
        <div>
          <div className="ex-kicker">
            {routine.name} · {DIFFICULTIES[difficulty].label}
          </div>
          <div className="ex-title">{music.title}</div>
        </div>
        <div className="ex-section">{sectionLabel}</div>
        <div style={{ textAlign: 'right' }}>
          <div className="ex-kicker">BPM</div>
          <div className="ex-bpm">{Math.round(map.bpm)}</div>
        </div>
        <div className="ex-progress" aria-label={`Progress ${Math.round(progress * 100)}%`}>
          <i style={{ width: `${progress * 100}%` }} />
          {map.sections
            .filter((s) => s.kind === 'rest')
            .map((s) => (
              <b key={s.start} style={{ left: `${(s.start / map.durationSec) * 100}%`, width: `${((s.end - s.start) / map.durationSec) * 100}%` }} />
            ))}
        </div>
      </header>

      <div className="ex-body">
        <div className="ex-stage-wrap">
          <ExerciseStage routine={routine} map={map} beats={music.beats.beats} getPos={getPos} lookahead={LOOKAHEAD[difficulty]} />
          {countIn > 0 && <div className="ex-countin">{countIn}</div>}
        </div>
        <aside className="ex-side">
          <div className="ex-cue" style={{ borderColor: hud.active ? laneColor : 'var(--line)', color: hud.active ? laneColor : 'var(--text-dim)' }} aria-live="polite">
            {countIn > 0 ? 'Get ready' : hud.section?.kind === 'rest' ? 'Rest and breathe' : hud.cue ? `${hud.active ? '' : 'Next: '}${hud.cue}` : 'Nice and easy'}
          </div>
          <div className="ex-guide">
            <GuideFigure routine={routine} act={hud.act} pose={hud.pose} />
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn icon primary" onClick={togglePause} aria-label={paused ? 'Resume' : 'Pause'}>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
            <button className="btn small" onClick={() => onExit(player.position())}>
              End session
            </button>
            <button className={`btn small ${clicks ? 'toggled' : ''}`} onClick={() => setClicks((c) => !c)} aria-pressed={clicks}>
              Beat click
            </button>
          </div>
          <p className="faint" style={{ fontSize: 12, textAlign: 'center', margin: 0 }}>
            {formatTime(Math.max(0, hud.pos - COUNT_IN))} / {formatTime(map.durationSec - COUNT_IN)} · <span className="kbd">Space</span> pause
          </p>
        </aside>
      </div>
    </div>
  );
}

function formatTime(s: number): string {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
