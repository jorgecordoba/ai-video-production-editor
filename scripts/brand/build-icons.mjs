#!/usr/bin/env node
/**
 * The files of the logo, from src/brand/appLogo.ts:
 *   docs/assets/logo/    logo-dark.svg, logo-light.svg, logo-mono.svg, mark.svg
 *   public/              favicon.svg, favicon.ico (16, 32, 48), app-icon.png (512)
 *   build/icon.png       1024
 *
 *   node scripts/brand/build-icons.mjs
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, canvasLib, ensureDir, loadTs } from './brand-lib.mjs';

const { logoSvg, markSvg, monoLogoSvg, tinyMarkSvg } = await loadTs('src/brand/appLogo.ts');
const { LOGO_PALETTES } = await loadTs('src/brand/brandTokens.ts');

const logos = ensureDir(join(ROOT, 'docs', 'assets', 'logo'));
writeFileSync(join(logos, 'logo-dark.svg'), logoSvg(LOGO_PALETTES.dark));
writeFileSync(join(logos, 'logo-light.svg'), logoSvg(LOGO_PALETTES.light));
writeFileSync(join(logos, 'logo-mono.svg'), monoLogoSvg('#1F2937'));
writeFileSync(join(logos, 'mark.svg'), markSvg());
// The tab of the browser is 16 pixels: only the bars.
writeFileSync(join(ROOT, 'public', 'favicon.svg'), tinyMarkSvg());

const png = async (px) => {
  // A size in the text of the SVG makes it drawn at that size, not scaled as a picture.
  const svg = (px <= 16 ? tinyMarkSvg() : markSvg()).replace('<svg ', `<svg width="${px}" height="${px}" `);
  const canvas = canvasLib.createCanvas(px, px);
  canvas.getContext('2d').drawImage(await canvasLib.loadImage(Buffer.from(svg)), 0, 0, px, px);
  return canvas.toBuffer('image/png');
};
writeFileSync(join(ROOT, 'public', 'app-icon.png'), await png(512));
writeFileSync(join(ROOT, 'build', 'icon.png'), await png(1024));

// An .ico is a list of sizes and then the pictures, here PNG.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
images.reduce((offset, image, index) => {
  const at = 6 + 16 * index;
  header.writeUInt8(sizes[index], at);
  header.writeUInt8(sizes[index], at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(image.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  return offset + image.length;
}, header.length);
writeFileSync(join(ROOT, 'public', 'favicon.ico'), Buffer.concat([header, ...images]));
console.log('wrote docs/assets/logo, public/favicon.svg, favicon.ico, app-icon.png and build/icon.png');
