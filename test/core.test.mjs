import test from 'node:test';
import assert from 'node:assert/strict';
import { commandSubject, createExecutor, createBoardExecutor, assertConnected } from '../dist/index.js';
import { workerOptions } from '../dist/runtime.js';

const room = {
  gameType: 'sample', hostId: 'a', players: ['a', 'b'], spectatorIds: ['guest'],
  status: 'watting', returnedIds: ['a'], history: [],
};
const request = (operation, actor = 'a', changes = {}) => ({
  version: 1, gameType: 'sample', operation, actor, room: { ...room, ...changes },
});
const execute = createExecutor({
  gameType: 'sample',
  start: state => state.history.push('started'),
  advance: state => state.history.push('tick'),
  commands: { play: (state, actor, data) => { assertConnected(state); state.history.push([actor, data]); } },
});

test('matches central v1 transport and rejects unsafe subjects and settings', () => {
  assert.deepEqual(workerOptions('sample', { NATS_SERVERS: 'one, ,two' }), {
    subject: 'perabel.games.v1.sample.command', queue: 'perabel-sample-workers',
    port: 3010, servers: ['one', 'two'],
  });
  for (const type of ['*', 'a.b', '>', '']) assert.throws(() => commandSubject(type));
  for (const env of [{ NODE_ENV: 'production' }, { HEALTH_PORT: '-1' }, { NATS_SERVERS: ' ,' }])
    assert.throws(() => workerOptions('sample', env));
});

test('validates protocol, game, membership and explicit command names', () => {
  for (const value of [null, {}, { ...request('start'), version: 2 },
    { ...request('start'), gameType: 'other' }, request('start', 'a', { gameType: 'other' }),
    request('play', 'outsider'), request('constructor'), request('__proto__'), request('toString')])
    assert.throws(() => execute(value));
});

test('start preserves the input snapshot and enforces player range and host', () => {
  for (const input of [request('start', 'b'), request('start', 'a', { status: 'playing' }),
    request('start', 'a', { disconnected: { b: 1 } }), request('start', 'a', { players: ['a'] }),
    request('start', 'a', { players: ['a','b','c'] })]) assert.throws(() => execute(input));
  const next = execute(request('start'));
  assert.deepEqual(next.history, ['started']);
  assert.equal(next.status, 'playing');
  assert.deepEqual(next.returnedIds, []);
  assert.deepEqual(room.history, []);
  assert.deepEqual(room.returnedIds, ['a']);
});

test('paused games reject guarded moves and skip timer ticks', () => {
  const paused = { disconnected: { b: 1 } };
  assert.throws(() => execute(request('play', 'a', paused)));
  assert.deepEqual(execute(request('advance', '', paused)).history, []);
  assert.deepEqual(execute(request('advance', '')).history, ['tick']);
});

test('board commands preserve engine method binding and pass through data', () => {
  const board = createBoardExecutor('sample', {
    value: 5, start() {}, move(state, actor, data) { state.history.push([this.value, actor, data]); },
    resign(state, actor) { state.history.push(actor); },
  });
  assert.deepEqual(board({ ...request('boardMove'), data: 3 }).history, [[5, 'a', 3]]);
  assert.deepEqual(board(request('boardResign', 'b')).history, ['b']);
  assert.throws(() => board(request('play')));
});
