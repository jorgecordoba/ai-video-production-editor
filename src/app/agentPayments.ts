import { getStudioAgentCapability } from '../services/studioAutomationService';
import { allowAddresses } from '../services/addressConsent.ts';
import { allowServedFiles } from '../services/localAgentsService.ts';
import { askToPay } from '../services/paidConsent.ts';
import { describeAgentTool, findReference, outfitsToRender, PROJECT_AGENT_TOOL_DECLARATIONS } from '../services/projectAgentTools';
import { quotedName } from '../utils/quotedName.ts';
import { filmingBatchSummary } from '../utils/filmingReview';
import { MATCHING_NOTE, filmingLine, filmingQuote, isMatching, shotFilmingBlocker } from '../hub/filmBatch.ts';
import { findEnvironmentTargets, getModelsTool, getStoryboardOptionsTool } from '../hub/automation.ts';
import { resolveAngleModel } from '../hub/angles.ts';
import { alignShotToConcept } from '../hub/conceptMatch.ts';
import { viewsMadeHere } from '../hub/continuity.ts';
import { chosenCreatureModels } from '../hub/characterSheets.ts';
import { ANGLE_MODEL_OPTIONS, OUTFIT_MODEL_OPTIONS, outfitModelForImageModel, REFERENCE_MODEL_LABELS, STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS } from '../hub/models.ts';
import { resolveOutfitModel } from '../hub/outfits.ts';
import type { AspectRatioOption } from '../hub/types.ts';
import { assertSheetModel, sheetInputs, sheetModelOf } from '../hub/sheetModels.ts';
import { getAgentConceptFallbackModel, isReferenceModelBaseImageOnly, projectImagePrice } from '../hub/referenceModels.ts';
import { hub } from '../hub/state.ts';
import { resolveShotCharacterViews, resolveShotFilmingReferences } from '../hub/wardrobe.ts';
import { getProjectSession, projectStore } from '../project/session.ts';
import { askWithQuote, checkedArgs } from '../mcp/paidGuard.ts';
import { getAssistantTools } from './assistantTools.ts';
import { buildStudioAgentProjectRunTask } from '../services/studioAgentTaskService.ts';
import { approveStudioAgentAction, describeStepRef, findIncompleteStudioAgentTask, studioAgent } from './studioAgent.ts';
import { getProjectName } from './access.ts';
import { fileAddress } from '../utils/fileUrl.ts';
import { resolveAssistantImageUrl } from './assistantContext.ts';
import { isReplicateGoogleProvider } from '../services/googleModelProvider.ts';
import { imagePrice } from '../utils/imagePrices.ts';
import { MOST_TAKES_COMPARED, shotTakes } from '../utils/videoReview.ts';
import { latest } from '../state/store.ts';
import { app } from './appState.ts';
import type { ShotPrompt, StudioAgentCapabilityId } from '../types';
import type { AskBeforePaid, PaidQuote, ToolCaller } from '../mcp/toolModules';
import { aiToolExecutor } from './assistantActions.ts';

/**
 * What an agent may do without the user being asked about money (#153): these send nothing to a provider that bills. Any
 * other tool of the assistant and of the project asks, also a new one that nobody put here. Those of src/mcp say it
 * themselves (`cost: 'paid'`).
 */
export const FREE_TOOLS: ReadonlySet<string> = new Set([
    'navigateWorkspace', 'openSettings', 'openProjectPicker', 'toggleSnapping', 'splitClipAtPlayhead', 'addTrack',
    'getStudioAgentStatus', 'studioAgentNavigateWorkspace', 'studioAgentSetProjectPhase', 'studioAgentApplyDirectorTreatment', 'studioAgentSelectTimelineClip', 'rejectStudioAgentAction',
    'getApiSetupStatus', 'openApiProviderWebsite', 'runSetupCheck',
    'project_get_overview', 'project_get_story', 'project_update_story', 'project_update_world', // refused, so nothing is paid
    'project_list_references', 'project_upsert_reference', 'project_delete_reference',
    'project_list_shots', 'project_upsert_shots', 'project_delete_shots', 'project_view_image', 'project_open_phase', 'project_save', 'project_save_as', 'project_open', 'project_new',
    'project_list_outfit_models', 'project_set_outfit_model', 'project_upsert_outfits', 'project_director_guide', 'project_director_scenes', 'project_director_write_scene', 'project_director_review',
    'project_list_models', 'project_set_models', 'project_video_prompt_guide', 'project_set_video_prompts', 'project_cancel_job', 'project_job_status', 'project_renumber_shots',
]);

export const isPaidTool = (name: string, args: Record<string, unknown> = {}) => !FREE_TOOLS.has(name) && !(name === 'project_generate' && args.task === 'apply_director_treatment');

const CREATURE_STEPS = ['claySheet', 'face', 'materials', 'combine'];
const MOST_LINES = 12;
const MOST_LETTERS = 300;
const short = (text: string) => (text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}…` : text);
/** What the agent sent, a line each, but not what only says that it wants to. */
const argumentLines = (args: Record<string, unknown>) => Object.entries(args)
    .filter(([name, value]) => !['confirm', 'wait', 'background'].includes(name) && value !== undefined && value !== '')
    .map(([name, value]) => `${name}: ${short((typeof value === 'string' ? value : JSON.stringify(value)).replace(/\s+/g, ' '))}`);
const firstLines = (lines: string[]) => (lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `…and ${lines.length - MOST_LINES} more`] : lines);

type Declared = { name?: string; parameters?: Parameters<typeof checkedArgs>[1] };
const declared = new Map<string, Declared>();
const parametersOf = (name: string) => {
    if (!declared.size) for (const tool of [...getAssistantTools(), ...PROJECT_AGENT_TOOL_DECLARATIONS] as Declared[]) declared.set(tool.name!, tool);
    return declared.get(name)?.parameters;
};

/** Which shots a tool films or draws. A batch takes the ones that its own button would. */
const shotsOf = (args: Record<string, unknown>, isReady: (shot: ShotPrompt) => boolean) => {
    const { shotPrompts } = projectStore.now();
    const numbers = args.shots as number[] | undefined;
    if (numbers) return [...new Set(numbers)].flatMap((number) => shotPrompts.find((shot) => shot.shot === number) ?? []);
    return shotPrompts.filter(isReady).slice(0, args.limit as number | undefined);
};
const shotsToFilm = (args: Record<string, unknown>) => {
    const shots = shotsOf(args, (shot) => (args.limit === undefined || Boolean(shot.imageUrl || shot.startFrameUrl)) && !shot.videoUrl);
    return args.shots ? shots : shots.filter((shot) => !shotFilmingBlocker(shot));
};
const shotsToDraw = (args: Record<string, unknown>) => shotsOf(args, (shot) => !shot.imageUrl && !shot.isGenerating);
const imageSettings = (args: Record<string, unknown>) => {
    const { image, aspectRatio } = getModelsTool();
    return { id: (args.model as string | undefined) || image.current, aspect: aspectRatio?.current ?? '16:9', isRefined: (args.autoRefine as boolean | undefined) ?? getStoryboardOptionsTool().autoRefine };
};
const isFilming = (name: string, args: Record<string, unknown>) => name === 'project_generate_shot_videos' || name === 'studioAgentGenerateStoryboardVideos' || args.task === 'storyboard_videos';
const isDrawing = (name: string, args: Record<string, unknown>) => name === 'project_generate_shot_images' || name === 'studioAgentGenerateStoryboardImages' || args.task === 'storyboard_images';

/** A step of the assistant's runs, as the tool that does the same. */
const TOOL_OF_STEP: Partial<Record<StudioAgentCapabilityId, string>> = { generate_storyboard_images: 'studioAgentGenerateStoryboardImages', generate_storyboard_videos: 'studioAgentGenerateStoryboardVideos', generate_project_concepts: 'studioAgentGenerateProjectConcepts', generate_environment_angles: 'studioAgentGenerateEnvironmentAngles' };
const stepQuote = (id: StudioAgentCapabilityId, input: Record<string, unknown> = {}): PaidQuote => {
    const { details = [], price } = projectQuote(TOOL_OF_STEP[id] ?? id, input);
    return { details: [getStudioAgentCapability(id)?.title ?? id, ...details], price };
};
/** A step: its price first, which a long text cannot push out, then what it would make now and with which model. */
const stepLines = (id: StudioAgentCapabilityId, input: Record<string, unknown> = {}) => {
    const { details: [title, ...details] = [], price } = stepQuote(id, input);
    return [`- ${title}. ${FREE_STEPS.has(id) ? 'Nothing is paid' : `Price: ${price ?? 'not known here'}`}`, ...details.map((line) => `· ${line}`)];
};
/** Null when the question cannot show all of it: then the step asks for itself. */
describeStepRef.current = (id, input) => {
    const lines = stepLines(id, input);
    return lines.some((line) => line.length > MOST_LETTERS) ? null : `${getProjectSession()} ${lines.join('\n')}`;
};
const stepsLeft = (taskId: string, except?: string) => (app.now().studioAgentTasks.find(({ id }) => id === taskId)?.steps ?? [])
    .filter(({ status, capabilityId }) => status !== 'completed' && capabilityId !== except)
    .flatMap(({ title, capabilityId, input }) => (capabilityId ? stepLines(capabilityId, input ?? {}) : [`- ${title}`]));
const ASKS_AGAIN = 'A step asks again when its shots, its model or its price are not these any more, or when a line here is cut.';
/** The steps of a whole run, as the tool would plan them. */
const stepsOfRun = (args: Record<string, unknown>) => {
    try {
        return buildStudioAgentProjectRunTask({ ...args, scriptExists: Boolean((projectStore.now().storyBible.script || '').trim()) } as Parameters<typeof buildStudioAgentProjectRunTask>[0]).steps;
    } catch { return []; /* the tool says why */ }
};
const needsYes = (id: StudioAgentCapabilityId) => getStudioAgentCapability(id)?.policy === 'approval_required';

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);
const labelOf = (id: string) => getModelsTool().image.options.find((option) => option.id === id)?.label
    ?? [...OUTFIT_MODEL_OPTIONS, ...ANGLE_MODEL_OPTIONS].find((option) => option.id === id)?.label ?? REFERENCE_MODEL_LABELS[id as never] ?? id;
/** Before the question: a model that does not exist would put words of the agent in it. */
const assertModelIsKnown = (name: string, args: Record<string, unknown>) => {
    const asked = text(args.model);
    if (!asked) return;
    const { image, video } = getModelsTool();
    const known = isFilming(name, args) ? video.options.map(({ id }) => id)
        : ['same', 'project', ...image.options.map(({ id }) => id), ...Object.keys(REFERENCE_MODEL_LABELS), ...[...OUTFIT_MODEL_OPTIONS, ...ANGLE_MODEL_OPTIONS].map(({ id }) => id as string)];
    if (!known.includes(asked)) throw new Error(`${name}: there is no model "${asked.slice(0, 60)}". Nothing was paid. See project_list_models.`);
};
const CANNOT_RUN = 'a model that cannot run now';
type ImageWork = { what: string; model: string; /** Unknown when the work itself decides how many. */ count?: number; /** When it is not the one of the project. */ aspect?: AspectRatioOption; references?: number };
/**
 * The images of a tool that draws no shots, each with the model that really makes it: outfits, angles, sheets and
 * creatures have their own, not the one of the concepts (#156). Undefined for any other tool.
 */
const imagesToMake = (name: string, args: Record<string, unknown>): ImageWork[] | undefined => {
    const { references } = projectStore.now();
    const { referenceImageModel, sheetImageModel } = hub.now();
    const named = (type?: string) => findReference(references, { id: text(args.referenceId), name: text(args.referenceName), type });
    if (name === 'project_generate_outfits' || name === 'project_plan_outfits') {
        const chosen = name === 'project_generate_outfits' ? text(args.model) : undefined;
        const model = chosen === 'same' ? outfitModelForImageModel(referenceImageModel) : chosen ?? resolveOutfitModel();
        if (name === 'project_plan_outfits') return [{ what: `Up to ${Math.max(1, Math.min((args.count as number | undefined) ?? 4, 8))} outfits`, model }];
        const outfits = outfitsToRender(named('character'), args);
        return [{ what: `${outfits.length} outfit${outfits.length === 1 ? '' : 's'}${outfits.length ? `: ${outfits.map((outfit) => quotedName(outfit.name)).join(', ')}` : ''}`, model, count: outfits.length }];
    }
    if (name === 'project_generate_reference_angle') return [{ what: '1 angle', model: resolveAngleModel(), count: 1 }];
    if (name === 'studioAgentGenerateEnvironmentAngles' || args.task === 'environment_angles') {
        let places: string[] = [];
        try { places = findEnvironmentTargets(text(args.environmentName)).map((place) => quotedName(place.name)); } catch { /* the tool says why */ }
        return [{ what: `Several views of ${places.length} location${places.length === 1 ? '' : 's'}${places.length ? `: ${places.join(', ')}` : ''}`, model: resolveAngleModel() }];
    }
    if (name === 'project_generate_character_sheet') {
        const character = named('character');
        const chosen = text(args.model) ?? sheetImageModel;
        if (!character) return [{ what: '1 character sheet', model: chosen === 'project' ? referenceImageModel : chosen, count: 1 }];
        const base = character.imageUrl || undefined;
        const model = assertSheetModel(sheetModelOf(character, chosen), Boolean(base));
        return [{ what: '1 character sheet', model, count: 1, aspect: '16:9', references: sheetInputs(model, base).length }];
    }
    if (name === 'project_creature_workshop') {
        const models = chosenCreatureModels();
        const steps = Array.isArray(args.steps) && args.steps.length ? args.steps as string[] : CREATURE_STEPS;
        const materials = (Array.isArray(args.materials) ? args.materials : named('character')?.creature?.materials ?? []).length;
        return steps.flatMap((step): ImageWork[] => {
            if (step === 'materials') return materials ? [{ what: `${materials} material${materials === 1 ? '' : 's'}`, model: models.photo, count: materials }] : [];
            const what = new Map([['clay', 'Clay bust'], ['claySheet', 'Clay turnaround'], ['face', 'Face'], ['combine', 'Combined picture']]).get(step);
            const isClay = step === 'clay' || step === 'claySheet';
            const model = step === 'face' ? models.photo : step === 'combine' ? models.combine : models.clay ?? CANNOT_RUN;
            return what ? [{ what, model, count: 1, ...(isClay && models.clay ? { aspect: step === 'clay' ? '3:4' : '16:9' } : {}) }] : [];
        });
    }
    if (name === 'studioAgentGenerateProjectConcepts' || args.task === 'concepts') {
        const model = isReferenceModelBaseImageOnly(referenceImageModel) ? getAgentConceptFallbackModel() : referenceImageModel;
        const left = references.slice(0, args.limit as number | undefined).filter((reference) => !reference.imageUrl);
        return [references.length ? { what: `${left.length} concept image${left.length === 1 ? '' : 's'}`, model, count: left.length } : { what: 'A concept image for each character, place and object of the script', model }];
    }
    if (name === 'project_generate_reference_image') return [{ what: '1 reference image', model: text(args.model) ?? referenceImageModel, count: 1 }];
    return undefined;
};
const imagesQuote = (args: Record<string, unknown>, images: ImageWork[]): PaidQuote => {
    const aspect = getModelsTool().aspectRatio?.current ?? '16:9';
    const each = images.map((image) => projectImagePrice(image.model, image.aspect ?? aspect as never, image.references ?? 0)?.usd);
    const isCounted = images.some(({ count }) => count) && images.every(({ count }, index) => count !== undefined && typeof each[index] === 'number');
    const total = images.reduce((sum, { count = 0 }, index) => sum + count * (each[index] ?? 0), 0);
    return {
        // The model first: a long name of the project cannot push it out of the question.
        details: [...images.map(({ what, model }) => `Model: ${labelOf(model)}. ${what}`), ...firstLines(argumentLines(args).filter((line) => !line.startsWith('model: ')))],
        price: isCounted ? `from US$ ${total.toFixed(2)} (reference images can add to it)` : images.length === 1 && each[0] ? `from US$ ${each[0].toFixed(3)} for each image` : null,
    };
};

/** What these do to one picture, and the model that does it (studioAgent.ts). Without an address it is the one on screen, so the question names it. */
const PICTURE_TOOLS: Readonly<Record<string, { model: string; price: () => number | null | undefined }>> = {
    studioAgentAnalyzeImage: { model: 'Gemini Flash', price: () => null },
    studioAgentEditImage: { model: 'Nano Banana 2', price: () => imagePrice('nano', { imageSize: '1K', aspectRatio: '16:9', images: 1 })?.usd },
    studioAgentRelightImage: { model: 'Gemini 3 Pro Image', price: () => imagePrice('gemini-pro', { imageSize: '2K', aspectRatio: '16:9', images: 1, host: isReplicateGoogleProvider() ? 'replicate' : undefined })?.usd },
};
const pictureOf = (name: string, args: Record<string, unknown>) => (Object.hasOwn(PICTURE_TOOLS, name) ? resolveAssistantImageUrl(text(args.imageUrl)) ?? undefined : undefined);
const pictureQuote = (name: string, args: Record<string, unknown>): PaidQuote => {
    const { model, price } = PICTURE_TOOLS[name];
    const usd = price();
    const picture = pictureOf(name, args);
    return { details: [`Model: ${model}. Picture: ${picture?.label ?? 'none selected'}`, ...firstLines(argumentLines(args))], price: usd ? `from US$ ${usd.toFixed(3)} for the image` : null };
};
/** Each take that is watched is a paid request, and so is their comparison. */
const reviewQuote = (args: Record<string, unknown>): PaidQuote => {
    const numbers = new Set(args.shots as number[] | undefined);
    const calls = projectStore.now().shotPrompts.filter(({ shot }) => numbers.has(shot)).reduce((sum, shot) => {
        const takes = Math.min(shotTakes(shot).length, args.compareVersions === true ? MOST_TAKES_COMPARED : 1);
        return sum + takes + (takes > 1 ? 1 : 0);
    }, 0);
    return { details: [`Gemini watches the takes: up to ${calls} paid request${calls === 1 ? '' : 's'}`, `Shots: ${firstLines([...numbers].map(String)).join(', ')}`, ...(args.compareVersions === true ? ['Compare takes: yes'] : []), ...firstLines(argumentLines({ ...args, shots: undefined, compareVersions: undefined }))], price: null };
};

/** The shots, the model and the price, for the tools that say which ones they are. */
const projectQuote = (name: string, args: Record<string, unknown>): PaidQuote => {
    if (isFilming(name, args)) {
        const summary = filmingBatchSummary(filmingQuote(shotsToFilm(args), args.model as string | undefined), 0);
        return { details: [summary.headline, ...firstLines(summary.lines), ...(isMatching() ? [MATCHING_NOTE] : []), ...(hub.now().useFilmingContinuityAutoRefine ? ['Continuity auto-refine is on: it can film each shot again, and each take is paid.'] : [])], price: summary.cost };
    }
    if (isDrawing(name, args)) {
        const { id, aspect, isRefined } = imageSettings(args);
        const shots = shotsToDraw(args);
        const each = projectImagePrice(id, aspect as never, 0)?.usd;
        return {
            details: [`${shots.length} frame${shots.length === 1 ? '' : 's'}${shots.length ? `: shot ${firstLines(shots.map(({ shot }) => String(shot))).join(', ')}` : ''}`, `Model: ${labelOf(id)}`,
                // Also where the price is not known.
                ...(isRefined ? [`Auto-retry on drift is on: up to ${STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS + 1} paid images for each shot.`] : [])],
            price: each && !shots.length ? `US$ ${each.toFixed(3)} for each image; how many is not known yet` : each ? `from US$ ${(each * shots.length).toFixed(2)} (US$ ${each.toFixed(3)} each; reference images can add to it)${isRefined ? `. With the retries, up to ${STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS + 1} times that` : ''}` : null,
        };
    }
    if (name === 'approveStudioAgentAction') {
        const pending = studioAgent.getState().pendingApproval;
        if (!pending) return { details: ['Nothing waits for a yes now.'] }; // it was answered during the question
        const next = stepQuote(pending.capabilityId, pending.input);
        // The yes to one step is also for the rest of its run (approveStudioAgentAction).
        const rest = pending.taskId ? stepsLeft(pending.taskId, pending.capabilityId) : [];
        return { details: [...next.details!, ...(rest.length ? ['This yes is also for the rest of the run:', ...rest, ASKS_AGAIN] : [])], price: rest.length ? [next.price, 'and what the other steps cost'].filter(Boolean).join(' ') : next.price };
    }
    if (name === 'studioAgentResumeTaskQueue') {
        const task = findIncompleteStudioAgentTask();
        return { details: task ? [`The run "${short(task.title)}" goes on:`, ...stepsLeft(task.id)] : ['No run waits.'] };
    }
    if (name === 'studioAgentRunProjectWorkflow') {
        const steps = stepsOfRun(args).flatMap(({ capabilityId, input }) => (capabilityId ? [{ capabilityId, input }] : []));
        const [now, later] = [false, true].map((isLater) => steps.filter(({ capabilityId }) => needsYes(capabilityId) === isLater).flatMap(({ capabilityId, input }) => stepLines(capabilityId, input)));
        return { details: steps.length ? ['This yes is for:', ...now, 'These ask again before they start:', ...later] : firstLines(argumentLines(args)) };
    }
    if (Object.hasOwn(PICTURE_TOOLS, name)) return pictureQuote(name, args);
    if (name === 'project_review_videos') return reviewQuote(args);
    const images = imagesToMake(name, args);
    return images ? imagesQuote(args, images) : { details: firstLines(argumentLines(args)) };
};

/** What a shot asks the model for. Not its addresses, which a save changes, nor what the app writes in it by itself. */
const wordsOf = (shot: ShotPrompt | undefined) => shot && JSON.stringify([shot.prompt, shot.motionPrompt, shot.filmingContinuityRefinedPrompt, shot.description, shot.characters, shot.environment, shot.voiceoverText].map((value) => value ?? ''));
/** The pictures of the cast, places and props that the app sends with a shot: its own list, or those of Concept. */
const referencesSent = (shot: ShotPrompt) => latest(() => resolveShotFilmingReferences(shot)).map(({ url }) => url);
const addressesOf = (urls: Array<string | null | undefined>) => urls.map((url) => fileAddress(url ?? ''));
/** The files that a take is made from, whatever address the app gives them now. */
const filesOfTake = (shot: ShotPrompt | undefined) => (shot ? addressesOf([shot.imageUrl, shot.startFrameUrl, shot.endFrameUrl, shot.motionReferenceUrl, shot.voiceoverUrl, ...referencesSent(shot), ...[...(shot.contextReferences ?? []), ...(shot.burstFrame?.references ?? [])].map(({ imageUrl }) => imageUrl)]) : []);
/** The same for a storyboard image, which is not made from the one it has. */
const filesOfImage = (shot: ShotPrompt | undefined) => (shot ? addressesOf([...referencesSent(shot), ...latest(() => resolveShotCharacterViews(alignShotToConcept(shot, projectStore.get().references))).map(({ url }) => url), ...(shot.contextReferences ?? []).map(({ imageUrl }) => imageUrl)]) : []);
/** Another file in the place of one, or one more. A save leaves these addresses as they are, so any other one is a change. */
const isSwapped = (before: string[], now: string[]) => before.length !== now.length || before.some((file, index) => file !== now[index]);
/** The place that each of its pictures is of, as it is now. */
const placesNow = () => new Map(projectStore.now().references.filter(({ type }) => type === 'environment').flatMap(({ id, imageUrl, multiAngleUrls = [] }) => [imageUrl, ...multiAngleUrls].map((url) => [fileAddress(url ?? ''), id] as const)));
/** The same for images: the review of one can make a view of a place, which the next ones use in place of its other picture. `places`: at the yes. */
const isImageSwapped = (before: string[], now: string[], places: Map<string, string>) => {
    if (!isSwapped(before, now)) return false;
    const ofBefore = new Set(before.flatMap((file) => places.get(file) ?? []));
    const viewed = new Set(now.flatMap((file) => { const place = viewsMadeHere.get(file); return !before.includes(file) && place && ofBefore.has(place) ? [place] : []; }));
    return now.some((file) => !before.includes(file) && !viewed.has(viewsMadeHere.get(file) ?? '')) || before.some((file) => !now.includes(file) && !viewed.has(places.get(file) ?? ''));
};
/**
 * For work of several shots after the yes: false when a shot would now be made with another model or settings than those
 * the user read, or in another project, because something changed them meanwhile.
 */
const approvedShots = (name: string, args: Record<string, unknown>) => {
    const project = getProjectSession();
    const isHere = () => getProjectSession() === project;
    if (isFilming(name, args)) {
        const line = (shot: ShotPrompt | undefined, model?: string) => (shot ? `${JSON.stringify(filmingLine(shot, model))} ${wordsOf(shot)}` : '');
        const lines = new Map(shotsOf(args, () => true).map((shot) => [shot.shot, line(shot, args.model as string | undefined)]));
        const files = new Map(shotsOf(args, () => true).map((shot) => [shot.shot, filesOfTake(shot)]));
        return (number: unknown) => {
            const shot = projectStore.now().shotPrompts.find((one) => one.shot === number);
            return isHere() && lines.get(number as number) === line(shot) && !isSwapped(files.get(number as number) ?? [], filesOfTake(shot));
        };
    }
    if (isDrawing(name, args)) {
        const settings = JSON.stringify(imageSettings(args));
        const words = new Map(projectStore.now().shotPrompts.map((shot) => [shot.shot, wordsOf(shot)]));
        const files = new Map(projectStore.now().shotPrompts.map((shot) => [shot.shot, filesOfImage(shot)]));
        const places = placesNow();
        return (number: unknown) => {
            const shot = projectStore.now().shotPrompts.find((one) => one.shot === number);
            return isHere() && JSON.stringify(imageSettings({})) === settings && words.get(number as number) === wordsOf(shot) && !isImageSwapped(files.get(number as number) ?? [], filesOfImage(shot), places);
        };
    }
    if (name === 'studioAgentRunProjectWorkflow' || name === 'studioAgentResumeTaskQueue') {
        // The shots and references can come from an earlier step; the model that makes their images is what the user read.
        const models = (id: StudioAgentCapabilityId, input: Record<string, unknown>) => {
            const tool = TOOL_OF_STEP[id] ?? id;
            return JSON.stringify(isDrawing(tool, input) ? imageSettings(input) : isFilming(tool, input) ? getModelsTool().video.current : (imagesToMake(tool, input) ?? []).map(({ model, aspect }) => [model, aspect]));
        };
        const ids: StudioAgentCapabilityId[] = ['generate_project_concepts', 'generate_environment_angles', 'generate_storyboard_images', 'generate_storyboard_videos'];
        const agreed = new Map(ids.map((id) => [id, models(id, {})]));
        return (id: unknown, input: unknown) => isHere() && (!agreed.has(id as StudioAgentCapabilityId) || agreed.get(id as StudioAgentCapabilityId) === models(id as StudioAgentCapabilityId, input as Record<string, unknown>));
    }
    if (name === 'project_generate_outfits') {
        // The tool sets the model that was asked for, so the one of the app is read each time.
        const model = imagesToMake(name, args)![0].model;
        const line = (id: unknown) => JSON.stringify(projectStore.now().references.flatMap((reference) => (reference.outfits ?? []).filter((outfit) => outfit.id === id).map(({ name: title, prompt, description }) => [title, prompt, description])));
        const lines = new Map(projectStore.now().references.flatMap((reference) => (reference.outfits ?? []).map(({ id }) => [id as unknown, line(id)] as const)));
        return (id: unknown) => isHere() && resolveOutfitModel() === model && lines.get(id) === line(id);
    }
    if (name === 'project_creature_workshop') {
        const models = JSON.stringify(chosenCreatureModels());
        return () => isHere() && JSON.stringify(chosenCreatureModels()) === models;
    }
    return undefined;
};

/** What the app does by itself while a question is open: an image that arrives, a save that gives a file another address. */
const CHANGES_ALONE = /^is(?!Creature$)[A-Z]|[Ss]tatus|[Pp]rogress|[Ee]rror|[Vv]ersion|[Hh]istory|[Tt]akes?|At$|^last|^selectedV|[Rr]eview|Records$|^runway(?:Drafts|PendingTasks)|IsGenerating$|^retouching/;
const isAddress = (value: unknown) => typeof value === 'string' && /^(?:blob|data|file|https?):|^\/api\//.test(value);
const byHand = (value: unknown) => JSON.stringify(value, (key, entry) => (CHANGES_ALONE.test(key) || isAddress(entry) ? undefined : entry));
/** All that decides what a tool of the project sends and how much of it: another call may change it while the user reads the question. */
const whatRuns = (name: string, args: Record<string, unknown>) => {
    const { shotPrompts: all, references, storyBible } = projectStore.now();
    // Others may be on their way, and change when they arrive.
    const shotPrompts = isFilming(name, args) ? shotsToFilm(args) : isDrawing(name, args) ? shotsToDraw(args) : all;
    const settings = Object.entries(hub.now()).filter(([key]) => /model|ratio|resolution|duration|refine|fps|size|filming|kling|veo|ltx|pVideo|lora|style|persona|presetId|useGemini|scriptLength|scriptWritingMode/i.test(key) && !/^is|^personaImport|ShotId|Running|FocusShot|Picker|Status|Suggestions/.test(key));
    return byHand([shotPrompts, references, storyBible, settings]);
};

/** For any paid tool: waits for the yes of the user, and throws without one. */
export const askToPayFor: AskBeforePaid = (name, args, meta, { details, price = null }) => askToPay({
    agent: meta?.client || 'An agent',
    caller: meta?.caller,
    action: describeAgentTool(name),
    project: latest(getProjectName),
    details: (details?.length ? details : firstLines(argumentLines(args))).map(short),
    price,
    scope: String(getProjectSession()),
});

/** For a tool of the assistant or of the project: asks when it is paid. Gives back what to run it with. */
export const askBeforePaidTool = async (name: string, given: Record<string, unknown> = {}, meta?: ToolCaller): Promise<Record<string, unknown>> => {
    if (!isPaidTool(name, given)) return given;
    const args = checkedArgs(name, parametersOf(name), given);
    if (args.limit !== undefined && !(Number.isInteger(args.limit) && (args.limit as number) > 0)) throw new Error(`${name}: "limit" must be a whole number from 1. Nothing was paid.`);
    assertModelIsKnown(name, args);
    // A yes to nothing could be used for what an agent asks for next.
    if (name === 'approveStudioAgentAction' && !studioAgent.getState().pendingApproval) throw new Error('No approval is pending, so nothing was asked or paid.');
    await askWithQuote(() => ({ ...projectQuote(name, args), basis: JSON.stringify([whatRuns(name, args), pictureOf(name, args)?.imageUrl, isFilming(name, args) ? shotsToFilm(args).map(filesOfTake) : isDrawing(name, args) ? shotsToDraw(args).map(filesOfImage) : 0]) }), (quote) => askToPayFor(name, args, meta, quote));
    const picture = pictureOf(name, args);
    if (picture) return { ...args, __picture: picture }; // what is on screen can change before it runs
    const isApproved = approvedShots(name, args);
    return isApproved ? { ...args, __isApproved: isApproved } : args;
};

const FREE_STEPS: ReadonlySet<StudioAgentCapabilityId> = new Set(['navigate_workspace', 'set_project_phase', 'select_timeline_clip', 'apply_director_treatment']);
/** "Approve" in the agent's panel, which has only titles: what is paid is asked with its models and prices, as for any agent. */
export const approveFromPanel = async () => {
    const pending = studioAgent.getState().pendingApproval;
    const task = pending?.taskId ? app.now().studioAgentTasks.find(({ id }) => id === pending.taskId) : undefined;
    const ids = [pending?.capabilityId, ...(task?.steps ?? []).filter(({ status }) => status !== 'completed').map(({ capabilityId }) => capabilityId)];
    try {
        if (ids.some((id) => id && !FREE_STEPS.has(id))) await askBeforePaidTool('approveStudioAgentAction', {}, { client: 'The Studio Agent' });
    } catch (error) { return { success: false, message: (error as Error).message }; } // the step goes on waiting
    return approveStudioAgentAction();
};

/** The tools of the assistant in the app. It chooses them by itself, so it asks too. */
export const assistantToolExecutor: Record<string, Function> = Object.fromEntries(Object.entries(aiToolExecutor).map(([name, run]) => [name, async (given: Record<string, unknown> = {}) => {
    let args: Record<string, unknown>;
    try {
        await allowServedFiles(given);
        await allowAddresses(given, 'The assistant', () => projectStore.now(), parametersOf(name));
        args = await askBeforePaidTool(name, given, { client: 'The assistant', caller: 'assistant' });
    } catch (error) { return { success: false, message: (error as Error).message }; }
    return (run as Function)(args);
}]));
