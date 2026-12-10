// Release build (D62, T131): Linux → .deb, Windows → per-user NSIS installer and a portable zip, all in release/.
// The MCP single executable and the semantic install script are put next to the app; the packaging config is added
// only here (a generated --config for tauri build), so a plain cargo build never needs the built executable.
// Usage: npm run release   Version: the newest git tag vX.Y.Z (a warning when HEAD is not that tag), else tauri.conf.json.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(repo, 'app');
const tauriDir = join(app, 'src-tauri');
const windows = process.platform === 'win32';
const exe = windows ? '.exe' : '';
const out = join(repo, 'release');

const run = (cmd, args, cwd = repo) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: windows });
const read = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

function version() {
  const tag = read('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*']);
  if (!tag) {
    const fallback = JSON.parse(readFileSync(join(tauriDir, 'tauri.conf.json'), 'utf8')).version;
    console.warn(`warning: no vX.Y.Z tag, using ${fallback} from tauri.conf.json`);
    return fallback;
  }
  if (read('git', ['describe', '--tags', '--exact-match', 'HEAD']) !== tag) console.warn(`warning: HEAD is not ${tag}; the build is labelled ${tag} anyway`);
  return tag.replace(/^v/, '');
}

const ver = version();
const triple = read('rustc', ['-vV']).match(/^host: (.+)$/m)?.[1];
if (!triple) throw new Error('rustc not found');
const targetDir = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(tauriDir, 'target');

// 1. MCP server as a single executable, named the way Tauri expects a sidecar (externalBin + target triple).
run('npm', ['run', 'build:sea', '-w', '@notwik/mcp']);
mkdirSync(join(tauriDir, 'binaries'), { recursive: true });
copyFileSync(join(repo, 'packages/mcp/dist', `notwik-mcp${exe}`), join(tauriDir, 'binaries', `notwik-mcp-${triple}${exe}`));

// 2. Packaging config for this build only.
const script = windows ? 'install-semantic.ps1' : 'install-semantic.sh';
const config = {
  version: ver,
  bundle: {
    active: true,
    externalBin: ['binaries/notwik-mcp'],
    resources: { [`../../packages/semantic/install/${script}`]: script },
    windows: { nsis: { installMode: 'currentUser' } },
    linux: { deb: { section: 'editors' } },
  },
};
const configFile = join(targetDir, 'release-config.json');
mkdirSync(targetDir, { recursive: true });
writeFileSync(configFile, JSON.stringify(config, null, 2));

// 3. Build and bundle.
run('npx', ['tauri', 'build', '--config', configFile, '--bundles', windows ? 'nsis' : 'deb'], app);

// 4. Collect the results in release/.
mkdirSync(out, { recursive: true });
const bundleDir = join(targetDir, 'release', 'bundle');
if (windows) {
  const installer = join(bundleDir, 'nsis', `notwik_${ver}_x64-setup.exe`);
  copyFileSync(installer, join(out, `notwik_${ver}_x64-setup.exe`));
  // Portable zip: the app, its MCP server and install script, and notwik-data/ that turns on the portable mode (D63).
  const stage = join(targetDir, 'portable', 'notwik');
  rmSync(join(targetDir, 'portable'), { recursive: true, force: true });
  mkdirSync(join(stage, 'notwik-data'), { recursive: true });
  copyFileSync(join(targetDir, 'release', 'notwik.exe'), join(stage, 'notwik.exe'));
  copyFileSync(join(repo, 'packages/mcp/dist/notwik-mcp.exe'), join(stage, 'notwik-mcp.exe'));
  copyFileSync(join(repo, 'packages/semantic/install', script), join(stage, script));
  writeFileSync(
    join(stage, 'notwik-data', 'README.txt'),
    'notwik keeps its settings, logs and index cache in this folder (portable mode).\r\nDelete the folder to use the system folders instead.\r\n',
  );
  const zip = join(out, `notwik_${ver}_x64_portable.zip`);
  rmSync(zip, { force: true });
  run('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${stage}' -DestinationPath '${zip}'`]);
} else {
  const deb = join(bundleDir, 'deb', `notwik_${ver}_amd64.deb`);
  if (!existsSync(deb)) throw new Error(`${deb} not found`);
  copyFileSync(deb, join(out, `notwik_${ver}_amd64.deb`));
}
console.log(`release ${ver} in ${out}`);
