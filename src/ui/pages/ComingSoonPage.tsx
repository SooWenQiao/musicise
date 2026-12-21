const COPY = {
  play: {
    title: 'Play',
    lead: 'Turn any song in your library into a rhythm game.',
    points: ['Falling notes in coloured lanes, timed to the music', 'Works with your own melodies and imported songs', 'Easy, normal and hard maps from the same song'],
  },

};

export function ComingSoonPage({ kind }: { kind: keyof typeof COPY }) {
  const c = COPY[kind];
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="chip soon" style={{ marginBottom: 10 }}>
            Not built yet
          </span>
          <h1>{c.title}</h1>
        </div>
      </div>
      <div className="card" style={{ maxWidth: 640 }}>
        <p style={{ marginTop: 0, fontSize: 17 }}>{c.lead}</p>
        <ul className="dim">
          {c.points.map((p) => (
            <li key={p} style={{ marginBottom: 6 }}>
              {p}
            </li>
          ))}
        </ul>
        <p className="faint" style={{ marginBottom: 0 }}>
          This mode is planned next. In the meantime, make and save melodies in <a href="#/create">Create</a>; they will be playable here once it is ready.
        </p>
      </div>
    </div>
  );
}
