import { offered } from './offered.ts';
import type { Workspace } from '../types';

export type UIMode = 'beginner' | 'pro';

export const UI_MODE_STORAGE_KEY = 'ui_mode_v1';
export const DEFAULT_UI_MODE: UIMode = 'beginner';

export const UI_MODE_META: Record<UIMode, { label: string; description: string; emoji: string }> = {
    beginner: {
        label: 'Simple',
        description: 'Perfect to get started — just the tools you need.',
        emoji: '🎬',
    },
    pro: {
        label: 'Pro',
        description: 'Full studio workflow with all advanced controls.',
        emoji: '⚡',
    },
};

const MODE_WORKSPACES: Record<UIMode, Workspace[]> = {
    beginner: [
        'PROJECT',
        'ASSET_LIBRARY',
        'IMAGE_GEN',
        'VIDEO_GEN',
        'VOICE',
        'EDIT',
        'EXPORT',
        'LOCAL_AI',
        'CLOUD_SYNC',
    ],
    pro: [
        'PROJECT',
        'ASSET_LIBRARY',
        'MOODBOARD',
        'LOCAL_AI',
        'CLOUD_SYNC',
        'IMAGE_GEN',
        'VIDEO_GEN',
        'VOICE',
        'EDIT',
        'UPSCALE',
        'REVIEW',
        'REQUESTS',
        'EXPORT',
    ],
};

const BEGINNER_LABELS: Partial<Record<Workspace, string>> = {
    PROJECT: 'My Project',
    ASSET_LIBRARY: 'Upload',
    IMAGE_GEN: 'Make Image',
    VIDEO_GEN: 'Make Video',
    VOICE: 'Make Voice',
    EDIT: 'Edit Video',
    EXPORT: 'Download',
};

/** The bar of the last pages has short names; in Simple they are those of the sidebar (#216). */
const PAGE_BAR_LABELS: Record<UIMode, Partial<Record<Workspace, string>>> = {
    beginner: { ASSET_LIBRARY: 'Upload', EDIT: 'Edit', EXPORT: 'Download' },
    pro: { ASSET_LIBRARY: 'Media', EDIT: 'Edit', EXPORT: 'Deliver' },
};

export const getPageBarLabel = (workspace: Workspace, mode: UIMode): string => PAGE_BAR_LABELS[mode][workspace] ?? workspace;

/** Pages that Simple opens from Settings, not from the sidebar (#216). */
const OPENED_FROM_SETTINGS: Partial<Record<UIMode, Workspace[]>> = { beginner: ['LOCAL_AI'] };

export const isOpenedFromSettings = (workspace: Workspace, mode: UIMode): boolean => Boolean(OPENED_FROM_SETTINGS[mode]?.includes(workspace));

const BEGINNER_GROUP_LABELS: Record<string, string> = {
    PROJECTS: 'Start',
    CREATE: 'Create',
    EDITING: 'Edit',
    REVIEW: 'Review',
    DELIVERY: 'Finish',
};

/** "advanced" was Standard, which opened the same pages as Pro (#180). */
export const normalizeUIMode = (value: unknown): UIMode => (value === 'pro' || value === 'advanced' ? 'pro' : value === 'beginner' ? value : DEFAULT_UI_MODE);

export const getAllowedWorkspacesForMode = (mode: UIMode): Workspace[] => {
    return MODE_WORKSPACES[normalizeUIMode(mode)].filter((workspace) => workspace !== 'CLOUD_SYNC' || offered.cloudSync);
};

export const filterWorkspacesForRole = (workspaces: Workspace[], isDirector: boolean): Workspace[] => {
    return workspaces.filter((workspace) => {
        if (workspace === 'REVIEW') return isDirector;
        if (workspace === 'REQUESTS') return !isDirector;
        return true;
    });
};

export const getWorkspaceDisplayLabel = (workspace: Workspace, fallback: string, mode: UIMode): string => {
    if (mode === 'beginner') {
        return BEGINNER_LABELS[workspace] || fallback;
    }
    return fallback;
};

export const getWorkspaceGroupDisplayLabel = (groupId: string, fallback: string, mode: UIMode): string => {
    if (mode === 'beginner') {
        return BEGINNER_GROUP_LABELS[groupId] || fallback;
    }
    return fallback;
};
