/** The local server (server/README.md), as one file that Node runs. */
const esbuild = require('esbuild');
const { dependencies, devDependencies } = require('../package.json');

const isProduction = process.env.NODE_ENV === 'production';

esbuild.build({
    // agent-connect copies the bridge out, for Claude Code, Codex and Claude Desktop.
    entryPoints: { main: 'server/main.ts', 'studio-mcp-stdio': 'server/services/studio-mcp-stdio.js' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    minify: isProduction,
    sourcemap: !isProduction,
    external: [...Object.keys(dependencies), ...Object.keys(devDependencies), 'fsevents'],
    outdir: 'dist-server',
}).then(() => {
    console.log('Server build finished successfully.');
}).catch(() => {
    console.error('Server build failed.');
    process.exit(1);
});
