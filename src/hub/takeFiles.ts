import { readAudioDuration } from '../utils/audioReferences';
import { isSendableVideoUrl } from '../utils/libraryImages.ts';
import { readableToSend } from '../utils/outsideFiles.ts';
import { measureMedia } from '../utils/measureMedia.ts';
import { billsClip, videoModelSpec } from '../services/videoModels.ts';
import { filmingTakeLength, type TakeFiles } from './filmingSettings.ts';

/** The shot's own clip, when it can be read and sent: its address comes from the project file, which may be somebody else's. */
export const ownClip = (model: string, url: string | undefined, projectPath?: string | null): string | undefined => {
    if (!url || isSendableVideoUrl(url, projectPath)) return url;
    // A model that takes no clip films without it.
    if (model !== 'auto' && !videoModelSpec(model)?.video) return undefined;
    readableToSend(url); // a file left outside the project has words of its own
    throw new Error("The motion reference of this shot has an address that can't be sent. Remove it and add the clip again. Nothing was sent.");
};

/** Some models make a take as long as the voice or the clip they follow, and bill all of it: read before the review. */
export const measureTake = async (model: string, chosenSeconds: number, { voiceUrl, motionUrl, clipUrls = [] }: { voiceUrl?: string; motionUrl?: string; /** The clips of a model that follows several. */ clipUrls?: string[] }) => {
    const files: TakeFiles = { hasAudio: Boolean(voiceUrl) };
    const { follows } = filmingTakeLength(model, chosenSeconds, files);
    if (follows === 'audio' && voiceUrl) files.audioSeconds = await readAudioDuration(voiceUrl);
    if (follows === 'video' && motionUrl) files.videoSeconds = (await measureMedia(motionUrl, 'video'))?.seconds;
    if (clipUrls.length && billsClip(videoModelSpec(model))) {
        const clips = await Promise.all(clipUrls.map(async (url) => (await measureMedia(url, 'video'))?.seconds));
        files.hasClip = true;
        files.videoSeconds = clips.every((length) => length && Number.isFinite(length)) ? clips.reduce<number>((sum, length) => sum + length!, 0) : undefined;
    }
    const { seconds } = filmingTakeLength(model, chosenSeconds, files);
    const source = follows === 'audio' ? 'voice' : 'reference video';
    const note = follows && `The video lasts as long as the ${source}, and is paid by the second.${seconds === null ? ' Its length could not be read, so the whole price is not known.' : ''}`;
    return { files, label: follows ? (seconds === null ? `As long as the ${source}` : `${Number(seconds.toFixed(1))} s (from the ${source})`) : undefined, seconds: seconds === null ? chosenSeconds : Number(seconds.toFixed(1)), notes: note ? [note] : [] };
};
