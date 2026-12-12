import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otherProjectInFolderMessage, sameProjectFolder } from './projectFolder.ts';

test('sameProjectFolder ignores slash style, a trailing slash and drive-path case', () => {
    assert.equal(sameProjectFolder('C:\\Films\\Ep 1', 'c:/Films/ep 1/'), true);
    assert.equal(sameProjectFolder('/home/jo/ep1/', '/home/jo/ep1'), true);
    assert.equal(sameProjectFolder('/home/jo/Ep1', '/home/jo/ep1'), false, 'POSIX paths are case-sensitive');
    assert.equal(sameProjectFolder('C:\\Films\\A', 'C:\\Films\\B'), false);
    assert.equal(sameProjectFolder(null, 'C:\\Films\\A'), false);
    assert.match(otherProjectInFolderMessage('C:\\Films\\B'), /already holds another project/);
});
