import type { FilmingVideoModel } from './models.ts';
import { assertNotRemoved } from '../utils/removedModels.ts';
import { liveVideoHostEnv } from '../services/modelAvailability';
import { AUTO_VIDEO_FALLBACKS, autoMayPickVideo, autoVideoModelPool, resolveVideoModelHost } from '../utils/videoModelHosts';
import { withoutShutDownVeo } from '../utils/geminiVeo';
import { videoModelSpec } from '../services/videoModels';
import { getGoogleModelProvider } from '../services/googleModelProvider';
import { FILMING_VIDEO_MODEL_OPTIONS, FILMING_VIDEO_MODELS } from './models.ts';

/** Fails before any paid step (motion prompt, context suggestions) when the model cannot run. */
export const assertVideoModelRuns = (videoModel: FilmingVideoModel) => {
    assertNotRemoved(videoModel); // it says who removed it and what to use
    // A project file or an agent can name anything, also a model of the Video page.
    if (!FILMING_VIDEO_MODELS.includes(videoModel)) throw new Error(`Filming has no video model "${String(videoModel).slice(0, 60)}". Choose another one. Nothing was sent.`);
    const modelEnv = liveVideoHostEnv();
    if (videoModel === 'auto') {
        autoVideoModelPool(withoutShutDownVeo(FILMING_VIDEO_MODELS.filter((id) => autoMayPickVideo(id, true)), getGoogleModelProvider()), modelEnv, AUTO_VIDEO_FALLBACKS as readonly FilmingVideoModel[]);
    } else {
        // Seedance 2.5 Omni with video/audio references always runs on fal (BytePlus takes those only as
        // hosted URLs); the references are known only later, so the fal route also passes here and
        // the provider guard in the service refuses the host actually used if it is off.
        const host = videoModelSpec(videoModel)?.host === 'fal or byteplus' && videoModelSpec(videoModel)?.video && !resolveVideoModelHost(videoModel, modelEnv).available
            ? resolveVideoModelHost(videoModel, { ...modelEnv, byteDanceOnBytePlus: () => false })
            : resolveVideoModelHost(videoModel, modelEnv);
        if (!host.available) throw new Error(`${FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label || videoModel} cannot run: ${host.reason}. Nothing was sent.`);
    }
};
