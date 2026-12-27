#!/usr/bin/env node
/**
 * Prepares what `npm run test:handoff` reads the exports with, in .venv-handoff (not in the repository): the official
 * OpenTimelineIO library, lxml, and Apple's DTD of FCPXML 1.10, which is Apple's and is only published in its
 * documentation. The one step that uses the network; every file is checked against a known hash.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const folder = join(root, '.venv-handoff');
const python = join(folder, 'bin', 'python');
const DTD = join(folder, 'FCPXMLv1_10.dtd');
const DTD_PAGE = 'https://developer.apple.com/tutorials/data/documentation/professional-video-applications/document-type-definition.json';
const DTD_SHA256 = '20b661a6cd68f65ac90fbabd50a5bf0963ae5dc10591a3ae33e5d12fa915b956';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

if (!existsSync(python)) execFileSync('python3', ['-m', 'venv', folder], { stdio: 'inherit' });
execFileSync(python, ['-I', '-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--only-binary', ':all:', '--require-hashes', '-r', join(root, 'tests', 'handoff', 'requirements.txt')], { stdio: 'inherit' });

if (!existsSync(DTD) || sha256(readFileSync(DTD)) !== DTD_SHA256) {
  const answer = await fetch(DTD_PAGE, { signal: AbortSignal.timeout(30_000) });
  if (!answer.ok) throw new Error(`Apple's documentation answered ${answer.status}.`);
  const listings = [];
  const look = (part) => {
    if (!part || typeof part !== 'object') return;
    if (part.type === 'codeListing' && Array.isArray(part.code)) listings.push(`${part.code.join('\n')}\n`);
    Object.values(part).forEach(look);
  };
  look((await answer.json()).primaryContentSections);
  const dtd = listings.find((text) => sha256(text) === DTD_SHA256);
  if (!dtd) throw new Error(`The DTD in Apple's documentation is not the one of FCPXML 1.10 that is known. Look at what changed: ${DTD_PAGE}`);
  writeFileSync(DTD, dtd);
}
console.log('Ready: npm run test:handoff');
