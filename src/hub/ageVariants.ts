import { swimwearProblem } from '../utils/characterAge';
import type { CharacterAgeVariant, ReferenceItem } from '../types';
import { directImageBatchSummary } from '../utils/directImageReview';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { planReferenceRender } from './referenceRender.ts';
import { composeReferencePrompt, resolveBaseReferenceMode } from './prompts/references.ts';
import { hub } from './state.ts';
import { getStylePrompt } from './personas.ts';
import { rememberStart } from '../state/store.ts';
import { reviewDirectImage, runPaidImages } from './paidImages.ts';
import { handleError, setError } from './status.ts';
import { stabilizeReferenceImageUrl } from './images.ts';
import { projectStore } from '../project/session.ts';
import { reviewGate } from './reviewGate.ts';
import { projectImagePrice } from './referenceModels.ts';

export const AGE_PRESETS: Array<{ label: string; age: number }> = [
    { label: 'Child', age: 8 }, { label: 'Teen', age: 15 }, { label: 'Young adult', age: 24 }, { label: 'Adult', age: 40 }, { label: 'Middle-aged', age: 55 }, { label: 'Senior', age: 72 },
];

export const addAgeVariant = (referenceId: string, age: number, label?: string) => {
    const setReferences = getSessionWriters().setReferences;
    const safeAge = Math.max(1, Math.min(110, Math.round(age)));
    const preset = AGE_PRESETS.find((entry) => entry.age === safeAge);
    const variant: CharacterAgeVariant = { id: `age-${Date.now()}-${safeAge}`, label: label || preset?.label || `Age ${safeAge}`, age: safeAge, imageUrl: null };
    setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, ageVariants: [...(ref.ageVariants || []), variant].sort((a, b) => a.age - b.age) } : ref));
    return variant.id;
};

export const removeAgeVariant = (referenceId: string, variantId: string) => {
    const setReferences = getSessionWriters().setReferences;
    setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, ageVariants: (ref.ageVariants || []).filter((v) => v.id !== variantId) } : ref));
};

export const setAgeVariantState = (referenceId: string, variantId: string, updates: Partial<CharacterAgeVariant>) => {
    const setReferences = getSessionWriters().setReferences;
    setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, ageVariants: (ref.ageVariants || []).map((v) => v.id === variantId ? { ...v, ...updates } : v) } : ref));
};

/** Renders the character at another age from the base reference: same identity, same studio setup, age-appropriate everything else. */
export const planAgeVariant = (reference: ReferenceItem, variant: CharacterAgeVariant) => {
    const { referenceAspectRatio } = hub.get();
    const stylePrompt = getStylePrompt();
    const baseAge = reference.baseAge ? ` (the reference shows them at about ${reference.baseAge})` : '';
    const minor = !(variant.age >= 18); // also an age that is none
    const wardrobe = minor
        ? 'fully dressed in simple age-appropriate everyday clothing'
        : resolveBaseReferenceMode(reference) === 'outfit' ? 'wearing the same outfit as the reference, adjusted to fit' : 'wearing the same plain neutral base layer as the reference';
    const agePrompt = [
        stylePrompt,
        composeReferencePrompt(reference),
        `The exact same person as in the reference image${baseAge}, now ${variant.age} years old`,
        'Identical identity: same eye colour, bone structure, skin tone, distinctive marks and hair colour, aged naturally — face, hair, skin texture, build and posture appropriate for that age',
        wardrobe,
        'same studio setup, seamless plain white backdrop, same framing and full-body T-pose as the reference',
    ].filter(Boolean).join('. ');
    return planReferenceRender({
        subject: `${reference.name || 'Character'} · ${variant.age} years old`,
        prompt: () => agePrompt,
        aspectRatio: referenceAspectRatio,
        base: { url: reference.imageUrl!, label: 'Base reference', purpose: 'The person', fixed: true },
        ownText: 'The character\'s own prompt',
        // Its own words may dress the adult; at this age they are another matter.
        refuse: (text) => (minor ? swimwearProblem(reference, text, true) : swimwearProblem(reference, text)),
        lockedText: minor ? 'This text cannot be edited: for a minor, the line about being fully dressed always goes.' : undefined,
    });
};

export const generateAgeVariant = (referenceId: string, variantId: string) => runPaidImages(`age:${variantId}`, () => makeAgeVariant(referenceId, variantId));

/** Its caller holds `age:<variant>`. */
const makeAgeVariant = async (referenceId: string, variantId: string, approvedPlan?: ReturnType<typeof planReferenceRender>) => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    const reference = references.find(ref => ref.id === referenceId);
    const variant = reference?.ageVariants?.find((v) => v.id === variantId);
    if (!reference || !variant) return;
    if (!reference.imageUrl) { setError(`Generate a base reference for ${reference.name} first — ages are derived from it.`); return; }
    asStarted(() => setAgeVariantState(referenceId, variantId, { isGenerating: true }));
    try {
        const plan = approvedPlan ?? asStarted(() => planAgeVariant(reference, variant));
        const approved = approvedPlan
            ? { text: plan.request.prompt, excluded: [] }
            : await asStarted(() => reviewDirectImage(plan.request));
        if (!approved) { asStarted(() => setAgeVariantState(referenceId, variantId, { isGenerating: false })); return; }
        const image = await plan.render(approved);
        const stableUrl = await stabilizeReferenceImageUrl(reference, image.url);
        const extra = (image.imageVersions || []).filter((url) => url && url !== image.url);
        asStarted(() => setAgeVariantState(referenceId, variantId, { imageUrl: stableUrl, imageVersions: [stableUrl, ...extra], isGenerating: false, generatedBy: plan.request.modelLabel }));
    } catch (error) {
        asStarted(() => setAgeVariantState(referenceId, variantId, { isGenerating: false }));
        throw error;
    }
};

export const generateAllAgeVariants = async (referenceId: string) => {
    const { references } = projectStore.get();
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const reference = references.find(ref => ref.id === referenceId);
    const pending = (reference?.ageVariants || []).filter((variant) => !variant.imageUrl && !variant.isGenerating);
    await runPaidImages([`ages:${referenceId}`, ...pending.map(({ id }) => `age:${id}`)], async (sameProject) => {
        if (!reference?.imageUrl || pending.length === 0) return;
        if (pending.length === 1) { await makeAgeVariant(referenceId, pending[0].id); return; }
        const plans = pending.map((variant) => ({ variant, plan: asStarted(() => planAgeVariant(reference, variant)) }));
        const problem = plans.map(({ plan }) => plan.request.problemFor?.([], plan.request.prompt)).find(Boolean);
        if (problem) throw new Error(problem);
        const approved = await reviewGate.askBatch(directImageBatchSummary({
            what: 'age image',
            modelLabel: [...new Set(plans.map(({ plan }) => plan.request.modelLabel))].join(', '),
            lines: plans.map(({ variant, plan }) => ({
                label: `${reference.name || 'Character'} · ${variant.age} years old`,
                price: asStarted(() => projectImagePrice(plan.request.model, referenceAspectRatio, plan.request.sentFor!([]).length)),
                text: plan.request.prompt,
            })),
            warnings: [...new Set(plans.flatMap(({ plan }) => plan.request.notes.filter((note) => note.includes('reads only the text'))))],
            note: ['Each age is made from the base reference, with the project\'s style images when the model takes them. Use Generate on a single age to review and change what it sends.',
                ...new Set(plans.flatMap(({ plan }) => plan.request.notes.filter((note) => !note.includes('reads only the text'))))].join(' '),
        }), 'image');
        if (!approved) return;
        for (const { variant, plan } of plans) {
            if (!sameProject()) return;
            // Removed or made on its own meanwhile: not paid.
            const now = projectStore.now().references.find((ref) => ref.id === referenceId)?.ageVariants?.find((entry) => entry.id === variant.id);
            if (!now || now.imageUrl) continue;
            try {
                await asStarted(() => makeAgeVariant(referenceId, variant.id, plan));
            } catch (error) {
                if (!sameProject()) throw error;
                handleError(error); // the others are still made
            }
        }
    });
};
