import type { ScriptRevision } from '../types.ts';

const line = (text: string, max: number) => text.slice(0, 1000).replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Revisions of a project file that can be shown: each with an id and its text. */
export const readScriptRevisions = (value: unknown): ScriptRevision[] => {
    const ids = new Set<string>();
    return (Array.isArray(value) ? value : []).flatMap((raw, index): ScriptRevision[] => {
    if (!raw || typeof raw !== 'object' || typeof raw.script !== 'string') return [];
    const own = typeof raw.id === 'string' ? raw.id.slice(0, 80) : '';
    let id = own || `version-${index}`;
    while (ids.has(id)) id = `${id}-${index}`;
    ids.add(id);
    const { diff: _diff, summary: _summary, ...rest } = raw;
    return [{
        ...rest,
        id,
        label: typeof raw.label === 'string' && line(raw.label, 80) ? line(raw.label, 80) : `Version ${index + 1}`,
        createdAt: typeof raw.createdAt === 'string' ? line(raw.createdAt, 64) : '',
        script: raw.script,
        ...(typeof raw.diff === 'string' ? { diff: raw.diff } : {}),
        ...(Array.isArray(raw.summary) ? { summary: raw.summary.filter((entry: unknown): entry is string => typeof entry === 'string').slice(0, 20).map((entry: string) => line(entry, 300)) } : {}),
    }];
    });
};

/**
 * The list with a new version of the script. The text it replaces is kept too when no revision has it.
 * `proposal`: the script changed while this version was being written, so it is only listed (#49 review).
 */
export const addScriptRevision = (revisions: ScriptRevision[] | undefined, current: string, revised: string, options: { diff?: string; summary?: string[]; proposal?: boolean } = {}, now = Date.now()): { revisions: ScriptRevision[]; label: string } => {
    const createdAt = new Date(now).toISOString();
    const list = [...(revisions || [])];
    if (!list.some((entry) => entry.label === 'Original')) list.push({ id: `rev-${now}-original`, label: 'Original', createdAt, script: current });
    else if (current.trim() && !list.some((entry) => entry.script === current)) list.push({ id: `rev-${now}-edited`, label: 'Your edits before the next one', createdAt, script: current });
    const label = `Revision ${list.filter((entry) => entry.label.startsWith('Revision ')).length + 1}`;
    list.push({ id: `rev-${now}`, label: options.proposal ? `${label} (not applied)` : label, createdAt, script: revised, diff: options.diff, summary: options.summary });
    return { revisions: list, label };
};

export type RevisionChange = { kind: 'add' | 'remove'; text: string };
const MAX_CELLS = 4_000_000;

/** The lines that differ between two texts, in order; blank lines do not count. */
export const revisionChanges = (from: string, to: string): RevisionChange[] => {
    const rows = (text: string) => text.split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean);
    const a = rows(from);
    const b = rows(to);
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    const left = a.slice(start, endA);
    const right = b.slice(start, endB);
    // Two very different long texts: whole blocks instead of a slow comparison.
    if (left.length * right.length > MAX_CELLS) return [...left.map((text) => ({ kind: 'remove' as const, text })), ...right.map((text) => ({ kind: 'add' as const, text }))];
    const width = right.length + 1;
    const common = new Uint32Array((left.length + 1) * width);
    for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) common[i * width + j] = left[i] === right[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    const changes: RevisionChange[] = [];
    let i = 0;
    let j = 0;
    while (i < left.length || j < right.length) {
        if (i < left.length && j < right.length && left[i] === right[j]) { i++; j++; } else if (j >= right.length || (i < left.length && common[(i + 1) * width + j] >= common[i * width + j + 1])) changes.push({ kind: 'remove', text: left[i++] });
        else changes.push({ kind: 'add', text: right[j++] });
    }
    return changes;
};
