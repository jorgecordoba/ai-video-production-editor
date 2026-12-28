import type { PaidJob } from '../backend/client.ts';
import type { MediaItem } from '../types';
import { collectRunwayRuby, collectRunwaySound, getRunwayVoice, RUNWAY_RUBY_MODEL, RUNWAY_VOICE } from './runwayService.ts';
import { providerLabel, TaskStillRunningError } from './providerTasks.ts';
import { collectTaskResults, keepRunwayVideo } from './runwayVideoModels.ts';

/** The name of the provider of a paid job, for the user. */
export const paidProviderName = ({ provider }: Pick<PaidJob, 'provider'>) =>
  (provider === 'gemini' ? 'Google' : provider === 'elevenlabs' ? 'ElevenLabs' : provider ? providerLabel(provider as Parameters<typeof providerLabel>[0]) : 'the provider');

/** Where the user sees what was made and charged: the addresses of docs/BYOK_PROVIDER_SETUP.md. */
const ACCOUNTS: Record<string, string> = {
  gemini: 'https://console.cloud.google.com/billing', fal: 'https://fal.ai/dashboard/billing', replicate: 'https://replicate.com/account/billing', xai: 'https://console.x.ai/billing',
  elevenlabs: 'https://elevenlabs.io/app/subscription', runway: 'https://dev.runwayml.com', ltx: 'https://console.ltx.video', higgsfield: 'https://console.higgsfield.ai', machgen: 'https://www.machgen.ai',
};
export const paidAccountUrl = ({ provider = '' }: Pick<PaidJob, 'provider'>): string | undefined => (Object.hasOwn(ACCOUNTS, provider) ? ACCOUNTS[provider] : undefined);

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * "Check again" for a request that nobody knows the end of (#127). It only reads: nothing is ever sent again. With the
 * number of its task the provider is asked for it; without one there is nothing to ask for. `items`: its result, which
 * was paid and is still there.
 */
export const checkPaidJob = async (job: PaidJob, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<{ text: string; items: MediaItem[] }> => {
  const { task } = job;
  const name = paidProviderName(job);
  const unknown = (reason: string) => ({ text: `${reason} We do not know if this was charged: check with ${name}.`, items: [] });
  if (!task?.taskId) return unknown(`No answer came with a number to ask ${name} about, so there is nothing new.`);
  if (job.provider === 'gemini') return unknown('Google does not keep these results.');
  // As the record says it: a voice and a training are not in the types of the lists.
  const kind = task.kind as string;
  try {
    if (job.provider === 'runway' && task.model === RUNWAY_VOICE) {
      const { status, name: voice } = await getRunwayVoice(task.taskId);
      return { text: status === 'READY' ? `The voice ${voice ? `"${voice}" ` : ''}was created. It is in the list of voices.` : status === 'FAILED' ? 'Runway could not create the voice.' : 'Runway is still making the voice.', items: [] };
    }
    if (job.provider === 'replicate' && kind === 'other') {
      const { FAST_FLUX_TRAINER_MODEL, getReplicateTraining } = await import('./replicateService.ts');
      if (task.model !== FAST_FLUX_TRAINER_MODEL) return unknown('This kind of work cannot be fetched here.');
      const { status, destination } = await getReplicateTraining(task.taskId, { isEndSeen: false });
      return { text: status === 'succeeded' ? `The training ended${destination ? `: its model is ${destination}` : ''}.` : `Replicate says of the training: ${status || 'nothing'}.`, items: [] };
    }
    if (job.provider === 'runway' && task.model === RUNWAY_RUBY_MODEL) return { text: 'Its result was added to the Library.', items: [await keepRunwayVideo(await collectRunwayRuby(task, onStatus), projectPath, onStatus)] };
    if (kind === 'video' || kind === 'image') return { text: 'Its result was added to the Library.', items: await collectTaskResults(task, projectPath, onStatus) };
    if (kind === 'audio') {
      const collect = job.provider === 'runway' ? collectRunwaySound
        : job.provider === 'fal' ? (await import('./falAiService.ts')).collectFalSoundJob
          : job.provider === 'replicate' ? (await import('./replicateService.ts')).collectReplicateSoundJob : null;
      if (collect) return { text: 'Its result was added to the Library.', items: [await keepRunwayVideo(await collect(task, onStatus), projectPath, onStatus, name)] };
    }
    return unknown('This kind of work cannot be fetched here.');
  } catch (error) {
    return error instanceof TaskStillRunningError ? { text: words(error), items: [] } : unknown(words(error));
  }
};
