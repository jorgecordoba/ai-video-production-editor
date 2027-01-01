import test from 'node:test';
import assert from 'node:assert/strict';
import { fileDownload, imageDownload } from './imageLink.ts';
import { projectRelativePath } from './fileUrl.ts';
import { showable } from './showable.ts';

test('a long address shows its start, its end and how much is left out (#268)', () => {
  const shown = showable(`file:///p/${'a/../'.repeat(600)}secret.txt`);
  assert.ok(shown.length < 2000);
  assert.match(shown, /^file:\/\/\/p\//);
  assert.match(shown, /characters left out …\]/);
  assert.match(shown, /secret\.txt$/);
  assert.equal(showable('short'), 'short');
});

test('a tab or a line break inside an address is not a file of the folder (#268)', () => {
  assert.equal(projectRelativePath('file:///p/film/media/a.mp4', 'file:///p/film'), 'media/a.mp4');
  for (const gap of ['\t', '\n', '\r']) assert.equal(projectRelativePath(`file:///p/film/.${gap}./other/a.mp4`, 'file:///p/film'), null);
});

test('a download never opens another site over the app (#269)', () => {
  for (const make of [fileDownload, imageDownload]) {
    assert.deepEqual(make('https://a.example/x.png'), { href: 'https://a.example/x.png', download: '', target: '_blank', rel: 'noopener noreferrer' });
    for (const bad of ['javascript:alert(1)', '//a.example/x', 'data:text/html,x', '', null]) assert.equal(make(bad), null);
  }
  assert.ok(fileDownload('data:video/mp4;base64,AA=='));
});
