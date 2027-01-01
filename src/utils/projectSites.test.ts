import test from 'node:test';
import assert from 'node:assert/strict';
import { allowSites, rememberSites, isOnTheWeb, sitesOf } from './projectSites.ts';

const memory = () => { const kept = new Map<string, string>(); return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } }; };
const project = {
  collaboration: { meetingLinks: [{ url: 'https://meet.example/a' }], storageLinks: [{ url: 'https://rushes.example/a' }] },
  mediaItems: [{ url: 'https://b.example/clip.mp4', sourceUrl: 'https://said.example/page' }, { url: 'file:///p/a.mp4' }],
  storyBible: { script: 'See https://text.example/x', posterUrl: 'https://a.example/poster.png' },
  projectHub: { shotPrompts: [{ videoVersions: ['https://b.example/2.mp4'], imageUrl: 'data:image/png;base64,AA==', runwayPendingTasks: [{ statusUrl: 'https://queue.example/1' }] }] },
};

test('the sites of a project are those of its media, not those of its texts (#269)', () => {
  assert.deepEqual(sitesOf(project), ['a.example', 'b.example']);
  assert.deepEqual(sitesOf({ mediaItems: [{ url: 'https://a.example:8443/p.png' }, { url: 'https://203.0.113.5/p.png' }, { url: 'https://films.test/p.png' }] }), ['203.0.113.5', 'a.example:8443', 'films.test'], 'all that the page would load');
});

test('a project of somebody else asks once before its sites are contacted (#269)', () => {
  const storage = memory();
  const asked: string[] = [];
  const say = (answer: boolean) => (text: string) => { asked.push(text); return answer; };
  assert.equal(allowSites('/p', project, say(false), storage), false);
  assert.match(asked[0], /a\.example\nb\.example/);
  assert.equal(allowSites('/p', project, say(true), storage), true);
  assert.equal(allowSites('/p/', project, say(false), storage), true, 'not asked again');
  assert.equal(asked.length, 2);
  assert.equal(allowSites('/p', { url: 'https://new.example/x.png' }, say(false), storage), false, 'a new site is');
  assert.equal(allowSites('/q', project, say(false), storage), false, 'another folder is another project');
});

test('what was saved here is not asked about (#269)', () => {
  const storage = memory();
  rememberSites('C:\\Films\\one', sitesOf(project), storage);
  assert.equal(allowSites('C:/Films/one', project, () => assert.fail('asked'), storage), true);
});

test('an address is on the web however it is written (#269)', () => {
  for (const url of ['https://a.example/p.png', 'https://this.page/p.png', 'https:a.example/p.png', 'https:/a.example/p.png', ' \u0001https://a.example/p.png', 'ht\ttps://a.example/p.png', '//a.example/p.png', '\\\\a.example\\p.png']) assert.equal(isOnTheWeb(url), true, url);
  for (const url of ['file:///p/a.png', 'data:image/png;base64,AA==', 'blob:x', 'media/a.png', '/p/a.png', 'C:\\p\\a.png', '']) assert.equal(isOnTheWeb(url), false, url);
});
