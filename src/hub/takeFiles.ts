import { readAudioDuration } from '../utils/audioReferences';
import { measureMedia } from '../utils/measureMedia.ts';
import { filmingTakeLength, type TakeFiles } from './filmingSettings.ts';

/** Some models make a take as long as the voice or the clip they follow, and bill all of it: read before the review. */
export const measureTake = async (model: string, chosenSeconds: number, { voiceUrl, motionUrl }: { voiceUrl?: string; motionUrl?: string }) => {
    const files: TakeFiles = { hasAudio: Boolean(voiceUrl) };
    const { follows } = filmingTakeLength(model, chosenSeconds, files);
    if (follows === 'audio' && voiceUrl) files.audioSeconds = await readAudioDuration(voiceUrl);
    if (follows === 'video' && motionUrl) files.videoSeconds = (await measureMedia(motionUrl, 'video'))?.seconds;
    const { seconds } = filmingTakeLength(model, chosenSeconds, files);
    const source = follows === 'audio' ? 'voice' : 'reference video';
    const note = follows && `The video lasts as long as the ${source}, and is paid by the second.${seconds === null ? ' Its length could not be read, so the whole price is not known.' : ''}`;
    return { files, label: follows ? (seconds === null ? `As long as the ${source}` : `${Number(seconds.toFixed(1))} s (from the ${source})`) : undefined, seconds: seconds === null ? chosenSeconds : Number(seconds.toFixed(1)), notes: note ? [note] : [] };
};
