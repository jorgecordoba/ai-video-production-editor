import type { CharacterOutfit, ReferenceItem } from '../types';
import type { AngleJob } from './angles.ts';
import { anglesRow } from './conceptBatchRows.ts';
import type { BatchRun } from './types.ts';
import { claimPaidImages } from './paidWork.ts';
import { getBase64FromUrl } from '../utils/helpers';
import { cleanReviewText } from '../utils/directImageReview';
import { TaskStillRunningError } from '../services/providerTasks';
import { redactSecrets } from '../utils/rejectionBar';
import { outfitPictureProblem, showsAdultOutfit, swimwearProblem } from '../utils/characterAge';
import { rememberStart } from '../state/store.ts';
import { projectSwitched, runPaidImages } from './paidImages.ts';
import { pushUiStatus, setError } from './status.ts';
import { changeOutfit, updateCharacterOutfit } from './references.ts';
import { reviewAngles } from './angles.ts';
import { buildOutfitAnglePrompt, generateAnglesForCharacter, planCharacterAngles } from './characterSheets.ts';
import { editAngleImages } from './editModels.ts';
import { applyCinemascopeCropToImages, conceptSessionGuard } from './referenceRender.ts';
import { buildAngleMetaFromUrls } from './prompts/presets.ts';
import { projectStore } from '../project/session.ts';
import { hub, setIsLoading } from './state.ts';
import { confirmPlannedOutfits, planCharacterOutfits, renderPlannedOutfits, resolveOutfitModel } from './outfits.ts';
import { buildSceneWall } from './appLinks.ts';
import { assertImageModelCanRun, outfitModelLabel } from './models.ts';
import { missingAngles, withNewAngles } from './characterAngles.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getReferenceModelLabel } from './referenceModels.ts';

export const handleGenerateOutfitAngles = async (characterId: string, outfitId: string) => {
    const { references } = projectStore.get();
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    await runPaidImages(`outfit-angles:${outfitId}`, async (sameProject) => {
        const character = references.find(ref => ref.id === characterId);
        const outfit = character?.outfits?.find(item => item.id === outfitId);
        if (!character || !outfit) return;
        if (!outfit.imageUrl) {
            setError('Generate an outfit image before creating angles.');
            return;
        }
        const problem = outfitPictureProblem(character, outfit);
        if (problem) throw new Error(problem);
        asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGeneratingAngles: true }));
        try {
            const approved = await asStarted(() => reviewAngles([{
                name: `${character.name} · ${outfit.name || 'New outfit'}`,
                baseUrl: outfit.imageUrl,
                jobs: [{ label: 'Turntable view', prompt: buildOutfitAnglePrompt(character, outfit) }],
            }], (text) => swimwearProblem(character, text)));
            if (!approved) { asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGeneratingAngles: false })); return; }
            const refused = swimwearProblem(character, approved[0].jobs[0].prompt);
            if (refused) throw new Error(refused);
            const baseImage = await getBase64FromUrl(outfit.imageUrl);
            if (!sameProject()) throw projectSwitched();
            const images = await asStarted(() => editAngleImages(approved[0].jobs[0].prompt, baseImage, { numOutputs: 1 }));
            const cropped = await applyCinemascopeCropToImages(images, referenceAspectRatio);
            asStarted(() => changeOutfit(characterId, outfitId, (now) => {
                // The image of the outfit stays: a view takes its place only when it is chosen.
                const urls = [...new Set([...(now.multiAngleUrls || []), ...cropped.map((image) => image.url)])];
                return { multiAngleUrls: urls, multiAngleMeta: buildAngleMetaFromUrls(urls), isGeneratingAngles: false, ...(showsAdultOutfit(now, approved[0].jobs[0].prompt) ? { hasSwimwearPicture: true } : {}) };
            }));
        } catch (error) {
            asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGeneratingAngles: false }));
            throw error;
        }
    });
};

export const handleGenerateSceneWallOutfits = async () => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    await runPaidImages(references.filter((ref) => ref.type === 'character').map((ref) => `outfits:${ref.id}`), async (sameProject) => {
        const characters = references.filter((ref) => ref.type === 'character');
        const withBaseImages = characters.filter((ref) => Boolean(ref.imageUrl));
        if (withBaseImages.length === 0) {
            setError('Generate at least one character base image before running outfit generation.');
            return;
        }
        assertImageModelCanRun(asStarted(() => resolveOutfitModel()), outfitModelLabel(asStarted(() => resolveOutfitModel())));
        setIsLoading(`Planning outfits for ${withBaseImages.length} character(s)...`);
        try {
            const plans: Array<{ character: ReferenceItem; outfits: CharacterOutfit[] }> = [];
            for (const character of withBaseImages) {
                // One character's failed plan does not stop the others.
                try {
                    plans.push({ character, outfits: await asStarted(() => planCharacterOutfits(character)) });
                } catch (error) {
                    if (withBaseImages.length === 1) throw error;
                    if (sameProject()) pushUiStatus(`The outfits of ${cleanReviewText(character.name)} could not be planned: ${redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 160)}`);
                }
                if (!sameProject()) return;
            }
            const planned = plans.filter((plan) => plan.outfits.length > 0);
            if (planned.length === 0) throw new Error('No outfits were planned.');
            setIsLoading(false);
            const approved = await asStarted(() => confirmPlannedOutfits(planned));
            if (!approved || !sameProject()) return;
            setIsLoading(`Generating outfits for ${planned.length} character(s)...`);
            for (const { character, outfits } of planned) {
                await asStarted(() => renderPlannedOutfits(character, outfits, sameProject, approved));
                if (!sameProject()) return;
            }
            buildSceneWall?.();
        } finally {
            if (sameProject()) setIsLoading(false);
        }
    });
};

/** The usual views a character does not have, each with its text, and why they cannot be made. */
export const planMissingAngles = (character: ReferenceItem) => {
    const missing = character.imageUrl ? missingAngles(character) : [];
    const jobs = missing.length ? planCharacterAngles(character, missing) : [];
    // Its image shows what its own text says: turned, it would show it again.
    return { jobs, problem: jobs.length ? swimwearProblem(character, [character.prompt, character.description, ...jobs.map(({ prompt }) => prompt)].filter(Boolean).join(' . ')) : '' };
};

/** From the Batch window (#237), which has shown them with their price. Each is kept as soon as it is made. */
export const generateMissingAngles = async (character: ReferenceItem, jobs: AngleJob[], run: BatchRun) => {
    const { id, name } = character;
    const release = claimPaidImages(`angles:${id}`);
    if (!release) {
        run.next(id, name);
        run.failed(id, name, 'Its angles were already being made.');
        return;
    }
    const setReferences = getSessionWriters().setReferences;
    const referenceModelLabel = getReferenceModelLabel();
    const asStarted = rememberStart();
    const sameProject = conceptSessionGuard();
    const change = (to: (ref: ReferenceItem) => Partial<ReferenceItem>) => setReferences((all) => all.map((ref) => (ref.id === id ? { ...ref, ...to(ref) } : ref)));
    change(() => ({ isGeneratingAngles: true }));
    try {
        for (const job of jobs) {
            const now = projectStore.now().references.find((ref) => ref.id === id);
            if (!sameProject() || run.isStopped()) break;
            if (!now || !run.isWanted(anglesRow(id))) { run.skipped(); continue; }
            if (now.imageUrl !== character.imageUrl) {
                run.failed(id, name, 'Its main image was changed meanwhile: these angles would show the old one.');
                break;
            }
            // Made on its own meanwhile, or refused by an age set meanwhile.
            const { jobs: missing, problem } = planMissingAngles(now);
            if (!missing.some(({ preset }) => preset?.id === job.preset?.id)) { run.skipped(); continue; }
            if (problem) { run.failed(id, name, problem); break; }
            const title = `${name || 'Untitled'} · ${job.label}`;
            run.next(id, title);
            try {
                const { angleMeta } = await asStarted(() => generateAnglesForCharacter(now, [job]));
                if (!sameProject()) break;
                change((ref) => withNewAngles(ref, angleMeta, referenceModelLabel, character.imageUrl));
                run.made(id);
            } catch (error) {
                console.error(`Angle generation failed for ${title}`, error);
                run.failed(id, title, redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 300), error instanceof TaskStillRunningError);
                if (error instanceof TaskStillRunningError) break;
            }
        }
    } finally {
        if (sameProject()) change(() => ({ isGeneratingAngles: false }));
        release();
    }
};
