import type { CharacterVoice } from '../utils/characterVoice';
import type { ShotPrompt } from '../types';
import type { ScriptLineSpeakChoice, ScriptLineSpeakRequest } from '../components/filming/ScriptLineSpeakDialog';
import {
    AUDIO_REFERENCE_MAX_BYTES,
    audioUrlAsData,
    cleanAudioLabel,
    formatClipLength,
    isPublicHttpsUrl,
    isSafeVoiceForSample,
    safeSpeakerName,
} from '../utils/audioReferences';
import { isOfferableLibraryAudioUrl } from '../utils/libraryImages';
import { trimVoiceSample, VOICE_SAMPLE_MAX_SECONDS, VOICE_SOURCE_MAX_BYTES } from '../utils/audioTrim';
import { cachedPresetSample, generatePresetSample, hasVoiceProviderKey, listVoices, speakWithVoice } from '../services/characterVoiceService';
import {
    DEFAULT_RUNWAY_TTS_MODEL,
    describeVoice,
    estimateRunwaySpeechCredits,
    presetSampleLine,
    resolveCharacterVoice,
    RUNWAY_TTS_MODELS,
    voiceTestKey,
} from '../utils/characterVoice';
import { fileAddress } from '../utils/fileUrl';
import { castAndSpeakers, findCharacterReference, lineKeyPart, linesSpokenBy, stripContinuityAnchorClauses } from '../utils/shotCast';
import {
    checkDirectedLine,
    fallbackDirectedLine,
    LINE_SPEECH_FALLBACK_MODEL,
    lineContext,
    lineModelTakesContext,
    lineSpeechVoice,
    shotDialogueTurns,
    stripDeliveryTags,
} from '../utils/scriptLineDelivery';
import { directScriptLine } from '../services/geminiService';
import { conceptSessionGuard } from './referenceRender.ts';
import { app } from '../app/appState.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { hub, setScriptLineDialog } from './state.ts';
import { projectStore } from '../project/session.ts';
import { rememberStart } from '../state/store.ts';

export const paidVoiceSamplesRef = { current: new Map<string, { url: string; label: string }>() };

/**
 * A sample of a cast member's Concept voice for reference audio (#59), never paid silently: a sample
 * another shot already has, a saved Runway preset sample, the provider's free preview, or (only after
 * asking) a short paid line spoken with that voice.
 */
export const pickCastVoiceSample = async (character: string, voice: CharacterVoice, key: string): Promise<{ url: string; label: string } | null> => {
    const { projectPath } = app.get();
    const latestShotsRef = getLatestShotsRef();
    const sessionIsCurrent = conceptSessionGuard();
    const stillHere = () => {
        if (!sessionIsCurrent()) throw new Error('another project was opened.');
    };
    if (!isSafeVoiceForSample(voice)) throw new Error('this voice is not set up correctly; pick it again in Concept.');
    const name = safeSpeakerName(character);
    // Only files of this project (or data) are reused: never a path from another project or folder.
    const usable = (url: string | undefined): url is string => Boolean(url) && isOfferableLibraryAudioUrl(url as string, 'recent', projectPath);
    // Only a ticked voice sample of this same character and voice counts (not any clip carrying the key).
    const reused = latestShotsRef.current.flatMap((entry) => entry.filmingAudioReferences || [])
        .find((clip) => clip.source === 'voice' && clip.enabled !== false && clip.character === character && clip.voiceKey === key && usable(clip.url)
            // An older uncut sample (before samples were cut) is not copied again.
            && Number.isFinite(clip.durationSecs) && clip.durationSecs <= VOICE_SAMPLE_MAX_SECONDS + 0.05);
    if (reused) return { url: reused.url, label: reused.label };
    const sessionKey = `${projectPath || ''}\u0000${character}\u0000${key}`;
    const paidEarlier = paidVoiceSamplesRef.current.get(sessionKey);
    if (paidEarlier) return paidEarlier;
    const providerName = voice.provider === 'runway' ? 'Runway' : 'ElevenLabs';
    // A custom voice's "preview" can be the whole recording it was made from (minutes): only the
    // first seconds go, and the label says where the sample came from and that it was cut.
    const sample = async (url: string, origin: string) => {
        const trimmed = await trimVoiceSample(url).catch(() => ({ url, trimmedFrom: undefined }));
        stillHere();
        // What is sent must still fit Runway's size for an audio clip.
        if (Math.floor((trimmed.url.length - trimmed.url.indexOf(',') - 1) * 3 / 4) > AUDIO_REFERENCE_MAX_BYTES) {
            throw new Error(`the ${origin} could not be cut to a short sample.`);
        }
        const cut = trimmed.trimmedFrom ? `, first ${VOICE_SAMPLE_MAX_SECONDS} s of ${formatClipLength(trimmed.trimmedFrom)}` : '';
        return { url: trimmed.url, label: `${name}'s voice sample · ${origin}${cut}` };
    };
    const runwayPreset = voice.provider === 'runway' && voice.kind !== 'custom';
    if (runwayPreset) {
        const cached = cachedPresetSample(voice.id);
        // Copied in as data: the app's own sample folder path never goes into the project.
        if (cached?.startsWith('blob:')) return sample(cached, `saved sample of the Runway preset ${voice.id}`); // This session's sample (no sample folder).
        const copy = cached?.startsWith('file:') ? await audioUrlAsData(cached, fetch, VOICE_SOURCE_MAX_BYTES).catch(() => null) : null;
        stillHere();
        if (copy) return sample(copy, `saved sample of the Runway preset ${voice.id}`);
    } else if (hasVoiceProviderKey(voice.provider)) {
        // Listing voices is free; the preview is the provider's own sample of the voice (public https host only).
        const preview = (await listVoices(voice.provider).catch(() => [])).find((option) => option.id === voice.id)?.previewUrl;
        // Read up to 50 MB: a custom voice's preview can be its whole source recording, cut below.
        const copy = preview && isPublicHttpsUrl(preview) ? await audioUrlAsData(preview, fetch, VOICE_SOURCE_MAX_BYTES).catch(() => null) : null;
        stillHere();
        if (copy) return sample(copy, `${providerName}'s preview of the voice`);
    }
    if (!hasVoiceProviderKey(voice.provider)) throw new Error(`no ${providerName} key to make one.`);
    // Show exactly what will be billed: a Runway preset sample speaks the preset's own line with the default model.
    const line = runwayPreset ? presetSampleLine(voice.id) : presetSampleLine(name);
    const cost = voice.provider === 'runway'
        ? `about ${estimateRunwaySpeechCredits(line, runwayPreset ? DEFAULT_RUNWAY_TTS_MODEL : voice.modelId)} Runway credit(s)`
        : `${line.length} ElevenLabs characters`;
    if (!window.confirm(`There is no sample of ${name}'s voice (${safeSpeakerName(describeVoice(voice))}) yet. Make one now? It is a paid text-to-speech call (${cost}) of the line:\n\n"${line}"`)) return null;
    stillHere();
    const made = runwayPreset
        ? await generatePresetSample(voice.id)
        : (await speakWithVoice(line, voice, { projectPath, label: `Voice sample: ${name}`, isSample: true })).url;
    const url = fileAddress(made).startsWith('file:') && !usable(made) ? await audioUrlAsData(made, fetch, VOICE_SOURCE_MAX_BYTES) : made;
    // Kept for this project's session so a failed add never means paying again.
    stillHere();
    const result = await sample(url, `new ${providerName} text-to-speech line`);
    paidVoiceSamplesRef.current.set(sessionKey, result);
    return result;
};

/**
 * A cast member's line from the script spoken *as acted* (#64): the window proposes delivery tags
 * (text AI, else the script's parentheticals), shows the cost and speaks only on "Speak". The words
 * never change; the lines around it go along where the speech model takes them.
 */
export const pickCastLine = async (shot: ShotPrompt, character: string, voice: CharacterVoice, text: string, key: string): Promise<{ url: string; label: string; line?: string } | null> => {
    const { references } = projectStore.get();
    const { projectPath } = app.get();
    const latestShotsRef = getLatestShotsRef();
    const sessionIsCurrent = conceptSessionGuard();
    const stillHere = () => {
        if (!sessionIsCurrent()) throw new Error('another project was opened.');
    };
    if (!isSafeVoiceForSample(voice)) throw new Error('this voice is not set up correctly; pick it again in Concept.');
    const name = safeSpeakerName(character);
    const ref = findCharacterReference(references, character);
    if (!ref) throw new Error(`${name} is not a Concept character any more.`);
    const reused = latestShotsRef.current.flatMap((entry) => entry.filmingAudioReferences || [])
        .find((clip) => clip.source === 'voiceover' && clip.enabled !== false && clip.character === character && clip.voiceKey === key && isOfferableLibraryAudioUrl(clip.url, 'recent', projectPath));
    const sessionKey = `${projectPath || ''}\u0000${character}\u0000${key}`;
    const existing = reused ? { url: reused.url, label: reused.label } : paidVoiceSamplesRef.current.get(sessionKey);
    const providerName = voice.provider === 'runway' ? 'Runway' : 'ElevenLabs';
    // Without a key the window still opens when a take exists, to reuse it (free).
    const speakBlocked = hasVoiceProviderKey(voice.provider) ? undefined : `No ${providerName} key to speak a new take: add it in Settings → API keys.`;
    if (speakBlocked && !existing) throw new Error(`no ${providerName} key to speak it.`);
    const lineVoice = lineSpeechVoice(voice);
    const modelId = lineVoice.modelId || LINE_SPEECH_FALLBACK_MODEL;
    const modelLabel = voice.provider === 'runway' ? (RUNWAY_TTS_MODELS.find((model) => model.id === modelId)?.label || modelId) : modelId;
    // A Runway model's text limit is checked before asking to pay, not after.
    const limit = voice.provider === 'runway' ? RUNWAY_TTS_MODELS.find((model) => model.id === modelId)?.maxChars : undefined;
    if (limit && text.length > limit) throw new Error(`the line has ${text.length} characters; ${modelLabel} speaks at most ${limit}. Shorten the line.`);
    const turns = shotDialogueTurns(shot.scriptPassages);
    const context = lineContext(turns, references, ref);
    const hasContext = Boolean(context.previousText || context.nextText);
    const takesContext = lineModelTakesContext(modelId) && hasContext;
    // The script's cues as tags, unless the line was cut (castVoicesFor keeps 2,000 characters).
    const cued = fallbackDirectedLine(turns, references, ref);
    const fallback = checkDirectedLine(cued, text).text || text;
    const shotPrompt = stripContinuityAnchorClauses(shot.motionPrompt || '').trim() || shot.description?.trim() || '';
    // One window at a time: an earlier one still open is cancelled (nothing paid).
    hub.now().scriptLineDialog?.resolve(null);
    const choice = await new Promise<ScriptLineSpeakChoice>((resolve) => {
        const request: ScriptLineSpeakRequest = {
        id: `${character}\u0000${key}\u0000${Date.now()}`,
        speaker: name,
        voiceLabel: safeSpeakerName(describeVoice(voice)),
        modelLabel: `${modelLabel}${modelId !== (voice.modelId || '') && voice.modelId ? ` (instead of ${safeSpeakerName(String(voice.modelId)).slice(0, 64)}, which cannot act from tags)` : ''} · expressive settings`,
        words: text,
        fallback,
        cost: (spoken) => {
            const seconds = Math.max(1, Math.round(stripDeliveryTags(spoken).length / 15));
            return `${voice.provider === 'runway' ? `about ${estimateRunwaySpeechCredits(spoken, modelId)} Runway credit(s)` : `${spoken.length} ElevenLabs characters`}, about ${seconds} s of audio`;
        },
        contextNote: takesContext ? "The other characters' lines around it are sent as context (not spoken)."
            : !hasContext ? 'No other lines are said around this one in the shot, so no context is sent.'
            : 'This speech model takes no context lines.',
        ...(existing ? { existingTake: existing.label } : {}),
        ...(speakBlocked ? { speakBlocked } : {}),
        suggest: () => directScriptLine({ speaker: name, words: text, shotPrompt, dialogue: turns }),
        // Only this request closes the window (a newer one may already be showing).
        resolve: (value) => { setScriptLineDialog((open) => (open === request ? null : open)); resolve(value); },
        };
        setScriptLineDialog(request);
    });
    stillHere();
    if (!choice) return null;
    if (choice.kind === 'reuse') return existing ? { ...existing, line: text } : null;
    if (speakBlocked) throw new Error(`no ${providerName} key to speak it.`);
    // The model's text limit counts the tags too: checked before paying.
    if (limit && choice.text.length > limit) throw new Error(`the line with its tags has ${choice.text.length} characters; ${modelLabel} speaks at most ${limit}.`);
    const item = await speakWithVoice(choice.text, lineVoice, { projectPath, label: `Line: ${name}`, context: takesContext ? context : undefined, directed: true });
    stillHere();
    // A file outside the project or a provider link (it expires) is copied in as data, within Runway's clip size.
    const url = isOfferableLibraryAudioUrl(item.url, 'recent', projectPath) ? item.url
        : (fileAddress(item.url).startsWith('file:') || isPublicHttpsUrl(item.url)) ? await audioUrlAsData(item.url, fetch, AUDIO_REFERENCE_MAX_BYTES)
        : (() => { throw new Error('the spoken line came back at an address that cannot be used.'); })();
    stillHere();
    const words = text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text;
    const result = { url, label: `${name}'s line from the script: "${cleanAudioLabel(words)}" · ${providerName} text-to-speech, directed` };
    paidVoiceSamplesRef.current.set(sessionKey, result);
    return { ...result, line: text };
};

/** The shot's cast members whose Concept character has its own voice (cast rule #23), with their lines if they speak. */
export const castVoicesFor = (shot: ShotPrompt) => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    const cast = castAndSpeakers(shot.characters, undefined, references);
    return castAndSpeakers(shot.characters, shot.scriptPassages, references).flatMap((ref) => {
    const voice = resolveCharacterVoice(ref);
    if (!voice) return [];
    // A speaker outside the cast list gets their line, and only when they say words (#67): no voice sample.
    const inCast = cast.includes(ref);
    const key = voiceTestKey('voice-sample', voice);
    // The name as the list stores it, so the button and reuse match the saved clip.
    const character = cleanAudioLabel(ref.name).slice(0, 100);
    const text = linesSpokenBy(shot.scriptPassages, references, ref).slice(0, 2000);
    // The text's fingerprint, not the text: keys stay short in the project file.
    const lineKey = text ? voiceTestKey(lineKeyPart(text), voice) : '';
    if (!inCast && !text) return [];
    return [{
        character,
        voiceKey: key,
        ...(inCast ? { pick: () => asStarted(() => pickCastVoiceSample(character, voice, key)) } : {}),
        ...(text ? { line: { voiceKey: lineKey, pick: () => asStarted(() => pickCastLine(shot, character, voice, text, lineKey)) } } : {}),
    }];
    }).filter((entry, index, all) => all.findIndex((other) => other.character === entry.character) === index);
};
