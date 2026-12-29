import type { ShotPrompt } from '../types';
import type { DirectorPersona } from './types.ts';
import { listOf } from '../utils/savedLists';
import { screenOrder } from '../utils/shotOrder';
import { LIGHTING_PRESETS } from '../data/lightingData';
import { derived } from '../state/store.ts';
import { BASE_DIRECTOR_PERSONAS, buildDirectorPersonaPrompt, normalizeCustomPersonas } from './prompts/personas.ts';
import { app } from '../app/appState.ts';
import { projectStore } from '../project/session.ts';
import {
    hub,
    setCameraPresetId,
    setDirectorPersona,
    setLensPresetId,
    setPersonaPresetCameraId,
    setPersonaPresetLensId,
    setPersonaPresetLightingId,
    setPersonaPresetName,
    setPersonaPresetPersonaId,
} from './state.ts';
import { buildStylePrompt } from './prompts/style.ts';
import { setError } from './status.ts';
import { updateBible } from './storyBible.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

export const getDirectorPersonas = derived(() => {
    const { storyBible } = projectStore.get();
    const custom = normalizeCustomPersonas(storyBible.directorPersonas || []);
    const byId = new Map<string, DirectorPersona>();
    BASE_DIRECTOR_PERSONAS.forEach((persona) => byId.set(persona.id, persona));
    custom.forEach((persona) => {
        if (!byId.has(persona.id)) {
            byId.set(persona.id, persona);
        }
    });
    return Array.from(byId.values());
});

/** Simple shows the personas only to who already uses them; nothing set is hidden (#216). */
export const getShowPersonas = derived(() => {
    if (app.get().uiMode === 'pro') return true;
    const { storyBible, shotPrompts } = projectStore.get();
    const { directorPersona, shotPersonaFilter } = hub.get();
    return directorPersona !== 'none' || (storyBible.directorPersona || 'none') !== 'none' || shotPersonaFilter !== 'all'
        || getDirectorPersonas().length > BASE_DIRECTOR_PERSONAS.length || getPersonaPresets().length > 0
        || shotPrompts.some((shot) => Boolean(shot.directorPersonaOverride));
});

export const getPersonaPresets = derived(() => listOf(projectStore.get().storyBible.directorPersonaPresets).filter(({ label }) => typeof label === 'string'));

export const getDirectorPersonaMeta = derived(() => {
    const { directorPersona } = hub.get();
    const directorPersonas = getDirectorPersonas();
    return directorPersonas.find((item) => item.id === directorPersona) || directorPersonas[0];
});

export const getDirectorPersonaPrompt = derived(() => {
    const { directorPersona, directorPersonaPromptOverride } = hub.get();
    const directorPersonas = getDirectorPersonas();
    return buildDirectorPersonaPrompt(directorPersonas, directorPersona, directorPersonaPromptOverride);
});

export const getStylePrompt = derived(() => {
    const { visualStyle } = hub.get();
    const directorPersonaPrompt = getDirectorPersonaPrompt();
    return [buildStylePrompt(visualStyle), directorPersonaPrompt].filter(Boolean).join(', ');
});

export const getShotPersonaId = (shot: ShotPrompt) => {
    const { directorPersona } = hub.get();
    return shot.directorPersonaOverride || directorPersona;
};

export const getFilteredPersonaShots = derived(() => {
    const { shotPrompts } = projectStore.get();
    const { shotPersonaFilter } = hub.get();
    // Screen order (scene, then position): the order shots are edited, filmed and cut in.
    const ordered = screenOrder(shotPrompts);
    if (shotPersonaFilter === 'all') return ordered;
    return ordered.filter((shot) => getShotPersonaId(shot) === shotPersonaFilter);
});

export const getShotPersonaPrompt = (shot: ShotPrompt) => {
    const { directorPersonaPromptOverride } = hub.get();
    const directorPersonas = getDirectorPersonas();
    const personaId = getShotPersonaId(shot);
    return buildDirectorPersonaPrompt(directorPersonas, personaId, directorPersonaPromptOverride);
};

export const buildShotStylePrompt = (shot: ShotPrompt) =>
    {
    const { visualStyle } = hub.get();
    return [buildStylePrompt(visualStyle), getShotPersonaPrompt(shot)].filter(Boolean).join(', ');
};

export const applyPersonaToPrompt = (prompt: string, shot: ShotPrompt) => {
    const personaPrompt = getShotPersonaPrompt(shot);
    if (!personaPrompt) return prompt;
    const lowerPrompt = prompt.toLowerCase();
    const lowerPersona = personaPrompt.toLowerCase();
    if (lowerPrompt.includes(lowerPersona)) return prompt;
    return `${prompt}. Style notes: ${personaPrompt}.`;
};

export const handleSavePersonaPreset = () => {
    const {
        personaPresetName,
        personaPresetPersonaId,
        directorPersona,
        personaPresetCameraId,
        cameraPresetId,
        personaPresetLensId,
        lensPresetId,
        personaPresetLightingId,
    } = hub.get();
    const personaPresets = getPersonaPresets();
    const label = personaPresetName.trim();
    if (!label) {
        setError('Name your persona stack before saving.');
        return;
    }
    const preset = {
        id: `persona-preset-${Date.now()}`,
        label,
        directorPersonaId: personaPresetPersonaId || directorPersona,
        cameraPresetId: personaPresetCameraId || cameraPresetId,
        lensPresetId: personaPresetLensId || lensPresetId,
        lightingPresetId: personaPresetLightingId || (LIGHTING_PRESETS[0]?.id || 'golden'),
    };
    updateBible({ directorPersonaPresets: [...personaPresets, preset] });
    setPersonaPresetName('');
};

export const handleApplyPersonaPreset = (preset: {
    directorPersonaId: string;
    cameraPresetId: string;
    lensPresetId: string;
    lightingPresetId: string;
}) => {
    const { shotPrompts } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setDirectorPersona(preset.directorPersonaId);
    updateBible({ directorPersona: preset.directorPersonaId });
    setCameraPresetId(preset.cameraPresetId);
    setLensPresetId(preset.lensPresetId);
    if (shotPrompts.length > 0) {
        setShotPrompts(prev => prev.map(shot => ({
            ...shot,
            cameraPresetId: preset.cameraPresetId,
            lensPresetId: preset.lensPresetId,
            lightingPresetId: preset.lightingPresetId,
        })));
    }
};

export const handleLoadPersonaPreset = (preset: {
    directorPersonaId: string;
    cameraPresetId: string;
    lensPresetId: string;
    lightingPresetId: string;
    label: string;
}) => {
    setPersonaPresetName(preset.label);
    setPersonaPresetPersonaId(preset.directorPersonaId);
    setPersonaPresetCameraId(preset.cameraPresetId);
    setPersonaPresetLensId(preset.lensPresetId);
    setPersonaPresetLightingId(preset.lightingPresetId);
};

export const handleDeletePersonaPreset = (id: string) => {
    const personaPresets = getPersonaPresets();
    updateBible({ directorPersonaPresets: personaPresets.filter((preset) => preset.id !== id) });
};
