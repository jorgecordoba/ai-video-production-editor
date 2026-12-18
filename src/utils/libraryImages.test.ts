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
