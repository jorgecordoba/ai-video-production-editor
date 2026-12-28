import type { ScriptPassage, ShotPrompt } from '../types';
import type { SyncPlan } from '../utils/scriptSync';
import { applySceneRepair, planSceneRepair, scenesWithRepeatedLabels } from '../utils/sceneIdentity';
import { addPassages, findPassage, proposePassages, sceneUnits, shotBeforeUnit, withPassages } from '../utils/scriptPassages';
import { screenOrder } from '../utils/shotOrder';
import { compareScene, openSyncItems, outOfSync, replaceSceneText } from '../utils/scriptSync';
import { groupByScene, shotMatches } from '../utils/sceneOverview';
import { castForPassages } from '../utils/shotCast';
import { insertShotAt } from '../utils/shotEditing';
import { locateScenes } from '../utils/directorScenes';
import { derived, rememberStart } from '../state/store.ts';
import { getHighestShotNumber, projectStore, setStoryBible } from '../project/session.ts';
import { getScriptSceneBlocks } from './sceneScope.ts';
import {
    hub,
    setActivePhase,
    setLastScene,
    setSceneRepairOpen,
    setScriptLinkOpen,
    setShotFilter,
    setShotPersonaFilter,
    setShotSheetOpen,
    setStoryboardFocusShot,
    setSyncSceneKey,
    setSyncShowKept,
} from './state.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import {
    formatShotLabel,
    getEffectiveSceneNumber,
    getFocusedStoryboardShot,
    getProjectScenes,
    getStoryboardGridShots,
    getStoryboardVisibleShots,
} from './scenes.ts';
import { getFilteredPersonaShots } from './personas.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { alignShotToConcept, buildContextReferencesFromConcept } from './conceptMatch.ts';
import { handleDeleteShots, isShotBusyForReplace } from './shotEdit.ts';
import { commitScriptRevision } from './script.ts';
import { scriptTextAreaRef } from './inputs.ts';

export const getSceneRepairPlan = derived(() => {
    const { storyBible, shotPrompts } = projectStore.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const reviewed = new Set(storyBible.sceneReviewedShots || []);
    return planSceneRepair(shotPrompts, scriptSceneBlocks, storyBible.scriptScenes).filter((item) => !reviewed.has(item.shot));
});

export const getRepeatedLabelScenes = derived(() => {
    const { shotPrompts } = projectStore.get();
    return scenesWithRepeatedLabels(shotPrompts).sort((a, b) => a - b);
});

/** The lines of every scene, for what each shot covers (#45). */
let unitsOfText = new Map<string, ReturnType<typeof sceneUnits>>();

export const getUnitsByScene = derived(() => {
    const scriptSceneBlocks = getScriptSceneBlocks();
    // Typing changes one scene: the others keep their units, and with them what was found from them.
    const before = unitsOfText;
    unitsOfText = new Map(scriptSceneBlocks.map((block) => [block.text, before.get(block.text) ?? sceneUnits(block.text)]));
    return new Map(scriptSceneBlocks.map((block) => [block.sceneNumber, unitsOfText.get(block.text)!]));
});

export const getScriptLinkRows = derived(() => {
    const { shotPrompts } = projectStore.get();
    const unitsByScene = getUnitsByScene();
    if (!shotPrompts.some((shot) => !shot.scriptPassages && Number.isFinite(shot.sceneNumber))) return [];
    return [...unitsByScene].flatMap(([sceneNumber, units]) => {
        const sceneShots = screenOrder(shotPrompts.filter((shot) => Number(shot.sceneNumber) === sceneNumber));
        return proposePassages(sceneShots, units).map((row) => {
            const shot = sceneShots.find((entry) => entry.shot === row.shot)!;
            return { ...row, label: shot.shotLabel || String(shot.shot), description: shot.description || shot.prompt };
        });
    });
});

export const handleLinkShots = (links: Map<number, ScriptPassage[]>) => {
    const { references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts((prev) => prev.map((shot) => (links.has(shot.shot) ? withPassages(shot, links.get(shot.shot)!, references) : shot)));
    setScriptLinkOpen(false);
};

// ── Sync with script (#47): differences of every scene, found by comparing text.
export const getSyncShots = derived(() => projectStore.get().shotPrompts);

export const getSyncUnits = derived(() => getUnitsByScene());

const getSyncKeptList = derived(() => projectStore.get().storyBible.syncKept);
export const getSyncKept = derived(() => new Set(getSyncKeptList() || []));

export const sceneKeyOf = (sceneNumber: number) => {
    const { storyBible } = projectStore.get();
    return storyBible.scriptScenes?.find((record) => record.number === sceneNumber)?.id || `n${sceneNumber}`;
};

type SceneSync = { key: string; units: unknown; list: ShotPrompt[]; kept: unknown; open: ReturnType<typeof outOfSync> };
let lastSync = new Map<number, SceneSync>();

export const getSyncByScene = derived(() => {
    const syncShots = getSyncShots();
    const syncUnits = getSyncUnits();
    const syncKept = getSyncKept();
    const byScene = new Map<number, ShotPrompt[]>();
    for (const shot of syncShots) if (Number.isFinite(shot.sceneNumber)) byScene.set(Number(shot.sceneNumber), [...(byScene.get(Number(shot.sceneNumber)) || []), shot]);
    const before = lastSync;
    lastSync = new Map();
    return new Map([...byScene].flatMap(([sceneNumber, list]) => {
        const units = syncUnits.get(sceneNumber);
        if (!units) return [];
        const key = sceneKeyOf(sceneNumber);
        const known = before.get(sceneNumber);
        const same = known && known.key === key && known.units === units && known.kept === syncKept && known.list.length === list.length && list.every((shot, index) => shot === known.list[index]);
        const ordered = screenOrder(list);
        const open = same ? known.open : outOfSync(openSyncItems(compareScene(key, units, ordered), syncKept), ordered);
        lastSync.set(sceneNumber, { key, units, list, kept: syncKept, open });
        return open.length ? [[sceneNumber, open] as const] : [];
    }));
});

export const getShotsOutOfSync = derived(() => {
    const syncByScene = getSyncByScene();
    return new Set([...syncByScene.values()].flat().filter((item) => item.kind === 'changed' || item.kind === 'gone').map((item) => item.shot!));
});

export const getSyncScene = derived(() => {
    const { syncSceneKey } = hub.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    return (syncSceneKey === null ? null : scriptSceneBlocks.find((block) => sceneKeyOf(block.sceneNumber) === syncSceneKey)?.sceneNumber ?? null);
});

export const openSync = (sceneNumber: number) => { setSyncShowKept(false); setSyncSceneKey(sceneKeyOf(sceneNumber)); };

/** Shots whose scene left the script and fit no other: kept without a scene until the user archives them. */
export const getRemovedScenes = derived(() => {
    const { storyBible, shotPrompts } = projectStore.get();
    const sceneRepairPlan = getSceneRepairPlan();
    const syncKept = getSyncKept();
    const asked = new Set(sceneRepairPlan.map((item) => item.shot));
    return (storyBible.scriptScenes || []).filter((record) => record.number === null && !record.mergedInto && !syncKept.has(`removed:${record.id}`)).flatMap((record) => {
        const gone = shotPrompts.filter((shot) => shot.sceneId === record.id && !Number.isFinite(shot.sceneNumber) && !asked.has(shot.shot));
        return gone.length ? [{ record, shots: gone }] : [];
    });
});

export const keepSync = (keys: string[]) => { if (keys.length) setStoryBible((prev) => ({ ...prev, syncKept: [...new Set([...(prev.syncKept || []), ...keys])].slice(-5000) })); };

export const handleApplySceneRepair = (choices: Map<number, number | null>) => {
    const { storyBible } = projectStore.get();
    const sceneRepairPlan = getSceneRepairPlan();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    // Only the ones left without a scene: the rest get a scene now, and undo proposes them again.
    const reviewed = sceneRepairPlan.filter((item) => item.current === null && !choices.has(item.shot)).map((item) => item.shot);
    setShotPrompts((prev) => applySceneRepair(prev, choices, storyBible.scriptScenes || []));
    setStoryBible((prev) => ({ ...prev, sceneReviewedShots: [...new Set([...(prev.sceneReviewedShots || []), ...reviewed])] }));
    setSceneRepairOpen(false);
};

/** The scene whose script is beside the shots; a project with one scene has no strip to pick it. */
export const getScriptPanelScene = derived(() => {
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const projectScenes = getProjectScenes();
    return effectiveSceneNumber ?? (projectScenes.length === 1 ? projectScenes[0].sceneNumber : null);
});

export const getScriptPanelShots = derived(() => {
    const { shotPrompts } = projectStore.get();
    const scriptPanelScene = getScriptPanelScene();
    return screenOrder(shotPrompts.filter((shot) => Number(shot.sceneNumber) === scriptPanelScene));
});

export const getScriptPanelUnits = derived(() => {
    const scriptPanelScene = getScriptPanelScene();
    const unitsByScene = getUnitsByScene();
    return (scriptPanelScene === null ? [] : unitsByScene.get(scriptPanelScene) || []);
});

/** The shot before or after the open one, among those on screen; the open one may have left the filter. */
export const shotBeside = (step: 1 | -1): ShotPrompt | undefined => {
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const projectScenes = getProjectScenes();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const storyboardGridShots = getStoryboardGridShots();
    if (!focusedStoryboardShot) return undefined;
    const all = effectiveSceneNumber === null && projectScenes.length > 1 ? groupByScene(storyboardVisibleShots).flatMap((group) => group.shots) : storyboardVisibleShots;
    const shown = new Set(storyboardGridShots);
    const at = all.indexOf(focusedStoryboardShot);
    return (step > 0 ? all.slice(at + 1) : all.slice(0, Math.max(0, at)).reverse()).find((entry) => shown.has(entry));
};

export const openShotSheet = (shot: number, inScene?: number) => {
    const { shotPrompts, storyBible } = projectStore.get();
    const { shotFilter, lastScene } = hub.get();
    const filteredPersonaShots = getFilteredPersonaShots();
    const unitsByScene = getUnitsByScene();
    setStoryboardFocusShot(shot);
    setShotSheetOpen(true);
    // A shot hidden by the persona filter would open another one.
    if (!filteredPersonaShots.some((entry) => entry.shot === shot)) setShotPersonaFilter('all');
    const opened = shotPrompts.find((entry) => entry.shot === shot);
    if (opened && !shotMatches(opened, shotFilter, unitsByScene.get(Number(opened.sceneNumber)))) setShotFilter('all');
    const scene = inScene ?? Number(shotPrompts.find((entry) => entry.shot === shot)?.sceneNumber);
    if (Number.isFinite(scene) && scene !== lastScene?.number) setLastScene({ number: scene, id: storyBible.scriptScenes?.find((record) => record.number === scene)?.id });
};

/** New lines for a shot: its voice-over line and its cast follow them (speakers, names in action lines). */
export const withLinesAndCast = (entry: ShotPrompt, passages: ScriptPassage[]): ShotPrompt => {
    const { references } = projectStore.get();
    return {
        ...withPassages(entry, passages, references),
        characters: castForPassages(entry.characters || [], entry.scriptPassages, passages, references),
    };
};

export const handleLinkPassages = (shot: number, passages: ScriptPassage[]) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const scriptPanelUnits = getScriptPanelUnits();
    setShotPrompts((prev) => prev.map((entry) => (entry.shot === shot ? withLinesAndCast(entry, addPassages(entry.scriptPassages || [], passages, scriptPanelUnits)) : entry)));
    openShotSheet(shot);
};

/** A shot for some lines of the script, written from them; no AI. The user edits it or generates its frame. */
export const handleCreateShotFromScript = (passages: ScriptPassage[]) => {
    const scriptPanelScene = getScriptPanelScene();
    const latestShotsRef = getLatestShotsRef();
    const scriptPanelUnits = getScriptPanelUnits();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    if (scriptPanelScene === null || !passages.length) return;
    const inserted = insertShotFromScript(latestShotsRef.current, passages, scriptPanelScene, scriptPanelUnits);
    setShotPrompts(inserted.shots);
    openShotSheet(inserted.shotNumber, scriptPanelScene);
};

export const insertShotFromScript = (shots: ShotPrompt[], passages: ScriptPassage[], sceneNumber: number, units: ReturnType<typeof getScriptPanelUnits>, texts?: { description?: string; prompt?: string }) => {
    const { references } = projectStore.get();
    const description = texts?.description || passages.map((passage) => (passage.speaker ? `${passage.speaker} says: “${passage.text}”` : passage.text)).join(' ');
    const sceneShots = screenOrder(shots.filter((shot) => Number(shot.sceneNumber) === sceneNumber));
    const before = shotBeforeUnit(findPassage(passages[0], units)?.units[0] ?? units.length, units, sceneShots);
    const base: ShotPrompt = { shot: 0, sceneNumber, description, prompt: texts?.prompt || description, characters: [], environment: sceneShots.find((shot) => shot.environment)?.environment ?? null, products: [], contextReferences: [], voiceoverText: '', voiceChangerEnabled: true };
    const aligned = withPassages(alignShotToConcept(base, references), passages, references);
    return insertShotAt(shots, { ...aligned, contextReferences: buildContextReferencesFromConcept(aligned, references) },
        before === null ? { kind: 'start', scene: sceneNumber } : { kind: 'after', shot: before }, getHighestShotNumber?.() ?? 0);
};

/** Applies what was chosen in the report: shots first, then the script as a new revision. */
export const handleApplySync = (sceneNumber: number, plan: SyncPlan, kept: string[], sceneText: string): string => {
    const { storyBible } = projectStore.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const unitsByScene = getUnitsByScene();
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const asStarted = rememberStart();
    const block = scriptSceneBlocks.find((entry) => entry.sceneNumber === sceneNumber);
    if (!block || block.text !== sceneText) return 'The script changed meanwhile; nothing was applied. Review the scene again.';
    const nextScript = plan.sceneText === null ? null : replaceSceneText(storyBible.script, sceneNumber, sceneText, plan.sceneText);
    if (plan.sceneText !== null && nextScript === null) return 'The script changed meanwhile; nothing was applied. Review the scene again.';
    const units = unitsByScene.get(sceneNumber) || [];
    const edit = (shots: ShotPrompt[]) => {
        let next = shots.map((shot) => {
            const passages = plan.links.get(shot.shot);
            const texts = plan.texts.get(shot.shot);
            if (!passages && !texts) return shot;
            return { ...(passages ? asStarted(() => withLinesAndCast(shot, passages)) : shot), ...(texts?.description ? { description: texts.description } : {}), ...(texts?.prompt ? { prompt: texts.prompt, continuityRefinedPrompt: undefined } : {}) };
        });
        for (const added of plan.newShots) next = asStarted(() => insertShotFromScript(next, added.passages, sceneNumber, units, added)).shots;
        return next;
    };
    if (plan.archive.length) {
        const gone = latestShotsRef.current.filter((shot) => plan.archive.includes(shot.shot));
        const busy = gone.filter(isShotBusyForReplace);
        if (busy.length) return `Nothing was applied: wait until ${busy.map((shot) => `shot ${formatShotLabel(shot)}`).join(', ')} finish${busy.length === 1 ? 'es' : ''}.`;
        // One undo step with the other changes.
        if (!handleDeleteShots(gone, 'deleted', false, edit)) return 'Nothing was applied.';
    } else if (plan.links.size || plan.texts.size || plan.newShots.length) setShotPrompts(edit);
    if (nextScript !== null) commitScriptRevision(storyBible.script, nextScript, { summary: plan.edits.map((edit) => `Scene ${sceneNumber}: ${edit.before ? `“${edit.before.replace(/\s+/g, ' ').slice(0, 120)}” changed to` : 'added'} “${edit.after.replace(/\s+/g, ' ').slice(0, 120)}”`) });
    keepSync(kept);
    return '';
};

/** The script is edited in its own step: opens it with the cursor at this scene. */
export const handleEditSceneInScript = () => {
    const { storyBible } = projectStore.get();
    const scriptPanelScene = getScriptPanelScene();
    // A heading quoted in a note is not the scene.
    const script = storyBible.script.replace(/\r\n?/g, '\n');
    const at = locateScenes(script).find((block) => block.sceneNumber === scriptPanelScene)?.start ?? 0;
    setActivePhase('script');
    window.setTimeout(() => {
        const area = scriptTextAreaRef.current;
        if (!area || area.value !== script) return;
        area.focus({ preventScroll: true });
        area.setSelectionRange(at, at);
        area.scrollTop = Math.max(0, (at / Math.max(1, area.value.length)) * area.scrollHeight - 60);
        area.scrollIntoView({ block: 'nearest' });
    }, 80);
};
