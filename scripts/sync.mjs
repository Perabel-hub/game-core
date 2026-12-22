import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { compareVersions } from './version.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const names = ['chess', 'go', 'gomoku', 'janggi', 'othello', 'poker'];
const args = process.argv.slice(2);
const selected = args.length ? [...new Set(args)] : names;
const npm = (cwd, ...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
  { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

const targets = selected.map(name => {
  if (!names.includes(name)) throw new Error('Unknown game: ' + name);
  const dir = resolve(root, '..', name + '-server');
  const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  if (pkg.name !== '@perabel/' + name + '-server') throw new Error('Unexpected package: ' + dir);
  const previous = pkg.dependencies['@perabel-hub/game-core'];
  const lock = JSON.parse(readFileSync(resolve(dir, 'package-lock.json'), 'utf8'));
  const installed = lock.packages['node_modules/@perabel-hub/game-core'];
  if (!installed || previous !== 'file:vendor/perabel-hub-game-core-' + installed.version + '.tgz' ||
      lock.packages[''].dependencies['@perabel-hub/game-core'] !== previous ||
      installed.resolved !== previous) throw new Error('Unexpected game-core dependency: ' + dir);
  const old = resolve(dir, previous.slice(5));
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(old)).digest('base64');
  if (integrity !== installed.integrity) throw new Error('Existing package integrity mismatch: ' + dir);
  return { dir, previous, installed };
});
const [pack] = JSON.parse(npm(root, 'pack', '--ignore-scripts', '--json'));
const archive = resolve(root, pack.filename);
const relative = 'vendor/' + pack.filename;

for (const { dir, previous, installed } of targets) {
  const order = compareVersions(pack.version, installed.version);
  if (order < 0) {
    console.log(dir + ' already has a newer version; not downgrading.');
    continue;
  }
  if (order === 0) {
    if (pack.integrity !== installed.integrity)
      throw new Error('Package contents changed. Bump game-core version before syncing.');
    console.log(dir + ' already uses game-core ' + pack.version);
    continue;
  }
  const destination = resolve(dir, relative);
  mkdirSync(resolve(dir, 'vendor'), { recursive: true });
  if (existsSync(destination) && !readFileSync(archive).equals(readFileSync(destination)))
    throw new Error('Package contents changed. Bump game-core version before syncing.');
  copyFileSync(archive, destination);
  npm(dir, 'install', '--package-lock-only', '--ignore-scripts', '--no-audit',
    '--no-fund', '--save-exact', './' + relative);
  const lock = JSON.parse(readFileSync(resolve(dir, 'package-lock.json'), 'utf8'));
  const entry = lock.packages['node_modules/@perabel-hub/game-core'];
  if (entry?.integrity !== pack.integrity || entry.version !== pack.version)
    throw new Error('Package lock mismatch: ' + dir);
  if (previous !== 'file:' + relative && /^file:vendor\/perabel-hub-game-core-\d+\.\d+\.\d+\.tgz$/.test(previous)) {
    const old = resolve(dir, previous.slice(5));
    if (existsSync(old)) unlinkSync(old);
  }
  console.log(dir + ' -> ' + relative + ' (run npm ci to refresh node_modules)');
}
