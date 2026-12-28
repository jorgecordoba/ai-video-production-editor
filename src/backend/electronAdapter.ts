/** The backend of the desktop app: the main process, over the bridge of electron/preload.js. Nothing else in src/ names it. */
import type { StudioBackendClient } from './client.ts';

type Bridge = Omit<StudioBackendClient, 'kind'>;
declare global {
  interface Window { electron?: Bridge }
}

/** Electron puts its own words before the message of the main process. */
const readable = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const own = message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
  return own === message && error instanceof Error ? error : new Error(own);
};

const adapted = new WeakMap<object, object>();
/** One group of the bridge. The same object each time, so that it can be a dependency of a React effect. */
const adapt = <T extends object>(group: T): T => {
  let made = adapted.get(group) as T | undefined;
  if (!made) {
    // The target is a new object: what the bridge gives is frozen, and a proxy of it could not change its functions.
    made = new Proxy({} as T, {
      has: (_target, name) => name in group,
      get: (_target, name) => {
        const value = Reflect.get(group, name);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          const answer = Reflect.apply(value, group, args);
          return typeof answer?.then === 'function' ? answer.then(undefined, (error: unknown) => { throw readable(error); }) : answer;
        };
      },
    });
    adapted.set(group, made);
  }
  return made;
};

const client = new Proxy({} as StudioBackendClient, {
  get: (_target, name) => {
    if (name === 'kind') return 'electron';
    const bridge = typeof window === 'undefined' ? undefined : window.electron;
    const group = bridge && Object.hasOwn(bridge, name) ? Reflect.get(bridge, name) : undefined;
    return group && typeof group === 'object' ? adapt(group) : group;
  },
});

/** Null outside the desktop app. */
export const electronBackend = (): StudioBackendClient | null => (typeof window !== 'undefined' && window.electron ? client : null);
