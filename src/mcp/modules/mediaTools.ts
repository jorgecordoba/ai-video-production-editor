/** MCP tools: the media of the project. List it, import files into it, save a frame of a video. */
import { asFileUrl, playbackAddress } from '../../utils/fileUrl.ts';
import { registerStudioToolModule, str, type StudioToolContext, type StudioToolModule, type StudioToolResult } from '../toolModules.ts';

const MOST_FILES = 100;

/** media_save_frame: same capture and write as "Save frame" in the Library. */
export const saveFrameTool = async (args: Record<string, unknown>, ctx: StudioToolContext, deps: { save?: typeof import('../../services/videoFrameStill.ts').saveVideoFrameAsMedia } = {}): Promise<StudioToolResult> => {
  const mediaId = str(args, 'mediaId');
  const state = ctx.getState();
  const media = state.mediaItems.find((item) => item.id === mediaId);
  if (!media) return { ok: false, message: `No project media with id "${mediaId}".` };
  if (media.type !== 'video') return { ok: false, message: `"${media.name}" is not a video.` };
  const time = args.time === undefined ? 0 : args.time;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || time > 24 * 3600) return { ok: false, message: 'time must be a number of seconds between 0 and 86400.' };
  const save = deps.save ?? (await import('../../services/videoFrameStill.ts')).saveVideoFrameAsMedia;
  try {
    const { item, width, height, savedToDisk, fromProxy } = await save({ source: { id: media.id, name: media.name, url: media.url, originalUrl: media.sourceUrl, duration: media.duration }, time, projectPath: state.projectPath });
    // Another project was opened meanwhile: don't add this project's frame to it.
    const now = ctx.getState();
    if (now.projectPath !== state.projectPath || !now.mediaItems.some((entry) => entry.id === media.id && entry.url === media.url)) {
      return { ok: false, message: `The project changed while the frame was saved, so it was not added${savedToDisk ? ` (the file is in ${state.projectPath}/media/images)` : ''}.` };
    }
    ctx.actions.addMediaItem(item);
    return { ok: true, message: `Saved ${item.name} (${width}×${height})${fromProxy ? ' from the playback proxy (the original could not be decoded)' : ''}.`, mediaId: item.id, name: item.name, width, height, savedToDisk, fromProxy };
  } catch (error) {
    return { ok: false, message: `Could not save the frame: ${error instanceof Error ? error.message : String(error)}` };
  }
};

const textsOf = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').map((entry) => entry.trim()) : []);

const importTool = async (args: Record<string, unknown>, ctx: StudioToolContext): Promise<StudioToolResult> => {
  const files = [...textsOf(args.paths), ...textsOf(args.urls)];
  if (!files.length) throw new Error('Pass paths or urls.');
  if (files.length > MOST_FILES) throw new Error(`Import at most ${MOST_FILES} files at a time.`);
  const imported: Array<{ mediaId: string; name: string; type: string }> = [];
  const failed: Array<{ file: string; reason: string }> = [];
  const { projectPath } = ctx.getState();
  for (const file of files) {
    try {
      if (ctx.getState().projectPath !== projectPath) throw new Error('Another project was opened meanwhile.');
      const item = await ctx.actions.importMedia(playbackAddress(asFileUrl(file)));
      imported.push({ mediaId: item.id, name: item.name, type: item.type });
    } catch (error) {
      failed.push({ file: asFileUrl(file).slice(0, 200), reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return { ok: imported.length > 0, ...(imported.length ? {} : { message: failed[0].reason }), imported, failed };
};

export const MEDIA_TOOL_MODULE: StudioToolModule = {
  id: 'media',
  label: 'Media of the project',
  tools: [
    {
      name: 'media_list_project',
      description: 'List the media items of the open project (id, name, type, duration, source, clips on the timeline).',
      parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['all', 'video', 'image', 'audio'] } } },
      handler: (args, ctx) => {
        const state = ctx.getState();
        const kind = typeof args.kind === 'string' ? args.kind : 'all';
        const usage = new Map<string, number>();
        state.timelineClips.forEach((clip) => usage.set(clip.mediaId, (usage.get(clip.mediaId) ?? 0) + 1));
        const items = state.mediaItems
          .filter((item) => kind === 'all' || item.type === kind)
          .map((item) => ({ mediaId: item.id, name: item.name, type: item.type, duration: item.duration ?? null, source: item.source, generatedBy: item.generatedBy ?? null, clipsOnTimeline: usage.get(item.id) ?? 0 }));
        return { count: items.length, items };
      },
    },
    {
      name: 'media_import',
      description: 'Import files into the project: local paths (desktop app) or https, data or file addresses. They are copied into the project folder when it is saved. Returns the new media ids, for timeline_add_clip.',
      writes: true,
      parameters: {
        type: 'object',
        properties: {
          paths: { type: 'array', items: { type: 'string' }, description: 'Full local paths.' },
          urls: { type: 'array', items: { type: 'string' }, description: 'https, data or file addresses.' },
        },
      },
      handler: importTool,
    },
    {
      name: 'media_save_frame',
      description: 'Save one frame of a project video as a new project image (PNG at the video\'s native size, named "<clip>_frame_<hh-mm-ss-mmm>.png"), usable as start frame, end frame or reference. The video is not copied. Written to the project folder at once when the project is saved on disk, else at the next save.',
      writes: true,
      parameters: {
        type: 'object',
        properties: {
          mediaId: { type: 'string', description: 'Id of a project video.' },
          time: { type: 'number', minimum: 0, description: 'Seconds into the video (clamped to its length). Default 0.' },
        },
        required: ['mediaId'],
      },
      handler: (args, ctx) => saveFrameTool(args, ctx),
    },
  ],
};

registerStudioToolModule(MEDIA_TOOL_MODULE);
