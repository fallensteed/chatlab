/** What a subscribe does for one channel (docs/events.md, Resume protocol). */
export type ResumePlan =
  | { kind: 'live' }
  | { kind: 'replay'; afterSeq: number }
  | { kind: 'resync'; reason: 'retention' | 'tooFarBehind' };

/**
 * Decides how to catch a client up. `oldestSeq` is the lowest seq still in the log, or null
 * when none remain; the client's `lastSeq` is null when it asks for live events only.
 */
export function planResume(
  lastSeq: number | null,
  oldestSeq: number | null,
  lastSeqOfChannel: number,
  maxReplay: number,
): ResumePlan {
  if (lastSeq === null) return { kind: 'live' };
  const oldestRetained = oldestSeq ?? lastSeqOfChannel + 1;
  if (lastSeq < oldestRetained - 1) return { kind: 'resync', reason: 'retention' };
  if (lastSeqOfChannel - lastSeq > maxReplay) return { kind: 'resync', reason: 'tooFarBehind' };
  return { kind: 'replay', afterSeq: lastSeq };
}
