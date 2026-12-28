import React from 'react';
import { backend } from '../backend/client.ts';
import type { ProjectSyncConfig } from '../types';
import { selectProjectFolder } from '../services/projectService';
import { providerMode } from '../utils/providerMode.ts';

export type CloudSyncStatus = {
    state: string;
    message?: string;
    incoming?: { by?: string; at?: string };
    lock?: { by?: string; at?: string; isActive?: boolean };
};

type Props = {
    projectPath: string | null;
    projectSync: ProjectSyncConfig;
    setProjectSync: React.Dispatch<React.SetStateAction<ProjectSyncConfig>>;
    lastModifiedBy?: string;
    lastModifiedAt?: string;
    syncStatus: CloudSyncStatus;
    onReloadProject: () => void;
    onPushToCloud: () => void;
    onPullFromCloud: () => void;
};

const formatTimestamp = (value?: string) => {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

const normalizePath = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const isPathWithinRoot = (root?: string, target?: string | null) => {
    if (!root || !target) return false;
    const [normalizedRoot, normalizedTarget] = [normalizePath(root), normalizePath(target)];
    return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}/`);
};

const PROVIDER_LABELS: Record<string, string> = { dropbox: 'Dropbox', 'google-drive': 'Google Drive' };

/** The project's copy in Dropbox or Google Drive: which one, its state, and pushing or pulling by hand. */
const CloudSyncWorkspace: React.FC<Props> = ({
    projectPath, projectSync, setProjectSync, lastModifiedBy, lastModifiedAt, syncStatus, onReloadProject, onPushToCloud, onPullFromCloud,
}) => {
    const canSelectFolder = Boolean(backend().project);
    const inSyncRoot = isPathWithinRoot(projectSync.rootPath, projectPath);
    const canTransfer = Boolean(projectPath && projectSync.provider);

    const pickFolder = async () => {
        const folder = await selectProjectFolder();
        if (folder) setProjectSync((prev) => ({ ...prev, rootPath: folder }));
    };

    return (
        <div className="studio-workspace cloud-sync-page" data-testid="cloud-sync-page">
            <header>
                <h2 className="text-2xl font-bold text-white">Cloud Sync</h2>
                <p className="text-gray-400 text-sm mt-1">Keep a copy of this project in your own Dropbox or Google Drive. Connect the account in Settings.</p>
                {providerMode() === 'mock' && <p className="app-pill app-pill--warning mt-2">Mock mode: nothing is copied to the cloud.</p>}
            </header>
            <section className="script-section space-y-4">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                        <label htmlFor="cloud-sync-provider" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Provider</label>
                        <select
                            id="cloud-sync-provider"
                            value={projectSync.provider || ''}
                            onChange={(event) => {
                                const provider = (event.target.value || undefined) as ProjectSyncConfig['provider'];
                                setProjectSync((prev) => ({ ...prev, provider }));
                            }}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow text-white"
                        >
                            <option value="">Not configured</option>
                            <option value="dropbox">Dropbox</option>
                            <option value="google-drive">Google Drive</option>
                        </select>
                    </div>
                    <div>
                        <label htmlFor="cloud-sync-folder" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Sync Folder</label>
                        <div className="flex gap-2">
                            <input
                                id="cloud-sync-folder"
                                type="text"
                                value={projectSync.rootPath || ''}
                                readOnly
                                className="flex-1 bg-gray-900 border border-gray-700 rounded-lg p-3 text-xs text-gray-300"
                                placeholder="Choose a synced folder"
                            />
                            <button
                                type="button"
                                onClick={() => { void pickFolder(); }}
                                disabled={!canSelectFolder}
                                className="text-xs bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800 disabled:text-gray-500 text-white px-3 rounded-lg"
                            >
                                Browse
                            </button>
                        </div>
                    </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-gray-400">
                    <input
                        type="checkbox"
                        checked={projectSync.autoSync !== false}
                        onChange={(event) => { const autoSync = event.target.checked; setProjectSync((prev) => ({ ...prev, autoSync })); }}
                    />
                    Auto-sync in the background
                </label>
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                    <span className="px-2 py-1 rounded-full bg-gray-900 border border-gray-700">
                        {(projectSync.provider && PROVIDER_LABELS[projectSync.provider]) || 'Not configured'}
                    </span>
                    {projectPath ? (
                        <span className={`px-2 py-1 rounded-full border ${inSyncRoot || !projectSync.rootPath ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/40 text-amber-300'}`}>
                            {projectSync.rootPath
                                ? (inSyncRoot ? 'Project in sync folder' : 'Project outside sync folder')
                                : 'No sync folder selected'}
                        </span>
                    ) : (
                        <span className="px-2 py-1 rounded-full border border-gray-700 text-gray-500">Save the project to enable sync</span>
                    )}
                </div>
                <div className="flex items-center justify-between bg-gray-900/60 border border-gray-700 rounded-lg p-3">
                    <div className="text-[10px] text-gray-500 space-y-1">
                        <div className="text-xs font-semibold text-gray-300">Status</div>
                        <div>{syncStatus.message || (projectSync.provider ? 'Checking for updates...' : 'Sync not configured')}</div>
                        {lastModifiedBy && <div>Last saved by {lastModifiedBy} - {formatTimestamp(lastModifiedAt)}</div>}
                        {projectSync.remoteModifiedAt && <div>Cloud updated - {formatTimestamp(projectSync.remoteModifiedAt)}</div>}
                        {syncStatus.lock?.by && (
                            <div className={syncStatus.lock.isActive ? 'text-amber-300' : 'text-emerald-300'}>
                                {syncStatus.lock.isActive
                                    ? `Editing lock: ${syncStatus.lock.by} - ${formatTimestamp(syncStatus.lock.at)}`
                                    : `Your editing lock is active - ${formatTimestamp(syncStatus.lock.at)}`}
                            </div>
                        )}
                        {syncStatus.incoming?.by && (
                            <div className="text-indigo-300">Latest: {syncStatus.incoming.by} - {formatTimestamp(syncStatus.incoming.at)}</div>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {syncStatus.state === 'incoming' && projectPath && (
                            <button type="button" onClick={onReloadProject} className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-2 rounded-lg">Reload</button>
                        )}
                        <button type="button" onClick={onPushToCloud} disabled={!canTransfer} className="text-xs bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800 disabled:text-gray-500 text-white px-3 py-2 rounded-lg">Push</button>
                        <button type="button" onClick={onPullFromCloud} disabled={!canTransfer} className="text-xs bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800 disabled:text-gray-500 text-white px-3 py-2 rounded-lg">Pull</button>
                    </div>
                </div>
            </section>
        </div>
    );
};

export default CloudSyncWorkspace;
