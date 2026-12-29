import { randomInt, randomUUID } from 'node:crypto';
import { createExecutor, assertConnected } from './executor.js';
import type { RoomBase } from './protocol.js';

/**
 * Shared frame for games with more than two seats, hidden hands or simultaneous choices.
 *
 * The central server never needs to know a game's rules to keep its secrets:
 * `view` goes to everyone, `hands[seat]` only to the player in that seat, and `secret` to nobody.
 * Seats are indexes into `players`, so a reconnecting player only changes `players` and the id lists.
 */
export type OptionValue = number | string | boolean;
export type OptionSpecs = Record<string, { values: readonly OptionValue[]; default: OptionValue }>;
type Widen<V> = V extends boolean ? boolean : V;
export type OptionValues<S extends OptionSpecs> = { [K in keyof S]: Widen<S[K]['values'][number]> };

export interface TableAction { type: string; [key: string]: unknown }
export interface TableEvent { n: number; kind: string; seat?: number; [key: string]: unknown }

export interface TableState<View = unknown, Hand = unknown, Secret = unknown, Options = Record<string, OptionValue>> {
  id: string;
  type: string;
  phase: 'playing' | 'finished';
  players: string[];
  /** Team of each seat, when seats win together. */
  teams?: number[];
  stage: string;
  /** Changes whenever the pending decision changes, so that late requests are recognised. */
  step: number;
  turnIds: string[];
  /** Each player is told only about their own turn, because being asked already gives something away. */
  turnHidden?: boolean;
  turnSeconds: number;
  /** The clock shown to players. */
  endsAt?: number;
  /** When the central server should ask for `advance`; never later than `endsAt`. */
  wakeAt?: number;
  startedAt: number;
  finishedAt: number | null;
  /** Seats that left or resigned. The worker plays for them so that the others can finish. */
  absent: string[];
  scores: number[];
  winnerIds: string[];
  result: string;
  log: TableEvent[];
  options: Options;
  view: View;
  hands: Hand[];
  secret: Secret;
}

export interface TableRoom extends RoomBase {
  gameOptions?: Record<string, unknown>;
  tableGame?: TableState | null;
}

const LOG_LIMIT = 60;
/** A short beat before the worker plays for an absent seat, so that people can follow the table. */
const ABSENT_DELAY = 900;

export class Table<View, Hand, Secret, Options> {
  constructor(
    readonly state: TableState<View, Hand, Secret, Options>,
    /** Returns an integer in [0, max). */
    readonly random: (max: number) => number,
    readonly now: number,
  ) {}

  get view() { return this.state.view; }
  get hands() { return this.state.hands; }
  get secret() { return this.state.secret; }
  get options() { return this.state.options; }
  get scores() { return this.state.scores; }
  get count() { return this.state.players.length; }
  get seats() { return this.state.players.map((_, i) => i); }
  get stage() { return this.state.stage; }
  get finished() { return this.state.phase === 'finished'; }
  /** Seats that still have to act. */
  get pending() { return this.state.turnIds.map(id => this.state.players.indexOf(id)); }

  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.random(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Hands the decision to these seats and restarts the clock. */
  ask(stage: string, seats: number | number[], seconds = this.state.turnSeconds, hidden = false) {
    const s = this.state;
    s.turnHidden = hidden || undefined;
    s.stage = stage;
    s.step++;
    s.turnIds = (typeof seats === 'number' ? [seats] : seats).map(i => s.players[i]);
    s.endsAt = seconds ? this.now + seconds * 1000 : undefined;
    s.wakeAt = undefined;
  }

  /** The same seat continues within the same clock. */
  again() { this.state.step++; }

  /** One of several simultaneous seats has chosen. Returns true when everyone has. */
  answered(seat: number) {
    const id = this.state.players[seat];
    this.state.turnIds = this.state.turnIds.filter(other => other !== id);
    return this.state.turnIds.length === 0;
  }

  /** Leaves the table as it is for a moment; the game continues in `resume`. */
  pause(stage: string, ms: number) {
    const s = this.state;
    s.stage = stage;
    s.step++;
    s.turnIds = [];
    s.turnHidden = undefined;
    s.endsAt = undefined;
    s.wakeAt = this.now + ms;
  }

  event(kind: string, data: Omit<TableEvent, 'n' | 'kind'> = {}) {
    const log = this.state.log;
    log.push({ ...data, n: (log.at(-1)?.n ?? 0) + 1, kind });
    if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
  }

  finish(winners: number[], result: string) {
    const s = this.state;
    s.phase = 'finished';
    s.stage = 'finished';
    s.step++;
    s.turnIds = [];
    s.endsAt = s.wakeAt = undefined;
    s.finishedAt = this.now;
    s.winnerIds = winners.map(i => s.players[i]);
    s.result = result;
  }

  /** Everyone with the best score wins. */
  finishByScore(result: string) {
    const best = Math.max(...this.scores);
    this.finish(this.seats.filter(i => this.scores[i] === best), result);
  }
}

export interface TableGame<View, Hand, Secret, Specs extends OptionSpecs> {
  gameType: string;
  /** Allowed numbers of players. */
  counts: readonly number[];
  options: Specs;
  /** Actions a seat may send while it is somebody else's turn. */
  anytime?: readonly string[];
  setup(table: Table<View, Hand, Secret, OptionValues<Specs>>): void;
  act(table: Table<View, Hand, Secret, OptionValues<Specs>>, seat: number, action: TableAction): void;
  /** A legal action for a seat that ran out of time or left. */
  auto(table: Table<View, Hand, Secret, OptionValues<Specs>>, seat: number): TableAction;
  /** Continues after `pause`. */
  resume?(table: Table<View, Hand, Secret, OptionValues<Specs>>): void;
}

export function readTurnSeconds(value: unknown, fallback = 60) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || (value !== 0 && (Number(value) < 15 || Number(value) > 180)))
    throw new Error('제한 시간은 15~180초 또는 무제한으로 설정해 주세요.');
  return value as number;
}

export function readOptions<S extends OptionSpecs>(specs: S, values: Record<string, unknown> = {}): OptionValues<S> {
  return Object.fromEntries(Object.entries(specs).map(([key, spec]) => {
    const value = Object.hasOwn(values, key) ? values[key] : spec.default;
    if (!spec.values.includes(value as OptionValue)) throw new Error('게임 설정을 확인해 주세요.');
    return [key, value];
  })) as OptionValues<S>;
}

export function createTableExecutor<View, Hand, Secret, Specs extends OptionSpecs>(
  game: TableGame<View, Hand, Secret, Specs>,
  { random = (max: number) => randomInt(max), clock = Date.now }: { random?: (max: number) => number; clock?: () => number } = {},
) {
  type State = TableState<View, Hand, Secret, OptionValues<Specs>>;
  const open = (state: State) => new Table<View, Hand, Secret, OptionValues<Specs>>(state, random, clock());

  function current(room: TableRoom): State {
    const state = room.tableGame as State | null | undefined;
    if (!state || state.type !== game.gameType || room.status !== 'playing' || state.phase !== 'playing')
      throw new Error('진행 중인 게임을 확인해 주세요.');
    return state;
  }

  /** Decides when the server has to come back without a player's request. */
  function schedule(state: State, before?: { step: number; wakeAt?: number }) {
    if (state.phase === 'finished') { state.endsAt = state.wakeAt = undefined; return; }
    if (!state.turnIds.length) return;
    const waiting = state.turnIds.some(id => state.absent.includes(id));
    // Within the same decision an absent seat keeps its moment, so that requests out of turn cannot put it off.
    const kept = before?.step === state.step ? before.wakeAt ?? Infinity : Infinity;
    const absentAt = waiting ? Math.min(clock() + ABSENT_DELAY, kept) : undefined;
    state.wakeAt = absentAt === undefined ? state.endsAt : Math.min(absentAt, state.endsAt ?? Infinity);
  }

  return createExecutor<TableRoom>({
    gameType: game.gameType,
    minPlayers: Math.min(...game.counts),
    maxPlayers: Math.max(...game.counts),
    start(room) {
      if (!game.counts.includes(room.players.length)) throw new Error('게임 참가 인원을 확인해 주세요.');
      const { turnSeconds, ...values } = room.gameOptions ?? {};
      const state: State = {
        id: randomUUID(), type: game.gameType, phase: 'playing', players: [...room.players],
        stage: '', step: 0, turnIds: [], turnSeconds: readTurnSeconds(turnSeconds),
        startedAt: clock(), finishedAt: null, absent: [], scores: room.players.map(() => 0),
        winnerIds: [], result: '', log: [], options: readOptions(game.options, values),
        view: {} as View, hands: room.players.map(() => ({}) as Hand), secret: {} as Secret,
      };
      game.setup(open(state));
      schedule(state);
      room.tableGame = state as TableState;
    },
    advance(room) {
      const state = current(room), now = clock();
      if (!state.wakeAt || state.wakeAt > now) return;
      const table = open(state);
      if (!state.turnIds.length) {
        state.wakeAt = undefined;
        game.resume?.(table);
      } else {
        const expired = !!state.endsAt && state.endsAt <= now;
        const { step } = state;
        for (const id of [...state.turnIds]) {
          // One answer can end the stage for everybody else.
          if (state.step !== step || state.phase !== 'playing') break;
          if (!state.turnIds.includes(id) || !(expired || state.absent.includes(id))) continue;
          const seat = state.players.indexOf(id);
          game.act(table, seat, game.auto(table, seat));
        }
      }
      schedule(state);
    },
    commands: {
      tableAction(room, actor, data) {
        assertConnected(room);
        const state = current(room);
        const { id, step, action } = (data ?? {}) as { id?: unknown; step?: unknown; action?: TableAction };
        const seat = state.players.indexOf(actor);
        if (id !== state.id || seat < 0 || !room.players.includes(actor) || state.absent.includes(actor))
          throw new Error('현재 게임의 참가자만 진행할 수 있어요.');
        if (!action || typeof action !== 'object' || typeof action.type !== 'string')
          throw new Error('잘못된 요청이에요.');
        if (!game.anytime?.includes(action.type)) {
          if (step !== state.step) throw new Error('최신 게임 상태를 확인해 주세요.');
          if (!state.turnIds.includes(actor)) throw new Error('내 차례에 진행할 수 있어요.');
        }
        const before = { step: state.step, wakeAt: state.wakeAt };
        game.act(open(state), seat, action);
        schedule(state, before);
      },
    },
  });
}

/** Reads a list of distinct indexes or card ids sent by a client. */
export function readList(value: unknown, allowed: readonly number[], size?: number): number[] {
  if (!Array.isArray(value) || (size !== undefined && value.length !== size) ||
      new Set(value).size !== value.length || !value.every(item => allowed.includes(item)))
    throw new Error('선택한 항목을 확인해 주세요.');
  return value as number[];
}
