// The projects as the computer around a container sees them (#122).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHost, hostFolderOf, onHost } from './hostFolder.ts';
import { clipFileUrl } from './sequenceSources.ts';

test('a path of the container is that of the computer around it, on Windows, Linux and a share', () => {
  const on = (there: string, path: string, here = '/projects') => onHost(hostFolderOf(here, there), path);
  assert.equal(on('D:\\Films\\', '/projects/My film/a.mp4'), 'D:\\Films\\My film\\a.mp4');
  assert.equal(on('/home/ann/Films/', '/projects/Mañana #1', '/projects/'), '/home/ann/Films/Mañana #1');
  assert.equal(on('\\\\nas\\films', '/projects/x'), '\\\\nas\\films\\x');
  assert.equal(on('D:\\', '/projects/x'), 'D:\\x');
  assert.equal(on('D:\\', '/projects'), 'D:\\');
  assert.equal(on('/', '/projects'), '/');
  assert.equal(on('/', '/projects/My film'), '/My film');
  assert.equal(on('/home/ann', '/projects-of-another/x'), null);
  assert.equal(on('/home/ann', '/data/x'), null);
  assert.equal(onHost(null, '/projects/x'), null);
  for (const path of ['/projects/../etc/x', '/projects/a/..', '/projects/a\\..\\..\\x']) assert.equal(on('D:\\Films', path), null, path);
});

test('and the other way, where Windows does not tell capitals apart', () => {
  const back = (there: string, path: string) => fromHost(hostFolderOf('/projects', there), path);
  assert.equal(back('D:\\Films', 'd:\\films\\My film'), '/projects/My film');
  assert.equal(back('D:\\Films', 'D:/Films/Mañana'), '/projects/Mañana');
  assert.equal(back('D:\\Films', 'D:\\Films'), '/projects');
  assert.equal(back('D:\\', 'D:\\'), '/projects');
  assert.equal(back('D:\\', 'd:\\My film\\'), '/projects/My film');
  assert.equal(back('/', '/Films/A'), '/projects/Films/A');
  assert.equal(back('D:\\Films', 'D:\\Films 2\\x'), null);
  assert.equal(back('/home/ann/Films', '/home/ann/Films/x'), '/projects/x');
  assert.equal(back('/home/ann/Films', '/home/ann/films/x'), null);
  assert.equal(back('D:\\Films', 'D:\\Films\\..\\x'), null);
});

test('what is not a full path is refused at the start', () => {
  for (const there of ['Films', './Films', '~/Films', '', 'D:', 'https://x/y', '/home/../etc', '/home/\u202eann', `/${'a'.repeat(1001)}`]) assert.throws(() => hostFolderOf('/projects', there), /full path/, there);
});

test('the files of a clip, in the project and outside it, are named as the computer around the container finds them', () => {
  const around = hostFolderOf('/projects', 'D:\\Films');
  const url = clipFileUrl('/projects/My film', onHost(around, '/projects/My film'), around);
  assert.equal(url({ path: 'media/á #1.mp4', url: '' }), 'file:///D:/Films/My%20film/media/%C3%A1%20%231.mp4');
  assert.equal(url({ path: null, url: 'file:///projects/Shared/b.wav' }), 'file:///D:/Films/Shared/b.wav');
  assert.equal(url({ path: null, url: '/projects/Shared/b.wav' }), 'file:///D:/Films/Shared/b.wav');
  assert.equal(url({ path: null, url: 'file:///data/voice.wav' }), 'file:///data/voice.wav');
});
