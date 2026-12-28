const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const production = process.env.NODE_ENV === 'production';

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
const shared = {
    bundle: true,
    platform: 'node',
    minify: production,
    sourcemap: !production,
    format: 'cjs',
};
const external = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
    'electron',
    'fsevents'
];

Promise.all([esbuild.build({
    ...shared,
    // studio-mcp-stdio.js ships next to main.js: agent-connect copies it out for Claude Code, Codex and Claude Desktop.
    entryPoints: ['electron/main.js', 'electron/preload.js', 'electron/studio-mcp-stdio.js'],
    target: 'node18',
    external: external,
    outdir: 'dist-electron',
}), esbuild.build({
    // The local server (server/README.md).
    ...shared,
    // agent-connect copies the bridge out, as in the desktop app.
    entryPoints: { main: 'server/main.ts', 'studio-mcp-stdio': 'electron/studio-mcp-stdio.js' },
    target: 'node22',
    external: external,
    outdir: 'dist-server',
})]).then(() => {
    console.log('Main process build finished successfully.');
}).catch(() => {
    console.error('Main process build failed.');
    process.exit(1);
});
