/**
 * Application state outside React (#112). A store is an object of named values; whoever reads one
 * while a component renders (see observer.ts) or a derived value is calculated depends on exactly
 * the values it read, so changing one of them only wakes up those that use it. Nothing here needs
 * a page: the agents' tools and the tests use the same stores with nothing mounted.
 */

export type Update<T> = T | ((prev: T) => T);

type Readable = { changedFrom: (value: unknown, key?: PropertyKey) => boolean };
/** What was read, and the value it had. */
export type Reads = Array<{ from: Readable; key?: PropertyKey; value: unknown }>;

/** The reads being recorded now: of the component that renders or the value that is calculated. */
let recording: Reads | null = null;
/** The values of every store at one moment, and what was calculated from them. */
type Moment = { version: number; states: Map<object, object>; values: Map<object, unknown> };
/** Set while a part of a long task runs with the values it started with. */
let moment: Moment | null = null;
const states = new Map<object, () => object>();

/** Texts being typed that are not in a store yet: what puts each one there. */
const drafts = new Map<object, () => void>();

/**
 * While somebody types, a field keeps its text to itself, so a key does not wake up the page (#114).
 * It leaves here how to put it in its store; that happens when the typing pauses or before anything
 * reads or changes a store outside a render, so no save, agent or other project ever misses it.
 */
export const keepDraft = (field: object, commit: () => void) => { drafts.set(field, commit); };
export const forgetDraft = (field: object) => { drafts.delete(field); };

/** Puts every text being typed in its store. */
export const settleDrafts = () => {
  for (const [field, commit] of [...drafts]) {
    if (!drafts.delete(field)) continue; // the commit before this one settled it: changing a store does
    try {
      latest(commit); // of now, also when older work that keeps to its start is what settles it
    } catch (error) {
      console.error('A text could not be put in its place.', error); // the others, and whoever asked, go on
    }
  }
};
/** Not while a component renders or a value is calculated: those may not change anything. */
const settleBeforeRead = () => { if (drafts.size && !recording) settleDrafts(); };

/**
 * Work that lasts (a paid render, a batch) keeps to the project and the settings it started with,
 * also after the user opens another project or picks another model. Take it at the start, and call
 * with it what runs after a wait: `const asStarted = rememberStart(); await x; asStarted(() => save(y))`.
 * What must be the latest reads now() instead of get(). Setters always change the stores of now.
 */
export const rememberStart = (): (<T>(run: () => T) => T) => {
  settleBeforeRead();
  const start = moment ?? { version, states: new Map([...states].map(([store, now]) => [store, now()])), values: new Map() };
  return (run) => {
    const outer = moment;
    moment = start;
    try {
      return run();
    } finally {
      moment = outer;
    }
  };
};

/** Runs `run` with the values of now, also inside work that keeps to the ones it started with. */
export const latest = <T>(run: () => T): T => {
  const outer = moment;
  moment = null;
  try {
    return run();
  } finally {
    moment = outer;
  }
};

/** Goes up with every change of any store. */
let version = 0;
const listeners = new Set<() => void>();

/** Runs `run` and tells what it read. */
export const track = <T>(run: () => T): { value: T; reads: Reads } => {
  const outer = recording;
  const reads: Reads = [];
  recording = reads;
  try {
    return { value: run(), reads };
  } finally {
    recording = outer;
  }
};

export const readsChanged = (reads: Reads): boolean => reads.some((read) => read.from.changedFrom(read.value, read.key));

/**
 * What one component on the screen has read. `version()` goes up once when any of it changed;
 * `shown(reads)` is told what the render that reached the screen read, and says whether that changed meanwhile.
 * A render that is dropped or that fails is never told, so it cannot make the component miss a change.
 */
export const createReader = () => {
  let known: Reads | null = null;
  let changes = 0;
  return {
    version: () => {
      if (known && readsChanged(known)) {
        changes += 1;
        known = null; // counted: the render it asks for brings new reads
      }
      return changes;
    },
    shown: (reads: Reads) => {
      known = reads;
      return readsChanged(reads);
    },
  };
};

/** Called after every change of any store. */
export const subscribeToStores = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const announce = () => {
  version += 1;
  for (const listener of [...listeners]) listener();
};

export type Store<T extends object> = {
  /** The values now. Take them at the start: `const { references } = session.get()`. */
  get: () => Readonly<T>;
  /** The latest values, also inside work that keeps to the ones it started with. */
  now: () => Readonly<T>;
  /** Change some values at once: one notice for all. */
  patch: (change: Partial<T>) => void;
  /** A setter that takes a value or a function of the previous one, like useState's. */
  setter: <K extends keyof T>(key: K) => (update: Update<T[K]>) => void;
};

export const createStore = <T extends object>(initial: T): Store<T> => {
  let state = initial;
  const readable: Readable = { changedFrom: (value, key) => !Object.is(state[key as keyof T], value) };
  const read = (key: PropertyKey) => {
    const value = state[key as keyof T];
    recording?.push({ from: readable, key, value });
    return value;
  };
  const recorder = new Proxy({} as T, {
    get: (_target, key) => read(key),
    // `{ ...store.get() }` and `key in store.get()` see the values too.
    has: (_target, key) => key in state,
    ownKeys: () => Reflect.ownKeys(state),
    getOwnPropertyDescriptor: (_target, key) => (Object.hasOwn(state, key) ? { value: read(key), enumerable: true, configurable: true, writable: false } : undefined),
  });
  const patch = (change: Partial<T>) => {
    settleDrafts();
    const keys = Object.keys(change) as Array<keyof T>;
    if (keys.every((key) => Object.is(state[key], change[key]))) return;
    state = { ...state, ...change };
    announce();
  };
  const now = () => { settleBeforeRead(); return state; };
  states.set(patch, () => state);
  return {
    get: () => (moment ? (moment.states.get(patch) as T | undefined) ?? state : recording ? recorder : now()),
    now,
    patch,
    setter: (key) => (update) => {
      settleDrafts(); // the previous value has them
      const next = typeof update === 'function' ? (update as (prev: T[typeof key]) => T[typeof key])(state[key]) : update;
      patch({ [key]: next } as unknown as Partial<T>);
    },
  };
};

/** A value calculated from stores (and other derived values); calculated again only when one it read changed. */
export const derived = <T>(calculate: () => T): (() => T) => {
  let known: { value: T; reads: Reads; version: number } | null = null;
  /** The value of now, also when a store tells its change while a part of a long task runs. */
  const current = (): T => {
    if (known && known.version !== version) {
      if (readsChanged(known.reads)) known = null;
      else known.version = version;
    }
    if (!known) {
      const at = version;
      known = { ...latest(() => track(calculate)), version: at };
    }
    return known.value;
  };
  const readable: Readable = { changedFrom: (value) => !Object.is(current(), value) };
  return () => {
    settleBeforeRead();
    if (moment) {
      // Nothing changed since the start: the value (and its identity) is the one of now.
      if (!moment.values.has(readable)) moment.values.set(readable, moment.version === version ? current() : calculate());
      return moment.values.get(readable) as T;
    }
    const value = current();
    recording?.push({ from: readable, value });
    return value;
  };
};
