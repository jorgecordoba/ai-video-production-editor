import type { BurstSave } from '../components/BurstFrameShotModal';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { handleGenerateShotVideo } from './filmShot.ts';
import { setBurstShotNumber } from './state.ts';
import { projectStore } from '../project/session.ts';

/** Store (or clear) the Burst Frame prompt of a shot; Filming uses it verbatim. */
export const saveShotBurstFrame = (shotNumber: number, burst: BurstSave | null) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber
        ? { ...entry, burstFrame: burst ? { prompt: burst.prompt, aspectRatio: burst.aspectRatio, source: burst.source, references: burst.references, updatedAt: new Date().toISOString() } : undefined }
        : entry)));
};

// Director Mode Handlers
// MCP (project_burst_frame_* tools): read / set / clear a shot's Burst Frame while the Project Space is open.
export const burstLiveRef = {
    get current() {
        const { shotPrompts, references } = projectStore.now();
        return { shotPrompts, references, save: saveShotBurstFrame, film: handleGenerateShotVideo, open: setBurstShotNumber };
    },
};
