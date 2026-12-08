import React, { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { MediaItem } from '../../types';
import { collectMediaIntoProject } from '../../services/projectService';
import { aspectMismatchWarning, libraryVideoDurability } from '../../utils/shotTakes';
import LibraryVideoPicker, { type VideoSize } from './LibraryVideoPicker';

type AttachLibraryVideoProps = {
    shotLabel: string;
    /** The shot's effective aspect ratio, e.g. "16:9" or "2.39:1". */
    shotAspectRatio: string;
    hasFrame: boolean;
    mediaItems: MediaItem[];
    projectPath: string | null;
    /** Called with a durable URL (copied into the project when needed) and the Library item's name. */
    onAttach: (url: string, libraryName: string) => void;
    /** "overlay" sits on the video player; "empty" sits under the Film Shot button. */
    variant: 'overlay' | 'empty';
};

type Notice = { tone: 'ok' | 'error'; title: string; warnings: string[] };

// The notice lives outside the button: attaching to an empty shot swaps the "empty" button for the
// "overlay" one, which would otherwise unmount the notice with the old button.
let currentNotice: Notice | null = null;
let noticeTimer: number | undefined;
const listeners = new Set<() => void>();
const setNotice = (notice: Notice | null) => {
    currentNotice = notice;
    window.clearTimeout(noticeTimer);
    if (notice) noticeTimer = window.setTimeout(() => setNotice(null), notice.warnings.length ? 9000 : 4000);
    listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const getNotice = () => currentNotice;

/** "Use video from Library…" button, its picker, and the copy-then-attach step. */
const AttachLibraryVideo: React.FC<AttachLibraryVideoProps> = ({ shotLabel, shotAspectRatio, hasFrame, mediaItems, projectPath, onAttach, variant }) => {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const notice = useSyncExternalStore(subscribe, getNotice);

    const attach = async (item: MediaItem, size: VideoSize | null) => {
        const warnings: string[] = [];
        const mismatch = size ? aspectMismatchWarning(size.width, size.height, shotAspectRatio) : null;
        if (mismatch) warnings.push(mismatch);
        if (!hasFrame) warnings.push('This shot has no frame yet.');
        let url = item.url;
        const durability = libraryVideoDurability(item.url, Boolean(projectPath));
        setBusy(true);
        try {
            if (durability === 'copy' && projectPath) {
                url = (await collectMediaIntoProject({ folderPath: projectPath, item })).url;
            } else if (durability === 'warn') {
                warnings.push('No project folder is open: the video is attached as is and may not survive a reload.');
            }
        } catch (error) {
            setBusy(false);
            setNotice({ tone: 'error', title: `Could not copy “${item.name}” into the project`, warnings: [error instanceof Error ? error.message : String(error)] });
            return;
        }
        setBusy(false);
        onAttach(url, item.name);
        setOpen(false);
        setNotice({ tone: 'ok', title: `Video attached to shot ${shotLabel}`, warnings });
    };

    const button = variant === 'overlay' ? (
        <button
            type="button"
            data-testid="filming-library-video-button"
            onClick={() => setOpen(true)}
            title="Attach a video from the Library to this shot as a new take"
            className="absolute bottom-2 left-2 z-10 rounded bg-gray-800/80 px-2 py-1 text-xs text-white opacity-0 backdrop-blur transition-opacity hover:bg-indigo-600 group-hover:opacity-100"
        >
            Use video from Library…
        </button>
    ) : (
        <button
            type="button"
            data-testid="filming-library-video-button"
            onClick={() => setOpen(true)}
            title="Attach a video from the Library to this shot as a new take"
            className="mt-3 text-xs font-semibold text-gray-400 underline-offset-2 hover:text-white hover:underline"
        >
            Use video from Library…
        </button>
    );

    return (
        <>
            {button}
            {open && createPortal(
                <LibraryVideoPicker shotLabel={shotLabel} mediaItems={mediaItems} busy={busy} onCancel={() => setOpen(false)} onConfirm={(item, size) => { void attach(item, size); }} />,
                document.body,
            )}
            {notice && createPortal(
                <div
                    role="status"
                    data-testid="library-video-notice"
                    className={`fixed bottom-6 left-1/2 z-[130] w-[min(520px,92vw)] -translate-x-1/2 rounded-lg border px-4 py-3 text-xs shadow-2xl ${notice.tone === 'ok' ? 'border-emerald-500/40 text-emerald-100' : 'border-red-500/50 text-red-100'}`}
                    style={{ backgroundColor: '#0f172a' }}
                >
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <div className="font-semibold">{notice.title}</div>
                            {notice.warnings.map((warning) => <div key={warning} className="mt-1 text-amber-200">⚠ {warning}</div>)}
                        </div>
                        <button type="button" onClick={() => setNotice(null)} className="text-gray-400 hover:text-white" aria-label="Dismiss">✕</button>
                    </div>
                </div>,
                document.body,
            )}
        </>
    );
};

export default AttachLibraryVideo;
