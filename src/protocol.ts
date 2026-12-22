export const PROTOCOL_VERSION = 1;
export const SUBJECT_PREFIX = "perabel.games.v" + PROTOCOL_VERSION;

export function commandSubject(game: string) {
  if (!/^[a-z][a-z0-9-]*$/.test(game)) throw new Error("Invalid game type.");
  return SUBJECT_PREFIX + "." + game + ".command";
}

// "watting" is the spelling on the existing v1 wire protocol.
export interface RoomBase<GameType extends string = string> {
  id: string;
  roomCode: string;
  name: string;
  hostId: string;
  maxPlayer: number;
  memberProfiles?: Record<string, { name: string; photo: string }>;
  chat: {
    id: string;
    playerId: string;
    text: string;
    sentAt: number;
    clientMessageId?: string;
  }[];
  players: string[];
  spectatorIds: string[];
  status: "watting" | "playing";
  readyPlayerIds: string[];
  gameType: GameType;
  returnedIds?: string[];
  hasPassword?: boolean;
  disconnected?: Record<string, number>;
}

export interface GameRequest<
  Room extends RoomBase,
  Operation extends string = string,
> {
  version: typeof PROTOCOL_VERSION;
  gameType: Room["gameType"];
  operation: Operation;
  room: Room;
  actor: string;
  data?: unknown;
}

export type GameReply<Room extends RoomBase> =
  | { success: true; room: Room }
  | { success: false; message: string };
