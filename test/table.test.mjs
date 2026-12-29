import test from 'node:test';
import assert from 'node:assert/strict';
import { createTableExecutor, readList, readOptions, readTurnSeconds } from '../dist/index.js';

const game = {
  gameType: 'sample', counts: [2, 4], options: { goal: { values: [1, 2], default: 2 } }, anytime: ['shout'],
  setup(t) { t.state.hands = t.seats.map(i => ({ secret: i })); t.state.view = { picks: 0 }; t.ask('pick', t.seats); },
  act(t, seat, action) {
    if (action.type === 'shout') return t.event('shout', { seat });
    if (action.type !== 'pick') throw new Error('unknown');
    t.view.picks++;
    t.scores[seat]++;
    if (t.answered(seat)) t.pause('shown', 1000);
  },
  resume(t) { if (t.scores[0] >= t.options.goal) t.finishByScore('done'); else t.ask('pick', t.seats); },
  auto: () => ({ type: 'pick' }),
};
function setup(gameOptions = {}, count = 2) {
  let now = 1000;
  const execute = createTableExecutor(game, { random: () => 0, clock: () => now });
  let room = { id: 'r', gameType: 'sample', hostId: 'a', players: ['a', 'b', 'c', 'd'].slice(0, count), spectatorIds: ['w'], status: 'watting', gameOptions };
  const run = (operation, actor, data) => { room = execute({ version: 1, gameType: 'sample', operation, actor, data, room }); return room.tableGame; };
  return { run, at: value => { now = value; }, edit: change => change(room), get state() { return room.tableGame; },
    act: (actor, type = 'pick', step = room.tableGame.step) => run('tableAction', actor, { id: room.tableGame.id, step, action: { type } }) };
}

test('checks the number of players and the options before starting', () => {
  assert.throws(() => setup({}, 3).run('start', 'a'));
  assert.throws(() => setup({ goal: 9 }).run('start', 'a'));
  assert.throws(() => setup({ turnSeconds: 5 }).run('start', 'a'));
  assert.deepEqual(readOptions(game.options, {}), { goal: 2 });
  assert.equal(readTurnSeconds(0), 0);
  const state = setup({ goal: 1, turnSeconds: 30 }).run('start', 'a');
  assert.deepEqual([state.options, state.turnSeconds, state.endsAt], [{ goal: 1 }, 30, 31000]);
});

test('simultaneous answers share one step, and a pause continues by itself', () => {
  const t = setup();
  t.run('start', 'a');
  const { step } = t.state;
  t.act('b');
  assert.deepEqual(t.state.turnIds, ['a']);
  assert.throws(() => t.act('b'));
  t.act('a', 'pick', step);
  assert.deepEqual([t.state.stage, t.state.turnIds, t.state.wakeAt], ['shown', [], 2000]);
  t.run('advance', '');
  assert.equal(t.state.stage, 'shown');
  t.at(2000); t.run('advance', '');
  assert.equal(t.state.stage, 'pick');
  assert.throws(() => t.act('a', 'pick', step));
});

test('only named actions are allowed out of turn', () => {
  const t = setup();
  t.run('start', 'a');
  t.act('b');
  t.act('b', 'shout', -1);
  assert.deepEqual(t.state.log.at(-1), { seat: 1, n: 1, kind: 'shout' });
  assert.throws(() => t.act('w', 'shout'));
});

test('time runs out for everybody but an absent seat only plays for itself', () => {
  const t = setup({ turnSeconds: 60 });
  t.run('start', 'a');
  t.at(61000); t.run('advance', '');
  assert.equal(t.state.stage, 'shown');
  const away = setup({ turnSeconds: 60 });
  away.run('start', 'a');
  away.edit(room => { room.tableGame.absent = ['b']; room.tableGame.wakeAt = 1; });
  away.run('advance', '');
  assert.deepEqual(away.state.turnIds, ['a']);
  assert.throws(() => away.act('b'));
  assert.equal(away.state.wakeAt, 61000);
});

test('shares a win between equal scores and stops afterwards', () => {
  const t = setup({ goal: 1 });
  t.run('start', 'a');
  t.act('a'); t.act('b');
  t.at(5000); t.run('advance', '');
  assert.deepEqual([t.state.phase, t.state.winnerIds, t.state.finishedAt], ['finished', ['a', 'b'], 5000]);
  assert.throws(() => t.act('a'));
});

test('reads lists of distinct known items', () => {
  assert.deepEqual(readList([2, 1], [1, 2, 3], 2), [2, 1]);
  for (const bad of [null, [1, 1], [4], ['1']]) assert.throws(() => readList(bad, [1, 2, 3]));
  assert.throws(() => readList([1], [1, 2], 2));
});

test('requests out of turn cannot put off an absent seat', () => {
  const t = setup({ turnSeconds: 0 });
  t.run('start', 'a');
  t.edit(room => { room.tableGame.absent = ['a']; });
  t.act('b', 'shout', -1);
  assert.equal(t.state.wakeAt, 1900);
  t.at(1500); t.act('b', 'shout', -1);
  assert.equal(t.state.wakeAt, 1900);
  t.at(1800); t.act('b');
  assert.equal(t.state.wakeAt, 1900);
  t.at(1900); t.run('advance', '');
  assert.equal(t.state.stage, 'shown');
});
