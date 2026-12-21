/** One-shot messages passed between screens (e.g. analysis warnings → Studio). In memory, so it works where web storage is blocked. */
const pending = new Map<string, string[]>();

export function setWarnings(compositionId: string, warnings: string[]) {
  if (warnings.length) pending.set(compositionId, warnings);
}

export function takeWarnings(compositionId: string): string[] {
  const w = pending.get(compositionId) ?? [];
  pending.delete(compositionId);
  return w;
}
