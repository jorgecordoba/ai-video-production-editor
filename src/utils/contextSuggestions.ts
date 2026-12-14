/**
 * How context memory picks project assets for a shot from the ranked embedding matches.
 *
 * Only matches at or above MIN_CONTEXT_SCORE are kept. Before, the two best matches were always
 * kept however weak they were, so a shot could get unrelated anchors (for example a character who
 * is not in it) just because the project had few assets.
 */

export const MIN_CONTEXT_SCORE = 54;
export const MAX_CONTEXT_SUGGESTIONS = 5;

export type ContextSourceKind = 'reference' | 'moodboard' | 'research' | 'shot';

const LIMITS: Record<ContextSourceKind, number> = { reference: 3, moodboard: 2, research: 2, shot: 1 };

export const pickContextSuggestions = <T extends { candidate: { key: string; sourceKind: ContextSourceKind }; score: number }>(
  ranked: T[],
  minScore = MIN_CONTEXT_SCORE,
): T[] => {
  const selected: T[] = [];
  for (const entry of ranked) {
    if (selected.length >= MAX_CONTEXT_SUGGESTIONS) break;
    if (entry.score < minScore) continue;
    if (selected.some((picked) => picked.candidate.key === entry.candidate.key)) continue;
    const sameKind = selected.filter((picked) => picked.candidate.sourceKind === entry.candidate.sourceKind).length;
    if (sameKind >= LIMITS[entry.candidate.sourceKind]) continue;
    selected.push(entry);
  }
  return selected;
};

/** Motion references from earlier takes: one per video, best two, strong matches only. */
export const pickContextVideoSuggestions = <T extends { candidate: { videoUrl?: string }; score: number }>(
  ranked: T[],
  minScore = MIN_CONTEXT_SCORE,
): T[] =>
  ranked
    .filter((entry) => entry.candidate.videoUrl)
    .filter((entry, index, array) => index === array.findIndex((other) => other.candidate.videoUrl === entry.candidate.videoUrl))
    .filter((entry) => entry.score >= minScore)
    .slice(0, 2);
