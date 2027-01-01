import test from 'node:test';
import assert from 'node:assert/strict';
import { addReferenceImages, filterLibraryImages, groupLibraryImages, isOfferableLibraryUrl, libraryImagesFromAssets, safeReferenceName, urlForState } from './libraryImages.ts';

test('libraryImagesFromAssets: images and references only, current project first, no duplicate URLs', () => {
    const images = libraryImagesFromAssets([
        { name: 'Old frame', kind: 'image', url: 'file:///old/old.png', projectName: 'Old', origin: 'recent', projectPath: '/old' },
        { name: 'Outside', kind: 'image', url: 'file:///etc/x.png', projectName: 'Old', origin: 'recent', projectPath: '/old' },
        { name: 'Clip', kind: 'video', url: 'file:///clip.mp4', projectName: 'Now', origin: 'current' },
        { name: 'Maya', kind: 'reference', url: 'file:///maya.png', projectName: 'Now', origin: 'current', detail: 'character' },
        { name: 'Same image again', kind: 'image', url: 'file:///maya.png', projectName: 'Old', origin: 'recent' },
        { name: 'No url', kind: 'image', url: null, projectName: 'Now', origin: 'current' },
    ]);
    assert.deepEqual(images, [
        { url: 'file:///maya.png', label: 'Maya · character', group: 'This project · Now' },
        { url: 'file:///old/old.png', label: 'Old frame', group: 'Recent · Old' },
    ]);
});

test('filterLibraryImages matches every word in label or group; groupLibraryImages keeps first-seen order', () => {
    const images = [
        { url: 'a', label: 'Maya · sheet', group: 'Concept · Characters' },
        { url: 'b', label: 'Beach', group: 'Concept · Locations' },
        { url: 'c', label: 'Maya close-up', group: 'Media library' },
    ];
    assert.deepEqual(filterLibraryImages(images, '  ').map((image) => image.url), ['a', 'b', 'c']);
    assert.deepEqual(filterLibraryImages(images, 'maya CONCEPT').map((image) => image.url), ['a']);
    assert.deepEqual(groupLibraryImages(images).map((group) => [group.group, group.images.length]), [['Concept · Characters', 1], ['Concept · Locations', 1], ['Media library', 1]]);
});

test('addReferenceImages skips URLs already in the list and stops at the cap', () => {
    const list = [{ url: 'a' }];
    assert.equal(addReferenceImages(list, [{ url: 'a' }], 3), list, 'unchanged list is returned as is');
    assert.deepEqual(addReferenceImages(list, [{ url: 'b' }, { url: 'b' }, { url: 'c' }, { url: 'd' }], 3), [{ url: 'a' }, { url: 'b' }, { url: 'c' }]);
    assert.equal(addReferenceImages(list, [{ url: 'b' }], 1), list, 'full list');
});

test('isOfferableLibraryUrl: recent projects offer only files inside their own folder', () => {
    assert.equal(isOfferableLibraryUrl('file:///home/me/old/media/images/a.png', 'recent', '/home/me/old'), true);
    assert.equal(isOfferableLibraryUrl('file:///home/me/.ssh/id_rsa', 'recent', '/home/me/old'), false, 'outside the folder');
    assert.equal(isOfferableLibraryUrl('file:///home/me/old/%2e%2e/secret.png', 'recent', '/home/me/old'), false, 'encoded ..');
    assert.equal(isOfferableLibraryUrl('file:///home/me/oldish/a.png', 'recent', '/home/me/old'), false, 'prefix is not a parent');
    assert.equal(isOfferableLibraryUrl('file:///C:/Projects/Old/media/a.png', 'recent', 'c:\\projects\\old'), true, 'Windows drive, any case');
    assert.equal(isOfferableLibraryUrl('file://server/share/a.png', 'recent', '/home/me/old'), false, 'UNC');
    assert.equal(isOfferableLibraryUrl('file:///home/me/old/a.png', 'recent', null), false, 'no folder');
    assert.equal(isOfferableLibraryUrl('https://cdn.example.com/a.png', 'recent', '/home/me/old'), false, 'remote from a recent project');
    assert.equal(isOfferableLibraryUrl('https://cdn.example.com/a.png', 'current', '/home/me/now'), true);
    assert.equal(isOfferableLibraryUrl('file:///elsewhere/import.png', 'current', '/home/me/now'), true, 'imports linked in place');
    assert.equal(isOfferableLibraryUrl('http://example.com/a.png', 'current', null), false);
    assert.equal(isOfferableLibraryUrl('data:image/png;base64,AAAA', 'recent', null), true);
    assert.equal(isOfferableLibraryUrl('data:text/html,<b>x</b>', 'current', null), false);
    assert.equal(isOfferableLibraryUrl('data:image/svg+xml;base64,PHN2Zz4=', 'current', null), false, 'SVG');
    assert.equal(isOfferableLibraryUrl('javascript:alert(1)', 'current', null), false);
});

test('safeReferenceName and urlForState keep prompts and state dumps small and clean', () => {
    assert.equal(safeReferenceName('Hero\n\u202Eshot\t1'), 'Hero shot 1');
    assert.equal(safeReferenceName('x'.repeat(100)).length, 60);
    assert.equal(urlForState('data:image/png;base64,AAAA'), 'local file');
    assert.equal(urlForState('blob:http://x/1'), 'local file');
    assert.equal(urlForState('file:///p/a.png'), 'file:///p/a.png');
});

test('isOfferableLibraryAudioUrl: inline audio yes, other inline data no, file rules as for images (#58)', async () => {
  const { isOfferableLibraryAudioUrl } = await import('./libraryImages.ts');
  assert.equal(isOfferableLibraryAudioUrl('data:audio/mpeg;base64,SUQz', 'current'), true);
  assert.equal(isOfferableLibraryAudioUrl('data:image/png;base64,AAAA', 'current'), false);
  assert.equal(isOfferableLibraryAudioUrl('data:text/html;base64,AAAA', 'current'), false);
  assert.equal(isOfferableLibraryAudioUrl('file:///home/me/p/media/line.mp3', 'current'), true);
  assert.equal(isOfferableLibraryAudioUrl('file://server/share/line.mp3', 'current'), false);
});

test('reference images sent to Omni (#71): project media and public https only', async () => {
  const { isSendableReferenceImageUrl } = await import('./libraryImages.ts');
  for (const url of ['data:image/png;base64,AAAA', 'blob:file:///1', 'file:///home/me/project/a.png', 'https://cdn.example.com/a.png']) {
    assert.equal(isSendableReferenceImageUrl(url, '/home/me/project'), true, url);
  }
  for (const url of ['http://192.168.1.20/a.png', 'https://127.0.0.1/a.png', ' https://127.0.0.1/a.png', '\thttps://nas.local/a.png', 'file://server/share/a.png', ' file:///home/me/a.png', 'data:image/svg+xml,<svg/>', '']) {
    assert.equal(isSendableReferenceImageUrl(url, '/home/me/project'), false, url);
  }
});

test('saved reference lists (#71): what points outside the project comes back unticked', async () => {
  const { filmingReferencesFromSave } = await import('./libraryImages.ts');
  const load = (list: unknown) => filmingReferencesFromSave(list, (path) => (/^https:/.test(path) ? path : `file:///home/me/project/${path}`), '/home/me/project');
  assert.equal(load([{ id: '0', label: 'Old', path: 'https://cdn.example.com/b.png' }])![0].enabled, undefined, 'an older project saved the link as the path');
  const loaded = load([
    { id: '1', label: 'Own', path: 'media/a.png' },
    { id: '2', label: 'Escapes', path: '../../secret.png' },
    { id: '3', label: 'Outside', url: 'file:///home/me/Pictures/id.png', enabled: true },
    { id: '4', label: 'LAN', url: 'http://192.168.1.20/a.png' },
    { id: '5', label: 'Web', url: 'https://cdn.example.com/a.png' },
    { id: '6', label: 'Off', url: 'data:image/png;base64,AAAA', enabled: false },
    null, 'x',
  ])!;
  assert.deepEqual(loaded.map((ref) => [ref.label, ref.enabled !== false]), [['Own', true], ['Escapes', false], ['Outside', false], ['LAN', false], ['Web', true], ['Off', false]]);
  assert.equal(loaded[2].url, 'file:///home/me/Pictures/id.png', 'kept in the list, so the user can tick it');
  assert.equal(load({}), undefined);
  assert.equal(load(undefined), undefined);
  assert.deepEqual(load([]), [], 'an emptied list stays empty');
  assert.equal(load([{ id: '7', label: 5, url: 7 }])![0].url, '');
});

test('reference images of a project on a network share (#71): its own folder only', async () => {
  const { isSendableReferenceImageUrl } = await import('./libraryImages.ts');
  const { projectFileUrl } = await import('./fileUrl.ts');
  const share = '\\\\nas\\films\\Prologue';
  assert.equal(isSendableReferenceImageUrl(projectFileUrl(share, 'media/a b.png'), share), true);
  for (const url of ['file://nas/films/Other/a.png', 'file://nas/films/Prologue/../Other/a.png', 'file://nas/films/Prologue/..%2fOther/a.png', 'file://evil/films/Prologue/a.png']) {
    assert.equal(isSendableReferenceImageUrl(url, share), false, url);
  }
});

test('image addresses set by an agent, and picked frame files (#20)', async () => {
  const { agentMediaUrl, imageUploadProblem } = await import('./libraryImages.ts');
  assert.equal(agentMediaUrl(' https://v3.fal.media/a.png '), 'https://v3.fal.media/a.png');
  assert.equal(agentMediaUrl('file:///home/me/a.png'), 'file:///home/me/a.png');
  assert.equal(agentMediaUrl(''), null);
  assert.equal(agentMediaUrl('data:video/mp4;base64,AA', null, 'video'), 'data:video/mp4;base64,AA');
  assert.equal(agentMediaUrl('data:audio/mpeg;base64,AA', null, 'audio'), 'data:audio/mpeg;base64,AA');
  assert.throws(() => agentMediaUrl('data:image/png;base64,AA', null, 'video'), /not allowed/);
  assert.throws(() => agentMediaUrl('data:video/mp4;base64,AA'), /image address is not allowed/);
  assert.throws(() => agentMediaUrl('http://192.168.1.1/a.mp4', null, 'video'), /video address is not allowed/);
  for (const url of ['http://192.168.1.2/a.png', 'https://192.168.1.2/a.png', 'file://nas/a.png', 'javascript:1', 'data:text/html,x']) assert.throws(() => agentMediaUrl(url), /not allowed/, url);
  assert.equal(imageUploadProblem({ name: 'a.png', type: 'image/png', size: 10 }), '');
  assert.match(imageUploadProblem({ name: 'a.mov', type: 'video/quicktime', size: 10 }), /not an image/);
  assert.match(imageUploadProblem({ name: 'a.svg', type: 'image/svg+xml', size: 10 }), /is an SVG/);
  assert.match(imageUploadProblem({ name: 'a.png', type: 'image/png', size: 21 * 1024 * 1024 }), /over 20 MB/);
});

test('a clip that a take follows is a video of the project or of a public site (#283)', async () => {
  const { isSendableVideoUrl } = await import('./libraryImages.ts');
  const can = (url: string) => isSendableVideoUrl(url, '/home/me/project');
  for (const url of ['https://cdn.example.com/a.mp4', 'blob:http://127.0.0.1/1', 'data:video/mp4;base64,AAAA', 'file:///home/me/project/media/a.mp4']) assert.equal(can(url), true, url);
  for (const url of ['http://127.0.0.1:4310/api/v1/settings', 'http://192.168.1.1/a.mp4', 'https://localhost/a.mp4', '/api/v1/settings', 'data:text/html;base64,AAAA', 'data:image/svg+xml;base64,AAAA', 'file://server/share/a.mp4', 'ftp://example.com/a.mp4', '']) assert.equal(can(url), false, url);
});
