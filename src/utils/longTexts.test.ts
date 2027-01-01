// Texts that a project of someone else can hold, as long as they want: none may block the page (#278).
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSceneListInput } from '../hub/sceneNumbers.ts';
import { hasDialogue } from './directorAgent.ts';
import { renderNamingTemplate } from './naming.ts';
import { stripContinuityAnchorClauses } from './shotCast.ts';
import { isStructuredShotPrompt } from './shotVideoPrompt.ts';

const inTime = (name: string, run: () => unknown) => {
  const from = performance.now();
  run();
  assert.ok(performance.now() - from < 2000, `${name}: ${Math.round(performance.now() - from)} ms`);
};

test('long texts take no time', () => {
  inTime('scenes', () => parseSceneListInput('1-9999999999999999999', 5));
  inTime('name', () => renderNamingTemplate('{a:'.repeat(200_000), {}));
  inTime('dialogue', () => hasDialogue(`abc${'\n'.repeat(300_000)}def`));
  inTime('dots', () => stripContinuityAnchorClauses('.'.repeat(500_000)));
  inTime('dots and a clause', () => stripContinuityAnchorClauses(`${'. '.repeat(200_000)}x Continuity anchors: preserve A across the shot.`));
  // Each of them starts a line for a pattern with the flag m.
  for (const end of ['\n', '\r', '\u2028', '\u2029']) {
    inTime(`final frame ${JSON.stringify(end)}`, () => isStructuredShotPrompt(`${end.repeat(500_000)}x`));
    inTime(`dialogue ${JSON.stringify(end)}`, () => hasDialogue(`abc${end.repeat(300_000)}def`));
    inTime(`open brackets ${JSON.stringify(end)}`, () => hasDialogue(`AA(${end}`.repeat(100_000)));
  }
});

test('and they are read as before', () => {
  assert.equal(stripContinuityAnchorClauses('She runs.. Continuity anchors: preserve A, B across the shot. Then stops.'), 'She runs. Then stops.');
  assert.equal(stripContinuityAnchorClauses('Continuity anchors: preserve A across the shot.'), '');
  assert.equal(renderNamingTemplate('{project}_{date:YYYY}', { project: 'Film', date: '2027-01-01T12:00:00Z' }), 'film_2027');
  assert.equal(hasDialogue('He waits.\n\n   ANNA (V.O.)\nHello.'), true);
  assert.equal(hasDialogue('   ANNA\n\n  Hello.'), true);
  assert.equal(hasDialogue('He waits.\r\n\u00a0ANNA (V.O.) \r\nHello.'), true);
  assert.equal(hasDialogue('He waits.\nHe goes.'), false);
  assert.equal(isStructuredShotPrompt('She runs.\r\n\u00a0Final frame: she smiles'), true);
  assert.equal(isStructuredShotPrompt('  Final frame: she smiles'), true);
  assert.equal(isStructuredShotPrompt('CAMERA: slow\n\n ACTION: runs\nLIGHT: low'), true);
});
