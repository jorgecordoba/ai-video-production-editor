import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error a plain script, shared with the E2E tests
import { FIXTURES, png } from '../../tests/fixtures/make-projects.mjs';

const text = (kind: string) => {
  const { files, project } = FIXTURES[kind]();
  return JSON.stringify(project) + Object.entries(files).filter(([name]) => /\.(json|txt)$/.test(name)).map(([, content]) => String(content)).join('');
};

test('project fixtures: always the same, with every file they name', () => {
  for (const kind of Object.keys(FIXTURES)) {
    const [one, two] = [FIXTURES[kind](), FIXTURES[kind]()];
    assert.deepEqual(one, two, kind);
    const paths = [...JSON.stringify(one.project).matchAll(/"(media\/[^"]+)"/g)].map((match) => match[1]);
    for (const path of paths) assert.ok(one.files[path], `${kind}: ${path} is missing`);
  }
  assert.notDeepEqual(png(1), png(2));
});

test('project fixtures: the large one has 60 scenes and 300 shots', () => {
  const { shotPrompts } = FIXTURES.large().project.projectHub;
  assert.equal(shotPrompts.length, 300);
  assert.equal(new Set(shotPrompts.map((shot: { sceneNumber: number }) => shot.sceneNumber)).size, 60);
});

test('project fixtures: no keys, no e-mail addresses and no outside links', () => {
  for (const kind of Object.keys(FIXTURES)) {
    assert.doesNotMatch(text(kind), /https?:\/\/|[\w.]+@[\w-]+\.\w|\b(sk|key|r8|AIza)[-_][A-Za-z0-9]{8,}/, kind);
  }
});
