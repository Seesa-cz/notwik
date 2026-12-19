// App version in one step (T172). The source is app/package.json; tauri.conf.json reads it ("../package.json"),
// the other copies (workspace packages, package-lock.json, Cargo.toml, Cargo.lock) are rewritten from it.
// Usage: npm run bump X.Y.Z   writes every copy, runs typecheck and tests, commits "Release vX.Y.Z" and tags vX.Y.Z (no push)
//        npm run bump -- --check   exits 1 when a copy differs from app/package.json (part of npm test)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';
const workspaces = ['app', 'packages/core', 'packages/mcp', 'packages/web'];
const cargoToml = 'app/src-tauri/Cargo.toml';
const cargoLock = 'app/src-tauri/Cargo.lock';
const tauriConf = 'app/src-tauri/tauri.conf.json';
const pyprojectToml = 'packages/semantic/pyproject.toml';
const uvLock = 'packages/semantic/uv.lock';

const path = (file) => join(repo, file);
const text = (file) => readFileSync(path(file), 'utf8');
const json = (file) => JSON.parse(text(file));
const writeJson = (file, value) => writeFileSync(path(file), JSON.stringify(value, null, 2) + '\n');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: repo, stdio: 'inherit', shell: windows });

const tomlVersion = /^(\[package\]\r?\nname = "notwik"\r?\nversion = ")([^"]+)(")/m;
const lockVersion = /^(\[\[package\]\]\r?\nname = "notwik"\r?\nversion = ")([^"]+)(")/m;
const pyVersion = /^(\[project\]\r?\nname = "notwik-semantic"\r?\nversion = ")([^"]+)(")/m;
const uvLockVersion = /^(\[\[package\]\]\r?\nname = "notwik-semantic"\r?\nversion = ")([^"]+)(")/m;

/** Every copy of the version, as [where, value]. */
function copies() {
  const lock = json('package-lock.json');
  return [
    ...workspaces.map((w) => [`${w}/package.json`, json(`${w}/package.json`).version]),
    ...workspaces.map((w) => [`package-lock.json (${w})`, lock.packages[w]?.version]),
    [tauriConf, json(tauriConf).version],
    [cargoToml, text(cargoToml).match(tomlVersion)?.[2]],
    [cargoLock, text(cargoLock).match(lockVersion)?.[2]],
    [pyprojectToml, text(pyprojectToml).match(pyVersion)?.[2]],
    [uvLock, text(uvLock).match(uvLockVersion)?.[2]],
  ];
}

function check() {
  const source = json('app/package.json').version;
  const wrong = copies().filter(([where, value]) => value !== source && !(where === tauriConf && value === '../package.json'));
  for (const [where, value] of wrong) console.error(`version mismatch: ${where} has ${value ?? 'nothing'}, app/package.json has ${source}`);
  if (wrong.length) process.exit(1);
  console.log(`version ${source} everywhere`);
}

function bump(next) {
  if (!/^\d+\.\d+\.\d+$/.test(next)) throw new Error(`version must be X.Y.Z, got ${next}`);
  if (execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repo, encoding: 'utf8' }).trim())
    throw new Error('commit or stash the changes first');
  if (execFileSync('git', ['tag', '--list', `v${next}`], { cwd: repo, encoding: 'utf8' }).trim()) throw new Error(`tag v${next} exists`);

  for (const w of workspaces) writeJson(`${w}/package.json`, { ...json(`${w}/package.json`), version: next });
  const lock = json('package-lock.json');
  for (const w of workspaces) lock.packages[w].version = next;
  writeJson('package-lock.json', lock);
  for (const [file, re] of [[cargoToml, tomlVersion], [cargoLock, lockVersion], [pyprojectToml, pyVersion], [uvLock, uvLockVersion]]) {
    if (!re.test(text(file))) throw new Error(`no notwik version in ${file}`);
    writeFileSync(path(file), text(file).replace(re, `$1${next}$3`));
  }
  check();

  run('npm', ['run', 'typecheck']);
  run('npm', ['test']);
  const files = [...workspaces.map((w) => `${w}/package.json`), 'package-lock.json', cargoToml, cargoLock, pyprojectToml, uvLock];
  run('git', ['add', ...files]);
  run('git', ['commit', '-m', `Release v${next}`]);
  run('git', ['tag', '-a', `v${next}`, '-m', `notwik ${next}`]);
  console.log(`v${next} committed and tagged; push with: git push --follow-tags`);
}

const arg = process.argv[2];
if (arg === '--check') check();
else if (arg) bump(arg);
else {
  console.error('usage: npm run bump X.Y.Z | npm run bump -- --check');
  process.exit(2);
}
