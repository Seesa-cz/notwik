// Builds the MCP server as a Node single executable (D62, T130): one CommonJS bundle with jsdom inside,
// built into a copy of the running node. Output: dist/notwik-mcp (Linux) or dist/notwik-mcp.exe (Windows).
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const exe = process.platform === 'win32' ? 'dist/notwik-mcp.exe' : 'dist/notwik-mcp';

// jsdom resolves its sync-XHR worker file when it loads; notwik never makes sync requests, and a single
// executable has no files next to the script, so the lookup is replaced by an empty path.
const noSyncXhrWorker = {
  name: 'no-sync-xhr-worker',
  setup(b) {
    b.onLoad({ filter: /jsdom[\\/]lib[\\/]jsdom[\\/]living[\\/]xhr[\\/]XMLHttpRequest-impl\.js$/ }, async (args) => {
      const source = await readFile(args.path, 'utf8');
      const replaced = source.replace('require.resolve("./xhr-sync-worker.js")', '""');
      if (replaced === source) throw new Error('jsdom changed: the xhr-sync-worker lookup was not found');
      return { contents: replaced, loader: 'js' };
    });
  },
};

await build({
  entryPoints: ['src/server.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node26',
  outfile: 'dist/notwik-mcp.cjs',
  // Optional native add-ons jsdom and ws try to load; without them they fall back to plain JS.
  external: ['canvas', 'bufferutil', 'utf-8-validate'],
  plugins: [noSyncXhrWorker],
  logLevel: 'warning',
});

await writeFile('dist/sea-config.json', JSON.stringify({ main: 'dist/notwik-mcp.cjs', output: exe, disableExperimentalSEAWarning: true }));
execFileSync(process.execPath, ['--build-sea', 'dist/sea-config.json'], { stdio: 'inherit' });
console.log(`built ${exe}`);
