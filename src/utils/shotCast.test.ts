import test from 'node:test';
import assert from 'node:assert/strict';
import { castFitsShot, castForPassages, charactersNamedInText, findCharacterReference, isOffCastCharacter, leadingName, promptHasEndFrameNote, referenceMatchesText, referenceNameInText, stripContinuityAnchorClauses, withoutOffCastCharacters } from './shotCast.ts';

const references = [
  { name: 'Mara Ellison', type: 'character', tags: ['red coat', 'freckles', 'tall'], description: 'A tall courier with a red coat, freckles and a scarred left hand.' },
  { name: 'Theodore', type: 'character', description: 'Old lighthouse keeper with a grey beard.' },
  { name: 'Harbour Pier', type: 'environment', tags: ['harbour', 'pier', 'fog'], description: 'Wooden harbour pier in heavy morning fog.' },
  { name: 'Brass Compass', type: 'prop' },
];

test('a character matches a shot by name, never by description words or tags', () => {
  const crowdShot = 'Wide shot: a tall courier in a red coat crosses the pier, freckles lit by the fog.';
  assert.equal(referenceMatchesText(crowdShot, references[0]), false, 'description/tag words alone do not cast Mara');
  assert.equal(referenceMatchesText('Mara Ellison runs along the pier.', references[0]), true);
  assert.equal(referenceNameInText('Theodore lights the lamp.', references[1]), true);
  assert.equal(referenceMatchesText('An empty harbour pier, heavy fog over wooden boards.', references[2]), true, 'locations still match by description');
});

test('references naming a character outside the cast are dropped; other references stay', () => {
  const context = [
    { name: 'Mara Ellison', tag: 'wardrobe' },
    { name: 'Harbour Pier', tag: 'lighting' },
    { name: 'Brass Compass', tag: 'props' },
    { name: 'Shot 3 frame', tag: 'other' },
  ];
  assert.deepEqual(withoutOffCastCharacters(context, references, []).map((ref) => ref.name), ['Harbour Pier', 'Brass Compass', 'Shot 3 frame']);
  assert.deepEqual(withoutOffCastCharacters(context, references, ['mara']).map((ref) => ref.name), ['Mara Ellison', 'Harbour Pier', 'Brass Compass', 'Shot 3 frame']);
  assert.equal(isOffCastCharacter('Theodore', references, ['Mara Ellison']), true);
  assert.equal(isOffCastCharacter('Harbour Pier', references, []), false);
  assert.deepEqual(withoutOffCastCharacters(undefined, references, []), []);
});

test('cast names match by whole words only', () => {
  const refs = [{ name: 'Annabel', type: 'character' }, { name: 'Barbara', type: 'character' }, { name: 'Bar', type: 'environment' }, { name: 'Mara Ellison', type: 'character' }];
  assert.equal(isOffCastCharacter('Annabel', refs, ['Anna']), true, 'Anna does not let Annabel in');
  assert.equal(isOffCastCharacter('Bar', refs, []), false, 'the Bar location is not the character Barbara');
  assert.equal(isOffCastCharacter('Mara Ellison', refs, ['mara']), false, 'a first name still matches the full name');
  assert.equal(isOffCastCharacter('Mara Ellison', refs, ['Mara  Ellison ']), false);
});

test('labels like "Mara · Raincoat" point at the character', () => {
  assert.equal(leadingName('Mara · Raincoat'), 'Mara');
  assert.equal(leadingName('Mara Ellison (wardrobe)'), 'Mara Ellison');
  assert.equal(findCharacterReference(references, 'Mara · Raincoat')?.name, 'Mara Ellison');
  assert.equal(isOffCastCharacter('Mara · Raincoat', references, []), true);
  assert.equal(isOffCastCharacter('Mara · Raincoat', references, ['Mara Ellison']), false);
});

test('a first name in the shot text casts the character; articles, titles and prose words do not', () => {
  assert.equal(referenceNameInText('Mara opens the door.', references[0]), true);
  assert.equal(referenceNameInText('A mara-coloured sky.', references[0]), false, 'lowercase is not the name');
  const stranger = { name: 'The Stranger', type: 'character' };
  assert.equal(referenceNameInText('The lighthouse beam sweeps across the empty pier.', stranger), false);
  assert.equal(referenceNameInText('the stranger waits by the gate', stranger), true);
  const doctor = { name: 'Dr Ruiz', type: 'character' };
  assert.equal(referenceNameInText('Dr Ruiz checks the chart.', doctor), true);
  assert.equal(referenceNameInText('Dr Lane checks the chart.', doctor), false);
  const will = { name: 'Will', type: 'character' };
  assert.equal(referenceNameInText('The camera will pan over the empty pier.', will), false);
  assert.equal(referenceNameInText('A ray of light.', { name: 'Ray', type: 'character' }), false);
  assert.equal(referenceNameInText('Ray lights a match.', { name: 'Ray', type: 'character' }), true);
  assert.equal(referenceNameInText('A lone stranger walks past the empty pier.', stranger), false, 'one word of the name in prose');
  assert.equal(referenceNameInText('A shadow falls.', { name: 'Shadow', type: 'character' }), false);
  const drDot = { name: 'Dr. Ruiz', type: 'character' };
  assert.equal(referenceNameInText('Dr. Lane checks the chart.', drDot), false);
  assert.equal(referenceNameInText('Dr. Ruiz checks the chart.', drDot), true);
});

test('distinct characters with shared words stay distinct; places named after a word of a name stay', () => {
  const refs = [
    { name: 'Anna', type: 'character' },
    { name: 'Anna Maria', type: 'character' },
    { name: 'Rose', type: 'character' },
    { name: 'Harbor Guard', type: 'character' },
    { name: 'Harbor', type: 'environment' },
  ];
  assert.equal(isOffCastCharacter('Anna', refs, ['Anna Maria']), true, 'Anna is not in a shot cast with Anna Maria');
  assert.equal(isOffCastCharacter('Anna Maria', refs, ['Anna']), true, 'Anna Maria is not in a shot cast with Anna');
  assert.equal(isOffCastCharacter('Anna Maria', refs, ['Anna Maria']), false);
  assert.equal(isOffCastCharacter('Rose Garden', refs, []), false, 'a moodboard "Rose Garden" is not Rose');
  assert.equal(isOffCastCharacter('Harbor', refs, []), false, 'the Harbor location is not the Harbor Guard');
  assert.equal(isOffCastCharacter('Guard', refs, []), false, 'only a leading name points at a character');
});

test('an earlier take fits only when everyone in it is in this shot', () => {
  assert.equal(castFitsShot([], []), true);
  assert.equal(castFitsShot(['Mara Ellison'], []), false);
  assert.equal(castFitsShot(['Mara Ellison'], ['Mara']), true);
  assert.equal(castFitsShot(['Mara Ellison', 'Theodore'], ['Mara Ellison']), false);
  const refs = [{ name: 'Anna', type: 'character' }, { name: 'Anna Maria', type: 'character' }];
  assert.equal(castFitsShot(['Anna Maria'], ['Anna'], refs), false, 'distinct characters with the references');
  assert.equal(castFitsShot(['Anna'], ['Anna'], refs), true);
});

test('a stale "Continuity anchors" clause is removed from a saved video prompt', () => {
  assert.equal(stripContinuityAnchorClauses('She walks to the pier. Continuity anchors: preserve Mara Ellison, Shot 2 across the shot.'), 'She walks to the pier.');
  assert.equal(stripContinuityAnchorClauses('She walks. Continuity anchors: preserve Theodore across the shot. Camera pushes in.'), 'She walks. Camera pushes in.');
  assert.equal(stripContinuityAnchorClauses('No anchors here.'), 'No anchors here.');
});

test('a full name in the text does not also cast another character with that first name', () => {
  const cast = [{ name: 'Mara Ellison' }, { name: 'Mara Chen' }, { name: 'Theodore' }];
  assert.deepEqual(charactersNamedInText('Mara Ellison opens the door.', cast).map((ref) => ref.name), ['Mara Ellison']);
  assert.deepEqual(charactersNamedInText('Mara opens the door; Theodore waits.', cast).map((ref) => ref.name), ['Mara Ellison', 'Mara Chen', 'Theodore'], 'a bare first name stays ambiguous');
  assert.deepEqual(charactersNamedInText('Mara Ellison and Mara Chen argue.', cast).map((ref) => ref.name), ['Mara Ellison', 'Mara Chen']);
  const withShort = [{ name: 'Mara' }, { name: 'Mara Ellison' }];
  assert.deepEqual(charactersNamedInText('Mara Ellison opens the door.', withShort).map((ref) => ref.name), ['Mara Ellison']);
  assert.deepEqual(charactersNamedInText('Mara Ellison greets Mara.', withShort).map((ref) => ref.name), ['Mara', 'Mara Ellison']);
});

test('promptHasEndFrameNote sees the end-frame sentence in either form (#27)', () => {
  assert.equal(promptHasEndFrameNote('LOCKS\nThe end frame reference image is the final frame; match its composition.'), true);
  assert.equal(promptHasEndFrameNote('A dock at dusk. End frame reference provided; match the final frame composition.'), true);
  assert.equal(promptHasEndFrameNote('A dock at dusk; the final frame shows the crane.'), false);
  // A sentence that says the opposite is not the note.
  assert.equal(promptHasEndFrameNote('A dock at dusk. No end frame reference provided; match the final frame composition.'), false);
});

// The user merged shot 2.5 into 2.4: its lines (Ivo, Samir) were added, but the cast stayed Nolan only.
test('castForPassages: speakers and names in added lines join, those only in removed lines leave', () => {
  const refs = [
    { name: 'Nolan', type: 'character' },
    { name: 'Ivo', type: 'character' },
    { name: 'Samir', type: 'character' },
    { name: 'Strogos', type: 'character' },
    { name: 'Puente de mando', type: 'environment' },
  ];
  const before = [{ speaker: 'NOLAN', text: 'Estoy bloqueando sus identificadores.' }];
  const after = [
    ...before,
    { speaker: 'IVO', text: '¡Venga, venga!' },
    { speaker: 'SAMIR', text: 'Primero tenemos que salir del pozo gravitatorio.' },
    { text: 'Samir activa el intercomunicador.' },
    { speaker: 'SAMIR', text: 'Strogos, ¿cómo estamos ahí abajo?' },
  ];
  // Strogos is only spoken to (over the intercom): he does not join.
  assert.deepEqual(castForPassages(['Nolan'], before, after, refs), ['Nolan', 'Ivo', 'Samir']);
  assert.deepEqual(castForPassages([], [], [{ text: 'Strogos entra en el puente.' }], refs), ['Strogos']);
  // Taking Ivo's line away again: Ivo leaves; a hand-added Strogos (no line) stays.
  assert.deepEqual(castForPassages(['Nolan', 'Ivo', 'Samir', 'Strogos'], after, after.filter((p) => p.speaker !== 'IVO'), refs), ['Nolan', 'Samir', 'Strogos']);
  // A speaker who is not a Concept character adds nobody.
  assert.deepEqual(castForPassages(['Nolan'], before, [...before, { speaker: 'VOICE', text: 'Hello.' }], refs), ['Nolan']);
});

test('castForPassages: a character taken out by hand stays out while other lines change', () => {
  const refs = [{ name: 'Nolan', type: 'character' }, { name: 'Ivo', type: 'character' }, { name: 'Samir', type: 'character' }];
  const before = [{ speaker: 'NOLAN', text: 'Ya.' }, { speaker: 'IVO', text: 'Venga.' }];
  // Ivo speaks off screen, so the user removed him; adding Samir's line does not bring him back.
  assert.deepEqual(castForPassages(['Nolan'], before, [...before, { speaker: 'SAMIR', text: 'Vamos.' }], refs), ['Nolan', 'Samir']);
});

test('castForPassages: names in capitals in action lines; an ambiguous cue names no one', () => {
  const refs = [{ name: 'Strogos', type: 'character' }, { name: 'Mara Ellison', type: 'character' }, { name: 'Mara Chen', type: 'character' }];
  assert.deepEqual(castForPassages([], [], [{ text: 'STROGOS entra en el puente.' }], refs), ['Strogos']);
  assert.deepEqual(castForPassages([], [], [{ speaker: 'MARA', text: 'Hola.' }], refs), []);
  // A cast name outside Concept that only starts like a Concept name is not that character.
  const anna = [{ name: 'Anna', type: 'character' }];
  assert.deepEqual(castForPassages(['Anna Maria'], [], [{ speaker: 'ANNA', text: 'Hola.' }], anna), ['Anna Maria', 'Anna']);
});

test('castForPassages: a Concept name stored in capitals still matches its action line', () => {
  assert.deepEqual(castForPassages([], [], [{ text: 'HAL opens the door.' }], [{ name: 'HAL', type: 'character' }]), ['HAL']);
});

test("linesSpokenBy: only the dialogue cued to exactly that character, without parentheticals (#59 follow-up)", async () => {
  const { linesSpokenBy } = await import('./shotCast.ts');
  const ivo = { name: 'Ivo Petrov', type: 'character' as const };
  const mara = { name: 'Mara', type: 'character' as const };
  const refs = [ivo, mara];
  const passages = [
    { text: 'Ivo enters the hangar.' },
    { text: '(quietly) No puedo quedarme.', speaker: 'IVO' },
    { text: 'Then go.', speaker: 'MARA' },
    { text: 'Lo sé.', speaker: 'Ivo Petrov (V.O.)' },
  ];
  assert.equal(linesSpokenBy(passages, refs, ivo), 'No puedo quedarme. Lo sé.');
  assert.equal(linesSpokenBy(passages, refs, mara), 'Then go.');
  assert.equal(linesSpokenBy([{ text: 'Ivo talks about Mara.' }], refs, mara), '', 'a name in action is not a line');
  assert.equal(linesSpokenBy(undefined, refs, ivo), '');
});

test('a recorded script line is unticked and marked outdated when the lines change (#59 follow-up)', async () => {
  const { withPassages } = await import('./scriptPassages.ts');
  const { lineKeyPart } = await import('./shotCast.ts');
  const ivo = { id: 'ivo', name: 'Ivo', type: 'character' as const };
  const refs = [ivo] as never[];
  const before = [{ text: 'I will stay.', speaker: 'IVO' }];
  const clip = { id: 'c', url: 'data:audio/wav;base64,AA', label: "Ivo's line from the script", durationSecs: 2, source: 'voiceover' as const, character: 'Ivo', voiceKey: JSON.stringify([lineKeyPart('I will stay.'), 'runway']) };
  const voice = { id: 'v', url: 'data:audio/wav;base64,BB', label: "Ivo's voice sample", durationSecs: 6, source: 'voice' as const, character: 'Ivo', voiceKey: '["voice-sample"]' };
  const shot = { scriptPassages: before, filmingAudioReferences: [clip, voice] };
  const same = withPassages(shot as never, [...before, { text: 'He leaves.' }], refs) as typeof shot;
  assert.equal(same.filmingAudioReferences[0].enabled, undefined, 'same words: kept as is');
  const changed = withPassages(shot as never, [{ text: 'I have to leave now.', speaker: 'IVO' }], refs) as typeof shot;
  assert.equal(changed.filmingAudioReferences[0].enabled, false);
  assert.match(changed.filmingAudioReferences[0].label, /^Outdated/);
  assert.deepEqual(changed.filmingAudioReferences[1], voice, 'voice samples are not touched');
  const silent = withPassages(shot as never, [{ text: 'Ivo leaves.' }], refs) as typeof shot;
  assert.equal(silent.filmingAudioReferences[0].enabled, false, 'no longer speaks');
});

test('castAndSpeakers: a speaker outside the cast list still has a line (#67)', async () => {
  const { castAndSpeakers } = await import('./shotCast.ts');
  const ivo = { name: 'Ivo', type: 'character' };
  const nolan = { name: 'Nolan Reyes', type: 'character' };
  const samir = { name: 'Samir', type: 'character' };
  const refs = [ivo, nolan, samir, { name: 'Bar', type: 'environment' }];
  const passages = [{ text: 'Rain.' }, { text: 'Hi.', speaker: 'NOLAN' }, { text: 'Hey.', speaker: 'IVO' }, { text: 'Again.', speaker: 'NOLAN (V.O.)' }, { text: '?', speaker: 'STRANGER' }];
  assert.deepEqual(castAndSpeakers(['Ivo'], passages, refs), [ivo, nolan]);
  assert.deepEqual(castAndSpeakers(undefined, undefined, refs), []);
  assert.deepEqual(castAndSpeakers(['Samir', 'samir'], [null as never, { text: 'x', speaker: 3 } as never], refs), [samir]);
});

test('linesSpokenBy skips malformed passages instead of throwing (#67)', async () => {
  const { linesSpokenBy } = await import('./shotCast.ts');
  const ivo = { name: 'Ivo', type: 'character' };
  assert.equal(linesSpokenBy([null as never, { text: 5, speaker: 'IVO' } as never, { text: 'Hey.', speaker: 'IVO' }], [ivo], ivo), 'Hey.');
});
