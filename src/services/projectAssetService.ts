import type { AngleMetadata, ReferenceItem, ShotPrompt, StoryBible } from '../types';
import { mapAngleMeta, mapReferenceImages, mapShotImages, mapStoryBibleImages } from '../utils/projectImages.ts';

type OutfitRecord = {
  imagePath?: string | null;
  clothingReferencePaths?: string[];
  multiAnglePaths?: string[];
  multiAngleMeta?: AngleMetadata[];
  garmentPieces?: Array<{ imagePath?: string | null; referencePaths?: string[] }>;
};
type ProjectRecord = {
  storyBible?: {
    posterUrl?: string;
    moodboard?: Array<{ url?: string }>;
    categorizedMoodboard?: { items?: Array<{ url?: string }> };
  };
  mediaItems?: Array<{ path?: string }>;
  references?: Array<{ imagePath?: string | null; imageVersionPaths?: string[]; multiAnglePaths?: string[]; swimsuitBasePath?: string | null; outfits?: OutfitRecord[] }>;
  /** Of the removed Avatar page (#107): old projects keep them, and their pictures travel with the project. */
  avatars?: Array<{ imagePath?: string | null }>;
  projectHub?: {
    shotPrompts?: Array<{
      imagePath?: string | null;
      imageVersionPaths?: string[];
      sketchPath?: string | null;
      startFramePath?: string | null;
      endFramePath?: string | null;
      videoPath?: string | null;
      videoVersionPaths?: string[];
      voiceoverPath?: string | null;
      motionReferencePath?: string | null;
      openPoseSourcePath?: string | null;
      openPoseReferencePath?: string | null;
      contextReferences?: Array<{ imagePath?: string | null }>;
      filmingReferences?: Array<{ path?: string }>;
      filmingAudioReferences?: Array<{ path?: string }>;
    }>;
  };
  reviewData?: {
    shotAnnotations?: Array<{ imagePath?: string | null }>;
  };
};

/** Only media files of the project: never project.json, nor a path that leaves the folder (#77, #78). */
const pushPath = (set: Set<string>, value: unknown) => {
  if (typeof value !== 'string') return;
  // No JSON either: "media" may be a link to the project folder itself.
  if (/\.json$/i.test(value)) return;
  if (/^media\/[^\\:\x00-\x1f]+\.[A-Za-z0-9]{1,5}$/.test(value) && !value.split('/').some((part) => !part || part.startsWith('.'))) set.add(value);
};

/** A damaged project may hold anything where a list should be. */
const list = <T,>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value.filter((entry) => Boolean(entry)) : []);

export type CopyFailure = { path: string; reason: string };

/**
 * Copies files one by one: one that fails is reported and does not stop the others (#78). `copy`
 * returns why a file was skipped, or throws when the copy failed. After `maxInARow` failures in a
 * row (the connection is gone) the rest is not tried; `left` says how many.
 */
export const copyEach = async (paths: string[], copy: (path: string, index: number) => Promise<string | void>, maxInARow = Infinity) => {
  const failed: CopyFailure[] = [];
  let inARow = 0;
  for (let index = 0; index < paths.length; index++) {
    const path = paths[index];
    try {
      const skipped = await copy(path, index);
      if (skipped) failed.push({ path, reason: skipped });
      else inARow = 0;
    } catch (error) {
      failed.push({ path, reason: (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '') });
      inARow += 1;
      if (inARow >= maxInARow) return { failed, left: paths.length - index - 1 };
    }
  }
  return { failed, left: 0 };
};

export const collectAssetPathsFromProjectJson = (raw: string) => {
  const set = new Set<string>();
  let project: ProjectRecord;
  try {
    project = JSON.parse(raw) as ProjectRecord;
  } catch {
    return [];
  }
  if (!project || typeof project !== 'object') return [];
  pushPath(set, project.storyBible?.posterUrl);
  list(project.storyBible?.moodboard).forEach((entry) => pushPath(set, entry.url));
  list(project.storyBible?.categorizedMoodboard?.items).forEach((item) => pushPath(set, item.url));

  // Sheets, creatures, ages, Marketing… (#77)
  const addImage = (url: string) => {
    pushPath(set, url);
    return url;
  };
  if (project.storyBible) mapStoryBibleImages(project.storyBible as Partial<StoryBible>, addImage);

  list(project.mediaItems).forEach((item) => pushPath(set, item.path));
  list(project.references).forEach((ref) => {
    mapReferenceImages(ref as Partial<ReferenceItem>, addImage);
    pushPath(set, ref.imagePath);
    pushPath(set, ref.swimsuitBasePath);
    list(ref.imageVersionPaths).forEach((path) => pushPath(set, path));
    list(ref.multiAnglePaths).forEach((path) => pushPath(set, path));
    list(ref.outfits).forEach((outfit) => {
      if (outfit.multiAngleMeta) mapAngleMeta(outfit.multiAngleMeta, addImage, {});
      pushPath(set, outfit.imagePath);
      [...list(outfit.clothingReferencePaths), ...list(outfit.multiAnglePaths)].forEach((path) => pushPath(set, path));
      list(outfit.garmentPieces).forEach((piece) => [piece.imagePath, ...list(piece.referencePaths)].forEach((path) => pushPath(set, path)));
    });
  });
  list(project.avatars).forEach((avatar) => pushPath(set, avatar.imagePath));

  list(project.projectHub?.shotPrompts).forEach((shot) => {
    mapShotImages(shot as Partial<ShotPrompt>, addImage);
    [...list(shot.imageVersionPaths), ...list(shot.videoVersionPaths)].forEach((path) => pushPath(set, path));
    for (const path of [shot.imagePath, shot.sketchPath, shot.startFramePath, shot.endFramePath, shot.videoPath, shot.voiceoverPath, shot.motionReferencePath, shot.openPoseSourcePath, shot.openPoseReferencePath]) pushPath(set, path);
    list(shot.contextReferences).forEach((ctx) => pushPath(set, ctx.imagePath));
    [...list(shot.filmingReferences), ...list(shot.filmingAudioReferences)].forEach((ref) => pushPath(set, ref.path));
  });

  list(project.reviewData?.shotAnnotations).forEach((annotation) => pushPath(set, annotation.imagePath));

  return Array.from(set);
};
