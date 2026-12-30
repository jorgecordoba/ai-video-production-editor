import { agesOfFrame } from './shotAge.ts';
import { isRecord } from './savedLists.ts';
import { unknownFieldsOf } from './unknownFields.ts';
import { samePassage } from './scriptPassages.ts';
import type { MediaArchiveOrigin, MediaItem, ReferenceItem, ShotPrompt } from '../types';
import { screenOrder } from './shotOrder.ts';
import { takesOf } from './shotTakes.ts';

/**
 * Structural edits to the shot list (delete, move to another scene, move inside a scene,
 * insert). The internal shot number (`shot.shot`) never changes: frames on disk, review notes,
 * Scene Wall links and Kling multi-frame slots all point at it. What changes is the position
 * inside the scene (`sceneShotNumber`) and the visible label ("3.2"), recomputed for every
 * scene an edit touches. The returned list is in screen order (scene, then position).
 */

type Shot = Pick<ShotPrompt, 'shot' | 'sceneNumber' | 'sceneShotNumber' | 'shotLabel' | 'multiFrameShotNumbers'>;

const sceneOf = (shot: Shot): number | null => (Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null);

/** Renumber positions 1..n and labels "scene.n" inside the given scenes, keeping their current order. */
export const relabelScenes = <T extends Shot>(shots: T[], sceneNumbers: Iterable<number | null>): T[] => {
    const scenes = new Set<number>();
    for (const scene of sceneNumbers) if (scene !== null && Number.isFinite(scene)) scenes.add(Number(scene));
    const ordered = screenOrder(shots);
    const counters = new Map<number, number>();
    return ordered.map((shot) => {
        const scene = sceneOf(shot);
        if (scene === null || !scenes.has(scene)) return shot;
        const position = (counters.get(scene) || 0) + 1;
        counters.set(scene, position);
        if (shot.sceneShotNumber === position && shot.shotLabel === `${scene}.${position}`) return shot;
        return { ...shot, sceneShotNumber: position, shotLabel: `${scene}.${position}` };
    });
};

/** The next free internal number. */
export const nextShotNumber = (shots: Shot[]) => shots.reduce((max, shot) => Math.max(max, shot.shot), 0) + 1;

/** Remove shots; Kling multi-frame slots that pointed at them are emptied. */
export const deleteShots = <T extends Shot>(shots: T[], shotNumbers: number[]): T[] => {
    const removed = new Set(shotNumbers);
    const gone = shots.filter((shot) => removed.has(shot.shot));
    if (gone.length === 0) return shots;
    const kept = shots
        .filter((shot) => !removed.has(shot.shot))
        .map((shot) => (shot.multiFrameShotNumbers?.some((value) => value !== null && removed.has(value))
            ? { ...shot, multiFrameShotNumbers: shot.multiFrameShotNumbers.map((value) => (value !== null && removed.has(value) ? null : value)) }
            : shot));
    return relabelScenes(kept, gone.map(sceneOf));
};

/** Move a shot to the end of another scene (null = no scene). */
export const moveShotToScene = <T extends Shot>(shots: T[], shotNumber: number, targetScene: number | null): T[] => {
    const shot = shots.find((entry) => entry.shot === shotNumber);
    if (!shot) return shots;
    const fromScene = sceneOf(shot);
    if (fromScene === targetScene) return shots;
    // Make the target's positions 1..n first, so "the end" is well defined.
    const normalised = relabelScenes(shots.filter((entry) => entry.shot !== shotNumber), [targetScene]);
    const lastPosition = normalised.filter((entry) => sceneOf(entry) === targetScene).length;
    const moved = [...normalised, shot].map((entry) => (entry.shot !== shotNumber ? entry : targetScene === null
        ? { ...entry, sceneNumber: undefined, sceneShotNumber: undefined, shotLabel: undefined }
        : { ...entry, sceneNumber: targetScene, sceneShotNumber: lastPosition + 1, shotLabel: undefined }));
    return relabelScenes(moved, [fromScene, targetScene]);
};

/** Swap a shot with its neighbour inside the same scene. Shots without a scene cannot be moved. */
export const moveShotWithinScene = <T extends Shot>(shots: T[], shotNumber: number, direction: -1 | 1): T[] => {
    const shot = shots.find((entry) => entry.shot === shotNumber);
    const scene = shot ? sceneOf(shot) : null;
    if (!shot || scene === null) return shots;
    // Positions may have gaps or duplicates (older projects): make them 1..n first.
    const normalised = relabelScenes(shots, [scene]);
    const inScene = normalised.filter((entry) => sceneOf(entry) === scene);
    const index = inScene.findIndex((entry) => entry.shot === shotNumber);
    const neighbour = inScene[index + direction];
    if (!neighbour) return shots;
    const a = inScene[index].sceneShotNumber;
    const b = neighbour.sceneShotNumber;
    const swapped = normalised.map((entry) => (entry.shot === shotNumber
        ? { ...entry, sceneShotNumber: b }
        : entry.shot === neighbour.shot ? { ...entry, sceneShotNumber: a } : entry));
    return relabelScenes(swapped, [scene]);
};

/** Where a shot sits inside its scene, for enabling "earlier" / "later". */
export const scenePosition = (shots: Shot[], shotNumber: number): { index: number; count: number } | null => {
    const shot = shots.find((entry) => entry.shot === shotNumber);
    const scene = shot ? sceneOf(shot) : null;
    if (!shot || scene === null) return null;
    const inScene = screenOrder(shots.filter((entry) => sceneOf(entry) === scene));
    return { index: inScene.findIndex((entry) => entry.shot === shotNumber), count: inScene.length };
};

/**
 * Insert a new shot right after `afterShotNumber` (same scene), or at the end when it is null.
 * The new shot gets the next number never used in this project: above every current shot and
 * above `highestEver` (the highest number the project has used, deleted shots included), so the
 * number returned is final and is not reissued later. No other shot is renumbered.
 */
export const insertShotAfter = <T extends Shot>(shots: T[], newShot: T, afterShotNumber: number | null, highestEver = 0): { shots: T[]; shotNumber: number } => {
    const shotNumber = Math.max(nextShotNumber(shots), highestEver + 1);
    const after = afterShotNumber === null ? null : shots.find((entry) => entry.shot === afterShotNumber) ?? null;
    const scene = after ? sceneOf(after) : sceneOf(newShot);
    if (scene === null) {
        const inserted = { ...newShot, shot: shotNumber, sceneNumber: undefined, sceneShotNumber: undefined, shotLabel: undefined };
        return { shots: screenOrder([...shots, inserted]), shotNumber };
    }
    const normalised = relabelScenes(shots, [scene]);
    const afterPosition = after
        ? Number(normalised.find((entry) => entry.shot === after.shot)?.sceneShotNumber ?? 0)
        : normalised.filter((entry) => sceneOf(entry) === scene).length;
    // Half a step after the anchor, then relabel turns it into a whole position.
    const inserted = { ...newShot, shot: shotNumber, sceneNumber: scene, sceneShotNumber: afterPosition + 0.5, shotLabel: undefined };
    return { shots: relabelScenes([...normalised, inserted], [scene]), shotNumber };
};

/** Where "Add Extra Shot" puts the new shot: first in a scene, or right after a shot. */
export type InsertPosition = { kind: 'start'; scene: number } | { kind: 'after'; shot: number };

export const encodeInsertPosition = (position: InsertPosition) =>
    (position.kind === 'start' ? `start:${position.scene}` : `after:${position.shot}`);

export const parseInsertPosition = (value: string): InsertPosition | null => {
    const match = /^(start|after):(-?\d+(?:\.\d+)?)$/.exec(value);
    if (!match) return null;
    const number = Number(match[2]);
    return match[1] === 'start' ? { kind: 'start', scene: number } : { kind: 'after', shot: number };
};

export type InsertPositionGroup = { scene: number | null; label: string; options: Array<{ value: string; label: string }> };

/**
 * The positions offered for a new shot, grouped by scene in screen order. With a scene given
 * (a scene tab instead of "All"), only that scene is offered, even when it has no shots yet.
 * Each scene starts with "At the start of Scene N", so a shot can go first. Shots without a
 * scene are ordered by shot number and a new shot gets the highest number, so it can only go at
 * their end: one "At the end (no scene)" option instead of an "After shot N" that would not be
 * kept (review 4, #8).
 */
export const insertPositionGroups = <T extends Shot>(shots: T[], onlyScene: number | null, labelOf: (shot: T) => string): InsertPositionGroup[] => {
    const ordered = screenOrder(shots);
    const scenes: Array<number | null> = [];
    if (onlyScene !== null) scenes.push(onlyScene);
    else for (const shot of ordered) { const scene = sceneOf(shot); if (!scenes.includes(scene)) scenes.push(scene); }
    return scenes.map((scene) => {
        const inScene = ordered.filter((shot) => sceneOf(shot) === scene);
        if (scene === null) {
            const last = inScene.at(-1);
            return { scene, label: 'No scene', options: last ? [{ value: encodeInsertPosition({ kind: 'after', shot: last.shot }), label: 'At the end (no scene)' }] : [] };
        }
        const options = inScene.map((shot) => ({ value: encodeInsertPosition({ kind: 'after', shot: shot.shot }), label: `After shot ${labelOf(shot)}` }));
        if (scene !== null) options.unshift({ value: encodeInsertPosition({ kind: 'start', scene }), label: `At the start of Scene ${scene}` });
        return { scene, label: scene === null ? 'No scene' : `Scene ${scene}`, options };
    }).filter((group) => group.options.length > 0);
};

/** Insert a new shot at a position from insertPositionGroups (same numbering rules as insertShotAfter). */
export const insertShotAt = <T extends Shot>(shots: T[], newShot: T, position: InsertPosition, highestEver = 0): { shots: T[]; shotNumber: number } => {
    if (position.kind === 'after') return insertShotAfter(shots, newShot, position.shot, highestEver);
    const shotNumber = Math.max(nextShotNumber(shots), highestEver + 1);
    const normalised = relabelScenes(shots, [position.scene]);
    // Half a step before position 1, then relabel turns it into position 1.
    const inserted = { ...newShot, shot: shotNumber, sceneNumber: position.scene, sceneShotNumber: 0.5, shotLabel: undefined };
    return { shots: relabelScenes([...normalised, inserted], [position.scene]), shotNumber };
};

const unique = <T>(values: T[]) => Array.from(new Set(values));
const nonEmpty = (value: string | undefined | null): value is string => Boolean(value && value.trim());
/**
 * A shot's takes or frames as one list: the versions plus the current URL when the list lacks it
 * (projects saved by upstream keep the shown take apart from its raw-URL versions).
 */
const versionsOf = (versions: string[] | undefined, current: string | undefined) => {
    const list = (versions || []).filter(Boolean);
    return current && !list.includes(current) ? [...list, current] : list;
};

export type MergePlan = {
    /** The shot that survives (first in screen order); it keeps its number. */
    keep: number;
    /** Shots folded into it and removed. */
    remove: number[];
    /** Scenes the selected shots come from (null = no scene), in screen order. */
    scenes: Array<number | null>;
};

/** The ages of the parts (#242), the earlier one first. Text that AI wrote for other ages goes. */
const mergedAges = (parts: ShotPrompt[], imageUrl: string | null | undefined): Partial<ShotPrompt> => {
    if (!parts.some((shot) => shot.ageSelections)) return {};
    const ages: Record<string, string> = Object.assign({}, ...[...parts].reverse().map((shot) => (isRecord(shot.ageSelections) ? shot.ageSelections : {})));
    const ofFrame = parts.find((shot) => imageUrl && versionsOf(shot.imageVersions, shot.imageUrl).includes(imageUrl));
    const same = Object.keys(ages).every((id) => parts[0].ageSelections?.[id] === ages[id]);
    return {
        ageSelections: Object.keys(ages).length ? ages : undefined,
        frameAges: ofFrame ? agesOfFrame({ ...ofFrame, imageUrl: imageUrl || undefined }) ?? (ofFrame.ageSelections || {}) : undefined,
        edgeAges: parts.map((shot) => (shot.startFrameUrl || shot.endFrameUrl ? shot.edgeAges ?? (shot.ageSelections || {}) : undefined)).find(Boolean),
        ...(same ? {} : { continuityRefinedPrompt: undefined, filmingContinuityRefinedPrompt: undefined }),
    };
};

/** Which shot survives a merge and which scenes are involved. Null when fewer than 2 shots match. */
export const planShotMerge = (shots: Shot[], shotNumbers: number[]): MergePlan | null => {
    const wanted = new Set(shotNumbers);
    const selected = screenOrder(shots.filter((shot) => wanted.has(shot.shot)));
    if (selected.length < 2) return null;
    return { keep: selected[0].shot, remove: selected.slice(1).map((shot) => shot.shot), scenes: unique(selected.map(sceneOf)) };
};

/**
 * Fold several shots into the first one (screen order). Text is joined in order, cast/props and
 * references are unioned, and every frame version and video take is kept as a version of the
 * merged shot (its own selection stays; if it had none, the first available is used). The
 * merged shot goes to `targetScene` (its own scene by default): it keeps its position there,
 * or goes last when that is another scene. Nothing else is renumbered; Kling slots that pointed
 * at a removed shot now point at the merged one.
 */
export const mergeShots = <T extends ShotPrompt>(shots: T[], shotNumbers: number[], targetScene?: number | null): T[] => {
    const plan = planShotMerge(shots, shotNumbers);
    if (!plan) return shots;
    const byNumber = new Map(shots.map((shot) => [shot.shot, shot]));
    const parts = [plan.keep, ...plan.remove].map((n) => byNumber.get(n)!) as T[];
    const [base] = parts;
    const joinText = (pick: (shot: T) => string | undefined) => unique(parts.map(pick).filter(nonEmpty).map((text) => text.trim())).join('\n\n');

    const imageVersions = unique(parts.flatMap((shot) => versionsOf(shot.imageVersions, shot.imageUrl)));
    const imageUrl = base.imageUrl || imageVersions[0];
    const videoVersions = unique(parts.flatMap((shot) => versionsOf(shot.videoVersions, shot.videoUrl)));
    const videoUrl = base.videoUrl || videoVersions[0];
    const firstOf = <K extends keyof T>(key: K) => parts.map((shot) => shot[key]).find((value) => value !== undefined && value !== null && value !== '') as T[K] | undefined;
    const contextReferences = (() => {
        const seen = new Set<string>();
        return parts.flatMap((shot) => shot.contextReferences || []).filter((ref) => (seen.has(ref.id) ? false : (seen.add(ref.id), true)));
    })();
    const labels = parts.map((shot) => shot.shotLabel || String(shot.shot));
    // Runway tasks still waiting on any of the shots are already paid: they move to the merged
    // shot so they can still be collected there.
    const runwayPendingTasks = (() => {
        const seen = new Set<string>();
        return parts.flatMap((shot) => shot.runwayPendingTasks || []).filter((task) => (seen.has(task.taskId) ? false : (seen.add(task.taskId), true)));
    })();
    const filmingReferences = (() => {
        const seen = new Set<string>();
        return parts.flatMap((shot) => shot.filmingReferences || []).filter((ref) => (seen.has(ref.url) ? false : (seen.add(ref.url), true)));
    })();

    const merged: T = {
        ...base,
        description: joinText((shot) => shot.description),
        prompt: joinText((shot) => shot.prompt),
        characters: unique(parts.flatMap((shot) => shot.characters || [])),
        products: unique(parts.flatMap((shot) => shot.products || [])),
        visualTriggers: unique(parts.flatMap((shot) => shot.visualTriggers || [])),
        environment: firstOf('environment') ?? null,
        ...mergedAges(parts, imageUrl),
        contextReferences,
        imageUrl,
        imageVersions: imageVersions.length ? imageVersions : undefined,
        selectedVersionIndex: imageUrl ? imageVersions.indexOf(imageUrl) : undefined,
        sketchUrl: firstOf('sketchUrl'),
        startFrameUrl: firstOf('startFrameUrl'),
        endFrameUrl: [...parts].reverse().map((shot) => shot.endFrameUrl).find(nonEmpty),
        videoUrl,
        videoVersions: videoVersions.length ? videoVersions : undefined,
        selectedVideoIndex: videoUrl ? videoVersions.indexOf(videoUrl) : undefined,
        runwayDrafts: parts.flatMap((shot) => shot.runwayDrafts || []),
        runwayPendingTasks: runwayPendingTasks.length ? runwayPendingTasks : undefined,
        filmingReferences: filmingReferences.length ? filmingReferences : undefined,
        // Reference audio clips of every part, each once (#58).
        filmingAudioReferences: (() => {
            const seen = new Set<string>();
            const clips = parts.flatMap((shot) => shot.filmingAudioReferences || []).filter((clip) => (seen.has(clip.url) ? false : (seen.add(clip.url), true)));
            return clips.length ? clips : undefined;
        })(),
        videoReviews: parts.flatMap((shot) => shot.videoReviews || []),
        // What each take sent follows the take (base shot wins on a shared URL).
        takeRecords: Object.assign({}, ...[...parts].reverse().map((shot) => shot.takeRecords || {})),
        imageRecords: Object.assign({}, ...[...parts].reverse().map((shot) => shot.imageRecords || {})),
        // Every script passage of the parts, each once; an insert only when all of them were (#45).
        scriptPassages: parts.every((shot) => shot.scriptPassages) || parts.some((shot) => shot.scriptPassages?.length)
            ? parts.flatMap((shot) => shot.scriptPassages || []).filter((passage, index, all) => all.findIndex((other) => samePassage(other, passage)) === index)
            : undefined,
        voiceoverText: joinText((shot) => shot.voiceoverText) || undefined,
        motionPrompt: joinText((shot) => shot.motionPrompt) || undefined,
        analysisNotes: [...parts.flatMap((shot) => shot.analysisNotes || []), `Merged from shots ${labels.join(', ')}.`],
    };
    if (!merged.scriptPassages) delete merged.scriptPassages;
    if (!merged.runwayDrafts?.length) delete merged.runwayDrafts;
    if (!merged.videoReviews?.length) delete merged.videoReviews;
    if (!Object.keys(merged.takeRecords || {}).length) delete merged.takeRecords;
    if (!Object.keys(merged.imageRecords || {}).length) delete merged.imageRecords;
    if (!merged.runwayPendingTasks) delete merged.runwayPendingTasks;
    if (!merged.filmingReferences) delete merged.filmingReferences;

    const removed = new Set(plan.remove);
    const rest = shots
        .filter((shot) => !removed.has(shot.shot))
        .map((shot) => (shot.shot === plan.keep ? merged : shot))
        .map((shot) => (shot.multiFrameShotNumbers?.some((value) => value !== null && removed.has(value))
            ? { ...shot, multiFrameShotNumbers: shot.multiFrameShotNumbers.map((value) => (value !== null && removed.has(value) ? plan.keep : value)) }
            : shot));
    const touched = parts.map(sceneOf);
    const target = targetScene === undefined ? sceneOf(base) : targetScene;
    if (target === sceneOf(base)) return relabelScenes(rest, touched);
    return relabelScenes(moveShotToScene(rest, plan.keep, target), [...touched, target]);
};

/**
 * Shot numbers name the files on disk (shot_NN_image_vK, shot_NN_video_vK) and are referenced by
 * reviews, Scene Wall links and Kling slots, so a number is never given to a different shot.
 * `highest` is the highest number this project has ever used. A shot in `next` whose number is
 * not in `prev` but is ≤ that would reuse a retired number, and a second shot with a number
 * already taken would clash: both get fresh numbers (highest + 1, …). Undo does not go through
 * here, so a restored shot keeps its own number.
 */
/**
 * One shot edit through the never-reuse guard, for hosts without App's history (the SDK embed,
 * review 4, L3): the edited list with retired numbers reissued, and the new highest number.
 */
export const guardShotNumbers = <T extends Pick<ShotPrompt, 'shot'>>(prev: T[], next: T[], highest: number) => {
    const shots = reissueRetiredShotNumbers(prev, next, highest);
    return { shots, highest: Math.max(highest, 0, ...prev.map((shot) => shot.shot || 0), ...shots.map((shot) => shot.shot || 0)) };
};

export const reissueRetiredShotNumbers = <T extends Pick<ShotPrompt, 'shot'>>(prev: T[], next: T[], highest: number): T[] => {
    const current = new Set(prev.map((shot) => shot.shot));
    const ceiling = Math.max(highest, ...prev.map((shot) => shot.shot), 0);
    let fresh = Math.max(ceiling, ...next.map((shot) => shot.shot), 0);
    const kept = new Set<number>();
    let changed = false;
    const out = next.map((shot) => {
        const retired = !current.has(shot.shot) && shot.shot <= ceiling;
        if (!retired && !kept.has(shot.shot)) {
            kept.add(shot.shot);
            return shot;
        }
        changed = true;
        fresh += 1;
        return { ...shot, shot: fresh };
    });
    return changed ? out : next;
};

/**
 * Shot numbers for a list read from disk or from a collaborator (review 4, L8). Each number is
 * kept by the first shot that has it; only a later duplicate, or a shot without a usable number,
 * gets a new one above every number in use and above `highest`. Renumbering the whole list 1..n
 * (what loading used to do) moved every shot's number away from its frames, takes, Kling slots
 * and pending tasks.
 */
export const uniqueShotNumbers = <T extends Pick<ShotPrompt, 'shot'>>(shots: T[], highest = 0): T[] => {
    const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
    let fresh = Math.max(Number.isFinite(highest) ? highest : 0, 0, ...shots.map((shot) => (valid(shot.shot) ? shot.shot : 0)));
    const used = new Set<number>();
    let changed = false;
    const out = shots.map((shot) => {
        if (valid(shot.shot) && !used.has(shot.shot)) {
            used.add(shot.shot);
            return shot;
        }
        changed = true;
        fresh += 1;
        used.add(fresh);
        return { ...shot, shot: fresh };
    });
    return changed ? out : shots;
};

/** What a shot to delete holds, for the confirmation (#42). */
export type ShotDeletionItem = { label: string; frames: number; takes: number; pendingTasks: number; /** Sketches and pose images. */ helpers?: number };

type DeletedShot = Pick<ShotPrompt, 'shot' | 'shotLabel' | 'imageUrl' | 'imageVersions' | 'videoUrl' | 'videoVersions' | 'selectedVideoIndex' | 'runwayDrafts' | 'runwayPendingTasks' | 'startFrameUrl' | 'endFrameUrl' | 'sketchUrl' | 'openPoseReferenceUrl' | 'sceneNumber' | 'sceneSlugline' | 'sceneId'>;

/** A shot's frames (storyboard image versions plus the shown one). */
const framesOf = (shot: DeletedShot) => {
    const versions = (shot.imageVersions || []).filter(Boolean);
    return shot.imageUrl && !versions.includes(shot.imageUrl) ? [...versions, shot.imageUrl] : versions;
};
/** A shot's video takes, Runway drafts and upscaled drafts included. */
const videosOf = (shot: DeletedShot) => {
    const urls = [...takesOf(shot)];
    for (const draft of shot.runwayDrafts || []) for (const url of [draft.videoUrl, draft.upscaledUrl]) if (url && !urls.includes(url)) urls.push(url);
    return urls;
};

/** What the question counts for a shot about to be deleted. */
export const shotDeletionItem = (shot: DeletedShot, label: string): ShotDeletionItem => ({
    label,
    frames: countMedia([shot]).frames,
    takes: countMedia([shot]).takes,
    pendingTasks: shot.runwayPendingTasks?.length || 0,
    ...(countMedia([shot]).helpers ? { helpers: countMedia([shot]).helpers } : {}),
});

/** The media a shot shows or keeps: frames, start and end frame, sketch, pose, takes. */
const archivableMediaOf = (shot: DeletedShot): Array<{ url: string; slot: MediaArchiveOrigin['slot']; version?: number }> => {
    const media: Array<{ url: string; slot: MediaArchiveOrigin['slot']; version?: number }> = [
        ...framesOf(shot).map((url, index) => ({ url, slot: 'frame' as const, version: index + 1 })),
        ...videosOf(shot).map((url, index) => ({ url, slot: 'take' as const, version: index + 1 })),
    ];
    for (const [url, slot] of [[shot.startFrameUrl, 'start-frame'], [shot.endFrameUrl, 'end-frame'], [shot.sketchUrl, 'sketch'], [shot.openPoseReferenceUrl, 'pose']] as const) {
        if (url && !media.some((entry) => entry.url === url)) media.push({ url, slot });
    }
    return media;
};
/**
 * Every media URL the given shots use now. A draft upscale that is no longer one of the takes was
 * discarded (its draft only remembers it was paid, #27), so it does not count as used.
 */
export const shotMediaUrls = (shots: DeletedShot[]): Set<string> => new Set(shots.flatMap((shot) => {
    const takes = takesOf(shot);
    const discarded = new Set((shot.runwayDrafts || []).map((draft) => draft.upscaledUrl).filter((url) => url && !takes.includes(url)));
    return archivableMediaOf(shot).map((entry) => entry.url).filter((url) => !discarded.has(url));
}));

type MediaCount = { frames: number; takes: number; helpers: number };
/** Each file once; an upscale discarded before is already archived. */
const countMedia = (shots: DeletedShot[]): MediaCount => {
    const used = shotMediaUrls(shots);
    const slots = shots.flatMap(archivableMediaOf).filter((entry) => used.delete(entry.url)).map((entry) => entry.slot);
    const takes = slots.filter((slot) => slot === 'take').length;
    const helpers = slots.filter((slot) => slot === 'sketch' || slot === 'pose').length;
    return { frames: slots.length - takes - helpers, takes, helpers };
};
/** "2 frames, 1 video take and 1 sketch or pose image"; '' without media. */
const describeMedia = ({ frames, takes, helpers }: MediaCount) => {
    const parts = [
        frames ? `${frames} frame${frames === 1 ? '' : 's'}` : '',
        takes ? `${takes} video take${takes === 1 ? '' : 's'}` : '',
        helpers ? `${helpers} sketch or pose image${helpers === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join('');
};

const SLOT_NAME: Record<MediaArchiveOrigin['slot'], string> = { frame: 'frame', 'start-frame': 'start frame', 'end-frame': 'end frame', sketch: 'sketch', pose: 'pose', take: 'take' };
const REASON_NAME: Record<MediaArchiveOrigin['reason'], string> = { deleted: 'shot deleted', replaced: 'shot replaced', discarded: 'discarded', 'scene-removed': 'scene removed' };

export type ArchiveOptions = {
    reason: MediaArchiveOrigin['reason'];
    label: (shot: DeletedShot) => string;
    /** Media still used elsewhere (shots that stay, references): it has not left the project. */
    inUse?: ReadonlySet<string>;
    /** Only these URLs (one discarded take); all the shot's media otherwise. */
    only?: ReadonlySet<string>;
    now?: number;
};

/**
 * The frames and takes of shots that go away are archived in the Library (#42, #43): paid results
 * not saved yet would otherwise be lost once the undo history is gone. Each item remembers where it
 * was. A generated item already in the Library keeps its place and learns its origin; the user's own
 * uploads are left as they are. Nothing is copied on disk (an item only points at the same file).
 */
export const archiveShotMedia = (items: MediaItem[], shots: DeletedShot[], options: ArchiveOptions): MediaItem[] => {
    const now = options.now ?? Date.now();
    const byUrl = new Map(items.map((item, index) => [item.url, index]));
    const next = [...items];
    let changed = false;
    for (const shot of shots) {
        const label = cleanLabel(options.label(shot));
        archivableMediaOf(shot).forEach((entry, index) => {
            if (options.inUse?.has(entry.url) || (options.only && !options.only.has(entry.url))) return;
            const origin: MediaArchiveOrigin = {
                at: new Date(now).toISOString(),
                reason: options.reason,
                shot: shot.shot,
                label,
                ...(Number.isFinite(shot.sceneNumber) ? { sceneNumber: Number(shot.sceneNumber) } : {}),
                ...(cleanLine(shot.sceneSlugline || '', 120) ? { scene: cleanLine(shot.sceneSlugline || '', 120) } : {}),
                ...(shot.sceneId ? { sceneId: shot.sceneId } : {}),
                slot: entry.slot,
            };
            const at = byUrl.get(entry.url);
            if (at !== undefined) {
                const item = next[at];
                if (item.source !== 'generated') return;
                const before = item.archived;
                if (before && before.shot === origin.shot && before.reason === origin.reason && before.label === origin.label && before.slot === origin.slot) return;
                // A take discarded from this shot before says so for good.
                if (before?.reason === 'discarded' && before.shot === origin.shot && !shotMediaUrls([shot]).has(entry.url)) return;
                next[at] = {
                    ...item,
                    // The last shot that had it: its clips are replaced from there (#30).
                    fromShot: shot.shot,
                    archived: { ...origin, ...(!before || before.alreadyInLibrary ? { alreadyInLibrary: true } : {}) },
                };
                changed = true;
                return;
            }
            const isTake = entry.slot === 'take';
            byUrl.set(entry.url, next.length);
            next.push({
                id: `${options.reason}-shot-${shot.shot}-${now}-${index}`,
                name: `Shot ${label} ${SLOT_NAME[entry.slot]}${entry.version ? ` v${entry.version}` : ''} (${REASON_NAME[options.reason]}).${isTake ? 'mp4' : 'png'}`,
                type: isTake ? 'video' : 'image',
                url: entry.url,
                source: 'generated',
                fromShot: shot.shot,
                archived: origin,
            });
            changed = true;
        });
    }
    return changed ? next : items;
};

/**
 * How the Library lists an item (#43): 'archived' only in Archived, 'both' there and in its usual
 * collections (it was in the Library on its own), 'normal' as ever. 'hidden': archived, but a shot
 * uses it again (undo, attached again), so the shot lists it.
 */
export const libraryPlacement = (item: Pick<MediaItem, 'url' | 'archived'>, usedByShots: ReadonlySet<string>): 'normal' | 'archived' | 'both' | 'hidden' => {
    if (!item.archived) return 'normal';
    if (usedByShots.has(item.url)) return item.archived.alreadyInLibrary ? 'normal' : 'hidden';
    return item.archived.alreadyInLibrary ? 'both' : 'archived';
};

/** The archive origin read from a project file, or undefined when it is not usable. */
export const readArchiveOrigin = (value: unknown): MediaArchiveOrigin | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const raw = value as Record<string, unknown>;
    const { reason, slot } = raw;
    if (typeof reason !== 'string' || typeof slot !== 'string') return undefined;
    if (!Object.hasOwn(REASON_NAME, reason) || !Object.hasOwn(SLOT_NAME, slot) || !Number.isFinite(raw.shot)) return undefined;
    return {
        ...unknownFieldsOf(raw, ['at', 'reason', 'shot', 'label', 'sceneNumber', 'scene', 'sceneId', 'slot', 'alreadyInLibrary']),
        at: new Date(typeof raw.at === 'string' ? Date.parse(raw.at.slice(0, 64)) || 0 : 0).toISOString(),
        reason: reason as MediaArchiveOrigin['reason'],
        shot: raw.shot as number,
        label: cleanLabel(typeof raw.label === 'string' && raw.label.trim() ? raw.label : String(raw.shot)),
        ...(Number.isFinite(raw.sceneNumber) ? { sceneNumber: raw.sceneNumber as number } : {}),
        ...(typeof raw.scene === 'string' && cleanLine(raw.scene, 120) ? { scene: cleanLine(raw.scene, 120) } : {}),
        ...(typeof raw.sceneId === 'string' && /^[\w-]{1,64}$/.test(raw.sceneId) ? { sceneId: raw.sceneId } : {}),
        slot: slot as MediaArchiveOrigin['slot'],
        ...(raw.alreadyInLibrary === true ? { alreadyInLibrary: true } : {}),
    };
};

/** One line for the Library: "Shot 2.1 · frame · shot replaced". */
export const archiveOriginLabel = (origin: MediaArchiveOrigin) => `Shot ${origin.label} · ${SLOT_NAME[origin.slot] || origin.slot} · ${REASON_NAME[origin.reason] || origin.reason}`;

/** Every image of the Concept references: a shot that used one does not take it away. */
export const referenceMediaUrls = (references: ReferenceItem[]): string[] => references.flatMap((ref) => [
    ref.imageUrl, ref.characterSheetUrl, ...(ref.imageVersions || []), ...(ref.multiAngleUrls || []), ...(ref.outfits || []).map((outfit) => outfit.imageUrl),
].filter((url): url is string => Boolean(url)));

/** The shots of `before` that `after` no longer has (numbers are never reused). */
export const shotsGone = <T extends Pick<ShotPrompt, 'shot'>>(before: T[], after: Array<Pick<ShotPrompt, 'shot'>>): T[] => {
    const left = new Set(after.map((shot) => shot.shot));
    return before.filter((shot) => !left.has(shot.shot));
};

/** The question before shots are replaced, or null when they hold no frames or takes (#43). */
export const shotReplacementQuestion = (action: string, shots: DeletedShot[], note = ''): string | null => {
    const count = countMedia(shots);
    const what = describeMedia(count);
    if (!what) return shots.length ? `${action}? This replaces ${shots.length} shot${shots.length === 1 ? '' : 's'} and what you wrote in ${shots.length === 1 ? 'it' : 'them'}. Undo (Ctrl+Z) brings ${shots.length === 1 ? 'it' : 'them'} back.${note ? ` ${note}` : ''}` : null;
    return `${action}? This replaces ${shots.length} shot${shots.length === 1 ? '' : 's'}. Their ${what} ${count.frames + count.takes + count.helpers === 1 ? 'moves' : 'move'} to Library › Archived (nothing is deleted on disk).${note ? ` ${note}` : ''}`;
};

/** A label as one short line (labels can come from imported projects or agents). */
const cleanLine = (text: string, max: number) => {
    const flat = text.slice(0, 1000).replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim();
    return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const cleanLabel = (label: string) => cleanLine(label, 20);
const listLabels = (labels: string[], max = 12) => (labels.length > max ? `${labels.slice(0, max).join(', ')} and ${labels.length - max} more` : labels.join(', '));
/**
 * The question asked before deleting one or several shots (#42): which shots, the frames and takes
 * that go with them, no renumbering, one undo step, and a warning for paid Runway tasks not collected.
 */
export const shotDeletionQuestion = (rawItems: ShotDeletionItem[]): string => {
    const items = rawItems.map((item) => ({ ...item, label: cleanLabel(item.label) }));
    const count = items.length;
    const frames = items.reduce((sum, item) => sum + item.frames, 0);
    const takes = items.reduce((sum, item) => sum + item.takes, 0);
    const helpers = items.reduce((sum, item) => sum + (item.helpers || 0), 0);
    const media = describeMedia({ frames, takes, helpers });
    const what = count === 1 ? `shot ${items[0].label}` : `${count} shots (${listLabels(items.map((item) => item.label))})`;
    const owner = count === 1 ? 'Its' : 'Their';
    const lines = [
        `Delete ${what}?${media ? ` ${owner} ${media} ${frames + takes + helpers === 1 ? 'moves' : 'move'} to Library › Archived (nothing is deleted on disk).` : ''} Other shots are not renumbered. Undo (Ctrl+Z) brings ${count === 1 ? 'it' : 'them all'} back.`,
    ];
    const warning = pendingTasksWarning(items);
    if (warning) lines.push(warning);
    return lines.join('\n\n');
};

/** Deleting these shots loses paid results that were not collected; null when there are none. */
export const pendingTasksWarning = (rawItems: ShotDeletionItem[]): string | null => {
    const count = rawItems.length;
    const pending = rawItems.filter((item) => item.pendingTasks > 0).map((item) => ({ ...item, label: cleanLabel(item.label) }));
    const pendingCount = pending.reduce((sum, item) => sum + item.pendingTasks, 0);
    if (!pendingCount) return null;
    const where = count === 1 ? 'this shot' : `shot${pending.length === 1 ? '' : 's'} ${listLabels(pending.map((item) => item.label))}`;
    return `WARNING: ${where} still ${pending.length === 1 ? 'has' : 'have'} ${pendingCount} Runway task${pendingCount === 1 ? '' : 's'} not collected (already paid). Deleting loses ${pendingCount === 1 ? 'it' : 'them'}: collect ${pendingCount === 1 ? 'it' : 'them'} first in Filming, or merge the shot into another one instead.`;
};

/** Something is being made for the shot now. */
export const isShotWorking = (shot: ShotPrompt) => Boolean(shot.isGenerating || shot.isFilming || shot.isAngleGenerating || shot.isUpscalingDraft || shot.retouching);
