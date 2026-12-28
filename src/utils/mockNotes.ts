import type { MediaItem, TimelineClip, TimelineTrack } from '../types';

/** The media a cut shows or plays, each once. */
export const usedMedia = (clips: TimelineClip[], media: MediaItem[], tracks: TimelineTrack[]): MediaItem[] => {
  const solo = (type: string) => tracks.some((track) => track.type === type && track.isSolo);
  const hasSolo = { video: solo('video'), audio: solo('audio') };
  const heard = new Set(tracks.filter((track) => !track.isMuted && (track.isSolo || !hasSolo[track.type === 'audio' ? 'audio' : 'video'])).map(({ id }) => id));
  const ids = new Set(clips.filter((clip) => heard.has(clip.trackId) && clip.disabled !== true).map(({ mediaId }) => mediaId));
  return media.filter(({ id }) => ids.has(id));
};

export const mockNotes = (names: string[]): string[] => (names.length
  ? [`${names.length === 1 ? '1 file of this cut is' : `${names.length} files of this cut are`} mock media, not real takes: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}.`]
  : []);

/** The same as MARK in server/services/mock/mock-media.js: near one of the ends of the file. */
const MARK = 'AI Video Studio mock media';
const END_BYTES = 64 * 1024;
export const hasMockMark = async (file: Blob): Promise<boolean> => {
  const ends = await Promise.all([file.slice(0, END_BYTES), file.slice(-END_BYTES)].map((end) => end.text()));
  return ends.some((text) => text.includes(MARK));
};
