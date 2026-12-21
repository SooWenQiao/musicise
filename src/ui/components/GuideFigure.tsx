import type { ExerciseRoutine, GuidePose } from '../../domain/types';

/**
 * Simple vector guide character that demonstrates the current movement.
 * `act` holds 0..1 activation per lane id (see exercise/session.laneActivation).
 * It only shows what to do; it does not (and cannot) check what the user did.
 */
export function GuideFigure({ routine, act, pose }: { routine: ExerciseRoutine; act: Record<string, number>; pose: GuidePose }) {
  const [a, b] = routine.lanes;
  const ca = a.color;
  const cb = b?.color ?? a.color;
  const va = act[a.id] ?? 0;
  const vb = b ? act[b.id] ?? 0 : 0;
  const body = '#e9e6ff';

  if (routine.posture === 'seated') {
    // Side view on a chair. Left leg drawn behind (teal), right in front (pink).
    const foot = (x: number, v: number, color: string, back: boolean) => {
      const heelX = x;
      const heelY = 214;
      let rot = 0;
      let lift = 0;
      let pivotX = heelX;
      if (pose === 'toe-raise') rot = -28 * v;
      else if (pose === 'heel-raise') {
        rot = 22 * v;
        pivotX = heelX + 34;
      } else lift = -12 * v;
      return (
        <g opacity={back ? 0.75 : 1}>
          <line x1={x - 6} y1={150} x2={heelX} y2={heelY + lift - 6} stroke={body} strokeWidth={9} strokeLinecap="round" />
          <g transform={`rotate(${rot} ${pivotX} ${heelY}) translate(0 ${lift})`}>
            <path d={`M${heelX - 4} ${heelY - 8} q 2 10 12 10 h 26 q 6 0 6 -5 q -2 -6 -14 -8 z`} fill={color} stroke={color} strokeWidth={2} strokeLinejoin="round" />
          </g>
          {v > 0.6 && <circle cx={heelX + 30} cy={heelY - 14} r={6 + 10 * v} fill="none" stroke={color} strokeOpacity={0.6 * v} strokeWidth={2} />}
        </g>
      );
    };
    return (
      <svg viewBox="0 0 260 240" className="guide" role="img" aria-label="Guide showing the movement">
        <ellipse cx={130} cy={226} rx={110} ry={10} fill="rgba(139,108,255,0.2)" />
        {/* chair */}
        <path d="M70 150 h70 M75 150 v70 M135 150 v70 M70 150 v-80" stroke="#6b62b5" strokeWidth={6} strokeLinecap="round" fill="none" />
        {/* torso + head */}
        <line x1={84} y1={140} x2={90} y2={78} stroke={body} strokeWidth={10} strokeLinecap="round" />
        <circle cx={93} cy={58} r={17} fill="#2a2460" stroke={body} strokeWidth={4} />
        <circle cx={99} cy={56} r={2.5} fill={body} />
        <path d="M95 64 q5 4 9 0" stroke={body} strokeWidth={2} fill="none" strokeLinecap="round" />
        <line x1={90} y1={92} x2={128} y2={122} stroke={body} strokeWidth={8} strokeLinecap="round" />
        {/* thighs */}
        <line x1={86} y1={146} x2={150} y2={146} stroke={body} strokeWidth={10} strokeLinecap="round" />
        {foot(150, va, ca, true)}
        <line x1={86} y1={152} x2={158} y2={152} stroke={body} strokeWidth={10} strokeLinecap="round" />
        {foot(160, vb, cb, false)}
      </svg>
    );
  }

  if (routine.posture === 'desk') {
    // Hand on a table, seen from the side: palm-heel (lane a) and fingertips (lane b).
    const palmDown = va;
    const fingerDown = vb;
    return (
      <svg viewBox="0 0 260 200" className="guide" role="img" aria-label="Guide showing the hand movement">
        <rect x={10} y={150} width={240} height={10} rx={5} fill="#3a3380" />
        <ellipse cx={95} cy={150} rx={34} ry={6} fill={ca} opacity={0.15 + 0.6 * palmDown} />
        <ellipse cx={192} cy={150} rx={18} ry={5} fill={cb} opacity={0.15 + 0.6 * fingerDown} />
        <g transform={`translate(0 ${-26 + 24 * Math.max(palmDown, fingerDown * 0.3)})`}>
          {/* forearm */}
          <path d="M-10 110 L 60 118" stroke={body} strokeWidth={22} strokeLinecap="round" />
          {/* palm */}
          <path d="M55 104 q 40 -14 85 0 l 0 26 q -40 8 -85 0 z" fill="#2a2460" stroke={ca} strokeWidth={3} strokeLinejoin="round" />
          {/* fingers rotate down around the knuckles */}
          <g transform={`rotate(${22 * fingerDown - 6} 138 112)`}>
            {[0, 7, 14].map((dy) => (
              <line key={dy} x1={140} y1={106 + dy} x2={192} y2={110 + dy * 0.8} stroke={cb} strokeWidth={6} strokeLinecap="round" />
            ))}
          </g>
        </g>
      </svg>
    );
  }

  // Standing, front view
  const squat = pose === 'squat' ? Math.max(va, vb) : 0;
  const jack = pose === 'jack' ? Math.max(va, vb) : 0;
  const hipY = 128 + 30 * squat;
  const shoulderY = 70 + 30 * squat;
  const headY = 48 + 30 * squat;
  const kneeL = pose === 'knee-lift' ? va : 0;
  const kneeR = pose === 'knee-lift' ? vb : 0;
  const punchL = pose === 'punch' ? va : 0;
  const punchR = pose === 'punch' ? vb : 0;
  const leg = (side: -1 | 1, lift: number, color: string) => {
    const hipX = 130 + side * 12;
    const spread = 26 * jack;
    const kneeX = hipX + side * (6 + spread / 2 + 18 * squat);
    const kneeY = hipY + 42 - 34 * lift;
    const footX = hipX + side * (8 + spread);
    const footY = lift > 0 ? kneeY + 40 - 20 * lift : 214;
    return <polyline points={`${hipX},${hipY} ${kneeX},${kneeY} ${footX},${footY}`} stroke={color} strokeWidth={10} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
  };
  const arm = (side: -1 | 1, punch: number, color: string) => {
    const sx = 130 + side * 22;
    if (jack > 0) {
      return <polyline points={`${sx},${shoulderY} ${sx + side * 26},${shoulderY - 30 * jack} ${sx + side * (20 - 10 * jack)},${shoulderY - 70 * jack}`} stroke={color} strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
    }
    return <polyline points={`${sx},${shoulderY} ${sx + side * (14 + 18 * punch)},${shoulderY + 30 - 30 * punch} ${sx + side * (4 + 50 * punch)},${shoulderY + 20 - 24 * punch}`} stroke={color} strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
  };
  return (
    <svg viewBox="0 0 260 240" className="guide" role="img" aria-label="Guide showing the movement">
      <ellipse cx={130} cy={222} rx={90} ry={9} fill="rgba(139,108,255,0.2)" />
      {leg(-1, kneeL, ca)}
      {leg(1, kneeR, cb)}
      <line x1={130} y1={hipY} x2={130} y2={shoulderY} stroke={body} strokeWidth={12} strokeLinecap="round" />
      {arm(-1, punchL, ca)}
      {arm(1, punchR, cb)}
      <circle cx={130} cy={headY - 4} r={17} fill="#2a2460" stroke={body} strokeWidth={4} />
      <circle cx={124} cy={headY - 6} r={2.5} fill={body} />
      <circle cx={136} cy={headY - 6} r={2.5} fill={body} />
      <path d={`M124 ${headY + 2} q6 5 12 0`} stroke={body} strokeWidth={2} fill="none" strokeLinecap="round" />
    </svg>
  );
}
