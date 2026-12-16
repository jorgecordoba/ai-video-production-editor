import type { ShotPrompt } from '../types.ts';
import { findPassage, uncoveredUnits, type SceneUnit } from './scriptPassages.ts';

export type ShotFilter = 'all' | 'no-image' | 'no-video' | 'no-script';

/** A shot of the Shots tab without an image, without a video, or that shows no line of its scene (#49). */
export const shotMatches = (shot: ShotPrompt, filter: ShotFilter, units: SceneUnit[] | undefined): boolean => {
    switch (filter) {
        case 'all': return true;
        case 'no-image': return !(shot.imageUrl || shot.startFrameUrl);
        case 'no-video': return !shot.videoUrl;
        case 'no-script': return !units || !(shot.scriptPassages || []).some((passage) => findPassage(passage, units));
    }
};

export type SceneSummary = {
    summary: string;
    cast: string[];
    thumbs: Array<{ shot: number; url: string }>;
    shots: number;
    frames: number;
    videos: number;
    /** Lines of the script that some shot shows; null when no shot is linked to the script. */
    covered: { done: number; total: number } | null;
};

const MAX_THUMBS = 6;

/** What the Scenes tab tells about a scene, from its script and its shots; no AI (#49). */
export const summarizeScene = (units: SceneUnit[], shots: ShotPrompt[]): SceneSummary => {
    const action = units.filter((unit) => !unit.speaker).map((unit) => unit.text);
    const cast = new Map<string, string>();
    for (const name of [...shots.flatMap((shot) => shot.characters || []), ...units.flatMap((unit) => unit.speaker ? [unit.speaker] : [])]) {
        const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
        // MARA in the script is the cast's Mara Ellison.
        if (key && ![...cast.keys()].some((known) => ` ${known} `.includes(` ${key} `))) cast.set(key, name.trim());
    }
    const linked = shots.some((shot) => shot.scriptPassages?.length);
    return {
        summary: (action.length ? action.slice(0, 3).join(' ') : units.slice(0, 2).map((unit) => unit.text).join(' ')).slice(0, 320),
        cast: [...cast.values()],
        thumbs: shots.flatMap((shot) => { const url = shot.imageUrl || shot.startFrameUrl; return url ? [{ shot: shot.shot, url }] : []; }).slice(0, MAX_THUMBS),
        shots: shots.length,
        frames: shots.filter((shot) => shot.imageUrl || shot.startFrameUrl).length,
        videos: shots.filter((shot) => shot.videoUrl).length,
        covered: linked && units.length ? { done: units.length - uncoveredUnits(units, shots).length, total: units.length } : null,
    };
};

/** Shots by scene in screen order; the ones without a scene go last, under null. */
export const groupByScene = <T extends Pick<ShotPrompt, 'sceneNumber'>>(shots: T[]): Array<{ sceneNumber: number | null; shots: T[] }> => {
    const groups = new Map<number | null, T[]>();
    for (const shot of shots) {
        const key = Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null;
        const group = groups.get(key);
        if (group) group.push(shot); else groups.set(key, [shot]);
    }
    return [...groups].map(([sceneNumber, list]) => ({ sceneNumber, shots: list }))
        .sort((a, b) => (a.sceneNumber ?? Infinity) - (b.sceneNumber ?? Infinity));
};
