/** Each pitch class gets its own hue so beginners can recognise repeated notes at a glance. */
export function pitchColor(pitch: number, alpha = 1): string {
  const pc = ((Math.round(pitch) % 12) + 12) % 12;
  const hue = (pc * 30 + 250) % 360;
  return `hsla(${hue}, 85%, 68%, ${alpha})`;
}
