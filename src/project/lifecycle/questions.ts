import type { CopyFailure } from '../../services/projectAssetService';
import { setCloudIssue, setOpenedCloudLink, setOpenedOutsideFiles } from '../../app/appState.ts';

/** Nothing asked or reported about the project left applies to the next one. */
export const clearOpenedQuestions = () => {
    setCloudIssue(null);
    setOpenedOutsideFiles([]);
    setOpenedCloudLink(null);
    askedOutsideFilesRef.current = new Set();
};

export const cloudCopyIssue = (failed: CopyFailure[], left: number, direction: 'uploaded' | 'downloaded') => (failed.length
        ? {
            label: `${failed.length + left} file${failed.length + left === 1 ? '' : 's'} not ${direction}`,
            detail: `The project was ${direction}, but these files were not:\n${failed.slice(0, 20).map((entry) => `• ${entry.path}: ${entry.reason.slice(0, 200)}`).join('\n')}${failed.length > 20 ? `\n…and ${failed.length - 20} more` : ''}${left ? `\nStopped after several failures in a row; ${left} more not tried.` : ''}`,
        }
        : null);

/** Outside files the user was already asked about, so a save asks only about new ones. */
export const askedOutsideFilesRef = { current: new Set<string>() };

export const askAboutOutsideFiles = (urls: string[]) => {
    const fresh = urls.filter((url) => !askedOutsideFilesRef.current.has(url));
    if (!fresh.length) return;
    fresh.forEach((url) => askedOutsideFilesRef.current.add(url));
    setOpenedOutsideFiles((prev) => [...prev, ...fresh]);
};

export const unreadableIssue = (unreadable: Array<{ url: string; reason: string }>) => (unreadable.length
        ? {
            label: `${unreadable.length} file${unreadable.length === 1 ? '' : 's'} not saved`,
            detail: `Saved, but these could not be read and are kept by their address (retried on the next save):\n${unreadable.map((entry) => `• ${entry.url.slice(0, 120)}: ${entry.reason}`).join('\n')}`,
        }
        : null);
