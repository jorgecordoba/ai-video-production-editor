/**
 * MCP tools: start animation (logo splash) and start sound.
 *
 * Settings live in localStorage (splashSettings.ts) and are read/written here
 * directly. Playing the animation or the sound needs the mounted SplashHost,
 * reached through the live commands `splash.play` and `splash.sound.preview`.
 */
import { invokeLiveCommand } from '../liveCommands.ts';
import { numArg, registerStudioToolModule, type JsonSchema } from '../toolModules.ts';
import { SPLASH_VARIANTS, splashDuration, type SplashVariant } from '../../splash/renderSplashFrame.ts';
import { SPLASH_CHOICES, loadSplashSettings, saveSplashSettings, type SplashSettings } from '../../splash/splashSettings.ts';
import { START_SOUND, measureLoudness, synthStartSound } from '../../splash/startSound.ts';

const VARIANT_IDS = SPLASH_VARIANTS.map((v) => v.id);

const SETTINGS_PROPS: Record<string, JsonSchema> = {
  enabled: { type: 'boolean', description: 'Show the start animation once per app start.' },
  sound: { type: 'boolean', description: 'Play the start sound with it. Off by default.' },
  volume: { type: 'number', minimum: 0, maximum: 1, description: 'Start sound volume, 0..1.' },
  variant: { type: 'string', enum: SPLASH_CHOICES, description: 'random = another one at each start. rec = the dot of a camera, cut = the five stages on a timeline, gels = colour film on a light table, prism = ribbons of light. All become the logo.' },
  background: { type: 'string', enum: ['auto', 'dark', 'light'], description: 'auto = follow the app theme , or force dark/light.' },
};

const describe = (settings: SplashSettings) => ({
  settings,
  variants: SPLASH_VARIANTS.map((variant) => ({ ...variant, durationSeconds: splashDuration(variant.id) })),
});

const measured = new Map<SplashVariant, ReturnType<typeof measure>>();
const metrics = (variant: SplashVariant) => {
  if (!measured.has(variant)) measured.set(variant, measure(variant));
  return measured.get(variant)!;
};
const measure = (variant: SplashVariant) => {
  const sampleRate = 48000;
  const samples = synthStartSound(variant, sampleRate);
  const { lufs, peakDb } = measureLoudness(samples, sampleRate);
  return { lufs: Math.round(lufs * 10) / 10, peakDb: Math.round(peakDb * 10) / 10, durationSeconds: samples.length / 2 / sampleRate, sampleRate };
};

const PAUSE_MS = 10_000;
const lastTimes = new Map<string, number>();
export const resetSplashPausesForTests = () => lastTimes.clear();
/** An agent must not keep the page covered or loud, nor cover a window that waits for the user. */
const mayStart = (tool: string) => {
  if (typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]')) throw new Error('A window of the app is waiting for the user. Try again when it is closed.');
  const left = (lastTimes.get(tool) ?? -Infinity) + PAUSE_MS - Date.now();
  if (left > 0) throw new Error(`It was played a moment ago. Wait ${Math.ceil(left / 1000)} s.`);
  lastTimes.set(tool, Date.now());
};

registerStudioToolModule({
  id: 'splash',
  label: 'Start animation',
  tools: [
    {
      name: 'splash_settings_get',
      description: 'Read the start animation settings (enabled, sound, volume 0..1, variant or random) and the animations with their length in seconds.',
      parameters: { type: 'object', properties: {} },
      handler: () => describe(loadSplashSettings()),
    },
    {
      name: 'splash_settings_set',
      description: 'Change start animation settings (app preference, stored on this machine). Pass only the fields to change.',
      parameters: { type: 'object', properties: SETTINGS_PROPS },
      handler: (args) => {
        const patch: Partial<SplashSettings> = {};
        if (typeof args.enabled === 'boolean') patch.enabled = args.enabled;
        if (typeof args.sound === 'boolean') patch.sound = args.sound;
        if (args.volume !== undefined) {
          const volume = numArg(args, 'volume');
          if (volume < 0 || volume > 1) throw new Error('volume must be between 0 and 1.');
          patch.volume = volume;
        }
        if (args.variant !== undefined) {
          if (!SPLASH_CHOICES.includes(args.variant as never)) throw new Error(`Unknown variant ${String(args.variant)} (use ${SPLASH_CHOICES.join(', ')}).`);
          patch.variant = args.variant as SplashSettings['variant'];
        }
        if (args.background !== undefined) {
          if (!['auto', 'dark', 'light'].includes(String(args.background))) throw new Error(`Unknown background ${String(args.background)} (use auto, dark or light).`);
          patch.background = args.background as SplashSettings['background'];
        }
        if (!Object.keys(patch).length) throw new Error('Nothing to change: pass enabled, sound, volume, variant or background.');
        return describe(saveSplashSettings(patch));
      },
    },
    {
      name: 'splash_play',
      description: 'Play the start animation now in the open app window (overlay, about 3 s, skippable), at most once every 10 s and not over an open window of the app. Optional variant and sound override this one run only.',
      parameters: {
        type: 'object',
        properties: {
          variant: { type: 'string', enum: VARIANT_IDS },
          background: SETTINGS_PROPS.background,
          sound: { type: 'boolean', description: 'Override the sound setting for this run.' },
          reducedMotion: { type: 'boolean', description: 'true shows the short static fade. A system set to reduced motion always gets it.' },
        },
      },
      handler: async (args) => {
        if (args.variant !== undefined && !VARIANT_IDS.includes(args.variant as never)) throw new Error(`Unknown variant ${String(args.variant)}.`);
        mayStart('splash_play');
        return (await invokeLiveCommand('splash.play', args, { timeoutMs: 1500 })) as Record<string, unknown>;
      },
    },
    {
      name: 'splash_sound_preview',
      description: 'Play the sound of a start animation alone (about 3 s) and report its measured loudness (LUFS) and sample peak (dBFS). If the app cannot play audio it stays silent and says so.',
      parameters: { type: 'object', properties: { variant: { type: 'string', enum: VARIANT_IDS }, volume: { type: 'number', minimum: 0, maximum: 1, description: 'Volume for this preview, default = setting.' } } },
      handler: async (args) => {
        if (args.variant !== undefined && !VARIANT_IDS.includes(args.variant as never)) throw new Error(`Unknown variant ${String(args.variant)}.`);
        mayStart('splash_sound_preview');
        let playback: Record<string, unknown>;
        try {
          playback = (await invokeLiveCommand('splash.sound.preview', args, { timeoutMs: 1500 })) as Record<string, unknown>;
        } catch (error) {
          playback = { played: false, reason: error instanceof Error ? error.message : String(error) };
        }
        const variant = (args.variant ?? playback.variant ?? VARIANT_IDS[0]) as SplashVariant;
        return { ...playback, variant, sound: { ...metrics(variant), targetLufs: START_SOUND.targetLufs } };
      },
    },
  ],
});
