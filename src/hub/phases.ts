import type { ShotFilter } from '../utils/sceneOverview';
import type { ProductionPhase } from './types.ts';
import React from 'react';
import {
    ClapperboardIcon,
    ClipboardCheckIcon,
    FilmIcon,
    FolderIcon,
    GridIcon,
    LandscapeIcon,
    ListIcon,
    ScriptIcon,
    SparklesIcon,
    UserCircleIcon,
} from '../components/icons';

// Settings → Models lists it
/**
 * Steps are the production order shown in the navigation. Tools open from a step
 * (Director and Scene Wall from Storyboard, Projects and Team from the header)
 * and never count as their own step.
 */
export const SHOT_FILTERS: Array<[ShotFilter, string]> = [['all', 'All'], ['no-image', 'No image'], ['no-video', 'No video'], ['no-script', 'No script']];

export type PhaseKind = 'step' | 'tool';

export const ALL_PHASES: Array<{ id: ProductionPhase; label: string; icon: React.ComponentType<{ className?: string }>; kind: PhaseKind; parent?: ProductionPhase }> = [
    { id: 'library', label: 'Projects', icon: FolderIcon, kind: 'tool', parent: 'script' },
    { id: 'script', label: 'Script', icon: ScriptIcon, kind: 'step' },
    { id: 'worldbuilding', label: 'World', icon: LandscapeIcon, kind: 'step' },
    { id: 'concept', label: 'Concept', icon: UserCircleIcon, kind: 'step' },
    { id: 'storyboard', label: 'Storyboard', icon: GridIcon, kind: 'step' },
    { id: 'director', label: 'AI Shot Director', icon: ClapperboardIcon, kind: 'tool', parent: 'storyboard' },
    { id: 'scene_wall', label: 'Scene Wall', icon: ListIcon, kind: 'tool', parent: 'storyboard' },
    { id: 'filming', label: 'Filming', icon: FilmIcon, kind: 'step' },
    { id: 'review', label: 'Continuity Check', icon: ClipboardCheckIcon, kind: 'step' },
    { id: 'marketing', label: 'Marketing', icon: SparklesIcon, kind: 'step' },
];

/** The steps that every film needs. In Simple the others are under "More steps" (#216). */
export const ESSENTIAL_PHASES: ReadonlySet<ProductionPhase> = new Set<ProductionPhase>(['script', 'concept', 'storyboard', 'filming']);

export const getPhaseMeta = (phase: ProductionPhase) => ALL_PHASES.find((entry) => entry.id === phase);

export const PHASE_DESCRIPTIONS: Record<ProductionPhase, string> = {
    library: 'Open or switch projects',
    script: 'Write the story base',
    worldbuilding: 'World rules and lore · optional',
    director: 'Shot list with cinematic direction',
    concept: 'Cast, sets, props and style',
    scene_wall: 'Reels and scene cards for long scripts',
    storyboard: 'Shots and frames, scene by scene',
    filming: 'Film the frames, scene by scene',
    review: 'Pacing, drift and approval',
    marketing: 'Posters, thumbnails, promo',
};
