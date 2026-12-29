import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const names = ['chess', 'go', 'gomoku', 'janggi', 'othello', 'poker',
  'yacht', 'skullking', 'tichu', 'mahjong', 'yutnori', 'mighty', 'dixit', 'quoridor'];
const selected = process.argv.length > 2 ? [...new Set(process.argv.slice(2))] : names;
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid game-core commit SHA.');
const dependency = '@perabel-hub/game-core';
const spec = 'github:Perabel-hub/game-core#' + sha;
for (const name of selected) {
  if (!names.includes(name)) throw new Error('Unknown game: ' + name);
  const dir = resolve(root, '..', name + '-server');
  const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  if (pkg.name !== '@perabel/' + name + '-server') throw new Error('Unexpected package: ' + dir);
  const lock = JSON.parse(readFileSync(resolve(dir, 'package-lock.json'), 'utf8'));
  const previous = pkg.dependencies[dependency];
  if (!/^(?:github:Perabel-hub\/game-core|git\+https:\/\/github\.com\/Perabel-hub\/game-core\.git)#[a-f0-9]{40}$/.test(previous)) {
    throw new Error('Migrate this repository to a Git dependency before automatic updates: ' + dir);
  }
  const installed = lock.packages['node_modules/' + dependency];
  if (lock.packages[''].dependencies[dependency] !== previous || !installed?.resolved?.endsWith('#' + previous.split('#')[1]))
    throw new Error('Existing package lock mismatch: ' + dir);
  if (previous === spec) {
    console.log(dir + ' already uses ' + sha);
    continue;
  }
  execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--package-lock-only', '--no-audit',
    '--no-fund', '--save-exact', dependency + '@' + spec], { cwd: dir, stdio: 'inherit' });
  const updated = JSON.parse(readFileSync(resolve(dir, 'package-lock.json'), 'utf8'));
  if (updated.packages[''].dependencies[dependency] !== spec || !updated.packages['node_modules/' + dependency]?.resolved?.endsWith('#' + sha))
    throw new Error('Updated package lock mismatch: ' + dir);
  console.log(dir + ' -> ' + sha + ' (run npm ci to refresh node_modules)');
}