import { rememberStart } from '../state/store.ts';
import { formatShotLabel } from './scenes.ts';
import { hub } from './state.ts';
import { editImageReview } from './referenceRender.ts';
import { generateAngles } from '../services/imageGenerationDispatch.ts';
import { setError } from './status.ts';
import { ageProblemInShot, agesOfShot } from './wardrobe.ts';
import { applyShotVersion } from './versions.ts';
import {
    angleModelLabel,
} from './models.ts';
import { CAMERA_PRESETS, LENS_PRESETS } from './prompts/presets.ts';
import { buildAspectRatioPromptHint } from './prompts/style.ts';
import { formatCameraAngleHintFromAngles } from './prompts/references.ts';
import { applyCinemascopeCrop } from './images.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getStylePrompt } from './personas.ts';
import { imageLoader, reviewDirectImage, runPaidImages } from './paidImages.ts';

/** The same frame seen from the camera angle set on the shot. */
export const handleRegenerateShotAngle = async (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const { cameraPresetId, lensPresetId, referenceAspectRatio } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const stylePrompt = getStylePrompt();
    const asStarted = rememberStart();
    await runPaidImages(`shot-angle:${shotNumber}`, async () => {
        const shot = shotPrompts.find(s => s.shot === shotNumber);
        if (!shot?.imageUrl) {
            setError('Generate or upload a storyboard frame before adjusting the angle.');
            return;
        }
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isAngleGenerating: true } : s));
        try {
            const cameraPreset = CAMERA_PRESETS.find(preset => preset.id === (shot.cameraPresetId || cameraPresetId));
            const lensPreset = LENS_PRESETS.find(preset => preset.id === (shot.lensPresetId || lensPresetId));
            const effectiveAspectRatio = lensPreset?.aspectRatioOverride || referenceAspectRatio;
            const aspectRatioHint = buildAspectRatioPromptHint(effectiveAspectRatio, lensPreset?.aspectRatioHint);
            const cameraLensPrompt = [cameraPreset?.prompt, lensPreset?.prompt].filter(Boolean).join(', ');
            const yaw = shot.cameraYaw ?? 0;
            const pitch = shot.cameraPitch ?? 0;
            const angleHint = formatCameraAngleHintFromAngles(yaw, pitch);
            const keepEverything = shot.angleKeepEverything ?? true;
            const preservationHint = keepEverything
                ? 'Use the input image as the base. Preserve subject identity, wardrobe, lighting, background, and props. Only change the camera angle and framing.'
                : 'Use the input image as the base. Match the new camera angle while keeping the main subject recognizable. You may adapt background and framing as needed.';
            const anglePrompt = [
                stylePrompt,
                shot.prompt,
                cameraLensPrompt,
                aspectRatioHint,
                angleHint,
                agesOfShot(shot),
                preservationHint
            ].filter(Boolean).join('. ');

            const refuse = ageProblemInShot(shot, () => [{ url: shot.imageUrl! }]);
            const approved = await asStarted(() => reviewDirectImage(editImageReview({
                subject: `Shot ${formatShotLabel(shot)} · new camera angle`,
                requestedModel: 'qwen-multiangle',
                model: 'qwen-multiangle',
                aspectRatio: effectiveAspectRatio,
                images: [{ url: shot.imageUrl, label: 'Storyboard frame', purpose: 'The angle is made from it', kind: 'composition' }],
                prompt: () => anglePrompt,
                refuse,
                ownText: 'The shot\'s frame prompt',
            })));
            if (!approved) {
                setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isAngleGenerating: false } : s));
                return;
            }
            const refused = refuse(approved.text);
            if (refused) throw new Error(refused);
            const baseImage = await asStarted(() => imageLoader())(shot.imageUrl);
            const images = await generateAngles('qwen-multiangle', approved.text, [baseImage], 1);
            const updated = await applyCinemascopeCrop(images[0], effectiveAspectRatio);
            setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? {
                ...s,
                ...applyShotVersion(s, updated.url, angleModelLabel('qwen-multiangle')),
                isAngleGenerating: false
            } : s));
        } catch (e) {
            setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isAngleGenerating: false } : s));
            throw e;
        }
    });
};
