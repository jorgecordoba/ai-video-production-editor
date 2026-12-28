import { lazy, type ComponentType } from 'react';
import type { ProductionPhase } from '../types.ts';

type Page = { load: () => Promise<ComponentType>; loaded?: ComponentType };

let tries = 0;
/**
 * Chromium keeps a file that could not be read as failed until the window closes: asking again by the same address
 * fails without reading. Another query reads it. The address, one of the app's own files, is only in the error.
 */
const readAgain = <T,>(error: unknown): Promise<T> => {
    // A file that was read and then failed must not start twice.
    const named = error instanceof TypeError && /(?:https?|file):\/\/\S+/.exec(error.message)?.[0];
    const address = named && URL.canParse(named) ? new URL(named) : null;
    // Compared once resolved: "../" in the text would leave the folder.
    const [, folder, file] = /^(.*\/)([^/]*)$/.exec(address ? address.protocol + address.host + address.pathname : '') ?? [];
    const own = new URL('./', import.meta.url.toString());
    if (!address || folder !== own.protocol + own.host + own.pathname || !/^[\w.-]+\.(js|tsx?)$/.test(file)) throw error;
    address.search = `?again=${tries += 1}`;
    return import(/* @vite-ignore */ address.href);
};

/** Its code comes in its own file, read when the phase opens or before (preloadPhasePages). */
const page = <K extends string>(read: () => Promise<Record<K, ComponentType>>, name: K): Page => {
    const entry: Page = { load: async () => (entry.loaded = (await read().catch(readAgain<Record<K, ComponentType>>))[name]) };
    return entry;
};

/** The page of each phase of Project Hub. */
const PAGES: Partial<Record<ProductionPhase, Page>> = {
    library: page(() => import('./LibraryPhase.tsx'), 'LibraryPhase'),
    script: page(() => import('./ScriptPhase.tsx'), 'ScriptPhase'),
    worldbuilding: page(() => import('./WorldPhase.tsx'), 'WorldPhase'),
    director: page(() => import('./DirectorPhase.tsx'), 'DirectorPhase'),
    concept: page(() => import('./ConceptPhase.tsx'), 'ConceptPhase'),
    storyboard: page(() => import('./StoryboardPhase.tsx'), 'StoryboardPhase'),
    filming: page(() => import('./FilmingPhase.tsx'), 'FilmingPhase'),
    marketing: page(() => import('./MarketingPhase.tsx'), 'MarketingPhase'),
    review: page(() => import('./ReviewPhase.tsx'), 'ReviewPhase'),
};

/**
 * The page to draw for a phase. One already read is drawn at once: going through Suspense paints a
 * waiting page first. Keep the answer while the phase is open; another component would start it again.
 */
export const phasePage = (phase: ProductionPhase): ComponentType | undefined => {
    const entry = Object.hasOwn(PAGES, phase) ? PAGES[phase] : undefined; // the phase may come from a saved file
    // A new lazy() each time: one that failed keeps its error for ever.
    return entry && (entry.loaded ?? lazy(async () => ({ default: await entry.load() })));
};

/** Reads the other phases once the first one is on screen. One that fails is read again when it opens. */
export const preloadPhasePages = () => { for (const entry of Object.values(PAGES)) void entry.load().catch(() => {}); };
