import { PROTOCOL_VERSION, type GameRequest, type RoomBase } from './protocol.js';

type Handler<Room> = (room: Room, actor: string, data: unknown) => void;

interface GameDefinition<Room extends RoomBase> {
  gameType: Room['gameType'];
  minPlayers?: number;
  maxPlayers?: number;
  start: (room: Room) => void;
  advance?: (room: Room) => void;
  commands: Record<string, Handler<Room>>;
}

export function assertConnected(room: RoomBase) {
  if (Object.keys(room.disconnected ?? {}).length)
    throw new Error('상대의 재접속을 기다리고 있습니다.');
}

export function createExecutor<Room extends RoomBase>(game: GameDefinition<Room>) {
  const { minPlayers = 2, maxPlayers = 2 } = game;
  const commands = new Map(Object.entries(game.commands));

  return function execute(request: GameRequest<Room>): Room {
    if (request?.version !== PROTOCOL_VERSION || request.gameType !== game.gameType ||
        request.room?.gameType !== game.gameType)
      throw new Error('지원하지 않는 게임 또는 프로토콜 버전입니다.');

    const { operation, actor, data, room: input } = request;
    if (!Array.isArray(input.players) || !Array.isArray(input.spectatorIds) ||
        typeof actor !== 'string' || (operation !== 'advance' &&
        !input.players.includes(actor) && !input.spectatorIds.includes(actor)))
      throw new Error('방에 참가한 사용자만 요청할 수 있습니다.');

    // Reject unknown commands before copying a potentially large board history.
    const handler = commands.get(operation);
    if (operation !== 'start' && operation !== 'advance' && !handler)
      throw new Error('이 게임 서버에서 지원하지 않는 명령입니다.');

    const room = structuredClone(input);
    if (operation === 'start') {
      if (room.hostId !== actor || room.status !== 'watting')
        throw new Error('대기 중인 방의 방장만 시작할 수 있습니다.');
      if (room.players.length < minPlayers || room.players.length > maxPlayers)
        throw new Error('게임 참가 인원을 확인해 주세요.');
      assertConnected(room);
      room.returnedIds = [];
      room.status = 'playing';
      game.start(room);
    } else if (operation === 'advance') {
      if (!Object.keys(room.disconnected ?? {}).length) game.advance?.(room);
    } else {
      handler!(room, actor, data);
    }
    return room;
  };
}

export function createBoardExecutor<Room extends RoomBase, Move, Resign>(
  gameType: Room['gameType'],
  engine: {
    start(room: Room): void;
    move(room: Room, actor: string, data: Move): void;
    resign(room: Room, actor: string, data: Resign): void;
  },
) {
  return createExecutor<Room>({
    gameType,
    start: room => engine.start(room),
    commands: {
      boardMove: (room, actor, data) => engine.move(room, actor, data as Move),
      boardResign: (room, actor, data) => engine.resign(room, actor, data as Resign),
    },
  });
}
