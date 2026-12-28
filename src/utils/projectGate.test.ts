import test from 'node:test';
import assert from 'node:assert/strict';
import { joinProjectFolder, newProjectFile, newProjectFolderProblem, parseRecentProjects, projectFolderName, startupProjectPath, syncForSaveAsCopy } from './projectGate.ts';

test('projectFolderName makes a safe folder name or refuses (#31)', () => {
  assert.equal(projectFolderName('  Náutica: puerto / noche?  '), 'Náutica puerto noche');
  assert.equal(projectFolderName('Final cut...'), 'Final cut');
  assert.equal(projectFolderName('CON'), 'CON project');
  assert.equal(projectFolderName('..'), null);
  assert.equal(projectFolderName(' / \\ '), null);
  assert.equal(projectFolderName('x'.repeat(200))!.length, 80);
  assert.equal(projectFolderName('nul.take'), 'nul project.take');
  assert.equal(projectFolderName('CON.txt'), 'CON project.txt');
  assert.equal(projectFolderName('nul.json'), 'nul project.json project');
  // A name ending in .json would make the save code write into the parent folder (#31 review).
  assert.equal(projectFolderName('Film.json'), 'Film.json project');
  assert.equal(projectFolderName('Film.JSON  '), 'Film.JSON project');
  assert.equal(projectFolderName('COM¹'), 'COM¹ project');
  assert.equal(projectFolderName(`${'y'.repeat(79)}.z`), 'y'.repeat(79));
});

test('joinProjectFolder keeps the parent\'s separator (#31)', () => {
  assert.equal(joinProjectFolder('C:\\Users\\Me\\Films', 'Puerto'), 'C:\\Users\\Me\\Films\\Puerto');
  assert.equal(joinProjectFolder('C:\\', 'Puerto'), 'C:\\Puerto');
  assert.equal(joinProjectFolder('\\\\server\\share\\', 'Puerto'), '\\\\server\\share\\Puerto');
  assert.equal(joinProjectFolder('/home/me/films/', 'Puerto'), '/home/me/films/Puerto');
  assert.equal(joinProjectFolder('/', 'Puerto'), '/Puerto');
});

test('startupProjectPath: the crashed project, else the latest opened, else none (#31)', () => {
  const recents = [
    { path: '/a', name: 'A', lastOpened: '2026-12-10T10:00:00Z' },
    { path: '/b', name: 'B', lastOpened: '2026-12-14T10:00:00Z' },
  ];
  assert.equal(startupProjectPath({ recentProjects: recents }), '/b');
  assert.equal(startupProjectPath({ crashRecoveryPath: '/c', recentProjects: recents }), '/c');
  assert.equal(startupProjectPath({ tabPath: '/t', crashRecoveryPath: '/c', recentProjects: recents }), '/t', 'a tab that is reloaded keeps its own');
  assert.equal(startupProjectPath({ recentProjects: [] }), null);
  // A network share is listed in the dialog, not opened unasked.
  assert.equal(startupProjectPath({ recentProjects: [{ path: '\\\\server\\films\\P', name: 'P', lastOpened: '2026-12-15T00:00:00Z' }, ...recents] }), '/b');
  assert.equal(newProjectFolderProblem('/f/P', { exists: true }), 'A project already exists in /f/P. Open it, or choose another name.');
  assert.match(newProjectFolderProblem('/f/P', { exists: false, folderExists: true, empty: false })!, /not empty/);
  assert.equal(newProjectFolderProblem('/f/P', { exists: false, folderExists: true, empty: true }), null);
  assert.equal(newProjectFolderProblem('/f/P', { exists: false }), null);
  assert.deepEqual(parseRecentProjects('not json'), []);
  assert.deepEqual(parseRecentProjects(JSON.stringify([{ path: '' }, { path: '/x', name: 'X', lastOpened: '' }])).map((entry) => entry.path), ['/x']);
  assert.deepEqual(newProjectFile('  ', '2026-12-14T00:00:00Z'), { version: 3, name: 'Untitled Project', savedAt: '2026-12-14T00:00:00Z' });
});

test('a Save As copy is not linked to the original cloud file (#31 review)', () => {
  const copy = syncForSaveAsCopy({ provider: 'google-drive', rootPath: 'Films', autoSync: true, remoteFileId: 'abc', remoteFolderId: 'def', remotePath: '/x' } as never);
  assert.deepEqual(copy, { provider: undefined, rootPath: '', autoSync: true });
});
