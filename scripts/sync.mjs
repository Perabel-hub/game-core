import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  return { dir, previous: pkg.dependencies['@perabel-hub/game-core'] };
});
const [pack] = JSON.parse(npm(root, 'pack', '--ignore-scripts', '--json'));
const archive = resolve(root, pack.filename);
const relative = 'vendor/' + pack.filename;

for (const { dir, previous } of targets) {
  const destination = resolve(dir, relative);
  mkdirSync(resolve(dir, 'vendor'), { recursive: true });
  if (existsSync(destination) && !readFileSync(archive).equals(readFileSync(destination)))
    throw new Error('Package contents changed. Bump game-core version before syncing.');
  copyFileSync(archive, destination);
  npm(dir, 'install', '--offline', '--package-lock-only', '--ignore-scripts', '--no-audit',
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
