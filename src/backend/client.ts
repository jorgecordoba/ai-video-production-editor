/**
 * What the page asks of the program behind it (#110): the files of the projects, FFmpeg, the local AI and the agents.
 * Everything that is outside the page goes through here. `docs/openapi/studio-backend.yaml` is
 * the same contract over HTTP: one operation per method, named `<group>.<method>`.
 *
 * A call that fails rejects with an Error whose message can be shown as it is. A group that is missing is not offered
 * here: a page that the local server did not give has none.
 */
import type { RunwayTaskJournal } from '../utils/runwayTaskJournal';
import type { MediaItem, RunwayPendingTask, TimelineClip, TimelineTrack } from '../types';
import type { AgentActivityItem } from '../services/agentActivity.ts';
import type { WriterAgentId, WriterAgentInfo } from '../services/agentWriterClient.ts';
import type { LocalAgentEvent, LocalAgentId, LocalAgentInfo, StudioToolSource } from '../services/localAgentsService.ts';
import type { DownloadProgressEvent } from '../services/localModelService.ts';
import type { StudioConnectActivity, StudioConnectClientId, StudioConnectStatus } from '../services/studioConnectService.ts';
import type { KeyOwner, KeyState } from './providerKeys.ts';
import type { HostFolder } from '../utils/hostFolder.ts';
import type { ProviderMode, ProviderModeState } from '../utils/providerMode.ts';
import type { MediaFacts } from '../utils/sequence.ts';

type Unsubscribe = () => void;
type Answer = { ok: boolean; error?: string };

export type ProjectAssetFile = { relativePath: string; data: ArrayBuffer | Uint8Array | Blob | string; encoding?: 'utf8' };
export type LoadedProjectFile = {
  /** Names the project in the addresses of its files, when they are served (`mediaRoot`). */
  projectId?: string;
  /** As it is on the disk. */
  project: any;
  taskJournals?: Record<string, unknown>;
  hasLinksOutside?: boolean;
  /** For `adoptProject`. */
  saveCount?: number;
  recoveredFromBackup?: boolean;
  recoveryReason?: string;
  unreadableKept?: boolean;
};

/** `unknown`: it was sent and no answer came. It may be paid, so only the user sends it again. */
export type PaidJob = { jobId: string; state: 'sending' | 'running' | 'done' | 'failed' | 'unknown'; provider?: string; label?: string; kind?: string; task?: RunwayPendingTask; createdAt?: number; /** Of the project it was made for, when that is not the open one. */ otherFolder?: string };
/** Paid work, written down before it is sent and again when the provider takes it (#118). */
export interface PaidJobsBackend {
  /** When `isNew` is false the job was sent before, and nothing may be sent. */
  begin: (payload: { jobId: string; provider: string; label: string; kind: string; model?: string; folderPath?: string }) => Promise<PaidJob & { isNew: boolean }>;
  /** `isCollectable: false`: only its id is known, and the user is told when the page goes away before its end. */
  accepted: (payload: { jobId: string; task: RunwayPendingTask; isCollectable?: boolean }) => Promise<PaidJob>;
  settle: (payload: { jobId: string; state: 'done' | 'failed' | 'unknown' }) => Promise<PaidJob>;
  /** The task has given its result, has none, or is not wanted. Until then the project gets it again when it opens. `isLeft`: it did not end, the app stopped waiting for it. */
  taskEnded: (payload: { taskId: string; isLeft?: boolean }) => Promise<Answer>;
  /** Of a project: the tasks that did not end, and the requests without an answer that the user has not checked. With an empty `folderPath`, those of no project. */
  open: (payload: { folderPath: string }) => Promise<PaidJob[]>;
  /** The user looked at the provider for them: the only thing that takes an `unknown` one off the list, besides its result (#127). */
  checked: (payload: { jobIds: string[] }) => Promise<Answer>;
}

export interface ProjectBackend {
  selectFolder: (options?: { isOutput?: boolean; isLibrary?: boolean }) => Promise<string | null>;
  selectFile: () => Promise<string | null>;
  /** The folders outside the projects where the app saves without asking; `forget` takes one out. */
  outputFolders: (payload?: { forget?: string }) => Promise<string[]>;
  mockMedia: (payload: { folderPath: string; media: Array<{ path: string | null; url: string }> }) => Promise<boolean[]>;
  mediaFacts: (payload: { folderPath: string; path: string | null; url: string; kind: string }) => Promise<MediaFacts>;
  probeFolder: (payload: { folderPath: string }) => Promise<{ exists: boolean; folderExists?: boolean; empty?: boolean }>;
  initFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean }>;
  /** New media only, before the `saveProject` that names them: for a save too large for one request. */
  saveFiles: (payload: { folderPath: string; assets: ProjectAssetFile[] }) => Promise<{ ok: boolean }>;
  saveProject: (payload: { folderPath: string; project: any; assets?: ProjectAssetFile[] }) => Promise<{ ok: boolean }>;
  loadProject: (payload: { folderPath: string; ask?: boolean }) => Promise<LoadedProjectFile>;
  statProject: (payload: { folderPath: string }) => Promise<{ exists: boolean; mtimeMs?: number; size?: number }>;
  statProjectPath: (payload: { folderPath: string; relativePath: string }) => Promise<{ exists: boolean; mtimeMs?: number; size?: number }>;
  readProjectFile: (payload: { folderPath: string; relativePath: string }) => Promise<Uint8Array | null>;
  /** Size and content hashes of a project file (cloud copy, #79). */
  fingerprintFile: (payload: { folderPath: string; relativePath: string }) => Promise<{ size: number; md5: string; dropbox: string } | null>;
  /** A pull downloads into a temporary folder of the project, then puts everything in place. */
  clearPull: (payload: { folderPath: string }) => Promise<number>;
  stagePull: (payload: { folderPath: string; relativePath: string; data: Uint8Array }) => Promise<void>;
  /** This window works from now on with the project as `loadProject` gave it. Until then its saves are still those of the one it had. */
  /** The list of paid tasks and results not saved yet, as this window has it. What another window added since stays, and what it took off does not come back: `known` is what the file had when this window last read or wrote it, `taken` what this window took off (`taskJournalKeys`). */
  writeTasks: (payload: { folderPath: string; journal: RunwayTaskJournal; known: string[]; taken: string[] }) => Promise<Answer>;
  /** Into the list of a project that is not open here. `base` is what it had, for when it has no file. */
  addTasks: (payload: { folderPath: string; journal: RunwayTaskJournal; base: RunwayTaskJournal }) => Promise<Answer>;
  adoptProject?: (payload: { folderPath: string; saveCount: number }) => Promise<void>;
  /** `project`: the new project.json, written with them. */
  applyPull: (payload: { folderPath: string; relativePaths: string[]; stamp: string; project?: string }) => Promise<Array<{ path: string; reason: string }>>;
  writeProjectFile: (payload: { folderPath: string; relativePath: string; data: string; encoding?: 'utf8' | 'base64'; /** The folder is one chosen for results, not a project (#85). */ isOutput?: boolean }) => Promise<{ ok: boolean }>;
  deleteProjectFile: (payload: { folderPath: string; relativePath: string }) => Promise<{ ok: boolean }>;
  readFile: (payload: { filePath: string }) => Promise<Uint8Array>;
  prepareVideoForEditing: (payload: { filePath: string; fileName?: string }) => Promise<{
    ok: boolean;
    sourcePath: string;
    sourceUrl: string;
    proxyPath: string;
    proxyUrl: string;
    durationSeconds?: number | null;
  }>;
  openFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean; error: string | null }>;
  exportFilm: (payload: { folderPath: string; project: { mediaItems: MediaItem[]; timelineClips: TimelineClip[]; timelineTracks: TimelineTrack[] }; settings: { filename: string; width: number; height: number; fps: number; quality: string }; jobId: string; /** Originals outside the project, which are asked about. */ outside?: string[] }) => Promise<{ ok: boolean; outputPath?: string; seconds?: number; frames?: number; cancelled?: boolean; error?: string }>;
  cancelExport: (payload: { jobId: string }) => Promise<{ ok: boolean }>;
  exportStoryboardPdf: (payload: { folderPath?: string | null; defaultFileName?: string; html: string }) => Promise<{ ok: boolean; canceled?: boolean; outputPath?: string; error?: string }>;
  onExportProgress: (callback: (progress: { jobId: string; percent: number }) => void) => () => void;
}

export interface ProviderModeBackend {
  mode: ProviderMode;
  live: string[];
  get: () => Promise<ProviderModeState>;
  choose: (mode: 'mock' | 'live') => Promise<ProviderModeState>;
}

export interface LocalAgentsBackend {
  list: () => Promise<LocalAgentInfo[]>;
  prompt: (payload: { agent: LocalAgentId; text: string; cwd?: string | null }) => Promise<{ ok: true; stopReason?: string }>;
  cancel: (payload: { agent: LocalAgentId }) => Promise<Answer>;
  stop: (payload: { agent: LocalAgentId }) => Promise<Answer>;
  answerPermission: (payload: { agent: LocalAgentId; requestId: string; optionId: string }) => Promise<Answer>;
  openLogin: (payload: { agent: WriterAgentId }) => Promise<{ ok: boolean; hint?: string }>;
  listWriters: () => Promise<WriterAgentInfo[]>;
  writeText: (payload: { agent: WriterAgentId; text: string; requestId: string }) => Promise<{ ok: true; text: string; stopReason?: string }>;
  cancelWrite: (payload: { requestId: string }) => Promise<Answer>;
  onWriteActivity: (callback: (payload: { requestId: string; items: AgentActivityItem[] }) => void) => Unsubscribe;
  onEvent: (callback: (event: LocalAgentEvent) => void) => Unsubscribe;
}

export interface LocalAiBackend {
  request: (payload: { url: string; method?: string; body?: unknown; timeoutMs?: number }) => Promise<{ ok: boolean; status: number; body?: string; base64?: string; contentType?: string; error?: string }>;
  stream: (payload: { id: string; url: string; method?: string; body?: unknown }) => Promise<Answer>;
  cancelStream: (payload: { id: string }) => Promise<Answer>;
  onStreamEvent: (callback: (event: { id: string; data?: any; done?: boolean; error?: string }) => void) => Unsubscribe;
}

export interface LocalModelsBackend {
  download: (payload: { id: string; url: string; root: string; relativePath: string; token?: string; expectedSize?: number }) => Promise<Answer & { path?: string; cancelled?: boolean }>;
  cancel: (payload: { id: string }) => Promise<Answer>;
  check: (payload: { root: string; files: string[] }) => Promise<Record<string, { exists: boolean; size?: number; partialSize?: number }>>;
  remove: (payload: { root: string; files: string[] }) => Promise<Answer>;
  pickFolder: (payload?: { title?: string }) => Promise<{ canceled: boolean; path?: string }>;
  openFolder: (payload: { path: string }) => Promise<Answer>;
  onProgress: (callback: (event: DownloadProgressEvent) => void) => Unsubscribe;
}

export interface ComfyUiBackend {
  start: (options: { command: string; args?: string[]; cwd?: string }) => Promise<{ ok?: boolean; pid?: number; running?: boolean; error?: string }>;
  stop: () => Promise<{ ok?: boolean; running?: boolean; error?: string }>;
  status: () => Promise<{ running: boolean; pid?: number }>;
  getLogs: () => Promise<{ lines: string[] }>;
  clearLogs: () => Promise<{ ok: boolean }>;
}

export interface StudioToolsBackend {
  register: (tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>) => Promise<{ ok: boolean; count: number }>;
  /** Agents work in this page from now on. */
  workHere: () => Promise<{ ok: boolean }>;
  /** `folders`: where the files that the agent named are played from, when they are served. */
  onCall: (callback: (call: { callId: string; name: string; args: Record<string, unknown>; source?: StudioToolSource; /** Who calls, for the user: "Claude Code". */ client?: string; /** One session of one agent, named by the server. None for a script. */ caller?: string; folders?: Array<{ folderPath: string; projectId: string }> }) => void) => Unsubscribe;
  reply: (payload: { callId: string; result?: unknown; error?: string }) => void;
  /** Asks the user about files an agent names; answers the ones that are not there now. */
  allowFiles: (args: Record<string, unknown>) => Promise<string[]>;
}

export interface StudioConnectBackend {
  status: () => Promise<StudioConnectStatus>;
  connect: (payload: { client: StudioConnectClientId }) => Promise<{ ok: boolean; hint?: string }>;
  disconnect: (payload: { client: StudioConnectClientId }) => Promise<Answer>;
  regenerateToken: () => Promise<{ token: string }>;
  activity: () => Promise<StudioConnectActivity[]>;
  onActivity: (callback: (entry: StudioConnectActivity) => void) => Unsubscribe;
}

/** A question the server asks the user. With `pick`, for a folder or a file, chosen with `folders.browse`. */
export type BackendQuestion = {
  questionId: string;
  title: string;
  message: string;
  detail?: string;
  accept: string;
  cancel?: string;
  checkbox?: string;
  pick?: 'folder' | 'file' | 'save';
  startFolder?: string;
  fileName?: string;
  extensions?: string[];
};
export type BrowsedFolder = { name: string; path: string; isProject?: boolean; isFile?: boolean };
export type BrowsedFolders = { path: string | null; parent: string | null; folders: BrowsedFolder[]; isCut?: boolean };

export type ProvidersBackend = { status: () => Promise<KeyState>; setKey: (payload: { provider: KeyOwner; key: string }) => Promise<KeyState>; deleteKey: (payload: { provider: KeyOwner }) => Promise<KeyState>; onKeys: (callback: (keys: KeyState) => void) => Unsubscribe };

/** What the desktop app kept on this computer (#122). `folder` is null when there is nothing; `looked` says where. `paidRequests` did not end there, and `stillSending` more may be on their way; `problem`: why its settings could not be read; `isMock`: it was in the mock mode and this server is not (#123). */
export type DesktopSettings = { folder: string | null; preferences: string[]; keys: KeyOwner[]; looked?: string[]; paidRequests?: number; stillSending?: number; isMock?: boolean; problem?: string };
export type DesktopBackend = {
  look: () => Promise<DesktopSettings>;
  /** The preferences come to the page; the keys stay in the server. The paid requests always come. `mock`: from its next start. */
  take: (payload: { preferences: boolean; keys: KeyOwner[]; mock?: boolean }) => Promise<{ preferences: Record<string, string>; refused: Array<{ provider: KeyOwner; reason: string }> }>;
};

export interface StudioBackendClient {
  /** Where the files of the projects are served from, as in "http://127.0.0.1:4310/api/v1/projects". Without it they are played from the disk. Such a backend turns the addresses it is given back with `fileAddress` (#111). */
  mediaRoot?: string;
  /** The server is in a container: where its projects are on the computer around it. */
  hostFolder?: HostFolder;
  project?: ProjectBackend;
  providerMode?: ProviderModeBackend;
  prices?: { fetchPages: () => Promise<{ pages: Record<string, string>; failed: string[] }> };
  /** The timeline for DaVinci Resolve, in the project's deliver folder (#117). `files` are paths in the project: the formats in the order asked for, and then the list of the media of each. `texts`, of the formats, only when asked for. */
  handoff?: { write: (payload: { folderPath: string; project: { mediaItems: MediaItem[]; timelineClips: TimelineClip[]; timelineTracks: TimelineTrack[]; markers?: unknown[] }; formats: ReadonlyArray<'fcpxml' | 'otio'>; settings: { filename: string; width: number; height: number; fps: number }; hostFolder?: string; includeText?: boolean }) => Promise<{ files: string[]; notes: string[]; texts?: string[] }> };
  paidJobs?: PaidJobsBackend;
  voice?: { sampleCacheDir: () => Promise<Answer & { path?: string }> };
  comfyui?: ComfyUiBackend;
  localAgents?: LocalAgentsBackend;
  localAi?: LocalAiBackend;
  localModels?: LocalModelsBackend;
  studioTools?: StudioToolsBackend;
  studioConnect?: StudioConnectBackend;
  /** The keys of the providers, which stay in the local server (#119). */
  providers?: ProvidersBackend;
  /** Settings of the old desktop app. */
  desktop?: DesktopBackend;
  /** The local server asks in the page. */
  consent?: { onQuestion: (callback: (question: BackendQuestion) => void) => Unsubscribe; answer: (payload: { questionId: string; accepted: boolean; remember?: boolean; path?: string }) => Promise<void> };
  folders?: { browse: (payload: { path?: string; extensions?: string[] }) => Promise<BrowsedFolders>; create: (payload: { path: string; name: string }) => Promise<BrowsedFolder> };
  /**
   * The local server was started again: `onEnd`, this page can do nothing with it until its new address is opened in this
   * browser (`reason`: why not even then); `onBack`, it goes on. `beforeGoingOn` is waited for in between, with operations that do not wait.
   */
  session?: {
    onEnd: (callback: (reason?: string) => void) => Unsubscribe;
    onBack: (callback: () => void) => Unsubscribe;
    beforeGoingOn: (goOn: (now: Partial<StudioBackendClient>) => Promise<void>) => Unsubscribe;
  };
}

declare global {
  interface Window { studioBackend?: Partial<StudioBackendClient> }
}
const NONE: Partial<StudioBackendClient> = {};

/** The backend of this page, which startHttpBackend puts there; empty in a page that the local server did not give. Looked up on every call: it is never kept in a constant of a module. */
export const backend = (): Partial<StudioBackendClient> => (typeof window !== 'undefined' && window.studioBackend) || NONE;
