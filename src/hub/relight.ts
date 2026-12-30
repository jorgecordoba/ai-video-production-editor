import type { RelightSettings } from '../utils/relight';
import type { MediaItem, ShotPrompt } from '../types';
import type { RelightModel } from './models.ts';
import { getBase64FromUrl } from '../utils/helpers';
import { buildRelightPrompt } from '../utils/relight';
import { relightImageWithGemini3Pro } from '../services/geminiService';
import { relightImageWithReplicate } from '../services/replicateService';
import {
    hub,
    setActiveRelight,
    setRelightColor,
    setRelightDirectionId,
    setRelightEnvironment,
    setRelightIntensity,
    setRelightIsRunning,
    setRelightModel,
    setRelightNotes,
    setRelightPresetId,
    setRelightSoftness,
    setRelightStatus,
} from './state.ts';
import { DEFAULT_RELIGHT_SETTINGS } from './prompts/style.ts';
import { handleError, pushUiStatus, setError } from './status.ts';
import { projectStore, setMediaItems } from '../project/session.ts';
import { swimwearProblem } from '../utils/characterAge.ts';
import { ageProblemInShot } from './wardrobe.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { rememberStart } from '../state/store.ts';
import { applyReferenceVersion, applyShotVersion } from './versions.ts';

export const buildRelightSettings = (): RelightSettings => {
    const { relightPresetId, relightDirectionId, relightIntensity, relightSoftness, relightColor, relightEnvironment, relightNotes } = hub.get();
    return {
        presetId: relightPresetId,
        directionId: relightDirectionId,
        intensity: relightIntensity,
        softness: relightSoftness,
        color: relightColor,
        environment: relightEnvironment,
        notes: relightNotes,
    };
};

export const applyRelightSettingsToState = (settings?: RelightSettings, model?: RelightModel) => {
    const next = settings || DEFAULT_RELIGHT_SETTINGS;
    setRelightPresetId(next.presetId || DEFAULT_RELIGHT_SETTINGS.presetId);
    setRelightDirectionId(next.directionId || DEFAULT_RELIGHT_SETTINGS.directionId);
    setRelightIntensity(typeof next.intensity === 'number' ? next.intensity : DEFAULT_RELIGHT_SETTINGS.intensity);
    setRelightSoftness(typeof next.softness === 'number' ? next.softness : DEFAULT_RELIGHT_SETTINGS.softness);
    setRelightColor(next.color || DEFAULT_RELIGHT_SETTINGS.color);
    setRelightEnvironment(next.environment || DEFAULT_RELIGHT_SETTINGS.environment);
    setRelightNotes(next.notes || DEFAULT_RELIGHT_SETTINGS.notes);
    if (model) {
        setRelightModel(model);
    }
};

export const openRelightForReference = (id: string) => {
    const { references } = projectStore.get();
    const ref = references.find(item => item.id === id);
    if (!ref?.imageUrl) {
        setError('Generate or upload a reference image before relighting.');
        return;
    }
    setRelightStatus(null);
    setActiveRelight({ target: { kind: 'reference', id }, imageUrl: ref.imageUrl, title: `Relight: ${ref.name || 'Reference'}` });
};

export const openRelightForShot = (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const shot = shotPrompts.find(item => item.shot === shotNumber);
    if (!shot?.imageUrl) {
        setError('Generate or upload a storyboard frame before relighting.');
        return;
    }
    applyRelightSettingsToState(shot.relightSettings, shot.relightModel);
    setRelightStatus(null);
    setActiveRelight({ target: { kind: 'shot', shot: shotNumber }, imageUrl: shot.imageUrl, title: `Relight: Shot ${shotNumber}` });
};

/**
 * Paid image edits (Relight, Inpaint) mark their shot while they run (#42 review): the flag lives on
 * the shot, so it survives leaving Project Hub, keeps Delete/Merge refused and keeps the shot through
 * undo/redo. The result lands on its shot; if the shot is gone anyway, it goes to the Library. Both
 * writers drop the result after a project switch instead of putting it into the project opened since.
 */
export const markRetouching = (shotNumber: number, running: boolean) => {
    const updateShotsWithoutHistory = getSessionWriters().setShotPromptsWithoutHistory;
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const write = updateShotsWithoutHistory || setShotPrompts;
    write((prev) => prev.map((entry) => {
        if (entry.shot !== shotNumber) return entry;
        const count = Math.max(0, (entry.retouching || 0) + (running ? 1 : -1));
        if (count) return { ...entry, retouching: count };
        const { retouching: _done, ...rest } = entry;
        return rest as ShotPrompt;
    }));
};

export const deliverShotImageEdit = (shotNumber: number, url: string, what: string, apply: (shot: ShotPrompt) => ShotPrompt) => {
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const updateMediaInWholeHistory = getSessionWriters().setMediaItemsInWholeHistory;
    if (latestShotsRef.current.some((entry) => entry.shot === shotNumber)) {
        setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber ? apply(entry) : entry)));
        return;
    }
    const item: MediaItem = {
        id: `edit-deleted-shot-${shotNumber}-${Date.now()}`,
        name: `Shot ${shotNumber} ${what} (shot deleted).png`,
        type: 'image',
        url,
        source: 'generated',
        fromShot: shotNumber,
        archived: { at: new Date().toISOString(), reason: 'deleted', shot: shotNumber, label: String(shotNumber), slot: 'frame' },
    };
    const add = (prev: MediaItem[]) => (prev.some((entry) => entry.url === url) ? prev : [...prev, item]);
    if (updateMediaInWholeHistory) updateMediaInWholeHistory(add); else setMediaItems(add);
    pushUiStatus(`The ${what} of a deleted shot is in Library › Archived.`);
};

export const handleRelightApply = async () => {
    const { activeRelight, relightModel, referenceAspectRatio, imageSize } = hub.get();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    if (!activeRelight) return;
    setRelightIsRunning(true);
    setRelightStatus('Relighting...');
    const relightShot = activeRelight.target.kind === 'shot' ? (activeRelight.target as { shot: number }).shot : null;
    if (relightShot !== null) markRetouching(relightShot, true);
    try {
        const relightPrompt = buildRelightPrompt(asStarted(() => buildRelightSettings()));
        const refused = asStarted(() => {
            const { shotPrompts, references } = projectStore.get();
            const shot = shotPrompts.find((entry) => entry.shot === relightShot);
            const reference = activeRelight.target.kind === 'reference' ? references.find(({ id }) => id === (activeRelight.target as { id: string }).id) : undefined;
            return shot ? ageProblemInShot(shot, () => [{ url: activeRelight.imageUrl }])(relightPrompt) : reference ? swimwearProblem(reference, relightPrompt) : '';
        });
        if (refused) throw new Error(refused);
        const baseImage = await getBase64FromUrl(activeRelight.imageUrl);
        const modelLabel = relightModel === 'gemini' ? 'Gemini 3 Pro' : 'Replicate (Qwen Edit)';
        const item = relightModel === 'gemini'
            ? await relightImageWithGemini3Pro(relightPrompt, baseImage, referenceAspectRatio, imageSize)
            : await relightImageWithReplicate(relightPrompt, baseImage, { aspectRatio: referenceAspectRatio });
        if (activeRelight.target.kind === 'reference') {
            const targetId = (activeRelight.target as { id: string }).id;
            setReferences(prev => prev.map(ref => ref.id === targetId
                ? { ...ref, ...applyReferenceVersion(ref, item.url, undefined, `Relight (${modelLabel})`) }
                : ref));
        } else {
            const targetShot = (activeRelight.target as { shot: number }).shot;
            const nextSettings = asStarted(() => buildRelightSettings());
            asStarted(() => deliverShotImageEdit(targetShot, item.url, 'relight', (shot) => ({ ...shot, ...applyShotVersion(shot, item.url, `Relight (${modelLabel})`), relightSettings: nextSettings, relightModel })));
        }
        setRelightStatus('Relight complete.');
    } catch (e) {
        handleError(e);
        setRelightStatus(e instanceof Error ? e.message : 'Relight failed.');
    } finally {
        if (relightShot !== null) asStarted(() => markRetouching(relightShot, false));
        setRelightIsRunning(false);
    }
};
