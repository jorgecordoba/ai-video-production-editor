import type { CharacterOutfit, ReferenceItem } from '../types';
import { getBase64FromUrl } from '../utils/helpers';
import { cleanReviewText } from '../utils/directImageReview';
import { redactSecrets } from '../utils/rejectionBar';
import { outfitPictureProblem, showsAdultOutfit, swimwearProblem } from '../utils/characterAge';
import { rememberStart } from '../state/store.ts';
import { projectSwitched, runPaidImages } from './paidImages.ts';
import { pushUiStatus, setError } from './status.ts';
import { changeOutfit, updateCharacterOutfit } from './references.ts';
import { reviewAngles } from './angles.ts';
import { buildOutfitAnglePrompt, generateAnglesForCharacter, planCharacterAngles } from './characterSheets.ts';
import { editAngleImages } from './editModels.ts';
import { applyCinemascopeCropToImages } from './referenceRender.ts';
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

export const handleGenerateAllCharacterAngles = async () => {
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const referenceModelLabel = getReferenceModelLabel();
    const asStarted = rememberStart();
    await runPaidImages(references.filter((ref) => ref.type === 'character').map((ref) => `angles:${ref.id}`), async (sameProject) => {
        const characters = references.filter(ref => ref.type === 'character');
        if (characters.length === 0) {
            setError('No characters available to generate angles.');
            return;
        }
        const withImage = characters.filter((character) => character.imageUrl);
        if (withImage.length === 0) throw new Error('Add a base image to a character before generating angles.');
        const planned = withImage.filter((character) => missingAngles(character).length > 0)
            .map((character) => ({ name: character.name, baseUrl: character.imageUrl!, jobs: planCharacterAngles(character, missingAngles(character)), character, refuse: (text: string) => swimwearProblem(character, text) }));
        if (planned.length === 0) { pushUiStatus('No angle is missing.'); return; }
        // One that cannot be made does not stop the others, and is not in the list or its price.
        const problemOf = ({ jobs, refuse }: (typeof planned)[number]) => jobs.map(({ prompt }) => refuse(prompt)).find(Boolean) || '';
        const problems = planned.map(problemOf).filter(Boolean).map(cleanReviewText);
        const items = planned.filter((item) => !problemOf(item));
        if (items.length === 0) throw new Error(problems.join(' '));
        const approved = await asStarted(() => reviewAngles(items));
        if (!approved) return;
        const failed: string[] = [];
        for (const { character, jobs } of approved) {
            if (!sameProject()) break;
            try {
                setReferences(prev => prev.map(ref => ref.id === character.id ? { ...ref, isGeneratingAngles: true } : ref));
                const { angleMeta } = await asStarted(() => generateAnglesForCharacter(character, jobs));
                setReferences(prev => prev.map(ref => ref.id === character.id ? { ...ref, ...withNewAngles(ref, angleMeta, referenceModelLabel, character.imageUrl), isGeneratingAngles: false } : ref));
            } catch (error) {
                setReferences(prev => prev.map(ref => ref.id === character.id ? { ...ref, isGeneratingAngles: false } : ref));
                console.error(`Angle generation failed for ${character.name}`, error);
                failed.push(cleanReviewText(character.name) || 'a character');
            }
        }
        if (failed.length > 0) problems.push(`The angles of ${failed.join(', ')} were not made.`);
        if (problems.length > 0 && sameProject()) setError(problems.join(' '));
    });
};
