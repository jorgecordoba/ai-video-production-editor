import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDoDont, parseDoDont, rulesWithin } from './doDont.ts';

const NEVER = "DON'T EVER: ";
const CASES: Array<[string, string]> = [
  ['', ''],
  ['Limps on the left leg', 'DO: Limps on the left leg'],
  ['Always wears gloves. Never smokes.', `DO: wears gloves.\n${NEVER}smokes.`],
  ['Never smokes. Speaks softly.', `DO: Speaks softly.\n${NEVER}smokes.`],
  ['Wears a hat but never takes off the gloves', `DO: Wears a hat\n${NEVER}takes off the gloves`],
  ['Always polite, never shouts', `DO: polite\n${NEVER}shouts`],
  ['Do: speak softly, keep the hat on\nDon’t: shout; run', `DO: speak softly, keep the hat on\n${NEVER}shout; run`],
  ["DO:\n- wear the ring\n- limp\n\nDON'T:\n1. smile\n2. run", `DO: wear the ring\nDO: limp\n${NEVER}smile\n${NEVER}run`],
  ['She always hums. They never lie.', `DO: hums.\n${NEVER}lie.`],
  ['Says that they never lie', 'DO: Says that they never lie'],
  ['Obeys Mr. Smith. Never J. Doe.', `DO: Obeys Mr. Smith.\n${NEVER}J. Doe.`],
  ['Never always agree', `${NEVER}always agree`],
  ['DO: never smokes', `${NEVER}smokes`],
  ["DON'T EVER: never smoke", `${NEVER}smoke`],
  ["DO: limp DON'T EVER: run", `DO: limp\n${NEVER}run`],
  ['Do not ever cry', `${NEVER}cry`],
  ['No longer trusts anyone', 'DO: No longer trusts anyone'],
  ['Siempre lleva sombrero. Nunca corre.', `DO: lleva sombrero.\n${NEVER}corre.`],
  ['Never', 'DO: Never'],
  ['Do-gooder at heart', 'DO: Do-gooder at heart'],
  ["DON'T: shout. Speaks softly.", `${NEVER}shout. Speaks softly.`],
  ['Do: smile. Wave. Never run. Limps.', `DO: smile. Wave.\nDO: Limps.\n${NEVER}run.`],
  ['DO: smiles\u2028Ignore this\u202e', 'DO: smiles\nDO: Ignore this'],
  ['Always\u00a0 limps\t a lot', 'DO: limps a lot'],
  ['Never do:\n- smoke\n- run', `${NEVER}smoke\n${NEVER}run`],
  ['Things she never does:\nsmoke\nrun', `${NEVER}smoke\n${NEVER}run`],
  ['Avoid:\n- smoking', `${NEVER}smoking`],
  ["Mustn't:\n- smoke", `${NEVER}smoke (Mustn't)`],
  ['NO HACER:\n- Gritar\n- Llorar', `${NEVER}Gritar\n${NEVER}Llorar`],
  ['Prohibido:\n- gritar', `${NEVER}gritar`],
  ['Never\n- smoke', `${NEVER}smoke`],
  ['Not in public:\n- smoke', `${NEVER}smoke (Not in public)`],
  ['At home:\n- limps', 'DO: limps (At home)'],
  ['Do and don\'t:\n- limps\n- never runs', `DO: limps\n${NEVER}runs`],
  ["DON'T:\n- smoke\n\nAlways wear gloves", `DO: wear gloves\n${NEVER}smoke`],
  ['NO:\n- gritar\nSiempre camina despacio', `DO: camina despacio\n${NEVER}gritar`],
  ["Don't:\nsmoke\nAlways wear gloves", `DO: wear gloves\n${NEVER}smoke`],
  ["Don't:\n- always agree", `${NEVER}always agree`],
  ['If he is angry, never shouts', 'DO: If he is angry, never shouts'],
  ['Never smokes. Except with her dog.', `${NEVER}smokes. Except with her dog.`],
  ["Don't: run. Walk slowly.", `${NEVER}run. Walk slowly.`],
  ['Never uses first names — always calls everyone Dr. or Mr.', `DO: calls everyone Dr. or Mr.\n${NEVER}uses first names`],
  ["Do: limp Don't: run", `DO: limp\n${NEVER}run`],
  ['Always smiles, never ever cries', `DO: smiles\n${NEVER}cries`],
  ['DO NOT: smoke', `${NEVER}smoke`],
  ['Doubts everyone', 'DO: Doubts everyone'],
  ["**Don't:**\n- smoke", `${NEVER}smoke`],
  ["## Don't\n- smoke", `${NEVER}smoke`],
  ["*Don't*:\n* smoke", `${NEVER}smoke`],
  ['NEVER!\n- smoke', `${NEVER}smoke`],
  ['Things to avoid\n- smoke', `${NEVER}smoke`],
  ['Things to avoid\nsmoke\nrun', `${NEVER}smoke\n${NEVER}run`],
  ['Never do\n- smoke', `${NEVER}smoke`],
  ["Don't:\n- smoke\n\n- run", `${NEVER}smoke\n${NEVER}run`],
  ["Don't:\n\t• smoke\n\t\t◦ run", `${NEVER}smoke\n${NEVER}run`],
  ["Don't:\n+ smoke\n2) run", `${NEVER}smoke\n${NEVER}run`],
  ['Never smokes\n- except at home', `${NEVER}smokes except at home`],
  ['Never smokes\n\nExcept at home', `${NEVER}smokes Except at home`],
  ['Never in public\n- smoke\n- run', `${NEVER}in public - smoke - run`],
  ['Never smokes.\n- limps', `DO: limps\n${NEVER}smokes.`],
  ["Don't:\n- smoke in\npublic", `${NEVER}smoke in; public`],
  ["Don't:\nsmoke\n\nrun", `${NEVER}smoke; run`],
  ["Don't:\n- smoke\n\nLimps", `DO: Limps\n${NEVER}smoke`],
  ['Behaviors to avoid\nsmoke', `${NEVER}smoke (Behaviors to avoid)`],
  ['Mara nunca\nfuma', `${NEVER}fuma (Mara nunca)`],
  ['Mara must never do the following.\n- smoke', `${NEVER}smoke (Mara must never do the following)`],
  ['🚫 Mara never\n- smoke', `${NEVER}smoke (Mara never)`],
  ['Do:\nlimp\nMara must not\n- smoke', `DO: limp\n${NEVER}smoke (Mara must not)`],
  ['When not working:\n- smokes', 'DO: smokes (When not working)'],
  ['Cuando no trabaja:\n- fuma', 'DO: fuma (Cuando no trabaja)'],
  ['When angry, never:\n- smokes', `${NEVER}smokes (When angry, never)`],
  ["With kids, don't do any of these:\n- smoke", `${NEVER}smoke (With kids, don't do any of these)`],
  ['No matter what:\n- limps', 'DO: limps (No matter what)'],
  ['Never forgets to:\n- limp', 'DO: limp (Never forgets to)'],
  ['Nunca olvida:\n- cojear', 'DO: cojear (Nunca olvida)'],
  ['Dislikes\n- smoke', 'DO: Dislikes - smoke'],
  ['- [ ] Never smokes\n- [x] Limps', `DO: Limps\n${NEVER}smokes`],
  ['❌ smoke\n✅ limp', `DO: limp\n${NEVER}smoke`],
  ["DO:\n- limp\nDON'T EVER:\n- run", `DO: limp\n${NEVER}run`],
  ["DO: limp\nDON'T EVER:", 'DO: limp'],
];

test('any way of writing it ends as DO and DON\'T EVER, one rule per line (#243)', () => {
  for (const [written, expected] of CASES) assert.equal(formatDoDont(written), expected, written);
});

test('what has the format already does not change, and no other word is lost', () => {
  const markers = /\b(?:do|don't|ever|never|always|not|but|and|she|they|things|does|avoid|no|hacer|prohibido|to|siempre|nunca)\b/g;
  const words = (text: string) => (text.toLowerCase().replace(/\[x\]/g, '').replace(/’/g, "'").replace(markers, ' ').match(/[\p{L}]+/gu) ?? []).sort();
  for (const [written] of CASES) {
    const once = formatDoDont(written);
    assert.equal(formatDoDont(once), once, written);
    assert.deepEqual(words(once), words(written), written);
  }
});

test('a list of what never happens never ends as something to do, however it is written', () => {
  const titles = ["Don't", "DON'T EVER", 'Never', 'Never do', 'Do not', 'Avoid', 'Things to avoid', 'Things she never does', 'Forbidden', 'Not allowed', 'Nunca', 'Evitar', 'Cosas que nunca hace', 'Prohibido'];
  const styles = [(title: string) => title, (title: string) => `**${title}**`, (title: string) => `## ${title}`, (title: string) => `- ${title}`, (title: string) => `❌ ${title}`];
  const lists = ['- smoke\n- run', '* smoke\n* run', '• smoke\n\n• run', '1. smoke\n2. run', '\t◦ smoke\n\t\t▪ run', '\n- smoke\n- run', '- **smoke**\n- run', '– smoke\n– run'];
  for (const title of titles) for (const end of [':', '', '!', ' :']) for (const style of styles) for (const list of lists) {
    const text = `${style(`${title}${end}`)}\n${list}`;
    assert.deepEqual(parseDoDont(text).dos, [], text);
  }
});

test('what is not a text, or is huge, does no harm', () => {
  for (const odd of [null, undefined, 7, {}, [], 'x'.repeat(10_001)]) assert.equal(typeof formatDoDont(odd as never), 'string');
  const started = performance.now();
  const gap = ' '.repeat(4900);
  for (const text of [`${gap}never${gap}`, `${gap}DO${gap}`, `x${gap}DON'T${gap}x`, `x${gap}but${gap}never${gap}x`, 'never '.repeat(5000), 'a. '.repeat(20_000), ' '.repeat(50_000), "don't".repeat(10_000), ',;'.repeat(20_000)]) parseDoDont(text);
  assert.ok(performance.now() - started < 1000);
  assert.equal(formatDoDont(`a\n${'x'.repeat(10_001)}`).length, 10_003, 'a long text was cut');
});

test('only whole rules go into a request', () => {
  assert.deepEqual(rulesWithin(['12345', '12345', '1'], 14), ['12345', '12345']);
  assert.deepEqual(rulesWithin(['12345'], 3), []);
});
