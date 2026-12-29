import type { FunctionDeclaration } from '@google/genai';
import type { ShortcutAction } from '../types';
import { Type } from '@google/genai';
import { useEffect } from 'react';
import { editPoints, endOfTimeline } from '../utils/basicTimeline';
import { isWindowOpen } from '../components/useDialogKeys';
import { postPageForKey } from '../components/PostPageBar';
import { DEFAULT_TIMELINE_FPS } from '../utils/timecode';
import { getOfferedShortcuts, matchesShortcut } from '../utils/shortcuts';
import {
    app,
    setActiveTrackId,
    setActiveWorkspace,
    setActivityDrawerOpen,
    setIsAssistantVisible,
    setIsPlaying,
    setPlayheadPosition,
    setShowAbout,
    setShowDesignSystem,
    setShowPricing,
    setShowSettings,
    setSidebarCollapsed,
} from './appState.ts';
import { deleteClip, getMediaById, splitAtPlayhead, splitHere, togglePlayback, toggleSelectedClip } from './timelineActions.ts';
import { changeTracks, getTimelineClips, getTimelineTracks } from '../project/session.ts';
import { handleSaveProject } from '../project/lifecycle/save.ts';
import { canAccessWorkspace, getCanOpenDesignSystem, getCanRedo, getCanUndo, getIsDesktopProjectApi, redo, undo } from './access.ts';
import { observer } from '../state/observer.ts';
import { setActivePhase } from '../hub/state.ts';

export const isTypingTarget = (target: EventTarget | null) => {
    if (!target || !(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select';
};

// --- Director Mode Tools (Gemini Live) ---
export const directorTools: FunctionDeclaration[] = [
    {
        name: 'splitClip',
        description: 'Split the currently selected clip at the current playhead position.',
        parameters: { type: Type.OBJECT, properties: {}, },
    },
    {
        name: 'togglePlayback',
        description: 'Play or pause the video preview.',
        parameters: { type: Type.OBJECT, properties: {}, },
    },
    {
        name: 'deleteSelectedClip',
        description: 'Delete the currently selected clip from the timeline.',
        parameters: { type: Type.OBJECT, properties: {}, },
    },
    {
        name: 'muteMusic',
        description: 'Mute all audio tracks.',
        parameters: { type: Type.OBJECT, properties: {}, },
    }
];

export const directorToolExecutor = {
    splitClip: () => {
        if (!app.get().selectedClipId) return { success: false, message: "No clip selected." };
        return splitAtPlayhead(app.get().selectedClipId) ? { success: true, message: "Clip split." } : { success: false, message: "The playhead is not inside the clip, or its track is locked." };
    },
    togglePlayback: () => {
        const willPlay = !app.get().isPlaying;
        togglePlayback();
        return { success: true, message: willPlay ? "Playing." : "Paused." };
    },
    deleteSelectedClip: () => {
        if (!app.get().selectedClipId) return { success: false, message: "No clip selected." };
        return deleteClip(app.get().selectedClipId) ? { success: true, message: "Clip deleted." } : { success: false, message: "The track of the clip is locked." };
    },
    muteMusic: () => {
        changeTracks((track) => (track.type === 'audio' ? { ...track, isMuted: true } : track));
        return { success: true, message: "Music tracks muted." };
    }
};

export const Shortcuts = observer(function Shortcuts() {
    const { activeWorkspace, activeTrackId, playheadPosition, selectedClipId, shortcuts, isAssistantVisible, activityDrawerOpen } = app.get();
    const canRedo = getCanRedo();
    const canUndo = getCanUndo();
    const isDesktopProjectApi = getIsDesktopProjectApi();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    const mediaById = getMediaById();
    const canOpenDesignSystem = getCanOpenDesignSystem();
    useEffect(() => {
        const handleUndoRedoKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.altKey || isWindowOpen()) return;
            if (isTypingTarget(event.target)) return;
            if (!event.metaKey && !event.ctrlKey) return;

            const key = event.key.toLowerCase();
            if (key === 'z' && event.shiftKey) {
                if (!canRedo) return;
                event.preventDefault();
                redo();
                return;
            }
            if (key === 'z') {
                if (!canUndo) return;
                event.preventDefault();
                undo();
                return;
            }
            if (key === 'y' && !event.shiftKey) {
                if (!canRedo) return;
                event.preventDefault();
                redo();
            }
        };

        window.addEventListener('keydown', handleUndoRedoKeyDown);
        return () => window.removeEventListener('keydown', handleUndoRedoKeyDown);
    }, [canRedo, canUndo, redo, undo]);

    useEffect(() => {
        const handleSaveKeyDown = (event: KeyboardEvent) => {
            if (event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey)) return;
            if (event.key.toLowerCase() !== 's') return;
            if (saveShortcutRef.current() === 'saved' || isDesktopProjectApi) event.preventDefault();
        };
        window.addEventListener('keydown', handleSaveKeyDown);
        return () => window.removeEventListener('keydown', handleSaveKeyDown);
    }, []);

    useEffect(() => {
        if (activeWorkspace !== 'EDIT') return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || isWindowOpen()) return;
            if (isTypingTarget(event.target)) return;
            const key = event.key.toLowerCase();
            const totalDuration = endOfTimeline(timelineClips);
            const activeTrack = activeTrackId
                ? timelineTracks.find((track) => track.id === activeTrackId) || null
                : null;

            if (event.altKey) {
                const toggleTrackFlag = (trackId: string | null, field: 'isLocked' | 'isMuted' | 'isSolo') => {
                    if (!trackId) return;
                    const isOn = !timelineTracks.find((track) => track.id === trackId)?.[field];
                    changeTracks((track) => (track.id === trackId ? { ...track, [field]: isOn } : track));
                };

                if (key === 'arrowup' || key === 'arrowdown') {
                    event.preventDefault();
                    if (timelineTracks.length === 0) return;
                    const currentIndex = timelineTracks.findIndex((track) => track.id === activeTrackId);
                    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
                    const nextIndex = key === 'arrowup'
                        ? Math.max(0, safeIndex - 1)
                        : Math.min(timelineTracks.length - 1, safeIndex + 1);
                    setActiveTrackId(timelineTracks[nextIndex].id);
                    return;
                }

                if (key === 's') {
                    event.preventDefault();
                    toggleTrackFlag(activeTrack?.id || null, 'isSolo');
                    return;
                }
                if (key === 'm') {
                    event.preventDefault();
                    toggleTrackFlag(activeTrack?.id || null, 'isMuted');
                    return;
                }
                if (key === 'l') {
                    event.preventDefault();
                    toggleTrackFlag(activeTrack?.id || null, 'isLocked');
                    return;
                }
                if (key === 'v' || key === 'a') {
                    event.preventDefault();
                    const targetType = key === 'v' ? 'video' : 'audio';
                    const firstTrack = timelineTracks.find((track) => track.type === targetType);
                    if (!firstTrack) return;
                    changeTracks((track) => (track.id === firstTrack.id ? { ...track, isTargeted: !firstTrack.isTargeted } : track));
                    setActiveTrackId(firstTrack.id);
                    return;
                }
                return;
            }

            if (key === ' ') {
                event.preventDefault();
                togglePlayback();
                return;
            }

            if (key === 'k') {
                event.preventDefault();
                setIsPlaying(false);
                return;
            }

            if (key === 'j' || key === 'l') {
                event.preventDefault();
                const shuttle = event.shiftKey ? 5 : 1;
                setIsPlaying(false);
                if (key === 'j') {
                    setPlayheadPosition(prev => Math.max(0, prev - shuttle));
                } else {
                    setPlayheadPosition(prev => Math.min(totalDuration, prev + shuttle));
                }
                return;
            }

            if (postPageForKey(event.code) && !event.shiftKey) {
                const target = postPageForKey(event.code);
                if (target && canAccessWorkspace(target)) {
                    event.preventDefault();
                    setActiveWorkspace(target);
                }
                return;
            }

            if (key === 'c') {
                event.preventDefault();
                splitHere();
                return;
            }

            if (key === 'd') {
                event.preventDefault();
                toggleSelectedClip();
                return;
            }

            if (key === 'arrowleft' || key === 'arrowright') {
                event.preventDefault();
                const step = (event.shiftKey ? 1 : 1 / DEFAULT_TIMELINE_FPS) * (key === 'arrowleft' ? -1 : 1);
                setIsPlaying(false);
                setPlayheadPosition((prev) => Math.min(totalDuration, Math.max(0, prev + step)));
                return;
            }

            if (key === 'arrowup' || key === 'arrowdown') {
                event.preventDefault();
                const points = editPoints(timelineClips);
                const next = key === 'arrowdown' ? points.find((point) => point > playheadPosition + 0.001) : points.filter((point) => point < playheadPosition - 0.001).pop();
                setIsPlaying(false);
                if (next !== undefined) setPlayheadPosition(next);
                return;
            }

            if (key === 'home' || key === 'end') {
                event.preventDefault();
                setIsPlaying(false);
                setPlayheadPosition(key === 'home' ? 0 : totalDuration);
                return;
            }

            if (key === 'backspace' || key === 'delete') {
                event.preventDefault();
                deleteClip(selectedClipId, event.shiftKey);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [activeWorkspace, selectedClipId, playheadPosition, timelineClips, timelineTracks, activeTrackId, togglePlayback, mediaById, canAccessWorkspace]);

    useEffect(() => {
        const handleGlobalKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented) return;

            if (isTypingTarget(event.target)) return;

            const match = getOfferedShortcuts(canOpenDesignSystem).find((definition) => {
                const combo = shortcuts[definition.id];
                return combo && matchesShortcut(event, combo);
            });
            // To another page is a way out of a window; a second window would open behind it.
            if (!match || (isWindowOpen() && !match.id.startsWith('workspace_'))) return;

            event.preventDefault();
            const action = match.id as ShortcutAction;

            switch (action) {
                case 'toggle_pricing':
                    setShowPricing((prev) => !prev);
                    break;
                case 'open_settings':
                    setShowSettings(true);
                    break;
                case 'open_design_system':
                    if (canOpenDesignSystem) setShowDesignSystem(true);
                    break;
                case 'open_about':
                    setShowAbout(true);
                    break;
                case 'workspace_project':
                    if (canAccessWorkspace('PROJECT')) setActiveWorkspace('PROJECT');
                    break;
                case 'workspace_edit':
                    if (canAccessWorkspace('EDIT')) setActiveWorkspace('EDIT');
                    break;
                case 'workspace_review':
                    if (canAccessWorkspace('REVIEW')) setActiveWorkspace('REVIEW');
                    // The Director page is of the director profile; the review of the project is everybody's.
                    else if (canAccessWorkspace('PROJECT')) { setActivePhase('review'); setActiveWorkspace('PROJECT'); }
                    break;
                case 'workspace_requests':
                    if (canAccessWorkspace('REQUESTS')) setActiveWorkspace('REQUESTS');
                    break;
                default:
                    break;
            }
        };

        window.addEventListener('keydown', handleGlobalKeyDown);
        return () => window.removeEventListener('keydown', handleGlobalKeyDown);
    }, [shortcuts, canAccessWorkspace, canOpenDesignSystem]);

    useEffect(() => {
        if (!isAssistantVisible) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !isWindowOpen()) {
                event.preventDefault(); // one Escape closes one thing
                setIsAssistantVisible(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isAssistantVisible]);

    useEffect(() => {
        if (!activityDrawerOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            // The assistant is in front of it, so it closes first.
            if (event.key !== 'Escape' || event.defaultPrevented || isWindowOpen() || app.get().isAssistantVisible) return;
            event.preventDefault();
            setActivityDrawerOpen(false);
            document.querySelector<HTMLElement>('[data-activity-button]')?.focus();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activityDrawerOpen]);

    useEffect(() => {
        const handleShellShortcut = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            const isTyping = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
            if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
            if (event.key === '\\' && !isTyping) {
                event.preventDefault();
                setSidebarCollapsed((value) => !value);
            } else if (event.shiftKey && !isTyping && postPageForKey(event.code)) {
                const page = postPageForKey(event.code);
                if (page && canAccessWorkspace(page)) {
                    event.preventDefault();
                    setActiveWorkspace(page);
                }
            } else if (event.key === ',' && !event.shiftKey && !isWindowOpen()) {
                event.preventDefault();
                setShowSettings(true);
            }
        };
        window.addEventListener('keydown', handleShellShortcut);
        return () => window.removeEventListener('keydown', handleShellShortcut);
    }, []);
    return null;
});

// Ctrl/Cmd+S saves the open project, also while typing (#31: the menu promised it, nothing handled it).
// Ctrl/Cmd+S saves the open project. Not while a project dialog is up (a save dialog would open
// behind it); the key is only taken when it saves.
export const saveShortcutRef = {
    get current(): () => 'saved' | 'ignored' {
        const { projectPath, projectDialog, isProjectSaving, isProjectLoading } = app.now();
        return () => {
        if (!projectPath || projectDialog || isProjectSaving || isProjectLoading) return 'ignored';
        void handleSaveProject();
        return 'saved';
    };
    },
};
