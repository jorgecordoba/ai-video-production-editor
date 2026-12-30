import type { AngleMetadata, MediaItem, ReferenceItem } from '../types';
import type { AngleImageModel } from './models.ts';
import { generateEnvironmentCoveragePlan } from '../services/geminiService';
import { buildAngleEditPrompt } from '../utils/anglePrompt';
import { getBase64FromUrl } from '../utils/helpers';
import { directImageBatchSummary } from '../utils/directImageReview';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { buildAngleMetaFromUrls, ENVIRONMENT_COVERAGE_PRESETS } from './prompts/presets.ts';
import { projectStore } from '../project/session.ts';
import { derived, rememberStart } from '../state/store.ts';
import { ANGLE_MODEL_STORAGE_KEY, angleModelForImageModel, angleModelLabel, assertImageModelCanRun, isQwenAngleModel, PROP_VIEW_PRESETS } from './models.ts';
import { composeReferencePrompt, formatCameraAngleHint, formatCameraAngleHintFromAngles } from './prompts/references.ts';
import { getStylePrompt } from './personas.ts';
import { applyCinemascopeCropToImages, conceptSessionGuard, editImageReview, finalizeReferenceImage } from './referenceRender.ts';
import { projectSwitched, reviewDirectImage, runPaidImages } from './paidImages.ts';
import { editAngleImages } from './editModels.ts';
import { hub, setAngleImageModelState, setIsLoading } from './state.ts';
import { reviewGate } from './reviewGate.ts';
import { projectImagePrice } from './referenceModels.ts';
import { applyReferenceVersion } from './versions.ts';
import { setError } from './status.ts';

export const normalizeCoverageZoneLabel = (value: string) => value.trim().replace(/\s+/g, ' ');

export const toggleEnvironmentCoverageZone = (referenceId: string, zone: string) => {
    const setReferences = getSessionWriters().setReferences;
    const normalized = normalizeCoverageZoneLabel(zone);
    if (!normalized) return;
    setReferences(prev => prev.map(ref => {
        if (ref.id !== referenceId) return ref;
        const current = (ref.environmentCoverageZones || []).map(normalizeCoverageZoneLabel).filter(Boolean);
        const exists = current.some((item) => item.toLowerCase() === normalized.toLowerCase());
        const nextZones = exists
            ? current.filter((item) => item.toLowerCase() !== normalized.toLowerCase())
            : [...current, normalized];
        return { ...ref, environmentCoverageZones: nextZones };
    }));
};

export const addCustomEnvironmentCoverageZone = (referenceId: string) => {
    const setReferences = getSessionWriters().setReferences;
    if (typeof window === 'undefined') return;
    const raw = window.prompt('Add environment coverage zone (e.g. bar counter, seating area, window area):');
    if (!raw) return;
    const normalized = normalizeCoverageZoneLabel(raw);
    if (!normalized) return;
    setReferences(prev => prev.map(ref => {
        if (ref.id !== referenceId) return ref;
        const current = (ref.environmentCoverageZones || []).map(normalizeCoverageZoneLabel).filter(Boolean);
        if (current.some((item) => item.toLowerCase() === normalized.toLowerCase())) return ref;
        return { ...ref, environmentCoverageZones: [...current, normalized] };
    }));
};

export const inferEnvironmentFocusZonesFallback = (reference: ReferenceItem) => {
    const manualZones = (reference.environmentCoverageZones || [])
        .map(normalizeCoverageZoneLabel)
        .filter(Boolean);
    if (manualZones.length > 0) {
        return Array.from(new Set(manualZones));
    }
    const text = `${reference.name || ''} ${reference.description || ''} ${reference.prompt || ''}`.toLowerCase();
    if (/(bar|pub|cocktail|tavern|lounge)/.test(text)) {
        return ['bar counter and bottle wall', 'main seating and stool area', 'window and entrance zone'];
    }
    if (/(restaurant|cafe|bistro|dining)/.test(text)) {
        return ['service counter or pass', 'main dining seating area', 'window side tables'];
    }
    if (/(office|workspace|studio office|coworking)/.test(text)) {
        return ['workstation desk zone', 'meeting or collaboration zone', 'window and circulation zone'];
    }
    if (/(bedroom|living room|apartment|house|home|interior)/.test(text)) {
        return ['main seating or bed zone', 'secondary functional zone', 'window or balcony side'];
    }
    return ['primary functional zone', 'secondary seating or work zone', 'window and lighting zone'];
};

export const buildFallbackEnvironmentCoveragePrompts = (reference: ReferenceItem): Array<{
    id: string;
    label: string;
    prompt: string;
    yaw?: number;
    pitch?: number;
}> => {
    const zoneFocus = inferEnvironmentFocusZonesFallback(reference).slice(0, 5);
    const zonePrompts: Array<{ id: string; label: string; prompt: string; yaw?: number; pitch?: number }> = zoneFocus.map((zone, index) => {
        const safeId = zone.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 40) || `zone-${index + 1}`;
        return {
            id: `env-zone-${safeId}-${index + 1}`,
            label: `Detail: ${zone}`,
            prompt: `detailed coverage of ${zone}, keep spatial continuity with the base reference`,
        }
    });
    return [...ENVIRONMENT_COVERAGE_PRESETS, ...zonePrompts];
};

export const normalizeCoverageAngle = (value: unknown, min: number, max: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    return Math.max(min, Math.min(max, value));
};

export const buildEnvironmentCoveragePrompts = async (reference: ReferenceItem): Promise<Array<{
    id: string;
    label: string;
    prompt: string;
    yaw?: number;
    pitch?: number;
}>> => {
    const { storyBible } = projectStore.get();
    const fallback = buildFallbackEnvironmentCoveragePrompts(reference);
    const manualZones = (reference.environmentCoverageZones || [])
        .map(normalizeCoverageZoneLabel)
        .filter(Boolean);
    try {
        const plan = await generateEnvironmentCoveragePlan({
            name: reference.name || 'Environment',
            description: reference.description || '',
            prompt: reference.prompt || '',
            script: storyBible.script || '',
            requiredZones: manualZones,
            maxShots: 8,
        });
        const rawShots = Array.isArray(plan?.shots) ? plan.shots : [];
        const normalized: Array<{ id: string; label: string; prompt: string; yaw?: number; pitch?: number }> = [];
        rawShots.forEach((shot, index) => {
            const prompt = (shot.prompt || '').trim();
            if (!prompt) return;
            const label = (shot.label || '').trim() || `Angle ${index + 1}`;
            const rawId = (shot.id || '').trim().toLowerCase();
            const safeId = (rawId || `env-ai-shot-${index + 1}`)
                .replace(/[^a-z0-9-]+/g, '-')
                .replace(/-{2,}/g, '-')
                .replace(/(^-|-$)/g, '')
                .slice(0, 48) || `env-ai-shot-${index + 1}`;
            const yaw = normalizeCoverageAngle(shot.yaw, -180, 180);
            const pitch = normalizeCoverageAngle(shot.pitch, -60, 60);
            const entry: { id: string; label: string; prompt: string; yaw?: number; pitch?: number } = {
                id: `env-ai-${safeId}`,
                label,
                prompt,
            };
            if (typeof yaw === 'number') entry.yaw = yaw;
            if (typeof pitch === 'number') entry.pitch = pitch;
            normalized.push(entry);
        });

        const withManualCoverage = [...normalized];
        for (const zone of manualZones) {
            const zoneLower = zone.toLowerCase();
            const exists = withManualCoverage.some((item) =>
                `${item.label} ${item.prompt}`.toLowerCase().includes(zoneLower)
            );
            if (!exists) {
                const safeId = zoneLower.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 36) || 'custom-zone';
                withManualCoverage.push({
                    id: `env-zone-${safeId}-${withManualCoverage.length + 1}`,
                    label: `Detail: ${zone}`,
                    prompt: `detailed coverage of ${zone}, keep spatial continuity with the base reference`,
                });
            }
        }

        const deduped: Array<{ id: string; label: string; prompt: string; yaw?: number; pitch?: number }> = [];
        const seen = new Set<string>();
        for (const item of withManualCoverage) {
            const key = `${item.id}|${item.label}|${item.prompt}`.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            deduped.push(item);
        }
        if (deduped.length >= 3) {
            return deduped.slice(0, 10);
        }
    } catch (error) {
        console.warn(`Environment coverage plan fallback for ${reference.name}`, error);
    }
    return fallback;
};

/** One paid view: its text, and the camera preset when the view has one. */
export type AngleJob = { label: string; prompt: string; preset?: { id: string; label: string; prompt?: string; yaw?: number; pitch?: number } };

/** The views "Generate Angles" makes for a reference, before anything is paid (#38). Environments ask the text AI for the list. */
export const planReferenceAngles = async (reference: ReferenceItem): Promise<AngleJob[]> => {
    const stylePrompt = getStylePrompt();
    const asStarted = rememberStart();
    if (!reference.imageUrl) {
        throw new Error(`Add a base image before generating ${reference.type === 'environment' ? 'coverage ' : ''}angles for ${reference.name}.`);
    }
    // Before the text AI is paid for the list.
    assertImageModelCanRun(resolveAngleModel(), angleModelLabel(resolveAngleModel()));
    if (reference.type === 'environment') {
        const coveragePrompts = await buildEnvironmentCoveragePrompts(reference);
        return coveragePrompts.map((preset) => ({
            label: preset.label,
            preset,
            prompt: [
                stylePrompt,
                composeReferencePrompt(reference, { includeCamera: false }),
                typeof preset.yaw === 'number' && typeof preset.pitch === 'number'
                    ? formatCameraAngleHintFromAngles(preset.yaw, preset.pitch)
                    : '',
                preset.prompt,
                'same exact environment identity and layout as base reference',
                'preserve architecture, furniture placement, materials, and lighting logic',
                'cinematic still, only change camera position or focus zone'
            ].filter(Boolean).join('. '),
        }));
    }
    if (!isQwenAngleModel(asStarted(() => resolveAngleModel()))) {
        return PROP_VIEW_PRESETS.map((preset) => ({
            label: preset.label,
            preset,
            prompt: buildAngleEditPrompt({
                cameraHint: formatCameraAngleHintFromAngles(preset.yaw, preset.pitch),
                framing: [
                    `${preset.label.toLowerCase()} view of the same object`,
                    'keep the exact same proportions as the reference',
                    'clean product-style framing',
                ],
                locks: reference.consistencyLocks,
            }),
        }));
    }
    return [{
        label: 'Turntable view',
        prompt: buildAngleEditPrompt({
            cameraHint: formatCameraAngleHint(reference),
            framing: ['multi-angle turntable, keep same subject identity'],
            locks: reference.consistencyLocks,
        }),
    }];
};

export const generateAnglesForReference = async (reference: ReferenceItem, planned?: AngleJob[]) => {
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const sameProject = conceptSessionGuard();
    const jobs = planned ?? await planReferenceAngles(reference);
    const baseImage = await getBase64FromUrl(reference.imageUrl!);
    if (!sameProject()) throw projectSwitched();
    if (jobs.length === 1 && !jobs[0].preset) {
        const images = await asStarted(() => editAngleImages(jobs[0].prompt, baseImage, { numOutputs: 1 }));
        const cropped = await applyCinemascopeCropToImages(images, referenceAspectRatio);
        const finalImage = await finalizeReferenceImage(reference, cropped[0], cropped.map(img => img.url));
        return { finalImage, angleMeta: buildAngleMetaFromUrls(finalImage.multiAngleUrls || cropped.map(img => img.url)) };
    }
    const generated: Array<{ job: AngleJob; image: MediaItem }> = [];
    for (const job of jobs) {
        if (!sameProject()) throw projectSwitched();
        try {
            const [image] = await asStarted(() => editAngleImages(job.prompt, baseImage, { numOutputs: 1 }));
            if (image) generated.push({ job, image });
        } catch (error) {
            console.error(`Angle generation failed for ${reference.name} (${job.label})`, error);
        }
    }
    if (generated.length === 0) {
        throw new Error(reference.type === 'environment'
            ? 'No environment coverage angles were generated. Try again or adjust the base reference.'
            : 'No prop angles were generated. Try another angle model.');
    }
    const cropped = await applyCinemascopeCropToImages(generated.map((item) => item.image), referenceAspectRatio);
    const finalImage = await finalizeReferenceImage(reference, cropped[0], cropped.map((image) => image.url));
    const urls = finalImage.multiAngleUrls || cropped.map((image) => image.url);
    const angleMeta: AngleMetadata[] = generated.flatMap(({ job }, index) => {
        const url = urls[index] || cropped[index]?.url;
        return url ? [{ id: job.preset!.id, angleId: job.preset!.id, label: job.label, yaw: job.preset!.yaw, pitch: job.preset!.pitch, url }] : [];
    });
    return { finalImage, angleMeta };
};

/**
 * Asks before paid angles (#38): one view opens the full review, several open one list with the
 * total. Returns the approved views (the text as approved), or null when cancelled.
 */
/** `refuse`: why the text of a view is not sent, or ''. */
export const reviewAngles = async <T extends { name: string; baseUrl: string; jobs: AngleJob[]; /** Of this one, when they are of several characters. */ refuse?: (text: string) => string }>(items: T[], refuse?: (text: string) => string): Promise<T[] | null> => {
    const { angleImageModel, referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const sameProject = conceptSessionGuard();
    const model = resolveAngleModel();
    assertImageModelCanRun(model, angleModelLabel(model));
    const jobs = items.flatMap((item) => item.jobs.map((job) => ({ item, job })));
    if (jobs.length === 0) return null;
    const refused = jobs.map(({ item, job }) => (item.refuse ?? refuse)?.(job.prompt)).find(Boolean);
    if (refused) throw new Error(refused);
    if (jobs.length === 1) {
        const { item, job } = jobs[0];
        const approved = await reviewDirectImage(editImageReview({
            subject: `${item.name} · ${job.label}`,
            requestedModel: angleImageModel,
            model,
            images: [{ url: item.baseUrl, label: 'Image to turn', purpose: 'The angle is made from it', kind: 'composition' }],
            prompt: () => job.prompt,
            ownText: 'The reference\'s own prompt',
            refuse: item.refuse ?? refuse,
        }));
        return approved ? items.map((entry) => (entry === item ? { ...entry, jobs: [{ ...job, prompt: approved.text }] } : entry)) : null;
    }
    const approved = await reviewGate.askBatch(directImageBatchSummary({
        what: 'angle',
        modelLabel: angleModelLabel(model),
        lines: jobs.map(({ item, job }) => ({ label: `${item.name} · ${job.label}`, price: asStarted(() => projectImagePrice(model, referenceAspectRatio, 1)), text: job.prompt })),
        note: 'Each angle sends one image (the current one of its reference) and its text. For locations, the AI writes the list of views from your script and zones.',
    }), 'image');
    return approved && sameProject() ? items : null;
};

/** Generates and stores angles for one reference; returns how many angles it now has. */
export const generateAndStoreReferenceAngles = async (reference: ReferenceItem, planned?: AngleJob[]) => {
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    setReferences(prev => prev.map(ref => ref.id === reference.id ? { ...ref, isGeneratingAngles: true } : ref));
    try {
        const { finalImage, angleMeta } = await generateAnglesForReference(reference, planned);
        setReferences(prev => prev.map(ref => ref.id === reference.id ? {
            ...ref,
            // The views are stored as views: the main image stays (it was replaced by the first view, #66).
            ...applyReferenceVersion(ref, ref.imageUrl || finalImage.imageUrl, finalImage.multiAngleUrls, ref.imageUrl ? undefined : angleModelLabel(asStarted(() => resolveAngleModel())), angleMeta),
            isGeneratingAngles: false
        } : ref));
        return angleMeta.length;
    } catch (error) {
        setReferences(prev => prev.map(ref => ref.id === reference.id ? { ...ref, isGeneratingAngles: false } : ref));
        throw error;
    }
};

export const handleGenerateReferenceAngles = async (referenceId: string) => {
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    await runPaidImages(`angles:${referenceId}`, async (sameProject) => {
        const reference = references.find(ref => ref.id === referenceId);
        if (!reference) return;
        const setBusy = (busy: boolean) => setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, isGeneratingAngles: busy } : ref));
        setBusy(true);
        try {
            const jobs = await asStarted(() => planReferenceAngles(reference));
            const approved = sameProject() ? await asStarted(() => reviewAngles([{ name: reference.name, baseUrl: reference.imageUrl!, jobs }])) : null;
            if (!approved) { setBusy(false); return; }
            await asStarted(() => generateAndStoreReferenceAngles(reference, approved[0].jobs));
        } catch (error) {
            setBusy(false);
            throw error;
        }
    });
};

export const handleGenerateAllReferenceAngles = async (referenceType: ReferenceItem['type']) => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    await runPaidImages(references.filter((ref) => ref.type === referenceType).map((ref) => `angles:${ref.id}`), async (sameProject) => {
        const refsOfType = references.filter(ref => ref.type === referenceType);
        if (refsOfType.length === 0) {
            setError(`No ${referenceType} references available to generate angles.`);
            return;
        }
        const withImage = refsOfType.filter((reference) => reference.imageUrl);
        if (withImage.length === 0) {
            setError(`Add a base image to a ${referenceType} reference before generating angles.`);
            return;
        }
        let approved: Array<{ name: string; baseUrl: string; jobs: AngleJob[]; reference: ReferenceItem }> | null = null;
        setIsLoading(`Planning angles for all ${referenceType} references...`);
        try {
            const items: Array<{ name: string; baseUrl: string; jobs: AngleJob[]; reference: ReferenceItem }> = [];
            for (const reference of withImage) {
                items.push({ name: reference.name, baseUrl: reference.imageUrl!, jobs: await asStarted(() => planReferenceAngles(reference)), reference });
                if (!sameProject()) return;
            }
            // The window opens over a page that is not covered by the loading message.
            setIsLoading(false);
            approved = await asStarted(() => reviewAngles(items));
        } catch (error) {
            if (sameProject()) setIsLoading(false);
            throw error;
        }
        if (!approved) return;
        setIsLoading(`Generating angles for all ${referenceType} references with ${angleModelLabel(asStarted(() => resolveAngleModel()))}...`);
        for (const { reference, jobs } of approved) {
            if (!sameProject()) break;
            try {
                await asStarted(() => generateAndStoreReferenceAngles(reference, jobs));
            } catch (error) {
                console.error(`Angle generation failed for ${reference.name}`, error);
            }
        }
        if (sameProject()) setIsLoading(false);
    });
};

export const setAngleImageModel = (model: AngleImageModel) => {
    setAngleImageModelState(model);
    try {
        localStorage.setItem(ANGLE_MODEL_STORAGE_KEY, model);
    } catch {
        /* storage unavailable */
    }
};

export const resolveAngleModel = (): Exclude<AngleImageModel, 'same'> =>
    {
    const { angleImageModel, referenceImageModel } = hub.get();
    return angleImageModel === 'same' ? angleModelForImageModel(referenceImageModel) : angleImageModel;
};

/** Of one view: it sends one image. */
export const getAnglePrice = () => projectImagePrice(resolveAngleModel(), hub.get().referenceAspectRatio, 1);

export const getAngleSameLabel = derived(() => `Same as image model (${angleModelLabel(angleModelForImageModel(hub.get().referenceImageModel))})`);
