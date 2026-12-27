import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

test('the app window loads no code from the internet: it would get the desktop bridge (#20)', () => {
  const html = readFileSync('studio.html', 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src="(https?:)?\/\//i);
  assert.doesNotMatch(html, /importmap/i);
  const src = /src="\/(vendor\/tailwindcss\/[^"]+)"/.exec(html)?.[1];
  assert.ok(src, 'Tailwind comes with the app');
  assert.equal(createHash('sha256').update(readFileSync(`public/${src}`)).digest('hex'), '176e894661aa9cdc9a5cba6c720044cbbf7b8bd80d1c9a142a7c24b1b6c50d15', 'the published 3.4.17 file, unchanged');
});

test('the app window loads no font or picture from the internet when it starts (#94)', () => {
  for (const file of ['studio.html', 'index.css', 'src/components/AuthScreen.tsx']) assert.doesNotMatch(readFileSync(file, 'utf8'), /(@import|url\(|src=|href=)\s*["'(]*https?:/i, file);
});
