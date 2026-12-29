/**
 * Start animation settings, stored in localStorage. Every storage access is
 * wrapped: private windows, blocked storage or Node (tests, MCP harness) fall
 * back to an in-memory copy.
 */
import { SPLASH_VARIANTS, type SplashVariant } from './renderSplashFrame.ts';

export type SplashSettings = {
  enabled: boolean;
  sound: boolean;
  /** 0..1 */
  volume: number;
  /** 'random': another one at each start. */
  variant: SplashChoice;
  /** 'auto' follows the theme of the app. */
  background: SplashBackground;
};

export type SplashChoice = SplashVariant | 'random';
export const SPLASH_CHOICES: SplashChoice[] = ['random', ...SPLASH_VARIANTS.map(({ id }) => id)];

export type SplashBackground = 'auto' | 'dark' | 'light';
export const SPLASH_BACKGROUNDS: SplashBackground[] = ['auto', 'dark', 'light'];
const THEME_STORAGE_KEY = 'ui_theme_v1';

/** Resolves 'auto' like the app's initial theme (stored theme, else the OS preference). */
export function resolveSplashBackground(choice: SplashBackground): 'dark' | 'light' {
  if (choice !== 'auto') return choice;
  try {
    const stored = storage()?.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'studio') return 'light';
    if (stored) return 'dark';
    const g = globalThis as unknown as { matchMedia?: (q: string) => { matches: boolean } };
    return g.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export const SPLASH_SETTINGS_KEY = 'studio.splash.settings.v2';
/** Of the animation before (#182): whether it was off, its volume and its background go on. Its sound was on without being asked for. */
const OLD_SETTINGS_KEY = 'avpe.splash.settings.v1';
const LAST_KEY = 'studio.splash.last.v1';
export const DEFAULT_SPLASH_SETTINGS: SplashSettings = { enabled: true, sound: false, volume: 0.6, variant: 'random', background: 'auto' };

let memory: SplashSettings = { ...DEFAULT_SPLASH_SETTINGS };
const listeners = new Set<(settings: SplashSettings) => void>();

const storage = (): Storage | null => {
  try {
    const g = globalThis as unknown as { localStorage?: Storage };
    return g.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Validates and clamps any input into complete settings. */
export function sanitizeSplashSettings(input: unknown, base: SplashSettings = DEFAULT_SPLASH_SETTINGS): SplashSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.max(0, Math.min(1, raw.volume)) : base.volume;
  const variant = SPLASH_CHOICES.includes(raw.variant as SplashChoice) ? (raw.variant as SplashChoice) : base.variant;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    sound: typeof raw.sound === 'boolean' ? raw.sound : base.sound,
    volume,
    variant,
    background: SPLASH_BACKGROUNDS.includes(raw.background as SplashBackground) ? (raw.background as SplashBackground) : base.background,
  };
}

export function loadSplashSettings(): SplashSettings {
  try {
    const value = storage()?.getItem(SPLASH_SETTINGS_KEY);
    if (value) {
      memory = sanitizeSplashSettings(JSON.parse(value));
    } else {
      const old = storage()?.getItem(OLD_SETTINGS_KEY);
      if (old) memory = sanitizeSplashSettings({ ...(JSON.parse(old) as object), sound: false, variant: 'random' });
    }
  } catch {
    /* keep the in-memory copy */
  }
  return { ...memory };
}

export function saveSplashSettings(patch: Partial<SplashSettings>): SplashSettings {
  const next = sanitizeSplashSettings({ ...loadSplashSettings(), ...patch });
  memory = next;
  try {
    storage()?.setItem(SPLASH_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: the in-memory copy still applies for this session */
  }
  listeners.forEach((listener) => {
    try { listener({ ...next }); } catch { /* ignore listener errors */ }
  });
  return { ...next };
}

export function subscribeSplashSettings(listener: (settings: SplashSettings) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// ------------------------------------------------------------------ once per app start

let last: string | null = null;
/** The chosen one, or by chance any but the last one shown. */
export function pickSplashVariant(choice: SplashChoice, random: () => number = Math.random): SplashVariant {
  try { last = storage()?.getItem(LAST_KEY) ?? last; } catch { /* the one of this page */ }
  const others = SPLASH_VARIANTS.map(({ id }) => id).filter((id) => id !== last);
  return choice === 'random' ? others[Math.floor(random() * others.length)] : choice;
}
/** The animation to show now, which is then the last one shown. */
export function nextSplashVariant(choice: SplashChoice, random?: () => number): SplashVariant {
  const variant = pickSplashVariant(choice, random);
  last = variant;
  try { storage()?.setItem(LAST_KEY, variant); } catch { /* the same */ }
  return variant;
}

const SESSION_KEY = 'studio.splash.played';
let playedThisRun = false;

/** True once the splash ran in this app start (survives workspace switches and renderer reloads). */
export function splashAlreadyPlayed(): boolean {
  if (playedThisRun) return true;
  try {
    const g = globalThis as unknown as { sessionStorage?: Storage };
    return g.sessionStorage?.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markSplashPlayed(): void {
  playedThisRun = true;
  try {
    const g = globalThis as unknown as { sessionStorage?: Storage };
    g.sessionStorage?.setItem(SESSION_KEY, '1');
  } catch {
    /* ignore */
  }
}

/** Test helper. */
export function resetSplashSettingsForTests(): void {
  memory = { ...DEFAULT_SPLASH_SETTINGS };
  playedThisRun = false;
  last = null;
  listeners.clear();
}
