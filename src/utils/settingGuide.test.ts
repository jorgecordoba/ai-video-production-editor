import test from 'node:test';
import assert from 'node:assert/strict';
import { readSettingAnswers, SETTING_TOPICS, writeSettingAnswers } from './settingGuide.ts';

const none = readSettingAnswers('');

test('the answers become one line each, in order, and an empty one leaves nothing', () => {
  assert.equal(writeSettingAnswers(none), '');
  assert.equal(writeSettingAnswers({ ...none, never: ' Plastic ', technology: 'No cars.\n\nBoats.' }), 'Technology and transport: No cars. Boats.\nNever seen: Plastic');
});

test('what was written before is kept and goes first', () => {
  const before = 'No mobile phones.\n\nNote: the quay is always wet.';
  const answers = readSettingAnswers(before);
  assert.equal(answers.rest, before);
  assert.equal(writeSettingAnswers({ ...answers, light: 'Fog' }), `${before}\nLight, weather and colour: Fog`);
});

test('the text is read back into the same answers, whatever the user did with its lines', () => {
  const all = { ...Object.fromEntries(SETTING_TOPICS.map(({ id }) => [id, `${id}: a, b`])), rest: 'Free text' } as typeof none;
  assert.deepEqual(readSettingAnswers(writeSettingAnswers(all)), all);
  assert.deepEqual(readSettingAnswers('mine\n  never SEEN: Neon\n\nNever seen: Plastic'), { ...none, never: 'Neon Plastic', rest: 'mine' });
  assert.equal(readSettingAnswers('Never seen before: a comet').rest, 'Never seen before: a comet');
});

test('lines written by hand under a name stay under it', () => {
  for (const text of ['Never seen:\n- phones\n- plastic', 'Never seen: phones\n- plastic\n- neon', 'Wet quay.\nNever seen:\n- phones', 'Never seen:']) {
    const answers = readSettingAnswers(text);
    assert.deepEqual(answers, { ...none, rest: text });
    const written = writeSettingAnswers({ ...answers, light: 'Fog' });
    assert.equal(written, `${text}\nLight, weather and colour: Fog`);
    assert.equal(writeSettingAnswers(readSettingAnswers(written)), written);
  }
});
