import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] || fileURLToPath(new URL('../../', import.meta.url));
const games = JSON.parse(readFileSync(new URL('../games.json', import.meta.url), 'utf8'));
const ids = new Set();
for (const {id,family,players} of games) {
  if (!/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id) || !['gomoku','board','table'].includes(family) ||
      !players.length || players.some((n,i)=>!Number.isInteger(n)||n<2||n>16||(i && n<=players[i-1])))
    throw Error('Invalid manifest entry: '+id);
  ids.add(id);
}
const group = family => JSON.stringify(games.filter(g=>g.family===family).map(g=>g.id));
const counts = JSON.stringify(Object.fromEntries(games.map(g=>[g.id,g.players])), null, 2);
function replace(path, generated) {
  const file = resolve(root,path);
  const before = readFileSync(file,'utf8').replaceAll('\r\n','\n');
  const start = '// BEGIN GENERATED GAME CATALOG';
  const end = '// END GENERATED GAME CATALOG';
  if (!before.includes(start) || !before.includes(end)) throw Error('Missing catalog boundaries in '+file);
  const after = before.slice(0,before.indexOf(start))+start+'\n'+generated+'\n'+before.slice(before.indexOf(end));
  if (before === after) return;
  if (!process.argv.includes('--write')) throw Error('Stale game catalog: '+file);
  writeFileSync(file,after);
}
replace('backend/src/games/catalog.ts',
  'export const BOARD_GAMES = '+group('board')+' as const;\nexport const TABLE_GAMES = '+group('table')+
  ' as const;\nexport const PLAYER_COUNTS = '+counts+' as const;');
replace('frontend/features/perabel/shared/types.ts','export const PLAYER_COUNTS = '+counts+' as const;');
