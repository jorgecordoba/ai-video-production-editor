import { asksForKey } from '../backend/providerKeys.ts';
import { newerProjectVersion, SUPPORTED_PROJECT_VERSION } from '../utils/projectVersion.ts';
import { backend, type ProjectBackend } from '../backend/client.ts';
import { isPublicHttpsUrl } from '../utils/publicUrl.ts';
import { MOST_FILE_BYTES, tooLargeMessage } from '../utils/fileLimits.ts';
import { imageMime, mapAngleMeta, mapReferenceImages, mapShotImages, mapStoryBibleImages, type ProjectImagePlace } from '../utils/projectImages.ts';
import { showable } from '../utils/showable.ts';
import { dropEmptyEntries, listOf, mediaOf, referencesOf, withLists } from '../utils/savedLists.ts';
import { withoutSavedScores } from '../utils/contextSuggestions.ts';
import { hasUnopenedPath, markUnopenedPaths, restoreUnopenedPaths } from '../utils/unopenedPaths.ts';
import { unknownFieldsOf, type KeptProjectFields } from '../utils/unknownFields.ts';
import { clearBusyFlags } from '../utils/busyFlags.ts';
import { audioFileExtension, sanitizeAudioReferences } from '../utils/audioReferences.ts';
import { filmingReferencesFromSave, isOfferableLibraryAudioUrl } from '../utils/libraryImages.ts';
import { type AddressList, acceptedFiles, isLeftOutside, libraryOutsideFiles, outsideFiles, setOpenFolder, setOutsideFiles, staysOutsideProject } from '../utils/outsideFiles.ts';
import { asFileUrl, fileAddress, isAnyFolderServed, isServedAddress, mapAddresses, playbackAddress, projectFileUrl, projectRelativePath, serveFolder } from '../utils/fileUrl.ts';
import { LEGACY_RUNWAY_TASK_JOURNAL_FILE, loadedTaskList, mergeRunwayTaskJournal, parseRunwayTaskJournal, PENDING_TASK_JOURNAL_FILE, restoreDeliveredResults, taskJournalKeys, type RunwayTaskJournal } from '../utils/runwayTaskJournal.ts';
import type {
  AngleMetadata,
  CharacterOutfit,
  MediaItem,
  OutfitGarmentPiece,
  ReferenceItem,
  StoryBible,
  ProjectCollaboration,
  ProjectSyncConfig,
  TimelineClip,
  TimelineTrack,
  WaveformCache,
  ShotPrompt,
  ShotContextReference,
  ReviewData,
  NamingTemplate,
  ShotAnnotation,
  UsageLedger,
  CostSettings,
  RunwayPendingTask,
  SceneWallState,
} from '../types';
import { readSceneRecords } from '../utils/sceneIdentity.ts';
import { readFolders, readTags } from '../utils/libraryItems.ts';
import { readScriptRevisions } from '../utils/scriptRevisions.ts';
import { readArchiveOrigin } from '../utils/shotEditing.ts';
import { type NamingTokens, renderNamingTemplate } from '../utils/naming.ts';
import { isProjectRelativePath, takeRecordsForSave, takeRecordsFromSave } from '../utils/filmingReview.ts';
import { classifyTakeFailure, describeTakeUrl, fileUrlVolumeRoot, linkDraftsToSavedTakes, pickSavedTakePath, resolveDraftTakeUrls, restorePendingTakes, takeFileNumber, imageFileNumber, type PendingTake, type SkippedTake, type TakeFailureDecision } from '../utils/shotTakes.ts';
import { joinProjectFolder, newProjectFile, newProjectFolderProblem, projectFolderName } from '../utils/projectGate.ts';

type ProjectSnapshot = {
  /** What the project had that this version does not know: written back as it was (#95). */
  keptFields?: KeptProjectFields;
  storyBible: StoryBible;
  collaboration?: ProjectCollaboration;
  sync?: ProjectSyncConfig;
  references: ReferenceItem[];
  mediaItems: MediaItem[];
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  /** Optional sequence markers (pro editor). Older projects simply omit the field. */
  sequenceMarkers?: Array<{ id: string; time: number; name: string; color: string; comment: string; duration: number }>;
  /** Page/MCP module data (the saved data of removed pages too) keyed by module. Older projects omit it. */
  moduleExtras?: Record<string, unknown>;
  waveformCache: WaveformCache;
  projectHub?: {
    shotPrompts: ShotPrompt[];
    /** Highest shot number ever used in this project; new shots never reuse a number (files are named by it). */
    lastShotNumber?: number;
  };
  reviewData?: ReviewData;
  namingTemplates?: NamingTemplate[];
  usageLedger?: UsageLedger;
  costSettings?: CostSettings;
  /** Runway tasks started from the Video workspace whose result is not collected yet. */
  videoRunwayPendingTasks?: RunwayPendingTask[];
  sceneWall?: SceneWallState | null;
};

type ProjectAsset = {
  relativePath: string;
  data: ArrayBuffer | Blob | string;
  encoding?: 'utf8';
};

type ProjectMediaRecord = Omit<MediaItem, 'url'> & { path: string };
type ProjectOutfitGarmentPieceRecord = Omit<OutfitGarmentPiece, 'referenceUrls' | 'imageUrl'> & {
  referencePaths?: string[];
  imagePath?: string | null;
};
type ProjectCharacterOutfitRecord = Omit<CharacterOutfit, 'imageUrl' | 'clothingReferenceUrls' | 'garmentPieces' | 'multiAngleUrls'> & {
  imagePath?: string | null;
  clothingReferencePaths?: string[];
  garmentPieces?: ProjectOutfitGarmentPieceRecord[];
  multiAnglePaths?: string[];
  multiAngleMeta?: AngleMetadata[];
};
type ProjectReferenceRecord = Omit<ReferenceItem, 'imageUrl' | 'imageVersions' | 'multiAngleUrls' | 'swimsuitBaseUrl' | 'outfits'> & {
  imagePath: string | null;
  imageVersionPaths?: string[];
  multiAnglePaths?: string[];
  swimsuitBasePath?: string | null;
  outfits?: ProjectCharacterOutfitRecord[];
};
type ProjectShotContextReferenceRecord = Omit<ShotContextReference, 'imageUrl'> & {
  imagePath?: string | null;
};
type ProjectShotRecord = Omit<
  ShotPrompt,
  | 'imageUrl'
  | 'imageVersions'
  | 'videoUrl'
  | 'videoVersions'
  | 'sketchUrl'
  | 'startFrameUrl'
  | 'endFrameUrl'
  | 'voiceoverUrl'
  | 'motionReferenceUrl'
  | 'openPoseSourceUrl'
  | 'openPoseReferenceUrl'
  | 'isGenerating'
  | 'isEditing'
  | 'isSketching'
  | 'isFilming'
  | 'isUpscalingDraft'
  | 'retouching'
  | 'voiceoverIsGenerating'
  | 'motionPromptIsGenerating'
  | 'openPoseIsGenerating'
  | 'contextReferences'
  | 'filmingReferences'
  | 'filmingAudioReferences'
> & {
  imagePath?: string | null;
  imageVersionPaths?: string[];
  videoPath?: string | null;
  /** Every take, saved as this shot's own files (shot_NN_video_vK). videoPath is the selected one. */
  videoVersionPaths?: string[];
  /** Takes that could not be read when saving (e.g. offline): kept by URL and retried on the next save. */
  pendingVideoVersions?: PendingTake[];
  /** Set when the shown take is one of the pending ones. */
  selectedPendingVideoUrl?: string;
  sketchPath?: string | null;
  startFramePath?: string | null;
  endFramePath?: string | null;
  voiceoverPath?: string | null;
  motionReferencePath?: string | null;
  openPoseSourcePath?: string | null;
  openPoseReferencePath?: string | null;
  contextReferences?: ProjectShotContextReferenceRecord[];
  /** Advanced-window references: path when saved as a project file, else the URL as it was. */
  filmingReferences?: ProjectFilmingReferenceRecord[];
  /** Reference audio clips (#58), saved like the filming references. */
  filmingAudioReferences?: ProjectFilmingAudioRecord[];
};
type ProjectFilmingAudioRecord = Omit<NonNullable<ShotPrompt['filmingAudioReferences']>[number], 'url'> & { url?: string; path?: string };
type ProjectFilmingReferenceRecord = Omit<NonNullable<ShotPrompt['filmingReferences']>[number], 'url'> & { url?: string; path?: string };
type ProjectHubRecord = {
  shotPrompts: ProjectShotRecord[];
  lastShotNumber?: number;
};

type ProjectFile = {
  version: number;
  name: string;
  savedAt: string;
  storyBible: StoryBible;
  collaboration?: ProjectCollaboration;
  sync?: ProjectSyncConfig;
  references: ProjectReferenceRecord[];
  mediaItems: ProjectMediaRecord[];
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  sequenceMarkers?: Array<{ id: string; time: number; name: string; color: string; comment: string; duration: number }>;
  /** Page/MCP module data (the saved data of removed pages too) keyed by module. Older projects omit it. */
  moduleExtras?: Record<string, unknown>;
  waveformCache: WaveformCache;
  projectHub?: ProjectHubRecord;
  reviewData?: ReviewData;
  namingTemplates?: NamingTemplate[];
  usageLedger?: UsageLedger;
  costSettings?: CostSettings;
  /** Runway tasks started from the Video workspace whose result is not collected yet. */
  videoRunwayPendingTasks?: RunwayPendingTask[];
  sceneWall?: SceneWallState | null;
};

/** Every field a save writes. The others of a project.json are kept as they are (#95): a part of the app that is removed takes its field out of here and out of ProjectFile. */
const PROJECT_FIELDS = Object.keys({
  version: true, name: true, savedAt: true, storyBible: true, collaboration: true, sync: true, references: true, mediaItems: true,
  timelineClips: true, timelineTracks: true, sequenceMarkers: true, moduleExtras: true, waveformCache: true, projectHub: true, reviewData: true, namingTemplates: true,
  usageLedger: true, costSettings: true, videoRunwayPendingTasks: true, sceneWall: true,
} satisfies Record<keyof ProjectFile, true>);
const PROJECT_HUB_FIELDS = Object.keys({ shotPrompts: true, lastShotNumber: true } satisfies Record<keyof ProjectHubRecord, true>);

type ProjectLoadResult = {
  name: string;
  savedAt?: string;
  storyBible: StoryBible;
  collaboration?: ProjectCollaboration;
  sync?: ProjectSyncConfig;
  references: ProjectReferenceRecord[];
  mediaItems: ProjectMediaRecord[];
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  /** Optional sequence markers (pro editor). Older projects simply omit the field. */
  sequenceMarkers?: Array<{ id: string; time: number; name: string; color: string; comment: string; duration: number }>;
  /** Page/MCP module data (the saved data of removed pages too) keyed by module. Older projects omit it. */
  moduleExtras?: Record<string, unknown>;
  waveformCache: WaveformCache;
  projectHub?: {
    shotPrompts: ShotPrompt[];
    /** Highest shot number ever used in this project; new shots never reuse a number (files are named by it). */
    lastShotNumber?: number;
  };
  reviewData?: ReviewData;
  namingTemplates?: NamingTemplate[];
  usageLedger?: UsageLedger;
  costSettings?: CostSettings;
  /** Runway tasks started from the Video workspace whose result is not collected yet. */
  videoRunwayPendingTasks?: RunwayPendingTask[];
  sceneWall?: SceneWallState | null;
};

type CollectProjectMediaInput = {
  folderPath: string;
  item: Pick<MediaItem, 'id' | 'name' | 'type' | 'url' | 'source' | 'generatedBy' | 'prompt' | 'duration'>;
};

type CollectProjectMediaResult = {
  relativePath: string;
  url: string;
  mime: string;
};

const ensureProjectApi = (): ProjectBackend => {
  const { project } = backend();
  if (!project) throw new Error('Local project storage needs the local server (npm start).');
  return project;
};

const MIME_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

/** A damaged entry may have no name: it must not stop the save. */
const sanitizeName = (value?: string | null) => {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
};

const resolveNamingTemplate = (templates?: NamingTemplate[]) => {
  if (!templates || templates.length === 0) return null;
  const projectTemplates = templates.filter((template) => template.scope === 'project');
  const globalTemplates = templates.filter((template) => template.scope === 'global');
  const pickTemplate = (list: NamingTemplate[]) => list.find((item) => item.isDefault) || list[0];
  return pickTemplate(projectTemplates) || pickTemplate(globalTemplates) || null;
};

const fileUrlToPath = (url: string) => {
  const parsed = new URL(url);
  let filePath = decodeURIComponent(parsed.pathname);
  // UNC share: file://server/share/x → //server/share/x
  if (parsed.host) return `//${parsed.host}${filePath}`;
  if (/^\/[A-Za-z]:/.test(filePath)) {
    filePath = filePath.slice(1);
  }
  return filePath;
};

const toArrayBuffer = (value: ArrayBuffer | SharedArrayBuffer) => {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  return new Uint8Array(value).slice().buffer;
};

/** Limits of a download: a server that goes quiet, or never ends, must not hold the save (#78). */
const STALL_MS = 60_000;
const STALL_BYTES = 64 * 1024;
const DOWNLOAD_MS = 15 * 60_000;
const DOWNLOAD_BYTES = 1024 ** 3;
const MAX_TIMEOUTS = 3;
/** An image is never this large; a video can be. */
const IMAGE_BYTES = 200 * 1024 ** 2;
type DownloadTime = { timeouts: number; msLeft: number };
/**
 * Shared by the downloads of one save: servers that went quiet, bytes so far, how many ran out of
 * time and what is left of it. Addresses that failed before have their own time (`again`), so they
 * never use up the time of the ones that did not (#80).
 */
type DownloadBudget = { quiet: Set<string>; bytes: number; first: DownloadTime; again: DownloadTime };
/**
 * Servers (or addresses) that ran out of time, and until when they are not tried again. Without it,
 * three dead links would use up the time of every save, and the files after them would never come.
 */
const COOLDOWN_MS = 10 * 60_000;
/** Twice as long after each failure, so that the ones that never answer leave their turn to the others (#80). */
const COOLDOWN_MAX_MS = 2 * 3_600_000;
const slow = new Map<string, { until: number; wait: number }>();
/** `isHost`: always the same time, so that after one dead link the other files of that server are tried first. */
const markSlow = (key: string, isHost = false) => {
  const last = slow.get(key);
  const wait = last && !isHost ? Math.min(last.wait * 2, COOLDOWN_MAX_MS) : COOLDOWN_MS;
  slow.set(key, { until: Date.now() + wait, wait });
};
const newBudget = (): DownloadBudget => ({ quiet: new Set(), bytes: 0, first: { timeouts: 0, msLeft: 2 * DOWNLOAD_MS }, again: { timeouts: 0, msLeft: DOWNLOAD_MS } });

type DownloadLimits = { budget?: DownloadBudget; totalMs?: number; image?: boolean };

const download = async (url: string, { budget: shared, totalMs = DOWNLOAD_MS, image = false }: DownloadLimits) => {
  // The server puts the key of the user in its place, and no address of a picture needs one (#269). Read as it is sent: without tabs or line breaks.
  if (asksForKey(new URL(url).href)) throw new Error('This address asks for a key of yours, so it was not loaded.');
  const budget = shared ?? newBudget();
  const { host } = new URL(url);
  // Its other files wait for the next save, instead of a minute each now.
  if (budget.quiet.has(host)) throw new Error(`${host} did not answer in time earlier in this save.`);
  // Only in saves: a file the user imports by hand is always tried.
  if (shared && [host, url].some((key) => (slow.get(key)?.until ?? 0) > Date.now())) throw new Error(`${host} did not send this file in time a moment ago; it is tried again in a few minutes.`);
  const failedBefore = slow.has(url);
  const time = failedBefore ? budget.again : budget.first;
  if (time.timeouts >= MAX_TIMEOUTS || time.msLeft <= 0) throw new Error('Downloads took too long in this save; this one waits for the next.');
  const controller = new AbortController();
  const stop = () => {
    time.timeouts += 1;
    markSlow(url);
    controller.abort(new Error(`${host} did not send the file in time.`));
  };
  const startedAt = performance.now();
  const stopQuiet = () => {
    // A link that keeps failing says nothing about the other files of its server.
    if (!failedBefore) {
      budget.quiet.add(host);
      markSlow(host, true);
    }
    stop();
  };
  let quiet = setTimeout(stopQuiet, STALL_MS);
  const total = setTimeout(stop, Math.min(totalMs, time.msLeft));
  let size = 0;
  let sizeAtCheck = 0;
  let isImage = image;
  let head = new Uint8Array(0);
  // Everything stays in memory until the save writes it. What was saved is not downloaded again, so the rest gets its turn.
  const checkSize = (bytes: number) => {
    if (isImage && bytes > IMAGE_BYTES) throw new Error('This image is larger than 200 MB.');
    if (bytes > DOWNLOAD_BYTES) throw new Error('This file is larger than 1 GB.');
    if (budget.bytes + bytes > DOWNLOAD_BYTES) throw new Error('This save already downloaded 1 GB; this file waits for the next one.');
  };
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Failed to fetch asset: ${response.status}`);
    // A public link must not lead to a service of this computer or network.
    if (isPublicHttpsUrl(url) && response.url && !isPublicHttpsUrl(response.url)) throw new Error('This link leads to a private address.');
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (/^(text\/html|application\/json)$/.test(mime)) { controller.abort(); throw new Error('This address answers with a page or a text, not with a picture, a video or a sound.'); }
    if (mime.startsWith('image/')) isImage = true;
    checkSize(Number(response.headers.get('content-length')) || 0);
    if (!response.body) {
      const buffer = await response.arrayBuffer();
      checkSize(buffer.byteLength);
      budget.bytes += buffer.byteLength;
      return { buffer, mime };
    }
    const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, output) => {
        // Some servers do not say what they send.
        if (!isImage && head.length < 1024) {
          const more = new Uint8Array([...head, ...chunk.subarray(0, 1024 - head.length)]);
          head = more;
          isImage = Boolean(imageMime(more.buffer));
        }
        size += chunk.byteLength;
        checkSize(size);
        if (size - sizeAtCheck >= STALL_BYTES) {
          sizeAtCheck = size;
          clearTimeout(quiet);
          quiet = setTimeout(stopQuiet, STALL_MS);
        }
        output.enqueue(chunk);
      },
    }));
    const buffer = await new Response(counted).arrayBuffer();
    [host, url].forEach((key) => slow.delete(key));
    return { buffer, mime };
  } catch (error) {
    controller.abort(); // closes the connection of a refused file
    throw error;
  } finally {
    budget.bytes += size; // also of a download that was cut
    time.msLeft -= performance.now() - startedAt;
    clearTimeout(total);
    clearTimeout(quiet);
  }
};

type FileContent = ArrayBuffer | Blob;
const sizeOf = (data: FileContent) => (data instanceof Blob ? data.size : data.byteLength);
/** Over this a file of the browser is not copied into the memory of the page. */
const IN_MEMORY_BYTES = 32 * 1024 * 1024;
/** What a save sends in one request. A larger one goes in several, the media before the project.json that names them (#158). */
const MOST_IN_ONE_REQUEST = 256 * 1024 * 1024;

const fetchAsset = async (source: string, api: ProjectBackend, limits: DownloadLimits = {}) => {
  // Library picks can be plain disk paths ("C:\\clips\\a.mp4"); fetch only reads URLs.
  const url = asFileUrl(source);
  if (!url) throw new Error('There is no address.'); // a browser would answer with the page itself
  if (isServedAddress(url)) throw new Error('This is an address of a project that is not open here now.'); // never a download (#111)
  if (URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)) return download(url, limits);
  const inMemory = (data: Uint8Array) => {
    if (data.byteLength > MOST_FILE_BYTES) throw new Error(tooLargeMessage('This file', data.byteLength));
    const extension = fileUrlExtension(url);
    const buffer: FileContent = data.byteLength > IN_MEMORY_BYTES ? new Blob([data as Uint8Array<ArrayBuffer>]) : toArrayBuffer(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    return { buffer, mime: Object.keys(MIME_EXTENSION).find((mime) => MIME_EXTENSION[mime] === (extension === 'jpeg' ? 'jpg' : extension)) || '' };
  };
  // A file of a project (Save as copies them, the Library imports them): the local server refuses
  // links that leave its folder (#78).
  const folder = [...projectFolders].filter((candidate) => projectRelativePath(url, candidate)).sort((a, b) => b.length - a.length)[0];
  // One the user has accepted by its address is read like any other file.
  if (folder && !acceptedFiles.has(fileAddress(source)) && api.readProjectFile) {
    const data = await api.readProjectFile({ folderPath: fileUrlToPath(folder), relativePath: projectRelativePath(url, folder)! });
    if (!data) throw new Error('The file is missing from the project folder.');
    return inMemory(data);
  }
  const readFromDisk = async () => inMemory(await api.readFile!({ filePath: fileUrlToPath(url) }));
  const onDisk = url.startsWith('file://') && Boolean(api.readFile);
  // A page that came over HTTP may not fetch a file: address (#120).
  if (onDisk && /^https?:$/.test(globalThis.location?.protocol ?? '')) return readFromDisk();
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch asset: ${response.status}`);
    }
    const blob = await response.blob();
    if (blob.size > MOST_FILE_BYTES) throw new Error(tooLargeMessage('This file', blob.size));
    // A large file stays where the browser has it (on the disk) until it is sent: only the small ones are read here.
    const buffer: FileContent = blob.size > IN_MEMORY_BYTES ? blob : await blob.arrayBuffer();
    return { buffer, mime: blob.type };
  } catch (error) {
    if (onDisk) return readFromDisk();
    throw error;
  }
};

/** A file the save could not read; it stays in project.json by URL and is retried next time. */
export type UnreadableAsset = { url: string; reason: string };

/** A copy of value with every string equal to a key replaced by its value. */
const replaceExactStrings = <T,>(value: T, replacements: Map<string, string>): T => {
  if (typeof value === 'string') return (replacements.get(value) ?? value) as T;
  if (Array.isArray(value)) return value.map((entry) => replaceExactStrings(entry, replacements)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, replaceExactStrings(entry, replacements)])) as T;
  }
  return value;
};

const resolveExtension = (name: string, mime: string, fallback: string) => {
  const lower = name.toLowerCase();
  const parts = lower.split('.');
  if (parts.length > 1) {
    const ext = parts[parts.length - 1];
    // Only a plain extension: it is appended to the written path (no "/", "\\" or "..").
    // JSON is never media, and the local server refuses to write it as such (#78).
    if (/^[a-z0-9]{1,5}$/.test(ext) && ext !== 'json') {
      return ext;
    }
  }
  if (mime && MIME_EXTENSION[mime]) {
    return MIME_EXTENSION[mime];
  }
  return fallback;
};

const buildMediaPath = (item: MediaItem, ext: string, index: number) => {
  const safeName = sanitizeName(item.name) || `${item.type}_${index + 1}`;
  const safeId = sanitizeName(item.id) || `${index + 1}`;
  const folder = item.type === 'video' ? 'media/videos' : item.type === 'audio' ? 'media/audio' : 'media/images';
  const fileName = `${safeName}_${safeId}.${ext}`;
  return `${folder}/${fileName}`;
};

const buildReferencePath = (reference: ReferenceItem, ext: string, index: number) => {
  const safeName = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeId = sanitizeName(reference.id) || `${index + 1}`;
  return `media/images/references/${safeName}_${safeId}.${ext}`;
};

const buildReferenceVersionPath = (reference: ReferenceItem, ext: string, index: number, versionIndex: number) => {
  const safeName = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeId = sanitizeName(reference.id) || `${index + 1}`;
  return `media/images/references/${safeName}_${safeId}_v${versionIndex + 1}.${ext}`;
};

const buildReferenceAnglePath = (reference: ReferenceItem, ext: string, index: number, angleIndex: number) => {
  const safeName = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeId = sanitizeName(reference.id) || `${index + 1}`;
  return `media/images/references/angles/${safeName}_${safeId}_angle_${angleIndex + 1}.${ext}`;
};

const buildReferenceSwimsuitBasePath = (reference: ReferenceItem, ext: string, index: number) => {
  const safeName = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeId = sanitizeName(reference.id) || `${index + 1}`;
  return `media/images/references/outfits/${safeName}_${safeId}_swimsuit_base.${ext}`;
};

const buildOutfitImagePath = (reference: ReferenceItem, outfit: CharacterOutfit, ext: string, index: number, outfitIndex: number) => {
  const safeCharacter = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeCharacterId = sanitizeName(reference.id) || `${index + 1}`;
  const safeOutfit = sanitizeName(outfit.name || `outfit_${outfitIndex + 1}`) || `outfit_${outfitIndex + 1}`;
  const safeOutfitId = sanitizeName(outfit.id) || `${outfitIndex + 1}`;
  return `media/images/references/outfits/${safeCharacter}_${safeCharacterId}/${safeOutfit}_${safeOutfitId}.${ext}`;
};

const buildOutfitReferencePath = (reference: ReferenceItem, outfit: CharacterOutfit, ext: string, index: number, outfitIndex: number, refIndex: number) => {
  const safeCharacter = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeCharacterId = sanitizeName(reference.id) || `${index + 1}`;
  const safeOutfit = sanitizeName(outfit.name || `outfit_${outfitIndex + 1}`) || `outfit_${outfitIndex + 1}`;
  const safeOutfitId = sanitizeName(outfit.id) || `${outfitIndex + 1}`;
  return `media/images/references/outfits/${safeCharacter}_${safeCharacterId}/refs/${safeOutfit}_${safeOutfitId}_ref_${refIndex + 1}.${ext}`;
};

const buildOutfitAnglePath = (reference: ReferenceItem, outfit: CharacterOutfit, ext: string, index: number, outfitIndex: number, angleIndex: number) => {
  const safeCharacter = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeCharacterId = sanitizeName(reference.id) || `${index + 1}`;
  const safeOutfit = sanitizeName(outfit.name || `outfit_${outfitIndex + 1}`) || `outfit_${outfitIndex + 1}`;
  const safeOutfitId = sanitizeName(outfit.id) || `${outfitIndex + 1}`;
  return `media/images/references/outfits/${safeCharacter}_${safeCharacterId}/angles/${safeOutfit}_${safeOutfitId}_angle_${angleIndex + 1}.${ext}`;
};

const buildGarmentPieceImagePath = (
  reference: ReferenceItem,
  outfit: CharacterOutfit,
  piece: OutfitGarmentPiece,
  ext: string,
  index: number,
  outfitIndex: number,
) => {
  const safeCharacter = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeCharacterId = sanitizeName(reference.id) || `${index + 1}`;
  const safeOutfit = sanitizeName(outfit.name || `outfit_${outfitIndex + 1}`) || `outfit_${outfitIndex + 1}`;
  const safeOutfitId = sanitizeName(outfit.id) || `${outfitIndex + 1}`;
  const safePiece = sanitizeName(piece.name || piece.category || 'piece') || 'piece';
  const safePieceId = sanitizeName(piece.id) || safePiece;
  return `media/images/references/outfits/${safeCharacter}_${safeCharacterId}/garments/${safeOutfit}_${safeOutfitId}_${safePiece}_${safePieceId}.${ext}`;
};

const buildGarmentPieceReferencePath = (
  reference: ReferenceItem,
  outfit: CharacterOutfit,
  piece: OutfitGarmentPiece,
  ext: string,
  index: number,
  outfitIndex: number,
  refIndex: number,
) => {
  const safeCharacter = sanitizeName(`${reference.type}_${reference.name}`) || `reference_${index + 1}`;
  const safeCharacterId = sanitizeName(reference.id) || `${index + 1}`;
  const safeOutfit = sanitizeName(outfit.name || `outfit_${outfitIndex + 1}`) || `outfit_${outfitIndex + 1}`;
  const safeOutfitId = sanitizeName(outfit.id) || `${outfitIndex + 1}`;
  const safePiece = sanitizeName(piece.name || piece.category || 'piece') || 'piece';
  const safePieceId = sanitizeName(piece.id) || safePiece;
  return `media/images/references/outfits/${safeCharacter}_${safeCharacterId}/garment_refs/${safeOutfit}_${safeOutfitId}_${safePiece}_${safePieceId}_ref_${refIndex + 1}.${ext}`;
};

const buildPosterPath = (storyBible: StoryBible) => {
  const safeName = sanitizeName(storyBible.title || 'project_poster') || 'project_poster';
  return `media/images/${safeName}_poster.png`;
};

const buildMoodboardPath = (entryId: string, ext: string, index: number) => {
  const safeName = sanitizeName(entryId) || `moodboard_${index + 1}`;
  return `media/images/moodboard/${safeName}_${index + 1}.${ext}`;
};

const buildStoryboardImagePath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_image.${ext}`;
};

const buildStoryboardImageVersionPath = (shotNumber: number, ext: string, versionIndex: number) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_image_v${versionIndex + 1}.${ext}`;
};

const buildStoryboardSketchPath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_sketch.${ext}`;
};

const buildStoryboardStartFramePath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_start_frame.${ext}`;
};

const buildStoryboardEndFramePath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_end_frame.${ext}`;
};

const buildStoryboardVideoVersionPath = (shotNumber: number, ext: string, versionIndex: number) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/videos/storyboards/shot_${id}_video_v${versionIndex + 1}.${ext}`;
};

/** Extension of a file:// URL, if it has a short one. */
const fileUrlExtension = (url: string) => {
  if (!url.startsWith('file:')) return null;
  const match = /\.([a-z0-9]{2,5})$/i.exec(decodeURI(url.split(/[?#]/)[0]));
  return match && match[1].toLowerCase() !== 'json' ? match[1].toLowerCase() : null;
};

const buildStoryboardMotionRefPath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/videos/storyboards/shot_${id}_motion_ref.${ext}`;
};

const buildStoryboardOpenPoseSourcePath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_openpose_source.${ext}`;
};

const buildStoryboardOpenPosePath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_openpose.${ext}`;
};

const buildStoryboardVoicePath = (shotNumber: number, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/audio/storyboards/shot_${id}_voice.${ext}`;
};

const buildStoryboardFilmingReferencePath = (shotNumber: number, refId: string, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  return `media/images/storyboards/shot_${id}_filming_ref_${sanitizeName(refId) || 'ref'}.${ext}`;
};

const buildStoryboardContextPath = (shotNumber: number, index: number, ext: string, label?: string) => {
  const id = String(shotNumber).padStart(2, '0');
  const safeLabel = sanitizeName(label || `context_${index + 1}`) || `context_${index + 1}`;
  return `media/images/storyboards/shot_${id}_context_${index + 1}_${safeLabel}.${ext}`;
};

const buildAnnotationPath = (shotNumber: number, assetType: string, annotationId: string, ext: string) => {
  const id = String(shotNumber).padStart(2, '0');
  const safeType = sanitizeName(assetType) || 'annotation';
  const safeId = sanitizeName(annotationId) || String(Date.now());
  return `media/images/review/shot_${id}_${safeType}_${safeId}.${ext}`;
};

const resolveProjectFolderPath = (pathValue: string) => {
  const normalized = pathValue.trim();
  if (!normalized) return normalized;
  if (normalized.toLowerCase().endsWith('.json')) {
    const parts = normalized.split(/[/\\]/);
    parts.pop();
    return parts.join('/') || normalized;
  }
  return normalized;
};

// Same encoding as Node's pathToFileURL ('#' and '?' in a folder name included).
const toFileUrl = (rootPath: string, relativePath: string) => projectFileUrl(rootPath, relativePath);

const ensureUniqueProjectPath = async (api: ProjectBackend, folderPath: string, relativePath: string) => {
  if (!api.statProjectPath) {
    return relativePath;
  }

  const dotIndex = relativePath.lastIndexOf('.');
  const hasExt = dotIndex !== -1 && dotIndex > relativePath.lastIndexOf('/');
  const ext = hasExt ? relativePath.slice(dotIndex + 1) : '';
  const base = hasExt ? relativePath.slice(0, dotIndex) : relativePath;
  let candidate = relativePath;
  let counter = 2;

  while ((await api.statProjectPath({ folderPath, relativePath: candidate })).exists) {
    candidate = `${base}_${counter}${hasExt ? `.${ext}` : ''}`;
    counter += 1;
  }

  return candidate;
};

export const selectProjectFolder = async () => {
  const api = ensureProjectApi();
  return api.selectFolder();
};

/**
 * The server was started again, and knows nothing of this page (#152): it asks what it asks when the project is opened, and
 * is told whether the file is still the one this page has (`mtimeMs`). When it is not, a save is refused as one that is late.
 */
export const showProjectAgain = async (project: ProjectBackend, projectPath: string, mtimeMs: number | null) => {
  const folderPath = resolveProjectFolderPath(projectPath);
  const { projectId, saveCount = 0 } = await project.loadProject({ folderPath, ask: true });
  const { mediaRoot } = backend();
  if (mediaRoot && projectId) serveFolder(toFileUrl(folderPath, ''), mediaRoot, projectId);
  const now = await project.statProject!({ folderPath });
  await project.adoptProject!({ folderPath, saveCount: now.exists && now.mtimeMs === mtimeMs ? saveCount : -1 });
};

export const statProjectFile = async (folderPath: string) => {
  const api = ensureProjectApi();
  if (!api.statProject) {
    throw new Error('Project file status needs the local server (npm start).');
  }
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  return api.statProject({ folderPath: resolvedFolderPath });
};

export const readProjectBinaryFile = async (folderPath: string, relativePath: string) => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  if (api.readProjectFile) {
    return api.readProjectFile({ folderPath: resolvedFolderPath, relativePath });
  }
  if (!api.readFile) {
    throw new Error('Project file access needs the local server (npm start).');
  }
  const filePath = `${resolvedFolderPath.replace(/[/\\]+$/, '')}/${relativePath}`;
  return api.readFile({ filePath });
};

/** For the cloud copy (#79). */
export const fingerprintProjectAsset = async (folderPath: string, relativePath: string) => {
  const api = ensureProjectApi();
  if (!api.fingerprintFile) throw new Error('The cloud copy needs the local server (npm start).');
  return api.fingerprintFile({ folderPath: resolveProjectFolderPath(folderPath), relativePath });
};

/** A temporary folder inside the project for the files of a pull, until all have arrived. */
export const projectPull = (folderPath: string) => {
  const { clearPull, stagePull, applyPull } = ensureProjectApi();
  if (!clearPull || !stagePull || !applyPull) throw new Error('The cloud copy needs the local server (npm start).');
  const folder = resolveProjectFolderPath(folderPath);
  return {
    clear: () => clearPull({ folderPath: folder }),
    stage: (relativePath: string, data: Uint8Array) => stagePull({ folderPath: folder, relativePath, data }),
    /** `project`: the new project.json. In one step, so that no other window opens or saves a mix. */
    apply: (relativePaths: string[], stamp: string, project: string) => applyPull({ folderPath: folder, relativePaths, stamp, project }),
  };
};

const arrayBufferToBase64 = (value: Uint8Array) => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < value.length; i += chunkSize) {
    const chunk = value.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
};

/**
 * Folders whose runway-tasks.json (the journal's old name) was read on load. Its tasks are in memory
 * from then on, so it is deleted after the first pending-tasks.json write: otherwise a task collected
 * or forgotten later would come back from it at the next load (review 4, #15).
 */
const foldersWithLegacyJournal = new Set<string>();

/** One write of a journal at a time, in order: each has all of it, so an older one that ended last would drop a paid result. */
const journalWrites = new Map<string, Promise<void>>();
const inJournalTurn = (folderPath: string, write: () => Promise<void>): Promise<void> => {
  const writing = (journalWrites.get(folderPath) ?? Promise.resolve()).catch(() => undefined).then(write);
  journalWrites.set(folderPath, writing);
  const forget = () => { if (journalWrites.get(folderPath) === writing) journalWrites.delete(folderPath); };
  writing.then(forget, forget);
  return writing;
};

/** Write the pending task journal into the project folder; see runwayTaskJournal.ts. */
export const writeRunwayTaskJournal = (folderPath: string, journal: RunwayTaskJournal) => inJournalTurn(folderPath, () => writeTaskJournal(folderPath, journal));

/** Into the journal of a project that is not open here: another window may have written there since. `known` is what it had, for when it has no file. */
export const addToRunwayTaskJournal = (folderPath: string, known: RunwayTaskJournal, extra: RunwayTaskJournal) => inJournalTurn(folderPath, async () => {
  await ensureProjectApi().addTasks({ folderPath: resolveProjectFolderPath(folderPath), journal: mapAddresses(extra, fileAddress), base: mapAddresses(known, fileAddress) });
});

/** What the journal of a project had when this window last read or wrote it (`inFile`), and what the window had then: what is missing since, there or here, was taken off (#127). */
const journalSeen = new Map<string, { inFile: Set<string>; held: Set<string> }>();

const writeTaskJournal = async (folderPath: string, journal: RunwayTaskJournal) => {
  const api = ensureProjectApi();
  const resolved = resolveProjectFolderPath(folderPath);
  const mapped = mapAddresses(journal, fileAddress);
  const mine = new Set(taskJournalKeys(mapped));
  const { inFile = [], held = [] } = journalSeen.get(takeRegistryKey(resolved)) ?? {};
  await api.writeTasks({ folderPath: resolved, journal: mapped, known: [...inFile], taken: [...new Set([...inFile, ...held])].filter((key) => !mine.has(key)) });
  journalSeen.set(takeRegistryKey(resolved), { inFile: mine, held: mine });
  if (foldersWithLegacyJournal.has(resolved) && api.deleteProjectFile) {
    await api.deleteProjectFile({ folderPath: resolved, relativePath: LEGACY_RUNWAY_TASK_JOURNAL_FILE });
    foldersWithLegacyJournal.delete(resolved);
  }
};

export const writeProjectBinaryFile = async (folderPath: string, relativePath: string, data: Uint8Array) => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  if (!api.writeProjectFile) {
    throw new Error('Project file access needs the local server (npm start).');
  }
  const base64 = arrayBufferToBase64(data);
  return api.writeProjectFile({ folderPath: resolvedFolderPath, relativePath, data: base64, encoding: 'base64' });
};

export const collectMediaIntoProject = async ({ folderPath, item }: CollectProjectMediaInput): Promise<CollectProjectMediaResult> => {
  if (!confirmOutsideFile(item.url)) throw new Error('The file was left where it is.');
  const api = ensureProjectApi();
  const { buffer, mime } = await fetchAsset(item.url, api);
  return writeMediaIntoProject({ folderPath, item, bytes: new Uint8Array(buffer instanceof Blob ? await buffer.arrayBuffer() : buffer), mime });
};

/**
 * Write media bytes the app already holds (e.g. a frame saved from a video) into the project's
 * media folder, named like collected media. Returns the new file's URL.
 */
export const writeMediaIntoProject = async ({ folderPath, item, bytes, mime }: CollectProjectMediaInput & { bytes: Uint8Array; mime: string }): Promise<CollectProjectMediaResult> => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  const fallbackExt = item.type === 'video' ? 'mp4' : item.type === 'audio' ? 'mp3' : 'png';
  const ext = resolveExtension(item.name, mime, fallbackExt);
  const baseItem: MediaItem = {
    id: item.id,
    name: item.name,
    type: item.type,
    url: item.url,
    source: item.source,
    generatedBy: item.generatedBy,
    prompt: item.prompt,
    duration: item.duration,
  };
  const fallbackPath = buildMediaPath(baseItem, ext, Date.now());
  const relativePath = await ensureUniqueProjectPath(api, resolvedFolderPath, fallbackPath);
  await writeProjectBinaryFile(resolvedFolderPath, relativePath, bytes);
  return {
    relativePath,
    url: playbackAddress(toFileUrl(resolvedFolderPath, relativePath)),
    mime,
  };
};

export const readProjectMetaFile = async (folderPath: string, relativePath: string) => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  if (api.readProjectFile) {
    const result = await api.readProjectFile({ folderPath: resolvedFolderPath, relativePath });
    if (!result) return null;
    return new TextDecoder().decode(result);
  }
  if (!api.readFile) {
    throw new Error('Project file access needs the local server (npm start).');
  }
  const filePath = `${resolvedFolderPath.replace(/[/\\]+$/, '')}/${relativePath}`;
  const data = await api.readFile({ filePath });
  return new TextDecoder().decode(data);
};

export const writeProjectMetaFile = async (folderPath: string, relativePath: string, data: string) => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  if (!api.writeProjectFile) {
    throw new Error('Project file access needs the local server (npm start).');
  }
  return api.writeProjectFile({ folderPath: resolvedFolderPath, relativePath, data, encoding: 'utf8' });
};

export const deleteProjectMetaFile = async (folderPath: string, relativePath: string) => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  if (!api.deleteProjectFile) {
    throw new Error('Project file access needs the local server (npm start).');
  }
  return api.deleteProjectFile({ folderPath: resolvedFolderPath, relativePath });
};

export const probeProjectFolder = async (folderPath: string) => {
  const api = ensureProjectApi();
  return api.probeFolder({ folderPath });
};

export const initializeProjectFolder = async (folderPath: string) => {
  const api = ensureProjectApi();
  return api.initFolder({ folderPath });
};

/**
 * Create a new, empty project called `name` in a subfolder of `parentFolder` (#31) and return that
 * folder. Refuses a folder that already holds a project; the caller then opens it like any other.
 */
export const createProjectInFolder = async (parentFolder: string, name: string, now = new Date()) => {
  const folderName = projectFolderName(name);
  if (!folderName) throw new Error('Give the project a name (letters or numbers).');
  if (!parentFolder.trim()) throw new Error('Choose where to create the project.');
  const folderPath = joinProjectFolder(parentFolder, folderName);
  // No fallback on a failed check: a folder that can't be looked at is not taken over.
  const problem = newProjectFolderProblem(folderPath, await probeProjectFolder(folderPath));
  if (problem) throw new Error(problem);
  await initializeProjectFolder(folderPath);
  await writeProjectMetaFile(folderPath, 'project.json', JSON.stringify(newProjectFile(name, now.toISOString()), null, 2));
  return folderPath;
};

/** Thrown when the user cancels a manual save from the unreadable-takes dialog. */
export class ProjectSaveCancelledError extends Error {
  constructor() {
    super('Save cancelled.');
    this.name = 'ProjectSaveCancelledError';
  }
}

export type SaveProjectOptions = {
  /**
   * Called before anything is written when some takes could not be read (manual saves).
   * Without it (autosave) the save goes on and every unreadable take stays pending, kept by URL.
   */
  onTakeFailures?: (failures: SkippedTake[]) => Promise<TakeFailureDecision>;
  /** Set when a save starts over ("retry"): another project may be open by then. */
  keptOutside?: AddressList;
};

/**
 * Take URLs this session has already written into a project folder: folder → (take URL → path).
 * The app keeps a saved take's original URL in memory (remote, blob: or data:), so without this
 * every save would download it and write it again.
 */
const savedTakeFiles = new Map<string, Map<string, string>>();
/**
 * Addresses an opened project.json keeps outside its folder, or that are not public https. They
 * show as before, but a save does not read them (so they never reach the project or the cloud):
 * the project may come from someone else, and the user did not pick them in this session (#77, #78).
 * Only those of the project the user has open (`ask`), not of others read for the Library.
 */
/* The lists are in utils/outsideFiles.ts: what reads a file to send it asks there too. */
let openFolderUrl = '';
/** Files of the open project, when its folder has links that lead outside: each may be one of them (#82). Only an agent's use asks; for a save they are the project's own. */
let maybeLinkedFiles: Set<string> | null = null;
const libraryMaybeLinked = new Set<string>();
/** Every project folder read in this session, as file URLs. */
const projectFolders = new Set<string>();

/**
 * Adds to `found` every text in `value`, however deep, that is not a file of the folder, a public
 * https address or data. Plain texts are in it too: only what a save would read is looked up, and
 * an odd address (" file:…", "../x") must not pass for one of them.
 */
const collectOutsideFiles = (value: unknown, folderUrl: string, found: Set<string>) => {
  const pending = [value];
  while (pending.length) {
    const entry = pending.pop();
    if (typeof entry === 'string') {
      if (!/^(data|blob):/i.test(entry) && !isPublicHttpsUrl(entry) && !projectRelativePath(asFileUrl(entry), folderUrl)) found.add(fileAddress(entry));
    } else if (entry && typeof entry === 'object') {
      for (const child of Object.values(entry)) pending.push(child);
    }
  }
};

/** Adds every file address of the folder in `value`. */
const collectOwnFiles = (value: unknown, folderUrl: string, found: Set<string>) => {
  const pending = [value];
  while (pending.length) {
    const entry = pending.pop();
    if (typeof entry === 'string') {
      if (!/^(data|blob):/i.test(entry) && projectRelativePath(asFileUrl(entry), folderUrl)) found.add(fileAddress(entry));
    } else if (entry && typeof entry === 'object') {
      for (const child of Object.values(entry)) pending.push(child);
    }
  }
};

/** Adds every address in the media fields of `value` ("url", "…Url", "…Urls", "…Versions" and what is inside them), not in its texts. */
const collectMediaAddresses = (value: unknown, found: Set<string>) => {
  const pending: Array<[unknown, boolean]> = [[value, false]];
  while (pending.length) {
    const [entry, media] = pending.pop()!;
    if (typeof entry === 'string') {
      if (media) found.add(fileAddress(entry));
    } else if (entry && typeof entry === 'object') {
      for (const [key, child] of Object.entries(entry)) {
        // Where an item came from is not a file the save copies.
        pending.push([child, !/^(source|origin)Url$/.test(key) && (media || /^url$|(Url|Urls|Versions)$/.test(key))]);
      }
    }
  }
};

/** The same for what a collaborator sends: files this app already had stay as they were. */
export const keepOutsideFiles = (incoming: unknown, current: unknown) => {
  if (maybeLinkedFiles) collectOwnFiles(incoming, openFolderUrl, maybeLinkedFiles);
  const found = new Set<string>();
  collectOutsideFiles(incoming, openFolderUrl, found);
  if (!found.size) return;
  const own = new Set<string>();
  collectMediaAddresses(current, own);
  for (const url of found) if (!own.has(url)) outsideFiles.add(url);
};

/** The user wants these in the project: the next save copies them like any other file. */
export const copyOutsideFiles = (urls: string[]) => urls.map(fileAddress).forEach((url) => { outsideFiles.delete(url); acceptedFiles.add(url); });

export { isLeftOutside };

/** An agent needs the user's yes for it, if the local server finds that it leads outside. */
export const mayLeadOutside = (url: string) => isLeftOutside(url) || Boolean(maybeLinkedFiles?.has(fileAddress(url))) || libraryMaybeLinked.has(fileAddress(url));

/** Without what the browser ignores, and with its other way to write a dot. */
const asBrowserReads = (url: string) => url.replace(/[\t\r\n]/g, '').replace(/^[\x00-\x20]+/, '').replace(/%2e/gi, '.');

/** Those of the open project on this computer, however they are written: the set also has all its other texts. `withLibrary`: also those of the other projects in the Library. */
export const filesLeftOutside = ({ withLibrary = false } = {}) => [
  ...[...outsideFiles, ...(withLibrary ? libraryOutsideFiles : [])].map(fileAddress).filter((url) => isLeftOutside(url) && /^(file:|[\\/]|[a-z][:|][\\/])|(^|[\\/])\.\.[\\/]/i.test(asBrowserReads(url))),
  ...(maybeLinkedFiles || []), ...(withLibrary ? libraryMaybeLinked : []),
];

/** Before taking a Library item that a project keeps outside its folder: its name says nothing about which file it is. */
export const confirmOutsideFile = (url: string) => {
  if (!isLeftOutside(url)) return true;
  if (!window.confirm?.(`This item is a file outside its project's folder:\n\n${showable(fileAddress(url))}\n\nCopy it into this project? If the project came from someone else, do it only if you know this file.`)) return false;
  copyOutsideFiles([url]);
  return true;
};

/** Before something the user picked is used: one that is not read to be sent can be accepted here. */
export const askToUse = (url: string) => !staysOutsideProject(url) || confirmOutsideFile(url);

/** The project was closed: what it kept outside says nothing about the next one. */
export const forgetOutsideFiles = () => {
  setOutsideFiles([]);
  maybeLinkedFiles = null;
  openFolderUrl = '';
  setOpenFolder('');
  acceptedFiles.clear();
};

/** Windows folders ignore letter case: one registry per folder however it was typed (review 6, L4). */
/** Where the last save of a project put what an address shows (a blob: of an import, a link of a provider), or null. */
export const savedFileUrl = (folderPath: string, url: string): string | null => {
  const folder = resolveProjectFolderPath(folderPath);
  const path = savedTakeFiles.get(takeRegistryKey(folder))?.get(fileAddress(url));
  return path ? toFileUrl(folder, path) : null;
};

const takeRegistryKey = (folder: string) => (/^[A-Za-z]:|^[\\/]{2}[^\\/]/.test(folder) ? folder.replace(/\\/g, '/').toLowerCase() : folder);

const isOnline = () => (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine);

type SaveResult = { savedAt: string; skippedTakes: SkippedTake[]; pendingTakes: SkippedTake[]; removedTakes: SkippedTake[]; unreadableAssets: UnreadableAsset[]; outsideFiles: string[] };

/**
 * Saves the project. Its own files stay where they are, whatever they are played from: the save only sees them by their
 * place on the disk, so it writes the same project.json and copies nothing (#111).
 */
export const saveProjectToFolder = async (folderPath: string, snapshot: ProjectSnapshot, nameOverride?: string, options: SaveProjectOptions = {}): Promise<SaveResult> => {
  if (!isAnyFolderServed()) return saveSnapshot(folderPath, snapshot, nameOverride, options);
  // The caller finds what a save reports by the address it knows.
  const known = new Map<string, string>();
  const { keptFields, ...state } = snapshot;
  const stored = mapAddresses(state, (text) => {
    // One that led nowhere when its project was read does not become a file later.
    const file = outsideFiles.has(text) || libraryOutsideFiles.has(text) ? text : fileAddress(text);
    if (file !== text) known.set(file, text);
    return file;
  });
  const asKnown = <T,>(value: T) => replaceExactStrings(value, known);
  const { onTakeFailures } = options;
  return asKnown(await saveSnapshot(folderPath, { ...stored, keptFields }, nameOverride, {
    ...options,
    ...(onTakeFailures ? { onTakeFailures: (failures: SkippedTake[]) => onTakeFailures(asKnown(failures)) } : {}),
  }));
};

const saveSnapshot = async (folderPath: string, snapshot: ProjectSnapshot, nameOverride: string | undefined, options: SaveProjectOptions): Promise<SaveResult> => {
  const api = ensureProjectApi();
  const keptOutside = options.keptOutside ?? outsideFiles; // of this project, also if another one is opened meanwhile
  const leftOutside = new Set<string>();
  const staysOutside = (url: string) => {
    // One picked from another project's Library items counts too: the pickers put its address in as it is.
    // However it is written: some addresses are trimmed on their way here. What was accepted is of the project that is open now.
    const accepted = acceptedFiles.names(url);
    if (!(keptOutside.names(url) && !(accepted && keptOutside === outsideFiles)) && (accepted || !libraryOutsideFiles.names(url) || (openFolderUrl && projectRelativePath(url, openFolderUrl)))) return false;
    if (url) leftOutside.add(url);
    return true;
  };
  // Frames, sketches, voiceovers, references, Library media… that cannot be read (offline, an
  // expired provider URL, a revoked blob:) used to abort the whole save, new takes included.
  // Now each one is kept by its URL in project.json (the loader accepts URLs there) and retried
  // on the next save. The marker buffer stands in for its data until the assets are written.
  const unreadableMarkers = new Map<FileContent, string>();
  const unreadableAssets: UnreadableAsset[] = [];
  // URLs that could not be read in this save: a take never borrows their placeholder file (#29).
  const unreadableUrls = new Set<string>();
  const budget = newBudget();
  const takeBudget = newBudget(); // takes are paid for, and their links expire: other files do not use up their time
  const readAssetForSave = async (url: string, imageOnly = false) => {
    try {
      const asset = await fetchAsset(url, api, { budget, totalMs: imageOnly ? 60_000 : undefined, image: imageOnly });
      if (!imageOnly) return asset;
      const mime = imageMime(asset.buffer instanceof Blob ? await asset.buffer.slice(0, 16_384).arrayBuffer() : asset.buffer);
      if (!mime) throw new Error('This file is not an image.');
      return { ...asset, mime }; // names the file after what it is
    } catch (error) {
      const marker = new ArrayBuffer(0);
      // Kept as a file:// URL: the loader reads a plain disk path as relative to the project
      // folder, so a missing C:\… or /Volumes/… file came back as a broken path (review 6, L3).
      unreadableMarkers.set(marker, asFileUrl(url));
      unreadableUrls.add(url);
      unreadableAssets.push({ url, reason: error instanceof Error ? error.message : String(error) });
      return { buffer: marker, mime: '' };
    }
  };
  const savedAt = new Date().toISOString();
  const projectName = nameOverride || snapshot.storyBible.title || 'Untitled Project';
  const assets: ProjectAsset[] = [];
  const mediaItems: ProjectMediaRecord[] = [];
  const references: ProjectReferenceRecord[] = [];
  // Takes whose media can no longer be read (dead blob: URLs, expired provider links from older
  // projects). They are left out of this save instead of failing the whole project.
  const skippedTakes: SkippedTake[] = [];
  // Shot records that keep pending takes, so a "remove" decision can drop them before writing.
  const recordsWithPendingTakes: ProjectShotRecord[] = [];
  const takeFailure = (shotNumber: number, take: number, url: string, error: unknown): SkippedTake => ({
    shot: shotNumber,
    take,
    url,
    label: describeTakeUrl(url),
    reason: error instanceof Error ? error.message : String(error),
    // A plain disk path is a local file: missing means permanent, as for a file:// URL.
    kind: classifyTakeFailure(asFileUrl(url), error, isOnline()),
  });
  const projectHub: ProjectHubRecord | undefined = snapshot.projectHub
    ? {
      ...snapshot.keptFields?.projectHub,
      shotPrompts: [],
      lastShotNumber: Math.max(snapshot.projectHub.lastShotNumber || 0, ...snapshot.projectHub.shotPrompts.map((shot) => shot.shot || 0), 0) || undefined,
    }
    : undefined;
  const resolvedSaveFolder = resolveProjectFolderPath(folderPath);
  const namingTemplate = resolveNamingTemplate(snapshot.namingTemplates);
  const usedPaths = new Set<string>();
  const baseTokens: NamingTokens = {
    project: projectName,
    date: savedAt,
  };

  const takeFolderUrl = toFileUrl(resolvedSaveFolder, '');
  const takeRegistry = savedTakeFiles.get(takeRegistryKey(resolvedSaveFolder)) || new Map<string, string>();
  // A file this session wrote may have been deleted or moved outside the app since (review 5,
  // R5-4): forget it, so its take is read and written again (or reported as unreadable) instead of
  // being saved as a path to a file that is gone. A failed check keeps the entry.
  if (api.statProjectPath && takeRegistry.size) {
    const entries = [...takeRegistry];
    const present = await Promise.all(entries.map(async ([, relativePath]) => {
      try {
        const result = await api.statProjectPath!({ folderPath: resolvedSaveFolder, relativePath });
        return result?.exists !== false;
      } catch {
        return true;
      }
    }));
    entries.forEach(([url], index) => { if (!present[index]) takeRegistry.delete(url); });
  }
  const newTakeFiles: Array<[string, string]> = [];
  // A file written earlier in this same save counts too: a take that is also a Library item (#29:
  // sent to the timeline, or discarded) is read and written once, not once per place it appears.
  const keptTakePath = (url: string) => projectRelativePath(asFileUrl(url), takeFolderUrl) ?? takeRegistry.get(url)
    ?? (unreadableUrls.has(url) ? undefined : newTakeFiles.find(([written]) => written === url)?.[1]) ?? null;
  const reservedTakePaths = new Set<string>();
  for (const entry of snapshot.projectHub?.shotPrompts || []) {
    // Storyboard images follow the same rule as takes (review #8).
    // So do filming references: a new one must not render the name of one already in the project.
    const filmingUrls = [...(entry.filmingReferences || []), ...(entry.filmingAudioReferences || [])].map((ref) => ref.url);
    for (const url of [...(entry.videoVersions || []), entry.videoUrl, ...(entry.imageVersions || []), entry.imageUrl, ...filmingUrls]) {
      const kept = url ? keptTakePath(url) : null;
      if (kept) reservedTakePaths.add(kept);
    }
  }
  // Kept take files are taken before anything else is named: with a naming template without
  // {type}, a motion reference or frame could otherwise render a take's name and overwrite it.
  const isPathTaken = (path: string) => usedPaths.has(path) || reservedTakePaths.has(path);

  const ensureUniquePath = (path: string) => {
    if (!isPathTaken(path)) {
      usedPaths.add(path);
      return path;
    }
    const dotIndex = path.lastIndexOf('.');
    const hasExt = dotIndex !== -1 && dotIndex > path.lastIndexOf('/');
    const ext = hasExt ? path.slice(dotIndex + 1) : '';
    const base = hasExt ? path.slice(0, dotIndex) : path;
    let counter = 2;
    let nextPath = `${base}_${counter}${hasExt ? `.${ext}` : ''}`;
    while (isPathTaken(nextPath)) {
      counter += 1;
      nextPath = `${base}_${counter}${hasExt ? `.${ext}` : ''}`;
    }
    usedPaths.add(nextPath);
    return nextPath;
  };

  /** The path a file gets from the naming template, before it is made unique. */
  const renderTemplatePath = (fallbackPath: string, tokens: NamingTokens) => {
    if (!namingTemplate?.template) {
      return fallbackPath;
    }
    const dotIndex = fallbackPath.lastIndexOf('.');
    const hasExt = dotIndex !== -1 && dotIndex > fallbackPath.lastIndexOf('/');
    const ext = hasExt ? fallbackPath.slice(dotIndex + 1) : '';
    const folder = fallbackPath.slice(0, fallbackPath.lastIndexOf('/'));
    const fallbackBase = hasExt ? fallbackPath.slice(folder.length + 1, dotIndex) : fallbackPath.slice(folder.length + 1);
    const rendered = renderNamingTemplate(namingTemplate.template, tokens);
    const baseName = rendered || sanitizeName(fallbackBase) || fallbackBase;
    return `${folder}/${baseName}${hasExt ? `.${ext}` : ''}`;
  };

  const applyNamingTemplate = (fallbackPath: string, tokens: NamingTokens) => ensureUniquePath(renderTemplatePath(fallbackPath, tokens));

  // Take files: a take that is already a file of this project stays in that file, and a new file
  // never takes a path another take uses or a file that exists on disk (undo may bring its take
  // back). File names are not tied to a take's position, so removing or reordering takes never
  // makes one take's file overwrite another's. Kept take paths are reserved up front (reservedTakePaths).
  const takePathExists = async (relativePath: string) => {
    if (!api.statProjectPath) return false;
    try {
      return Boolean((await api.statProjectPath({ folderPath: resolvedSaveFolder, relativePath }))?.exists);
    } catch {
      return false;
    }
  };

  /**
   * A new numbered file (take or storyboard image): the first number after `lastNumber` whose
   * rendered path no other file of this save uses, no kept file uses, and is not on disk (undo may
   * bring its owner back). Never a '_2' suffix: a taken name moves on to the next number.
   */
  /** "x/name.png" for 1, "x/name_2.png" for 2, … */
  const withNumberSuffix = (path: string, fileNumber: number) => {
    if (fileNumber <= 1) return path;
    const dotIndex = path.lastIndexOf('.');
    return dotIndex > path.lastIndexOf('/') ? `${path.slice(0, dotIndex)}_${fileNumber}${path.slice(dotIndex)}` : `${path}_${fileNumber}`;
  };
  const pickNewNumberedPath = async (lastNumber: number, render: (fileNumber: number) => string) => {
    let fileNumber = lastNumber;
    for (let guard = 0; guard < 10_000; guard++) {
      fileNumber += 1;
      const candidate = render(fileNumber);
      if (!isPathTaken(candidate) && !(await takePathExists(candidate))) {
        usedPaths.add(candidate);
        reservedTakePaths.add(candidate);
        return { path: candidate, fileNumber };
      }
    }
    throw new Error('no free file name');
  };

  /**
   * Every other project file (frame, sketch, voiceover, reference, outfit, poster, moodboard,
   * Library item, annotation) follows the take rule too: one already in the project stays in its
   * file and is not read or written again; a new one gets a name no file of this save uses and no
   * file on disk has. Files are never rewritten in place, so Undo after a save still finds the
   * image it points to, and removing or reordering versions never swaps their images (review 4, #5).
   * `placeFor` gives the template path for the file's MIME type; it may be called more than once.
   */
  const storeFile = async (url: string, placeFor: (mime: string) => string, imageOnly = false) => {
    const kept = keptTakePath(url);
    if (kept) {
      usedPaths.add(kept);
      return kept;
    }
    if (staysOutside(url)) return asFileUrl(url);
    const { buffer, mime } = await readAssetForSave(url, imageOnly);
    const { path } = await pickNewNumberedPath(0, (fileNumber) => withNumberSuffix(placeFor(mime), fileNumber));
    assets.push({ relativePath: path, data: buffer });
    newTakeFiles.push([url, path]);
    return path;
  };

  /** Stores the images `mapImages` finds in an item (projectImages.ts), and returns it with their paths (#77). */
  const imagePaths = new Map<string, string>();
  const storeImages = async <T,>(item: T, mapImages: (value: T, map: (url: string, place: ProjectImagePlace) => string | null) => T): Promise<T> => {
    const places = new Map<string, ProjectImagePlace>();
    mapImages(item, (url, place) => {
      if (!places.has(url)) places.set(url, place);
      return url;
    });
    for (const [url, { folder, type, version, ...place }] of places) {
      if (imagePaths.has(url)) continue;
      // A damaged project may hold anything here, and must still be saved.
      const [name, id] = [place.name, place.id].map((value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : ''));
      imagePaths.set(url, await storeFile(url, (mime) => renderTemplatePath(
        `${folder}/${[sanitizeName(name) || 'image', sanitizeName(id)].filter(Boolean).join('_')}_v${version}.${resolveExtension('', mime, 'png')}`,
        { ...baseTokens, type, name, id, version },
      ), true));
    }
    return mapImages(item, (url) => imagePaths.get(url) ?? url);
  };

  for (let i = 0; i < snapshot.mediaItems.length; i++) {
    const item = snapshot.mediaItems[i];
    const path = !item.url ? '' : await storeFile(item.url, (mime) => {
      const storageName = item.type === 'video' && item.sourceUrl && item.url !== item.sourceUrl
        ? `${item.name.replace(/\.[^/.]+$/, '') || item.name}.mp4`
        : item.name;
      const ext = resolveExtension(storageName, mime, item.type === 'video' ? 'mp4' : item.type === 'audio' ? 'mp3' : 'png');
      const fallbackPath = buildMediaPath(item, ext, i);
      return renderTemplatePath(fallbackPath, {
        ...baseTokens,
        type: item.type,
        name: item.name,
        id: item.id,
        version: i + 1,
      });
    });
    const { url, ...rest } = item;
    mediaItems.push({ ...rest, path });
  }

  for (let i = 0; i < snapshot.references.length; i++) {
    const reference = snapshot.references[i];
    const { imageUrl, imageVersions, multiAngleUrls, swimsuitBaseUrl, outfits, ...rest } = reference;
    const versionList = (imageVersions || []).filter(Boolean);
    if (imageUrl && !versionList.includes(imageUrl)) {
      versionList.push(imageUrl);
    }
    let imageVersionPaths: string[] | undefined = undefined;
    let imagePath: string | null = null;
    if (versionList.length > 0) {
      imageVersionPaths = [];
      for (let v = 0; v < versionList.length; v++) {
        const versionUrl = versionList[v];
        const path = await storeFile(versionUrl, (mime) => {
          const ext = resolveExtension(reference.name || 'reference', mime, 'png');
          const fallbackPath = buildReferenceVersionPath(reference, ext, i, v);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: reference.type,
            name: reference.name,
            id: reference.id,
            version: v + 1,
          });
        });
        imageVersionPaths.push(path);
      }
      const selectedIndex = reference.selectedVersionIndex ?? imageVersionPaths.length - 1;
      imagePath = imageVersionPaths[selectedIndex] || imageVersionPaths[imageVersionPaths.length - 1] || null;
    }

    let multiAnglePaths: string[] | undefined = undefined;
    if (multiAngleUrls && multiAngleUrls.length > 0) {
      multiAnglePaths = [];
      for (let a = 0; a < multiAngleUrls.length; a++) {
        const angleUrl = multiAngleUrls[a];
        const path = await storeFile(angleUrl, (mime) => {
          const ext = resolveExtension(`${reference.name || 'reference'}_angle_${a + 1}`, mime, 'png');
          const fallbackPath = buildReferenceAnglePath(reference, ext, i, a);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'reference_angle',
            name: reference.name,
            id: reference.id,
            version: a + 1,
          });
        });
        multiAnglePaths.push(path);
      }
    }

    let swimsuitBasePath: string | null = null;
    if (swimsuitBaseUrl) {
      swimsuitBasePath = await storeFile(swimsuitBaseUrl, (mime) => {
        const ext = resolveExtension(`${reference.name || 'reference'}_swimsuit_base`, mime, 'png');
        const fallbackPath = buildReferenceSwimsuitBasePath(reference, ext, i);
        return renderTemplatePath(fallbackPath, {
          ...baseTokens,
          type: 'reference_outfit_base',
          name: `${reference.name || 'reference'} swimsuit base`,
          id: reference.id,
          version: 1,
        });
      });
    }

    let savedOutfits: ProjectCharacterOutfitRecord[] | undefined = undefined;
    if (outfits && outfits.length > 0) {
      savedOutfits = [];
      for (let o = 0; o < outfits.length; o++) {
        const outfit = outfits[o];
        const { imageUrl: outfitImageUrl, clothingReferenceUrls, garmentPieces, multiAngleUrls: outfitMultiAngleUrls, ...outfitRest } = outfit;

        let outfitImagePath: string | null = null;
        if (outfitImageUrl) {
          outfitImagePath = await storeFile(outfitImageUrl, (mime) => {
            const ext = resolveExtension(`${outfit.name || `outfit_${o + 1}`}`, mime, 'png');
            return renderTemplatePath(buildOutfitImagePath(reference, outfit, ext, i, o), {
              ...baseTokens,
              type: 'reference_outfit',
              name: `${reference.name || 'reference'} ${outfit.name || `outfit ${o + 1}`}`,
              id: outfit.id,
              version: 1,
            });
          });
        }

        let clothingReferencePaths: string[] | undefined = undefined;
        if (clothingReferenceUrls && clothingReferenceUrls.length > 0) {
          clothingReferencePaths = [];
          for (let r = 0; r < clothingReferenceUrls.length; r++) {
            const refUrl = clothingReferenceUrls[r];
            const refPath = await storeFile(refUrl, (mime) => {
              const ext = resolveExtension(`${outfit.name || `outfit_${o + 1}`}_ref_${r + 1}`, mime, 'png');
              return renderTemplatePath(buildOutfitReferencePath(reference, outfit, ext, i, o, r), {
                ...baseTokens,
                type: 'reference_outfit_ref',
                name: `${outfit.name || `outfit ${o + 1}`} ref ${r + 1}`,
                id: outfit.id,
                version: r + 1,
              });
            });
            clothingReferencePaths.push(refPath);
          }
        }

        let outfitMultiAnglePaths: string[] | undefined = undefined;
        if (outfitMultiAngleUrls && outfitMultiAngleUrls.length > 0) {
          outfitMultiAnglePaths = [];
          for (let a = 0; a < outfitMultiAngleUrls.length; a++) {
            const angleUrl = outfitMultiAngleUrls[a];
            const anglePath = await storeFile(angleUrl, (mime) => {
              const ext = resolveExtension(`${outfit.name || `outfit_${o + 1}`}_angle_${a + 1}`, mime, 'png');
              return renderTemplatePath(buildOutfitAnglePath(reference, outfit, ext, i, o, a), {
                ...baseTokens,
                type: 'reference_outfit_angle',
                name: `${outfit.name || `outfit ${o + 1}`} angle ${a + 1}`,
                id: outfit.id,
                version: a + 1,
              });
            });
            outfitMultiAnglePaths.push(anglePath);
          }
        }

        let savedGarmentPieces: ProjectOutfitGarmentPieceRecord[] | undefined = undefined;
        if (garmentPieces && garmentPieces.length > 0) {
          savedGarmentPieces = [];
          for (const piece of garmentPieces) {
            const { referenceUrls, imageUrl: pieceImageUrl, ...pieceRest } = piece;
            let pieceImagePath: string | null = null;
            if (pieceImageUrl) {
              pieceImagePath = await storeFile(pieceImageUrl, (mime) => {
                const ext = resolveExtension(`${piece.name || piece.category || 'piece'}`, mime, 'png');
                return renderTemplatePath(buildGarmentPieceImagePath(reference, outfit, piece, ext, i, o), {
                  ...baseTokens,
                  type: 'reference_outfit_garment',
                  name: `${outfit.name || `outfit ${o + 1}`} ${piece.name || piece.category || 'piece'}`,
                  id: piece.id,
                  version: 1,
                });
              });
            }

            let referencePaths: string[] | undefined = undefined;
            if (referenceUrls && referenceUrls.length > 0) {
              referencePaths = [];
              for (let r = 0; r < referenceUrls.length; r++) {
                const refUrl = referenceUrls[r];
                const refPath = await storeFile(refUrl, (mime) => {
                  const ext = resolveExtension(`${piece.name || piece.category || 'piece'}_ref_${r + 1}`, mime, 'png');
                  return renderTemplatePath(buildGarmentPieceReferencePath(reference, outfit, piece, ext, i, o, r), {
                    ...baseTokens,
                    type: 'reference_outfit_garment_ref',
                    name: `${piece.name || piece.category || 'piece'} ref ${r + 1}`,
                    id: piece.id,
                    version: r + 1,
                  });
                });
                referencePaths.push(refPath);
              }
            }

            savedGarmentPieces.push({
              ...pieceRest,
              imagePath: pieceImagePath,
              referencePaths,
            });
          }
        }

        savedOutfits.push({
          ...(await storeImages(outfitRest, (value, map) => (value.multiAngleMeta ? { ...value, multiAngleMeta: mapAngleMeta(value.multiAngleMeta, map, outfit) } : value))),
          imagePath: outfitImagePath,
          clothingReferencePaths,
          garmentPieces: savedGarmentPieces,
          multiAnglePaths: outfitMultiAnglePaths,
        });
      }
    }

    references.push({
      ...(await storeImages(rest, mapReferenceImages)),
      imagePath,
      imageVersionPaths,
      multiAnglePaths,
      swimsuitBasePath,
      outfits: savedOutfits,
    });
  }

  let posterPath: string | null = null;
  if (snapshot.storyBible.posterUrl) {
    posterPath = await storeFile(snapshot.storyBible.posterUrl, (mime) => {
      const ext = resolveExtension('poster', mime, 'png');
      const fallbackPath = buildPosterPath(snapshot.storyBible).replace(/\.png$/, `.${ext}`);
      return renderTemplatePath(fallbackPath, {
        ...baseTokens,
        type: 'poster',
        name: snapshot.storyBible.title || 'poster',
        version: 1,
      });
    });
  }

  let moodboard: StoryBible['moodboard'] | undefined = undefined;
  if (snapshot.storyBible.moodboard && snapshot.storyBible.moodboard.length > 0) {
    moodboard = [];
    for (let i = 0; i < snapshot.storyBible.moodboard.length; i++) {
      const entry = snapshot.storyBible.moodboard[i];
      if (!entry?.url) {
        if (hasUnopenedPath(entry)) moodboard.push(entry);
        continue;
      }
      const path = await storeFile(entry.url, (mime) => {
        const ext = resolveExtension(entry.id || `moodboard_${i + 1}`, mime, 'png');
        const fallbackPath = buildMoodboardPath(entry.id || `moodboard_${i + 1}`, ext, i);
        return renderTemplatePath(fallbackPath, {
          ...baseTokens,
          type: 'moodboard',
          name: entry.id || `moodboard_${i + 1}`,
          version: i + 1,
        });
      });
      moodboard.push({ ...entry, id: entry.id || `mood-${i + 1}`, url: path });
    }
  }

  // Handle categorized moodboard
  let categorizedMoodboard: StoryBible['categorizedMoodboard'] | undefined = undefined;
  if (snapshot.storyBible.categorizedMoodboard) {
    const catMoodboard = snapshot.storyBible.categorizedMoodboard;
    const savedItems = [];
    for (let i = 0; i < catMoodboard.items.length; i++) {
      const item = catMoodboard.items[i];
      if (!item) continue;
      if (item.kind === 'text' || !item.url) {
        savedItems.push(item);
        continue;
      }
      // Skip if already a relative path (already saved)
      if (!/^https?:|^data:|^blob:|^file:/.test(item.url)) {
        savedItems.push(item);
        continue;
      }
      const path = !item.url ? '' : await storeFile(item.url, (mime) => {
        const ext = resolveExtension(item.label || `moodboard_cat_${i + 1}`, mime, 'png');
        const fallbackPath = `media/images/moodboard/${sanitizeName(item.categoryId) || 'uncategorized'}/${sanitizeName(item.id) || `item_${i + 1}`}.${ext}`;
        return renderTemplatePath(fallbackPath, {
          ...baseTokens,
          type: 'moodboard_categorized',
          name: item.label || `item_${i + 1}`,
          version: i + 1,
        });
      });
      savedItems.push({ ...item, url: path });
    }
    categorizedMoodboard = {
      ...catMoodboard,
      items: savedItems,
    };
  }


  if (snapshot.projectHub?.shotPrompts) {
    for (const shot of snapshot.projectHub.shotPrompts) {
      const {
        imageUrl,
        // Saved as imageVersionPaths below: never raw URLs (base64 on a first save) in project.json.
        imageVersions: _imageVersions,
        videoUrl,
        videoVersions,
        sketchUrl,
        startFrameUrl,
        endFrameUrl,
        voiceoverUrl,
        motionReferenceUrl,
        openPoseSourceUrl,
        openPoseReferenceUrl,
        isGenerating,
        isEditing,
        isSketching,
        isFilming,
        isUpscalingDraft,
        retouching: _retouching,
        voiceoverIsGenerating,
        motionPromptIsGenerating: _motionPromptIsGenerating,
        openPoseIsGenerating: _openPoseIsGenerating,
        contextReferences,
        filmingReferences,
        filmingAudioReferences,
        ...rest
      } = shot;

      const record: ProjectShotRecord = { ...rest };
      // A loaded shot still carries the paths it was saved with; recompute them, or frames and takes
      // removed since then would come back on the next load.
      delete (record as { imageVersionPaths?: unknown }).imageVersionPaths;
      delete (record as { videoVersionPaths?: unknown }).videoVersionPaths;
      delete record.pendingVideoVersions;
      delete record.selectedPendingVideoUrl;
      const pendingTakes: PendingTake[] = [];
      delete (record as { imagePath?: unknown }).imagePath;
      delete (record as { videoPath?: unknown }).videoPath;
      // Same for the single-file fields: a frame, sketch, voiceover or reference cleared since the
      // last load must not come back from the path it was saved with.
      delete record.sketchPath;
      delete record.startFramePath;
      delete record.endFramePath;
      delete record.voiceoverPath;
      delete record.motionReferencePath;
      delete record.openPoseSourcePath;
      delete record.openPoseReferencePath;

      const imageVersionList = (shot.imageVersions || []).filter(Boolean);
      if (imageUrl && !imageVersionList.includes(imageUrl)) {
        imageVersionList.push(imageUrl);
      }
      // The file each image version was saved as, so what it sent (imageRecords) follows it (#33).
      const savedImagePathByUrl = new Map<string, string>();
      if (imageVersionList.length > 0) {
        record.imageVersionPaths = [];
        // An image already in the project stays in its file (not read or written again); a new one
        // gets the next free number, so after an undo it never overwrites the undone image's file.
        let imageNumber = Math.max(shot.lastImageFileNumber || 0, ...imageVersionList.map((url) => imageFileNumber(keptTakePath(url) || '')));
        for (let v = 0; v < imageVersionList.length; v++) {
          const versionUrl = imageVersionList[v];
          const kept = keptTakePath(versionUrl);
          if (kept) {
            record.imageVersionPaths.push(kept);
            savedImagePathByUrl.set(versionUrl, kept);
            continue;
          }
          if (staysOutside(versionUrl)) {
            record.imageVersionPaths.push(asFileUrl(versionUrl));
            continue;
          }
          const { buffer, mime } = await readAssetForSave(versionUrl);
          const ext = fileUrlExtension(asFileUrl(versionUrl)) || resolveExtension(`shot_${shot.shot}_image`, mime, 'png');
          const picked = await pickNewNumberedPath(imageNumber, (fileNumber) => renderTemplatePath(buildStoryboardImageVersionPath(shot.shot, ext, fileNumber - 1), {
            ...baseTokens,
            type: 'storyboard_image',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: fileNumber,
          }));
          imageNumber = picked.fileNumber;
          assets.push({ relativePath: picked.path, data: buffer });
          newTakeFiles.push([versionUrl, picked.path]);
          record.imageVersionPaths.push(picked.path);
          savedImagePathByUrl.set(versionUrl, picked.path);
        }
        if (imageNumber > 0) record.lastImageFileNumber = imageNumber;
        // The frame on screen is imageUrl; the index can be stale (as for video takes).
        const shownIndex = imageUrl ? imageVersionList.indexOf(imageUrl) : -1;
        const selectedIndex = shownIndex >= 0 ? shownIndex : (shot.selectedVersionIndex ?? record.imageVersionPaths.length - 1);
        record.imagePath = record.imageVersionPaths[selectedIndex] || record.imageVersionPaths[record.imageVersionPaths.length - 1] || null;
        record.selectedVersionIndex = record.imageVersionPaths.indexOf(record.imagePath as string);
        if (record.selectedVersionIndex < 0) delete record.selectedVersionIndex;
      }

      if (sketchUrl) {
        const path = await storeFile(sketchUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_sketch`, mime, 'png');
          const fallbackPath = buildStoryboardSketchPath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_sketch',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.sketchPath = path;
      }

      if (startFrameUrl) {
        const path = await storeFile(startFrameUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_start_frame`, mime, 'png');
          const fallbackPath = buildStoryboardStartFramePath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_start_frame',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.startFramePath = path;
      }

      if (endFrameUrl) {
        const path = await storeFile(endFrameUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_end_frame`, mime, 'png');
          const fallbackPath = buildStoryboardEndFramePath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_end_frame',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.endFramePath = path;
      }

      const takeList = (videoVersions || []).filter(Boolean);
      if (videoUrl && !takeList.includes(videoUrl)) takeList.push(videoUrl);
      // The file each take URL was saved as, so Runway drafts can find their take after a reload.
      const savedTakePathByUrl = new Map<string, string>();
      if (takeList.length) {
        record.videoVersionPaths = [];
        // Saved path for each entry of takeList; null when that take could not be read.
        const savedPathByTake: Array<string | null> = [];
        let takeNumber = Math.max(shot.lastTakeFileNumber || 0, ...takeList.map((url) => takeFileNumber(keptTakePath(url) || '')));
        for (let v = 0; v < takeList.length; v++) {
          const takeUrl = takeList[v];
          const kept = keptTakePath(takeUrl);
          if (kept) {
            record.videoVersionPaths.push(kept);
            savedPathByTake.push(kept);
            savedTakePathByUrl.set(takeUrl, kept);
            continue;
          }
          if (staysOutside(takeUrl)) {
            // Stays by its address, like a pending take, but it did not fail.
            savedPathByTake.push(null);
            pendingTakes.push({ url: takeUrl, index: v });
            continue;
          }
          try {
            const { buffer, mime } = await fetchAsset(takeUrl, api, { budget: takeBudget });
            const ext = fileUrlExtension(asFileUrl(takeUrl)) || resolveExtension(`shot_${shot.shot}_video`, mime, 'mp4');
            const picked = await pickNewNumberedPath(takeNumber, (fileNumber) => renderTemplatePath(buildStoryboardVideoVersionPath(shot.shot, ext, fileNumber - 1), {
              ...baseTokens, type: 'storyboard_video', shot: shot.shot, scene: shot.shot, name: `shot_${shot.shot}`, version: fileNumber,
            }));
            takeNumber = picked.fileNumber;
            const { path } = picked;
            assets.push({ relativePath: path, data: buffer });
            newTakeFiles.push([takeUrl, path]);
            record.videoVersionPaths.push(path);
            savedPathByTake.push(path);
            savedTakePathByUrl.set(takeUrl, path);
          } catch (error) {
            // Kept by URL whatever the reason: only the user removes a take (manual-save dialog).
            savedPathByTake.push(null);
            skippedTakes.push(takeFailure(shot.shot, v + 1, takeUrl, error));
            pendingTakes.push({ url: takeUrl, index: v });
          }
        }
        if (takeNumber > 0) record.lastTakeFileNumber = takeNumber;
        const selected = videoUrl ? takeList.indexOf(videoUrl) : (shot.selectedVideoIndex ?? takeList.length - 1);
        if (pendingTakes.some((take) => take.index === selected)) record.selectedPendingVideoUrl = takeList[selected];
        record.videoPath = pickSavedTakePath(savedPathByTake, selected);
        record.selectedVideoIndex = record.videoPath ? record.videoVersionPaths.indexOf(record.videoPath) : undefined;
        if (!record.videoVersionPaths.length) delete (record as { videoVersionPaths?: unknown }).videoVersionPaths;
      }
      if (pendingTakes.length) {
        record.pendingVideoVersions = pendingTakes;
        recordsWithPendingTakes.push(record);
      } else {
        delete record.selectedPendingVideoUrl;
      }
      if (record.runwayDrafts?.length) record.runwayDrafts = linkDraftsToSavedTakes(record.runwayDrafts, savedTakePathByUrl);
      if (record.imageRecords) {
        // Only images saved as project files keep their record (a remote URL may carry a token).
        const imageRecords = takeRecordsForSave(
          Object.fromEntries(Object.entries(record.imageRecords).filter(([url]) => savedImagePathByUrl.has(url))),
          savedImagePathByUrl,
        );
        if (imageRecords) record.imageRecords = imageRecords;
        else delete record.imageRecords;
      }
      // What each take sent: keyed by the take's file once it is saved (filmingReview.ts).
      if (record.takeRecords) {
        const takeRecords = takeRecordsForSave(record.takeRecords, savedTakePathByUrl);
        if (takeRecords) record.takeRecords = takeRecords;
        else delete record.takeRecords;
      }

      if (voiceoverUrl) {
        const path = await storeFile(voiceoverUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_voice`, mime, 'mp3');
          const fallbackPath = buildStoryboardVoicePath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_voice',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.voiceoverPath = path;
      }

      if (motionReferenceUrl) {
        const path = await storeFile(motionReferenceUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_motion_ref`, mime, 'mp4');
          const fallbackPath = buildStoryboardMotionRefPath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_motion_ref',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.motionReferencePath = path;
      }

      if (openPoseSourceUrl) {
        const path = await storeFile(openPoseSourceUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_openpose_source`, mime, 'png');
          const fallbackPath = buildStoryboardOpenPoseSourcePath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_openpose_source',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.openPoseSourcePath = path;
      }

      if (openPoseReferenceUrl) {
        const path = await storeFile(openPoseReferenceUrl, (mime) => {
          const ext = resolveExtension(`shot_${shot.shot}_openpose`, mime, 'png');
          const fallbackPath = buildStoryboardOpenPosePath(shot.shot, ext);
          return renderTemplatePath(fallbackPath, {
            ...baseTokens,
            type: 'storyboard_openpose',
            shot: shot.shot,
            scene: shot.shot,
            name: `shot_${shot.shot}`,
            version: 1,
          });
        });
        record.openPoseReferencePath = path;
      }

      if (contextReferences && contextReferences.length > 0) {
        record.contextReferences = [];
        for (let i = 0; i < contextReferences.length; i++) {
          const ctx = contextReferences[i];
          const { imageUrl: ctxImageUrl, ...ctxRest } = ctx;
          const ctxRecord: ProjectShotContextReferenceRecord = { ...ctxRest, imagePath: null };
          if (ctxImageUrl) {
            const path = await storeFile(ctxImageUrl, (mime) => {
              const ext = resolveExtension(ctx.name || `context_${i + 1}`, mime, 'png');
              const fallbackPath = buildStoryboardContextPath(shot.shot, i, ext, ctx.name);
              return renderTemplatePath(fallbackPath, {
                ...baseTokens,
                type: 'storyboard_context',
                shot: shot.shot,
                scene: shot.shot,
                name: ctx.name || `context_${i + 1}`,
                version: i + 1,
              });
            });
            ctxRecord.imagePath = path;
          }
          record.contextReferences.push(ctxRecord);
        }
      }

      // Filming references (Advanced window): uploads were base64 inside project.json and Library
      // picks absolute paths outside the folder, which broke on move or Save As. A reference already
      // in this folder keeps its file; others are copied in. One that cannot be read stays by URL.
      // An emptied list is saved too: without it the automatic references would come back and be sent (#71).
      if (Array.isArray(filmingReferences)) {
        record.filmingReferences = [];
        for (const ref of filmingReferences) {
          const { url, ...refRest } = ref;
          // Its file was not opened: nothing to copy.
          if (!url) { record.filmingReferences.push(refRest); continue; }
          const kept = keptTakePath(url);
          if (kept) {
            record.filmingReferences.push({ ...refRest, path: kept });
            continue;
          }
          if (staysOutside(url)) {
            record.filmingReferences.push({ ...refRest, url });
            continue;
          }
          try {
            const { buffer, mime } = await fetchAsset(url, api, { budget });
            const ext = fileUrlExtension(asFileUrl(url)) || resolveExtension(ref.label || 'reference', mime, 'png');
            // Two references can share an id (merged shots), and a replaced one's file is still
            // needed by Undo: take a name no reference uses and no file on disk has.
            const { path } = await pickNewNumberedPath(0, (fileNumber) => withNumberSuffix(renderTemplatePath(buildStoryboardFilmingReferencePath(shot.shot, ref.id, ext), {
              ...baseTokens,
              type: 'storyboard_filming_ref',
              shot: shot.shot,
              scene: shot.shot,
              name: ref.label || ref.id,
              id: ref.id,
              version: 1,
            }), fileNumber));
            assets.push({ relativePath: path, data: buffer });
            newTakeFiles.push([url, path]);
            record.filmingReferences.push({ ...refRest, path });
          } catch (error) {
            console.warn(`[project] filming reference "${ref.label}" of shot ${shot.shot} could not be read; kept by URL`, error);
            record.filmingReferences.push({ ...refRest, url });
          }
        }
      }

      // Reference audio clips (#58): same rule as the filming references (uploads are data URIs).
      if (filmingAudioReferences?.length) {
        record.filmingAudioReferences = [];
        for (const clip of filmingAudioReferences) {
          const { url, ...clipRest } = clip;
          const kept = url ? keptTakePath(url) : null;
          if (kept) {
            record.filmingAudioReferences.push({ ...clipRest, path: kept });
            continue;
          }
          if (staysOutside(url)) {
            record.filmingAudioReferences.push({ ...clipRest, url });
            continue;
          }
          try {
            const { buffer, mime } = await fetchAsset(url, api, { budget });
            // Only an audio extension, whatever the label or URL says.
            const ext = audioFileExtension(clip.label || url, mime);
            const { path } = await pickNewNumberedPath(0, (fileNumber) => withNumberSuffix(renderTemplatePath(buildStoryboardFilmingReferencePath(shot.shot, clip.id, ext), {
              ...baseTokens,
              type: 'storyboard_filming_ref',
              shot: shot.shot,
              scene: shot.shot,
              name: clip.label || clip.id,
              id: clip.id,
              version: 1,
            }), fileNumber));
            assets.push({ relativePath: path, data: buffer });
            newTakeFiles.push([url, path]);
            record.filmingAudioReferences.push({ ...clipRest, path });
          } catch (error) {
            console.warn(`[project] reference audio "${clip.label}" of shot ${shot.shot} could not be read; kept by URL`, error);
            record.filmingAudioReferences.push({ ...clipRest, url });
          }
        }
      }

      projectHub?.shotPrompts.push(await storeImages(record, mapShotImages));
    }
  }

  let reviewData: ReviewData | undefined = snapshot.reviewData ? { ...snapshot.reviewData } : undefined;
  if (reviewData?.shotAnnotations && reviewData.shotAnnotations.length > 0) {
    const nextAnnotations: ShotAnnotation[] = [];
    for (const annotation of reviewData.shotAnnotations) {
      if (!annotation.imageUrl) {
        nextAnnotations.push(annotation);
        continue;
      }
      const path = await storeFile(annotation.imageUrl, (mime) => {
        const ext = resolveExtension(`shot_${annotation.shotNumber}_${annotation.assetType}`, mime, 'png');
        const fallbackPath = buildAnnotationPath(annotation.shotNumber, annotation.assetType, annotation.id, ext);
        return renderTemplatePath(fallbackPath, {
          ...baseTokens,
          type: 'review_annotation',
          shot: annotation.shotNumber,
          scene: annotation.shotNumber,
          name: annotation.assetLabel,
          version: 1,
        });
      });
      const { imageUrl, ...rest } = annotation;
      nextAnnotations.push({ ...rest, imagePath: path });
    }
    reviewData = { ...reviewData, shotAnnotations: nextAnnotations };
  }

  assets.push({
    relativePath: 'scripts/script.txt',
    data: snapshot.storyBible.script || '',
    encoding: 'utf8',
  });

  const storyBibleImages = await storeImages(snapshot.storyBible, mapStoryBibleImages);
  const storyBible = (() => {
    let next = storyBibleImages;
    if (posterPath) {
      next = { ...next, posterUrl: posterPath };
    }
    if (moodboard) {
      next = { ...next, moodboard };
    }
    if (categorizedMoodboard) {
      next = { ...next, categorizedMoodboard };
    }
    return next;
  })();

  const projectFile: ProjectFile = {
    ...snapshot.keptFields?.project,
    version: SUPPORTED_PROJECT_VERSION,
    name: projectName,
    savedAt,
    storyBible,
    collaboration: snapshot.collaboration,
    sync: snapshot.sync,
    references,
    mediaItems,
    timelineClips: snapshot.timelineClips,
    timelineTracks: snapshot.timelineTracks,
    sequenceMarkers: snapshot.sequenceMarkers,
    moduleExtras: snapshot.moduleExtras && Object.keys(snapshot.moduleExtras).length ? snapshot.moduleExtras : undefined,
    waveformCache: snapshot.waveformCache,
    projectHub,
    reviewData,
    namingTemplates: snapshot.namingTemplates,
    usageLedger: snapshot.usageLedger,
    costSettings: snapshot.costSettings,
    videoRunwayPendingTasks: snapshot.videoRunwayPendingTasks?.length ? snapshot.videoRunwayPendingTasks : undefined,
    sceneWall: snapshot.sceneWall,
  };

  // Copies: what was written here may be an object of the app itself.
  for (const key of ['mediaItems', 'references', 'projectHub', 'storyBible', 'reviewData'] as const) if (projectFile[key]) (projectFile as Record<string, unknown>)[key] = restoreUnopenedPaths(projectFile[key]);

  // Save As: files that only a removed part of the app, or an unknown field, names go to the copy too (#95).
  if (openFolderUrl && openFolderUrl !== takeFolderUrl && api.statProjectPath) {
    const named = new Set<string>();
    // A list, not a recursion: such a field can be nested as deep as its file says.
    const visit = (all: unknown[]): void => {
      while (all.length) {
        const value = all.pop();
        // One file, however its path is written ("media/./a", "media//a"): each is read into memory.
        if (typeof value === 'string') { if (/^media\/[^\\:\x00-\x1f]+$/.test(value) && isProjectRelativePath(value) && !/\.json[. ]*$/i.test(value)) named.add(value.split('/').filter((part) => part && part !== '.').join('/')); } else if (value && typeof value === 'object') for (const child of Object.values(value)) all.push(child);
      }
    };
    // Of a location, the 3D world and blockout of older versions (#106).
    visit([snapshot.keptFields, references.map((ref) => [ref.worldMeshUrl, ref.worldPanoramaUrl, ref.worldThumbnailUrl, ref.blockoutMeshUrl])]);
    for (const { relativePath } of assets) named.delete(relativePath);
    for (const relativePath of named) {
      const url = `${openFolderUrl.replace(/\/+$/, '')}/${relativePath.split('/').map(encodeURIComponent).join('/')}`;
      try {
        if ((await api.statProjectPath({ folderPath: resolvedSaveFolder, relativePath }))?.exists) continue;
        assets.push({ relativePath, data: (await fetchAsset(url, api, { budget })).buffer });
      } catch (error) {
        unreadableAssets.push({ url, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  // A missing file on a drive that is not connected is not lost: plugging the drive back in brings
  // it back. The dialog's default was "Remove these takes and save" for it (review 6, L5).
  if (api.statProjectPath && skippedTakes.some((take) => take.kind === 'permanent')) {
    const rootPresent = new Map<string, boolean>();
    for (const take of skippedTakes) {
      if (take.kind !== 'permanent') continue;
      const root = fileUrlVolumeRoot(asFileUrl(take.url));
      if (!root) continue;
      if (!rootPresent.has(root)) {
        try {
          rootPresent.set(root, Boolean((await api.statProjectPath({ folderPath: root, relativePath: '' }))?.exists));
        } catch {
          rootPresent.set(root, false);
        }
      }
      if (!rootPresent.get(root)) {
        take.kind = 'transient';
        take.reason = `${take.reason} (${root} is not connected)`;
      }
    }
  }

  let removedTakes: SkippedTake[] = [];
  if (skippedTakes.length && options.onTakeFailures) {
    const decision = await options.onTakeFailures(skippedTakes);
    if (decision === 'cancel') throw new ProjectSaveCancelledError();
    // Read every asset again: a take that failed may load now.
    if (decision === 'retry') slow.clear();
    if (decision === 'retry') return saveSnapshot(folderPath, snapshot, nameOverride, { ...options, keptOutside });
    if (decision === 'remove') {
      for (const record of recordsWithPendingTakes) {
        // Takes kept outside on purpose did not fail: they stay.
        record.pendingVideoVersions = record.pendingVideoVersions?.filter((take) => keptOutside.has(take.url));
        if (!record.pendingVideoVersions?.length) delete record.pendingVideoVersions;
        if (record.selectedPendingVideoUrl && !keptOutside.has(record.selectedPendingVideoUrl)) delete record.selectedPendingVideoUrl;
      }
      removedTakes = skippedTakes;
    }
  }

  // Files that could not be read are not written; project.json keeps their URL where the path
  // would be (paths are unique per save, so an exact match is that file).
  const unreadablePaths = new Map<string, string>();
  const writtenAssets = assets.filter((asset) => {
    const url = unreadableMarkers.get(asset.data as FileContent);
    if (url === undefined) return true;
    unreadablePaths.set(asset.relativePath, url);
    return false;
  });
  const savedProjectFile = unreadablePaths.size ? replaceExactStrings(projectFile, unreadablePaths) : projectFile;

  try {
    // project.json goes last, alone or with the last files: until then the project on the disk is the one before (#158).
    let rest: ProjectAsset[] = [];
    let bytes = 0;
    for (const asset of writtenAssets) {
      const size = typeof asset.data === 'string' ? asset.data.length : sizeOf(asset.data as FileContent);
      if (rest.length && bytes + size > MOST_IN_ONE_REQUEST && api.saveFiles) {
        await api.saveFiles({ folderPath, assets: rest });
        rest = [];
        bytes = 0;
      }
      rest.push(asset);
      bytes += size;
    }
    if (bytes > MOST_IN_ONE_REQUEST && api.saveFiles) {
      await api.saveFiles({ folderPath, assets: rest });
      rest = [];
    }
    await api.saveProject({ folderPath, project: savedProjectFile, assets: rest });
    projectFolders.add(takeFolderUrl);
  } catch (error) {
    // project.json was not written, but new take files may have been (review 6, L1). Each was
    // given a path that was free on disk, so a file there with the full size is the one just
    // written: remember it, or every retry would write the take again under the next number.
    if (api.statProjectPath && newTakeFiles.length) {
      const sizeByPath = new Map(writtenAssets.map((asset) => [asset.relativePath, typeof asset.data === 'string' ? -1 : sizeOf(asset.data as FileContent)]));
      for (const [url, path] of newTakeFiles) {
        const size = sizeByPath.get(path);
        if (size === undefined || size < 0) continue;
        try {
          const result = await api.statProjectPath({ folderPath: resolvedSaveFolder, relativePath: path });
          if (result?.exists && result.size === size) takeRegistry.set(url, path);
        } catch {
          // Unknown: the take is written again next time.
        }
      }
      savedTakeFiles.set(takeRegistryKey(resolvedSaveFolder), takeRegistry);
    }
    throw error;
  }
  if (newTakeFiles.length) {
    for (const [url, path] of newTakeFiles) if (!unreadablePaths.has(path)) takeRegistry.set(url, path);
    savedTakeFiles.set(takeRegistryKey(resolvedSaveFolder), takeRegistry);
  }
  if (skippedTakes.length) {
    console.warn('[project] saved without takes that could not be read', skippedTakes.map(({ shot, take, label, reason, kind }) => ({ shot, take, label, reason, kind })));
  }
  // Every take that could not be read stays in project.json by URL unless the user removed it.
  const pendingTakes = removedTakes.length ? [] : skippedTakes;
  if (unreadableAssets.length) console.warn('[project] saved; these files could not be read and are kept by URL', unreadableAssets);
  return { savedAt, skippedTakes, pendingTakes, removedTakes, unreadableAssets, outsideFiles: [...leftOutside] };
};

/** The takes of a saved shot: files, plus pending takes kept by URL, with the shown take selected. */
const loadShotTakes = (shot: ProjectShotRecord, resolveAssetUrl: (value?: string | null) => string | null | undefined) => {
  const savedUrl = resolveAssetUrl(shot.videoPath || null) || undefined;
  const pending = shot.pendingVideoVersions?.filter((take) => take && typeof take.url === 'string') || [];
  const base = {
    videoUrl: savedUrl,
    pendingVideoVersions: undefined,
    selectedPendingVideoUrl: undefined,
  };
  if (!shot.videoVersionPaths?.length && !pending.length) {
    // A project saved by upstream: the shown take is the file (videoPath), and videoVersions still
    // lists every take by its original URL, the shown one included. That entry is the file now:
    // kept as a URL, the first fork save downloaded it again as a second identical take, or listed
    // it as unreadable once the provider link expired (review 6, L6).
    const raw = Array.isArray((shot as { videoVersions?: unknown }).videoVersions) ? ((shot as { videoVersions?: unknown[] }).videoVersions as unknown[]).filter((url): url is string => typeof url === 'string' && Boolean(url)) : [];
    if (!savedUrl || !raw.length) return base;
    const shown = Number.isInteger(shot.selectedVideoIndex) && shot.selectedVideoIndex! >= 0 && shot.selectedVideoIndex! < raw.length ? shot.selectedVideoIndex! : raw.length - 1;
    const versions = raw.map((url, index) => (index === shown ? savedUrl : url)).filter((url, index, list) => list.indexOf(url) === index);
    return { ...base, videoVersions: versions, selectedVideoIndex: versions.indexOf(savedUrl) };
  }
  const saved = (shot.videoVersionPaths || []).map((path) => resolveAssetUrl(path)).filter((value): value is string => Boolean(value));
  const videoVersions = restorePendingTakes(saved, pending);
  const videoUrl = shot.selectedPendingVideoUrl && videoVersions.includes(shot.selectedPendingVideoUrl) ? shot.selectedPendingVideoUrl : savedUrl;
  return {
    ...base,
    videoUrl,
    videoVersions: videoVersions.length ? videoVersions : undefined,
    selectedVideoIndex: videoUrl ? videoVersions.indexOf(videoUrl) : undefined,
  };
};

/** `ask`: the user is opening it, so a project that points to other computers asks first (#20); otherwise it is not read. */
export const loadProjectFromFolder = async (folderPath: string, { ask = false }: { ask?: boolean } = {}) => {
  const api = ensureProjectApi();
  const resolvedFolderPath = resolveProjectFolderPath(folderPath);
  const { project: loaded, taskJournals, hasLinksOutside, recoveredFromBackup, recoveryReason, unreadableKept, projectId, saveCount } = (await api.loadProject({ folderPath: resolvedFolderPath, ask })) as { project: ProjectLoadResult; taskJournals?: Record<string, unknown>; hasLinksOutside?: boolean; recoveredFromBackup?: boolean; recoveryReason?: string; unreadableKept?: boolean; projectId?: string; saveCount?: number };
  const project = dropEmptyEntries(loaded);
  const unopenedPaths = markUnopenedPaths(project.mediaItems, project.references, project.projectHub?.shotPrompts, project.storyBible, project.reviewData?.shotAnnotations);
  const addresses = new Set<string>(); // of files a save copies
  const resolveAssetUrl = (value?: string | null) => {
    if (typeof value !== 'string' || !value) return null; // a list with an address in it is not an address (#176)
    // A URL here is a file the save could not read (kept to retry), or an older project's URL.
    if (/^https?:|^data:|^file:|^blob:/.test(value)) {
      const address = fileAddress(value);
      addresses.add(address);
      return address;
    }
    if (typeof value !== 'string' || !isProjectRelativePath(value)) return null; // leaves the project folder (#20)
    return toFileUrl(resolvedFolderPath, value);
  };

  // A blob: address only lives as long as the window that made it.
  const projectUrl = toFileUrl(resolvedFolderPath, '');
  const openImage = (url: string) => {
    if (/^blob:/i.test(url)) return null;
    return resolveAssetUrl(url) ?? null;
  };

  /** Older projects kept a second address of each angle that died or expired: its file is at the same place of the other list. */
  const openAngles = (meta: AngleMetadata[] | undefined, paths: string[] | undefined) => {
    if (!Array.isArray(meta)) return undefined;
    const files = Array.isArray(paths) && paths.length === meta.length ? paths : [];
    return meta.flatMap((item, index) => {
      if (!item || typeof item !== 'object') return [];
      const own = typeof item.url === 'string' && item.url ? openImage(item.url) : null;
      // A link may have expired; a file of the project or an image inside project.json is good.
      const good = own && (own.startsWith('data:') || projectRelativePath(own, projectUrl));
      const url = good ? own : (files[index] ? openImage(files[index]) : null) ?? own;
      return url ? [{ ...item, url }] : [];
    });
  };

  // One damaged entry must not stop the whole project from opening.
  project.references = clearBusyFlags(listOf(project.references));
  if (project.storyBible?.extraAssets) project.storyBible.extraAssets = clearBusyFlags(project.storyBible.extraAssets);
  if (project.projectHub) project.projectHub.shotPrompts = listOf(project.projectHub.shotPrompts).map((entry) => withoutSavedScores(withLists(entry)));
  project.references = referencesOf(project.references);

  const mediaItems = mediaOf(project.mediaItems).map((item) => ({
    ...item,
    url: resolveAssetUrl(item.path || null) || '',
  }));

  const references = (project.references || []).map((ref) => {
    const imageVersions = (ref.imageVersionPaths || [])
      .map((path) => resolveAssetUrl(path) || null)
      .filter((value): value is string => Boolean(value));
    let imageUrl = resolveAssetUrl(ref.imagePath || null);
    if (!imageUrl && imageVersions.length > 0) {
      const idx = ref.selectedVersionIndex ?? imageVersions.length - 1;
      imageUrl = imageVersions[idx] || imageVersions[imageVersions.length - 1];
    }
    if (imageUrl && imageVersions.length === 0) {
      imageVersions.push(imageUrl);
    }
    const multiAngleUrls = (ref.multiAnglePaths || [])
      .map((path) => resolveAssetUrl(path) || null)
      .filter((value): value is string => Boolean(value));
    const outfits = (ref.outfits || []).map((outfit) => {
      const garmentPieces = (outfit.garmentPieces || []).map((piece) => ({
        ...piece,
        isGenerating: false,
        imageUrl: resolveAssetUrl(piece.imagePath || null) || undefined,
        referenceUrls: (piece.referencePaths || [])
          .map((path) => resolveAssetUrl(path) || null)
          .filter((value): value is string => Boolean(value)),
      }));
      return {
        ...outfit,
        // Nothing is being made in a project that was just opened.
        isGenerating: false,
        isGeneratingAngles: false,
        imageUrl: resolveAssetUrl(outfit.imagePath || null) || undefined,
        clothingReferenceUrls: (outfit.clothingReferencePaths || [])
          .map((path) => resolveAssetUrl(path) || null)
          .filter((value): value is string => Boolean(value)),
        garmentPieces,
        multiAngleMeta: openAngles(outfit.multiAngleMeta, outfit.multiAnglePaths),
        multiAngleUrls: (outfit.multiAnglePaths || [])
          .map((path) => resolveAssetUrl(path) || null)
          .filter((value): value is string => Boolean(value)),
      };
    });
    return {
      ...mapReferenceImages(ref, openImage),
      isGeneratingAngles: false,
      isGeneratingOutfits: false,
      isGeneratingSwimsuitBase: false,
      imageUrl,
      imageVersions: imageVersions.length > 0 ? imageVersions : undefined,
      multiAngleMeta: openAngles(ref.multiAngleMeta, ref.multiAnglePaths),
      multiAngleUrls: multiAngleUrls.length > 0 ? multiAngleUrls : undefined,
      swimsuitBaseUrl: resolveAssetUrl(ref.swimsuitBasePath || null) || undefined,
      outfits,
    };
  });

  const projectHub = project.projectHub
    ? {
      shotPrompts: (project.projectHub.shotPrompts || []).map((shot: ProjectShotRecord) => {
        const imageVersions = (shot.imageVersionPaths || [])
          .map((path) => resolveAssetUrl(path) || null)
          .filter((value): value is string => Boolean(value));
        let imageUrl = resolveAssetUrl(shot.imagePath || null) || undefined;
        if (!imageUrl && imageVersions.length > 0) {
          const idx = shot.selectedVersionIndex ?? imageVersions.length - 1;
          imageUrl = imageVersions[idx] || imageVersions[imageVersions.length - 1];
        }
        if (imageUrl && imageVersions.length === 0) {
          imageVersions.push(imageUrl);
        }
        return {
          ...mapShotImages(shot, openImage),
          imageUrl,
          imageVersions: imageVersions.length > 0 ? imageVersions : undefined,
          sketchUrl: resolveAssetUrl(shot.sketchPath || null) || undefined,
          startFrameUrl: resolveAssetUrl(shot.startFramePath || null) || undefined,
          endFrameUrl: resolveAssetUrl(shot.endFramePath || null) || undefined,
          runwayDrafts: resolveDraftTakeUrls(shot.runwayDrafts, (path) => (isProjectRelativePath(path) ? resolveAssetUrl(path) : null)),
          takeRecords: takeRecordsFromSave(shot.takeRecords, (path) => resolveAssetUrl(path)),
          imageRecords: takeRecordsFromSave(shot.imageRecords, (path) => resolveAssetUrl(path)),
          // Takes saved as files; older projects kept them as raw URLs in videoVersions (still in ...shot).
          // Pending takes (unreadable at save time) go back to their places and are retried on save.
          ...loadShotTakes(shot, resolveAssetUrl),
          voiceoverUrl: resolveAssetUrl(shot.voiceoverPath || null) || undefined,
          motionReferenceUrl: resolveAssetUrl(shot.motionReferencePath || null) || undefined,
          openPoseSourceUrl: resolveAssetUrl(shot.openPoseSourcePath || null) || undefined,
          openPoseReferenceUrl: resolveAssetUrl(shot.openPoseReferencePath || null) || undefined,
          contextReferences: (shot.contextReferences || []).map((ctx) => ({
            ...ctx,
            imageUrl: resolveAssetUrl(ctx.imagePath || null) || undefined,
          })),
          filmingReferences: filmingReferencesFromSave(shot.filmingReferences, (path) => resolveAssetUrl(path), resolvedFolderPath),
          // A clip may only point into this project folder (or be inline audio): a hand-edited file
          // must not make a save or a take read any file on this computer (#58).
          filmingAudioReferences: Array.isArray(shot.filmingAudioReferences) ? sanitizeAudioReferences(shot.filmingAudioReferences
            .filter((clip) => clip && typeof clip === 'object')
            .map(({ path, url, ...clip }) => ({
              ...clip,
              url: (typeof path === 'string' ? resolveAssetUrl(path) : null) || (typeof url === 'string' ? url : ''),
            })), (url) => isOfferableLibraryAudioUrl(url, 'recent', resolvedFolderPath)) : undefined,
          isGenerating: false,
          isEditing: false,
          isSketching: false,
          isFilming: false,
          // Projects saved while a draft was upscaling kept this flag; a reload never resumes the job.
          isUpscalingDraft: false,
          retouching: 0,
          motionPromptIsGenerating: false,
          openPoseIsGenerating: false,
          voiceoverIsGenerating: false,
        };
      }),
      lastShotNumber: Number.isFinite(project.projectHub.lastShotNumber) ? Number(project.projectHub.lastShotNumber) : undefined,
    }
    : undefined;

  const storyBible = project.storyBible
    ? {
      ...mapStoryBibleImages(project.storyBible, openImage),
      scriptScenes: readSceneRecords(project.storyBible.scriptScenes),
      syncKept: Array.isArray(project.storyBible.syncKept) ? project.storyBible.syncKept.filter((key) => typeof key === 'string' && key.length < 60).slice(-5000) : undefined,
      scriptRevisions: project.storyBible.scriptRevisions === undefined ? undefined : readScriptRevisions(project.storyBible.scriptRevisions),
      libraryFolders: readFolders(project.storyBible.libraryFolders),
      sceneReviewedShots: Array.isArray(project.storyBible.sceneReviewedShots) ? project.storyBible.sceneReviewedShots.filter(Number.isInteger) : undefined,
      posterUrl: project.storyBible.posterUrl && !/^https?:|^data:|^file:|^blob:/.test(project.storyBible.posterUrl)
        ? resolveAssetUrl(project.storyBible.posterUrl) ?? ''
        : project.storyBible.posterUrl,
      moodboard: project.storyBible.moodboard && listOf(project.storyBible.moodboard).map((entry) => ({
        ...entry,
        url: resolveAssetUrl(entry.url) ?? '',
      })),
      categorizedMoodboard: project.storyBible.categorizedMoodboard
        ? {
          ...project.storyBible.categorizedMoodboard,
          items: listOf(project.storyBible.categorizedMoodboard.items).map((item) => ({
            ...item,
            url: item.url ? resolveAssetUrl(item.url) ?? '' : item.url,
          })),
        }
        : undefined,
    }
    : project.storyBible;

  const reviewData = project.reviewData
    ? {
      ...project.reviewData,
      shotAnnotations: listOf(project.reviewData.shotAnnotations).map((annotation) => ({
        ...annotation,
        imageUrl: resolveAssetUrl(annotation.imagePath || annotation.imageUrl || null) || undefined,
      })),
    }
    : project.reviewData;

  // Runway tasks accepted after the last save (autosave off, closed before it): paid, so they come
  // back from the task journal to be collected (review 4, #10).
  // pending-tasks.json, and runway-tasks.json from before other providers were tracked (review 4, #15).
  const readJournal = async (relativePath: string) => {
    // The ones main.js already checked, when it sends them (#20).
    if (taskJournals) return taskJournals[relativePath] ? parseRunwayTaskJournal(JSON.stringify(taskJournals[relativePath])) : null;
    if (!api.readProjectFile) return null;
    try {
      const data = await api.readProjectFile({ folderPath: resolvedFolderPath, relativePath });
      return parseRunwayTaskJournal(data instanceof Uint8Array ? new TextDecoder().decode(data) : null);
    } catch (error) {
      console.warn(`[project] the task journal ${relativePath} could not be read`, error);
      return null;
    }
  };
  const legacyFile = await readJournal(LEGACY_RUNWAY_TASK_JOURNAL_FILE);
  if (legacyFile) foldersWithLegacyJournal.add(resolvedFolderPath);
  // Only valid tasks reach the journal merge (a null or broken entry must not stop the project opening; #35 review).
  const legacyJournal = mergeRunwayTaskJournal(projectHub?.shotPrompts || [], loadedTaskList(project.videoRunwayPendingTasks), legacyFile);
  const pendingJournal = await readJournal(PENDING_TASK_JOURNAL_FILE);
  const currentJournal = mergeRunwayTaskJournal(legacyJournal.shots, legacyJournal.videoTasks, pendingJournal);
  // Takes and Library items delivered after the last save (review 6, M1).
  const delivered = restoreDeliveredResults(currentJournal.shots as ShotPrompt[], currentJournal.videoTasks, mediaItems, pendingJournal);
  // Tasks a provider took right before the app closed (#118). Requests that never got an answer: lostPaidJobs.ts.
  const paidJobs = await backend().paidJobs?.open({ folderPath: resolvedFolderPath }).catch((error) => { console.warn('[project] the record of paid work could not be read', error); return []; }) ?? [];
  const knownTasks = new Set([
    ...(delivered.videoTasks ?? []), ...delivered.shots.flatMap((shot) => shot.runwayPendingTasks ?? []), ...(pendingJournal?.delivered ?? []).flatMap((entry) => entry.task ?? []),
  ].map((task) => task.taskId));
  const recordedTasks = loadedTaskList(paidJobs.filter((job) => job.state === 'running').map((job) => job.task)).filter((task) => !knownTasks.has(task.taskId));
  // Each on the shot it films (#174), or in the list when it films none or that shot is gone.
  const films = (task: RunwayPendingTask) => task.kind === 'video' && Number.isFinite(task.shot);
  const recorded = mergeRunwayTaskJournal(delivered.shots, delivered.videoTasks, {
    version: 1, shots: recordedTasks.filter(films).map((task) => ({ shot: task.shot!, tasks: [task] })), video: recordedTasks.filter((task) => !films(task)),
  });
  const withJournal = { shots: recorded.shots, videoTasks: recorded.videoTasks, added: legacyJournal.added + currentJournal.added + recorded.added };

  const folderIds = new Set((storyBible?.libraryFolders || []).map((folder) => folder.id));
  const opened = {
    ...project,
    keptFields: { project: unknownFieldsOf(loaded, PROJECT_FIELDS), projectHub: unknownFieldsOf(loaded.projectHub, PROJECT_HUB_FIELDS) } satisfies KeptProjectFields,
    videoRunwayPendingTasks: withJournal.videoTasks,
    /** Runway tasks found only in the task journal (accepted after the last save). */
    journalTaskCount: withJournal.added,
    /**
     * project.json could not be read and the previous save (project.backup.json) was opened
     * instead; the unreadable file is kept as project.unreadable.json if `unreadableKept` (review 6, L2).
     */
    recoveredFromBackup: Boolean(recoveredFromBackup),
    recoveryReason: recoveryReason || null,
    unreadableKept: Boolean(unreadableKept),
    /** Its format when it is newer than this app's: the project is only read (#96). */
    newerVersion: newerProjectVersion(loaded),
    /** Takes, Library items and tasks put back from results delivered after the last save. */
    journalRestoredCount: delivered.restored,
    /** What of it is still unsaved: the app keeps it in the journal until the next save. */
    journalUnsaved: delivered.unsaved,
    /** Takes saved by URL because they could not be read (offline…); shown in the header. */
    pendingTakeCount: (project.projectHub?.shotPrompts || []).reduce((sum, shot) => sum + ((shot as ProjectShotRecord).pendingVideoVersions?.length || 0), 0),
    storyBible,
    collaboration: project.collaboration,
    sync: project.sync,
    // Origins are checked here, so items put back from the task journal are covered too.
    mediaItems: mediaOf(delivered.mediaItems).map(({ archived, tags: savedTags, folderId, ...item }) => {
      const origin = readArchiveOrigin(archived);
      const tags = readTags(savedTags);
      return { ...item, ...(origin ? { archived: origin } : {}), ...(tags ? { tags } : {}), ...(typeof folderId === 'string' && folderIds.has(folderId) ? { folderId } : {}) };
    }),
    references,
    projectHub: projectHub && (withJournal.added || delivered.restored) ? { ...projectHub, shotPrompts: withJournal.shots } : projectHub,
    reviewData,
    namingTemplates: project.namingTemplates,
    sceneWall: project.sceneWall,
    /** Paths outside the folder that are not addresses: not opened, and kept as they are in the file (#181). */
    unopenedPaths,
    /** Files a save would copy that are outside the project folder: the user decides (#78). */
    outsideFiles: [] as string[],
    /** With `ask`: from now on this is the open project, and saves leave its outside files where they are. */
    adoptOutsideFiles: () => undefined as void,
  };
  {
    // (also for the Library, which asks before importing one)
    const outside = new Set<string>();
    collectOutsideFiles(opened, projectUrl, outside);
    const maybeLinked = hasLinksOutside ? new Set<string>() : null;
    if (maybeLinked) collectOwnFiles(opened, projectUrl, maybeLinked);
    const add = (url: unknown) => { if (typeof url === 'string') addresses.add(url); };
    add(opened.storyBible?.posterUrl);
    opened.mediaItems.forEach((item) => add(item.url));
    (opened.projectHub?.shotPrompts as ShotPrompt[] | undefined)?.forEach((shot) => {
      add(shot.videoUrl);
      if (Array.isArray(shot.videoVersions)) shot.videoVersions.forEach(add);
      shot.filmingReferences?.forEach((ref) => add(ref.url));
    });
    projectFolders.add(projectUrl);
    opened.outsideFiles = [...addresses].filter((url) => url && outside.has(url));
    if (ask) {
      // When the app opens it, and not before: if that fails, the open project keeps its own (#80).
      opened.adoptOutsideFiles = () => {
        setOutsideFiles(outside);
        maybeLinkedFiles = maybeLinked;
        openFolderUrl = projectUrl;
        setOpenFolder(projectUrl);
        // What the record of paid work gave comes back from there while it runs, so it is not put in the file again after another window took it off.
        const inFile = new Set([...taskJournalKeys(pendingJournal), ...recordedTasks.map(({ taskId }) => `task ${taskId}`)]);
        // Also from an older file or a save: another window may have put those in the journal since.
        const tasks = [...(withJournal.videoTasks ?? []), ...withJournal.shots.flatMap((shot) => shot.runwayPendingTasks ?? [])];
        journalSeen.set(takeRegistryKey(resolvedFolderPath), { inFile, held: new Set([...inFile, ...taskJournalKeys({ version: 1, shots: [], video: tasks })]) });
        if (saveCount !== undefined) void api.adoptProject?.({ folderPath: resolvedFolderPath, saveCount }).catch((error) => console.warn('[project] the server did not note that it was opened', error));
        acceptedFiles.clear();
      };
      // A take left outside is not one that failed to save.
      const kept = (project.projectHub?.shotPrompts || []).flatMap((shot) => (shot as ProjectShotRecord).pendingVideoVersions || []).filter((take) => outside.has(take?.url));
      opened.pendingTakeCount = Math.max(0, opened.pendingTakeCount - kept.length);
    } else if (projectUrl !== openFolderUrl) { // the open one, read to see what changed, is not one of the Library (#87)
      opened.outsideFiles.forEach((url) => libraryOutsideFiles.add(url));
      maybeLinked?.forEach((url) => libraryMaybeLinked.add(url));
    }
  }
  const { mediaRoot } = backend();
  if (mediaRoot && projectId) serveFolder(projectUrl, mediaRoot, projectId);
  if (!isAnyFolderServed()) return opened;
  // The page plays them from the server. What this version does not know stays as it was written.
  const { keptFields, outsideFiles: asked, ...shown } = opened;
  return { ...mapAddresses(shown, playbackAddress), keptFields, outsideFiles: asked };
};

export const openProjectFolder = async (folderPath: string) => {
  const api = ensureProjectApi();
  if (!api.openFolder) {
    throw new Error('Opening folders is not available in this build.');
  }
  return api.openFolder({ folderPath });
};
