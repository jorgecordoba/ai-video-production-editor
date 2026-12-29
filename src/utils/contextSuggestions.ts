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

const SCORE_NOTE = / ?Multimodal similarity -?[\d.]{1,8}%\./g;
const withoutScore = <T extends object>(record: T, field: string): T => {
  const text = (record as Record<string, unknown> | null)?.[field];
  if (typeof text !== 'string') return record;
  const clean = text.replace(SCORE_NOTE, '');
  return clean === text ? record : { ...record, [field]: clean.trim() };
};

/**
 * Earlier versions wrote the score of a match into the purpose of its reference, and so into the prompts (#193).
 * Takes it out of a saved shot: its references, and the prompts that a continuity pass saved.
 */
export const withoutSavedScores = <T extends object>(shot: T): T => {
  let next = withoutScore(withoutScore(shot, 'continuityRefinedPrompt'), 'filmingContinuityRefinedPrompt');
  for (const list of ['contextReferences', 'filmingReferences']) {
    const saved = (next as Record<string, unknown>)[list];
    if (!Array.isArray(saved)) continue;
    const clean = saved.map((entry) => withoutScore(entry, 'purpose'));
    if (clean.some((entry, index) => entry !== saved[index])) next = { ...next, [list]: clean };
  }
  // "Reuse this prompt" copies the basePrompt of a record to the shot; what was really sent stays in it.
  for (const name of ['takeRecords', 'imageRecords']) {
    const records = (next as Record<string, unknown>)[name];
    if (!records || typeof records !== 'object' || Array.isArray(records)) continue;
    const clean = Object.entries(records).map(([url, record]) => [url, withoutScore(record, 'basePrompt')] as const);
    if (clean.some(([url, record]) => record !== (records as Record<string, unknown>)[url])) next = { ...next, [name]: Object.fromEntries(clean) };
  }
  return next;
};
