import type { ReferenceItem, ShotPrompt } from '../types';
import type { CharacterVoice } from '../utils/characterVoice';
import { resolveCharacterVoice } from '../utils/characterVoice';
import { speakWithVoice } from '../services/characterVoiceService';
import { projectStore } from '../project/session.ts';
import { handleError, setError } from './status.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

/** The voice a character speaks with: its own, else the project default (undefined = ElevenLabs' default voice). */
export const resolveSpeakingVoice = (character?: ReferenceItem): CharacterVoice | undefined => {
    const { storyBible } = projectStore.get();
    return resolveCharacterVoice(character) || storyBible.defaultVoice;
};

export const getShotVoiceMatches = (shot: ShotPrompt) => {
    const { references } = projectStore.get();
    if (!shot.characters?.length) return [];
    const normalized = shot.characters.map(name => name.toLowerCase());
    return references.filter(ref => ref.type === 'character' && normalized.some(name => name.includes(ref.name.toLowerCase()) || ref.name.toLowerCase().includes(name)));
};

export const resolveShotVoiceCharacter = (shot: ShotPrompt) => {
    const { references } = projectStore.get();
    if (shot.voiceCharacterId) {
        return references.find(ref => ref.id === shot.voiceCharacterId);
    }
    const matches = getShotVoiceMatches(shot);
    if (matches.length > 0) return matches[0];
    return references.find(ref => ref.type === 'character');
};

/** The voice a shot's voiceover uses: the shot's character (unless Voice Changer is off), else the project voice. */
export const resolveShotVoiceoverVoice = (shot: ShotPrompt) =>
        resolveSpeakingVoice((shot.voiceChangerEnabled ?? true) || shot.voiceCharacterId ? resolveShotVoiceCharacter(shot) : undefined);

export const handleGenerateShotVoiceover = async (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const { projectPath } = app.get();
    const { setShotPrompts, addGeneratedMedia } = getSessionWriters();
    const shot = shotPrompts.find(s => s.shot === shotNumber);
    if (!shot) return;
    const voiceText = shot.voiceoverText?.trim();
    if (!voiceText) {
        setError('Add voiceover text before generating audio.');
        return;
    }
    setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, voiceoverIsGenerating: true } : s));
    try {
        const character = ((shot.voiceChangerEnabled ?? true) || shot.voiceCharacterId)
            ? resolveShotVoiceCharacter(shot)
            : undefined;
        const audioItem = await speakWithVoice(voiceText, resolveShotVoiceoverVoice(shot), {
            projectPath,
            label: `Shot ${shotNumber} voiceover`,
        });
        const voiceLabel = character?.name ? `${character.name} Voiceover` : 'Voiceover';
        const namedItem = { ...audioItem, name: `Shot ${shotNumber} ${voiceLabel}` };
        addGeneratedMedia(namedItem);
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? {
            ...s,
            voiceoverUrl: namedItem.url,
            voiceoverIsGenerating: false,
        } : s));
    } catch (e) {
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, voiceoverIsGenerating: false } : s));
        handleError(e);
    }
};
