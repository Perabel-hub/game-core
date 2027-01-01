import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [id, destination] = process.argv.slice(2);
if (!/^[a-z][a-z0-9-]{0,39}$/.test(id ?? '') || !destination)
  throw Error('Usage: node scripts/new-worker.mjs <game-id> <parent-directory>');
const root = fileURLToPath(new URL('..', import.meta.url));
const sha = execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid game-core revision');
const dir = resolve(destination,id+'-server');
mkdirSync(dir); // Never overwrite a checkout.
const write = (name,content) => writeFileSync(join(dir,name),content,{flag:'wx'});
write('package.json',JSON.stringify({
  name:'@perabel/'+id+'-server',private:true,type:'module',engines:{node:'>=24'},
  scripts:{start:'node index.mjs',test:'node --test'},
  dependencies:{'@perabel-hub/game-core':'github:Perabel-hub/game-core#'+sha}
},null,2)+'\n');
write('index.mjs',`import { runWorker } from '@perabel-hub/game-core';
import { execute } from './rules.mjs';
await runWorker('${id}',execute);
`);
write('rules.mjs',`import { createExecutor } from '@perabel-hub/game-core';
// Implement validation, turn ownership and win conditions before registration.
export const execute = createExecutor({
  gameType:'${id}', minPlayers:2, maxPlayers:2,
  start() { throw new Error('Game rules are not configured'); },
  commands:{}
});
`);
write('rules.test.mjs',`import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from './rules.mjs';
test('rejects unknown protocol versions',()=>assert.throws(()=>execute({version:0})));
`);
write('.gitignore','node_modules/\n.env\n');
console.log('Created '+dir+'. Install dependencies and implement rules before registering the game.');
