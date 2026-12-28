import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);

test('the only page is the studio (#103)', () => {
  assert.deepEqual(readdirSync(root).filter((name) => name.endsWith('.html')), ['index.html']);
  assert.match(readFileSync(new URL('index.html', root), 'utf8'), /src="\/src\/index\.tsx"/);
  for (const gone of ['api', 'packages', 'components', 'workspaces', 'services', 'hooks', 'utils', 'index.tsx', 'constants.tsx', 'src/portal', 'src/landing']) assert.ok(!existsSync(new URL(gone, root)), gone);
});

test('no account, billing or shared-session service is left in the studio (#103)', () => {
  const { dependencies, devDependencies } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const service = /supabase|stripe\b(?!s)|hocuspocus|\byjs\b/i;
  assert.deepEqual(Object.keys({ ...dependencies, ...devDependencies }).filter((name) => service.test(name)), []);
  const imports = /(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g;
  for (const dir of ['src', 'server']) {
    for (const file of readdirSync(new URL(dir, root), { recursive: true, encoding: 'utf8' })) {
      if (!/\.(tsx?|[cm]?js)$/.test(file)) continue;
      const text = readFileSync(new URL(`${dir}/${file}`, root), 'utf8');
      assert.deepEqual([...text.matchAll(imports)].map((found) => found[1]).filter((name) => service.test(name)), [], file);
      if (!file.endsWith('localOnly.test.ts')) assert.doesNotMatch(text, /VITE_(SUPABASE|STRIPE|HOCUSPOCUS|BYOK)|\/api\/(byok|billing|stripe|teams)\//, file);
    }
  }
});

/** Parts taken out (Epic 3). Their data in old projects is kept by every save (#95). */
test('the parts taken out do not come back', () => {
  const gone = /CompositingWorkspace|\/fusion-(?:ae|nuke|pro|shared)\/|\/exr\/|corridor-?key|surface-?map|compositingNodeStudio|natronCompositorGraph|(?:ae|fusion|compositingAi|setdesign\w*|sceneMap|previs|world|vr)Tools|\/(?:setdesign|set-pro|shotdesigner|previs|vr|vr360Reframe)\/|(?:SetDesign|SceneMap|Previs|WorldGeneration)Workspace|worldLabs|sketchfab|library-download|midjourney|notebooklm|audio-?mastering|audio-?remaster|\/(?:photo-pro|sound-pro|sound|audioMastering|audio_mastering)\/|(?:Photo|Design|Sound|Node|Avatar|Microdrama|Analysis)Workspace|(?:photo|photoAi|sound|soundMedia|nodes|avatar|analysis|design)Tools|(?:sonauto|sonilo)Service|\/fx\/|\/ofx\/|fx-?bake|fx-probes|film-emulation|\/color-pro\/|(?:Grading|Plugins)Workspace|pluginService|colorWheels|(?:color|colorAi|fx)Tools|\/(?:cut-pro|edit-pro|media-pro|export-pro)\/|(?:Trim|Import)Workspace|auto-?cut|(?:Effects|Titles|Transitions|Lookbook|Inspector|MusicAssistant)Panel|speed-?ramp|keyframes|clipAnimation|clipEffectLayers|colorGrading|openColorIO|vfx(?:Handoff|Script)|render-?(?:cache|segments)|playback-?(?:cache|store)|media-browse|export-(?:settings|frame-cuts)|(?:cut|editPanels|effectControls|playback|exportAi)Tools/i;
  const left = ['src', 'server', 'scripts'].flatMap((dir) => readdirSync(new URL(dir, root), { recursive: true, encoding: 'utf8' }).map((file) => `${dir}/${file.replaceAll('\\', '/')}`)).filter((file) => gone.test(file));
  assert.deepEqual(left, []);
  assert.doesNotMatch(readFileSync(new URL('src/types.ts', root), 'utf8'), /'(?:COMPOSITING|TEAM|SET_DESIGN|SCENE_MAP|PREVIS|WORLD_GEN|MICRODRAMA|DESIGN|NODES|PHOTO|SOUND|AVATAR|ANALYSIS|NOTEBOOKLM|POST|PLUGINS|TRIM|IMPORT)'/);
  assert.doesNotMatch(readFileSync(new URL('src/backend/httpOperations.ts', root), 'utf8'), /corridorKey|surfaceMaps|library3d|midjourney|audioMastering|audioRemaster|notebooklm|\bofx|'fx:|mediaBrowse|playback:|exportVideo|listSystemFonts/i);
  for (const folder of ['native', 'luts']) assert.ok(!existsSync(new URL(folder, root)), folder);
  const { dependencies } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.deepEqual(Object.keys(dependencies).filter((name) => /^three$|^@types\/three|onnxruntime|react-markdown|^reactflow$|^fluent-ffmpeg$|^font-list$/.test(name)), []);
  // Its folder keeps captures of the signed-in window: no agent opens them without a question (#107).
  assert.doesNotMatch(readFileSync(new URL('server/services/studio-services.js', root), 'utf8').match(/ownFolders: .*/)![0], /midjourney/);
});

test('nothing of the desktop app is left (#123)', () => {
  const { main, build, scripts, dependencies, devDependencies } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.deepEqual([main, build], [undefined, undefined]);
  assert.deepEqual(Object.keys({ ...scripts, ...dependencies, ...devDependencies }).filter((name) => /electron/i.test(name)), []);
  for (const gone of ['electron', 'build/icon.icns', 'build/icon.ico', 'scripts/runway-dev-proxy-handler.cjs', 'scripts/build-main.js', 'scripts/notarize.js', '.github/workflows/desktop-release.yml']) assert.ok(!existsSync(new URL(gone, root)), gone);
  for (const dir of ['src', 'server', 'scripts', 'tests', '.github']) {
    for (const file of readdirSync(new URL(dir, root), { recursive: true, encoding: 'utf8' }).filter((name) => /\.([cm]?[jt]sx?|ya?ml)$/.test(name) && !name.endsWith('localOnly.test.ts'))) {
      assert.doesNotMatch(readFileSync(new URL(`${dir}/${file}`, root), 'utf8'), /(?:from|require\(|import\()\s*['"](?:@electron\/|electron)|window\.electron\b|versions\.electron|electron-builder|ELECTRON_RUN/, `${dir}/${file}`);
    }
  }
});

test('one version, with its notes, and nothing taken at its latest (#154)', () => {
  const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
  const { version, dependencies, devDependencies, bugs, repository } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version]);
  assert.ok(existsSync(new URL(`docs/release-notes/ai-video-studio-${version}.md`, root)), version);
  assert.deepEqual(Object.entries({ ...dependencies, ...devDependencies }).filter(([, range]) => !/\d/.test(String(range))), []);
  // Problems of this fork are not reported to the original project.
  for (const [name, text] of [['bugs', bugs.url], ['repository', repository.url], ['issues', read('.github/ISSUE_TEMPLATE/config.yml')], ['security', read('SECURITY.md')]]) assert.doesNotMatch(text, /LudwigKienle/, name);
});
