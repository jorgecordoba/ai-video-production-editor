import type { MediaArchiveOrigin, MediaItem, ScriptSceneRecord, ShotPrompt } from '../types.ts';
import { archiveShotMedia, insertShotAt, nextShotNumber, referenceMediaUrls, shotMediaUrls } from './shotEditing.ts';
import { screenOrder } from './shotOrder.ts';
import { attachLibraryTake } from './shotTakes.ts';

/** Tags of the Library (#50): the app's own come from where an item is or was; the user's are stored. */

const MAX_TAGS = 20;
const cleanText = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, 400).replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');
export const cleanTag = (value: unknown) => cleanText(typeof value === 'string' ? value.replace(/^[\s#]+/, '') : value, 40);

const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Tags read from a project file or typed by the user; undefined when none is left. */
export const readTags = (value: unknown): string[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const tags: string[] = [];
    for (const entry of value.slice(0, 200)) {
        const tag = cleanTag(entry);
        if (tag && tags.length < MAX_TAGS && !tags.some((known) => sameText(known, tag))) tags.push(tag);
    }
    return tags.length ? tags : undefined;
};

/** Tags that differ only in capitals are one: the first spelling counts. */
export const uniqueTags = (tags: string[]): string[] => [...new Map([...tags].reverse().map((tag) => [tag.toLowerCase(), tag])).values()].reverse();

export const withTag = (items: MediaItem[], ids: ReadonlySet<string>, tag: string): MediaItem[] => items.map((item) => (ids.has(item.id) ? { ...item, tags: readTags([...(item.tags || []), tag]) } : item));
/** Items that cannot take one more tag. */
export const tagsFull = (items: MediaItem[], ids: ReadonlySet<string>, tag: string) => items.filter((item) => ids.has(item.id) && (item.tags?.length || 0) >= MAX_TAGS && !item.tags!.some((known) => sameText(known, tag))).length;
export const withoutTag = (items: MediaItem[], ids: ReadonlySet<string>, tag: string): MediaItem[] => items.map((item) => (ids.has(item.id) && item.tags ? { ...item, tags: readTags(item.tags.filter((entry) => !sameText(entry, tag))) } : item));

export type AutoTag = { group: 'Status' | 'Scenes' | 'Shots'; name: string };
const REASON_TAG: Record<MediaArchiveOrigin['reason'], string> = { deleted: 'Shot deleted', replaced: 'Shot replaced', discarded: 'Discarded', 'scene-removed': 'Scene removed' };

export const autoTags = (place: { archived?: MediaArchiveOrigin; sceneNumber?: number; shotLabel?: string }): AutoTag[] => {
    const scene = place.archived ? place.archived.sceneNumber : place.sceneNumber;
    const label = place.archived ? place.archived.label : place.shotLabel;
    return [
        ...(place.archived ? [{ group: 'Status' as const, name: 'Archived' }, { group: 'Status' as const, name: REASON_TAG[place.archived.reason] }] : []),
        ...(Number.isFinite(scene) ? [{ group: 'Scenes' as const, name: `Scene ${scene}` }] : []),
        ...(label ? [{ group: 'Shots' as const, name: `Shot ${label}` }] : []),
    ];
};

export type RestoreSlot = MediaArchiveOrigin['slot'];
const SINGLE: Partial<Record<RestoreSlot, 'startFrameUrl' | 'endFrameUrl' | 'sketchUrl' | 'openPoseReferenceUrl'>> = { 'start-frame': 'startFrameUrl', 'end-frame': 'endFrameUrl', sketch: 'sketchUrl', pose: 'openPoseReferenceUrl' };

export const slotOf = (item: Pick<MediaItem, 'type' | 'archived'>): RestoreSlot | null => {
    if (item.type === 'audio') return null;
    const slot = item.archived?.slot;
    if (slot && (slot === 'take') === (item.type === 'video')) return slot;
    return item.type === 'video' ? 'take' : 'frame';
};

/** The shot with the item in its place: a frame or take becomes the shown version and the others stay. */
const putInShot = (shot: ShotPrompt, item: MediaItem, slot: RestoreSlot): ShotPrompt => {
    if (slot === 'take') return attachLibraryTake(shot, item.url, item.name);
    const single = SINGLE[slot];
    if (single) return { ...shot, [single]: item.url };
    const versions = [...new Set([...(shot.imageVersions || []), shot.imageUrl, item.url].filter((url): url is string => Boolean(url)))];
    return { ...shot, imageUrl: item.url, imageVersions: versions, selectedVersionIndex: versions.indexOf(item.url) };
};

/**
 * Puts a Library image or video in a shot (#50). Frames and takes are added as a version, so what
 * was shown stays in the shot; a start frame, end frame, sketch or pose that it replaces is archived.
 */
export const restoreToShot = (shots: ShotPrompt[], items: MediaItem[], itemId: string, shotNumber: number, references: Parameters<typeof referenceMediaUrls>[0] = [], now = Date.now()): { shots: ShotPrompt[]; items: MediaItem[]; archived: boolean; /** For every undo state, also one from before the item existed. */ archive: (items: MediaItem[]) => MediaItem[] } | null => {
    const item = items.find((entry) => entry.id === itemId);
    const before = shots.find((entry) => entry.shot === shotNumber);
    const slot = item && slotOf(item);
    if (!item?.url || !before || !slot) return null;
    const next = shots.map((entry) => (entry === before ? putInShot(before, item, slot) : entry));
    const single = SINGLE[slot];
    const replaced = single ? before[single] : undefined;
    if (!replaced || replaced === item.url) return { shots: next, items, archived: false, archive: (list) => list };
    const inUse = shotMediaUrls(next);
    for (const url of referenceMediaUrls(references)) inUse.add(url);
    const archive = (list: MediaItem[]) => archiveShotMedia(list, [before], { reason: 'replaced', inUse, only: new Set([replaced]), now, label: (shot) => shot.shotLabel || String(shot.shot) });
    const kept = archive(items);
    return { shots: next, items: kept, archived: kept !== items, archive };
};

/** The scene an archived item came from, as the script has it now: by its id, else by its heading when only one has it, else by its number. */
const sceneNow = (origin: MediaArchiveOrigin | undefined, scenes: ScriptSceneRecord[], shots: ShotPrompt[]): number | null => {
    if (!origin) return null;
    const byId = origin.sceneId ? scenes.find((record) => record.id === origin.sceneId) : undefined;
    if (byId) return byId.number;
    const named = origin.scene ? scenes.filter((record) => record.number !== null && sameText(cleanText(record.slugline, 120), origin.scene!)) : [];
    if (named.length) return named.length === 1 ? named[0].number : null;
    if (!Number.isFinite(origin.sceneNumber)) return null;
    // Another heading at that number is another scene.
    if (scenes.some((record) => record.number !== null)) return origin.scene ? null : scenes.some((record) => record.number === origin.sceneNumber) ? origin.sceneNumber! : null;
    return shots.some((shot) => Number(shot.sceneNumber) === origin.sceneNumber) ? origin.sceneNumber! : null;
};

/** A new shot with the item, at the end of the scene it came from; without a scene when that is gone. */
export const restoreAsNewShot = (shots: ShotPrompt[], item: MediaItem, scenes: ScriptSceneRecord[] = [], highestEver = 0): { shots: ShotPrompt[]; shotNumber: number; sceneNumber: number | null } | null => {
    const slot = slotOf(item);
    if (!item.url || !slot) return null;
    const scene = sceneNow(item.archived, scenes, shots);
    const description = item.archived ? `Restored from shot ${item.archived.label}` : `From the Library: ${cleanText(item.name, 120)}`;
    const base = putInShot({ shot: 0, prompt: (typeof item.prompt === 'string' && item.prompt.slice(0, 20_000)) || description, description, characters: [], environment: null } as ShotPrompt, item, slot);
    if (scene === null) {
        const shotNumber = Math.max(nextShotNumber(shots), highestEver + 1);
        return { shots: [...shots, { ...base, shot: shotNumber }], shotNumber, sceneNumber: null };
    }
    const last = screenOrder(shots.filter((shot) => Number(shot.sceneNumber) === scene)).at(-1);
    const inserted = insertShotAt(shots, { ...base, sceneNumber: scene }, last ? { kind: 'after', shot: last.shot } : { kind: 'start', scene }, highestEver);
    return { ...inserted, sceneNumber: scene };
};

export type LibraryFolder = { id: string; name: string };
const MAX_FOLDERS = 200;
export const cleanFolderName = (value: unknown) => cleanText(value, 60);

/** Folders read from a project file: a usable id and name, each once. */
export const readFolders = (value: unknown): LibraryFolder[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const folders: LibraryFolder[] = [];
    for (const raw of value.slice(0, MAX_FOLDERS)) {
        const id = raw && typeof raw === 'object' && typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : '';
        const name = cleanFolderName((raw as { name?: unknown } | null)?.name);
        if (id && name && !folders.some((folder) => folder.id === id)) folders.push({ ...raw, id, name });
    }
    return folders.length ? folders : undefined;
};

/** The folders with a new or renamed one; a string says why not. */
export const saveFolder = (folders: LibraryFolder[], folder: LibraryFolder): LibraryFolder[] | string => {
    const name = cleanFolderName(folder.name);
    if (!name) return 'Give the folder a name.';
    if (folders.some((entry) => entry.id !== folder.id && sameText(entry.name, name))) return `There is already a folder “${name}”.`;
    if (folders.some((entry) => entry.id === folder.id)) return folders.map((entry) => (entry.id === folder.id ? { ...entry, name } : entry));
    return folders.length >= MAX_FOLDERS ? `The Library has room for ${MAX_FOLDERS} folders.` : [...folders, { id: folder.id, name }];
};

/** Moves items to a folder, or out of any folder (null). */
export const moveToFolder = (items: MediaItem[], ids: ReadonlySet<string>, folderId: string | null): MediaItem[] => items.map((item) => {
    if (!ids.has(item.id) || (item.folderId || null) === folderId) return item;
    const { folderId: _before, ...rest } = item;
    return folderId ? { ...rest, folderId } : rest;
});
