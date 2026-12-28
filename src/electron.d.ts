
export { };



declare global {
    interface Window {
        electron: {
            providerMode?: {
                mode: import('./utils/providerMode').ProviderMode;
                live: string[];
                get: () => Promise<import('./utils/providerMode').ProviderModeState>;
                choose: (mode: 'mock' | 'live') => Promise<import('./utils/providerMode').ProviderModeState>;
            };
            prices?: { fetchPages: () => Promise<{ pages: Record<string, string>; failed: string[] }> };
            project: {
                selectFolder: (options?: { isOutput?: boolean }) => Promise<string | null>;
                selectFile: () => Promise<string | null>;
                mockMedia?: (payload: { folderPath: string; media: Array<{ path: string | null; url: string }> }) => Promise<boolean[]>;
                mediaFacts: (payload: { folderPath: string; path: string | null; url: string; kind: string }) => Promise<import('./utils/sequence').MediaFacts>;
                probeFolder: (payload: { folderPath: string }) => Promise<{ exists: boolean; folderExists?: boolean; empty?: boolean }>;
                initFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean }>;
                saveProject: (payload: { folderPath: string; project: any; assets?: any[] }) => Promise<{ ok: boolean }>;
                loadProject: (payload: { folderPath: string; ask?: boolean }) => Promise<{ project: any }>;
                readFile: (payload: { filePath: string }) => Promise<Uint8Array>;
                prepareVideoForEditing?: (payload: { filePath: string; fileName?: string }) => Promise<{
                    ok: boolean;
                    sourcePath: string;
                    sourceUrl: string;
                    proxyPath: string;
                    proxyUrl: string;
                    durationSeconds?: number | null;
                }>;
                openFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean; error: string | null }>;
                exportFilm?: (payload: { folderPath: string; project: { mediaItems: import('./types').MediaItem[]; timelineClips: import('./types').TimelineClip[]; timelineTracks: import('./types').TimelineTrack[] }; settings: { filename: string; width: number; height: number; fps: number; quality: string }; jobId: string }) => Promise<{ ok: boolean; outputPath?: string; seconds?: number; frames?: number; cancelled?: boolean; error?: string }>;
                cancelExport?: (payload: { jobId: string }) => Promise<{ ok: boolean }>;
                exportStoryboardPdf: (payload: { folderPath?: string | null; defaultFileName?: string; html: string }) => Promise<{ ok: boolean; canceled?: boolean; outputPath?: string; error?: string }>;
                onExportProgress?: (callback: (progress: { jobId: string; percent: number }) => void) => () => void;
            };
            comfyui?: {
                start: (options: { command: string; args?: string[]; cwd?: string }) => Promise<any>;
                stop: () => Promise<any>;
                status: () => Promise<any>;
                getLogs: () => Promise<{ lines: string[] }>;
                clearLogs: () => Promise<{ ok: boolean }>;
            };
        };
    }
}
