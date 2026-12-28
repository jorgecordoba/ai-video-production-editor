/** Finds the media of the mock mode in a cut, so that an export never carries it without saying so (#124). */
import { useEffect, useState } from 'react';
import { backend } from '../backend/client.ts';
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { fileAddress, projectFileUrl, projectRelativePath } from './fileUrl.ts';
import { hasMockMark, mockNotes, usedMedia } from './mockNotes.ts';
import { MOCK_HOST } from './providerMode.ts';

/** Not in the project yet: by its address. It is not a file that the backend can read. */
const isFromMock = (url: string) => fileAddress(url).startsWith(`https://${MOCK_HOST}/`);
const inMemory = (url: string) => /^(blob|data):/i.test(url);

/** Files on the disk are read by main; what was not saved yet is only here. */
const findMock = async (used: MediaItem[], projectFolder: string): Promise<MediaItem[]> => {
  const folderUrl = projectFolder ? projectFileUrl(projectFolder, '') : '';
  const saved = used.filter(({ url }) => !inMemory(url) && !isFromMock(url));
  const [onDisk, unsaved] = await Promise.all([
    backend().project?.mockMedia?.({ folderPath: projectFolder, media: saved.map(({ url }) => ({ url, path: folderUrl ? projectRelativePath(url, folderUrl) : null })) }) ?? [],
    Promise.all(used.filter(({ url }) => inMemory(url)).map(async (item) => {
      try { return await hasMockMark(await (await fetch(item.url)).blob()) ? [item] : []; } catch { return []; }
    })),
  ]);
  return [...used.filter(({ url }) => isFromMock(url)), ...saved.filter((_, index) => onDisk[index]), ...unsaved.flat()];
};

export const useMockNotes = (clips: TimelineClip[], media: MediaItem[], tracks: TimelineTrack[], projectFolder: string | null | undefined): { notes: string[]; isChecking: boolean } => {
  const [found, setFound] = useState<MediaItem[]>([]);
  const [isChecking, setIsChecking] = useState(true);
  const [hasFailed, setHasFailed] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    setIsChecking(true);
    const done = (items: MediaItem[], failed: boolean) => { if (isCurrent) { setFound(items); setHasFailed(failed); setIsChecking(false); } };
    findMock(usedMedia(clips, media, tracks), projectFolder || '')
      .then((items) => done(items, false), () => done([], true));
    return () => { isCurrent = false; };
  }, [clips, media, tracks, projectFolder]);
  // Until the new answer comes: only what is still in the cut.
  const ids = new Set(usedMedia(clips, media, tracks).map(({ id }) => id));
  const notes = mockNotes(found.filter(({ id }) => ids.has(id)).map(({ name }) => name));
  return { notes: hasFailed ? ['The app could not check whether this cut has mock media.'] : notes, isChecking };
};
