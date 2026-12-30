import test from 'node:test';
import assert from 'node:assert/strict';
import { placesOfWorld, settingFromWorld, worldNotes, worldNotesText } from './worldNotes.ts';

const EMPTY = { universeName: '', genre: '', tone: '', era: '', rules: '', mapRegions: [], factions: [], environments: [], glossary: [], lookStyleIds: [], lookNotes: '' };
const WORLD = {
  ...EMPTY, universeName: 'Low Tide', era: 'Lisbon, 1974', rules: 'Nobody has a phone.', technologyLevel: 'Analogue', mapLegend: 'North is up', factionsSummary: 'They hate each other', lookNotes: 'Grain', lookStyleIds: ['noir', 'gone'],
  mapRegions: [{ id: 'r1', name: 'The docks', kind: 'city', summary: 'Wet stone', climate: '', x: 48, y: 44, color: '#fff', factionIds: ['f1', 'nobody'] }],
  factions: [{ id: 'f1', name: 'The union', leader: 'Rosa', baseRegionId: 'r1', color: '#000' }],
  environments: [{ id: 'e1', name: 'Pier 9', containerType: 'settlement', linkedRegionId: 'r1', biome: 'Harbour', mood: 'Quiet', description: 'Cranes in fog', hazards: 'Loose planks' }],
  glossary: [{ id: 'g1', term: 'Flat water', meaning: 'A day without work' }],
  somethingNew: 'Of a later version',
};

test('every text of the old World is shown, with its links by name (#245)', () => {
  const sections = worldNotes(WORLD, (id) => (id === 'noir' ? 'Film Noir' : id));
  assert.deepEqual(sections.map(({ title }) => title), ['Universe', 'Map', 'Factions', 'Places', 'Lore', 'Look']);
  const text = worldNotesText(sections);
  for (const part of ['Name: Low Tide', 'Era: Lisbon, 1974', 'Technology: Analogue', 'Something New: Of a later version', 'Map legend: North is up', 'Factions here: The union\n', 'Based in: The docks', 'Leader: Rosa', 'Region: The docks', 'Kind: settlement', 'Hazards: Loose planks', 'Flat water\nMeaning: A day without work', 'Art direction: Grain', 'Styles: Film Noir, gone']) assert.ok(`${text}\n`.includes(part), part);
  for (const part of ['#fff', 'f1', 'r1', '48']) assert.ok(!text.includes(part), part);
});

test('a project that never used World shows nothing, and a damaged one does not break (#219)', () => {
  for (const nothing of [undefined, null, EMPTY, {}, 'text', 7, []]) assert.deepEqual(worldNotes(nothing), []);
  const damaged = { era: 7, rules: { a: 1 }, mapRegions: 'x', factions: [null, 3, { leader: 'Rosa' }], environments: [{ name: 'Pier' }, 'x'], lookStyleIds: 'noir', glossary: { term: 'x' } };
  assert.deepEqual(worldNotes(damaged).map(({ title, notes }) => [title, notes.map(({ name }) => name)]), [['Universe', [undefined]], ['Factions', ['Untitled']], ['Places', ['Pier']]]);
  assert.deepEqual([placesOfWorld(damaged), settingFromWorld(damaged)], [[{ name: 'Pier', description: '' }], { whenWhere: '7', always: '' }]);
  assert.deepEqual([placesOfWorld(null), settingFromWorld('x')], [[], { whenWhere: '', always: '' }]);
});

test('names of a hostile file are only names, and a big one is read at once', () => {
  const [section] = worldNotes(JSON.parse('{"__proto__":"hello","constructor":"x","toString":"y"}'));
  for (const [label] of section.notes[0].lines) assert.equal(typeof label, 'string');
  assert.doesNotMatch(worldNotesText([section]), /native code/);
  const many = Array.from({ length: 4000 }, (_, index) => index);
  const began = performance.now();
  worldNotes({ mapRegions: many.map((id) => ({ id: `r${id}`, name: 'R', factionIds: many.slice(0, 100).map((other) => `f${3999 - other}`) })), factions: many.map((id) => ({ id: `f${id}`, name: 'F' })) });
  assert.ok(performance.now() - began < 1500, 'every name is looked for from the start');
  const long = worldNotes({ mapRegions: [{ name: 'R', factionIds: Array(2000).fill('f') }], factions: [{ id: 'f', name: 'x'.repeat(300_000) }], environments: Array(2000).fill({ name: 'P', linkedRegionId: 'r' }) });
  assert.ok(worldNotesText(long).length < 400_000, 'one long name is copied for each id');
});

test('what can be taken from the notes to Setting and Concept', () => {
  assert.deepEqual(settingFromWorld(WORLD), { whenWhere: 'Lisbon, 1974', always: 'Analogue\nNobody has a phone.' });
  assert.deepEqual(placesOfWorld(WORLD), [{ name: 'Pier 9', description: 'Cranes in fog. Harbour. Quiet' }]);
});
