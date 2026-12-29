import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeText } from './decodeText.ts';

test('a text of another program keeps its letters (#157)', () => {
  const text = 'INT. CAFÉ — «Mañana»';
  assert.equal(decodeText(new TextEncoder().encode(text)), text);
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)])), text);
  assert.equal(decodeText(Uint8Array.from(Buffer.from('CAFÉ «Mañana»', 'latin1'))), 'CAFÉ «Mañana»');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, ...Buffer.from(text, 'utf16le')])), text);
  assert.equal(decodeText(new Uint8Array([0xfe, 0xff, ...Buffer.from(text, 'utf16le').swap16()])), text);
});
