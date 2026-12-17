import type { ProfileMessage, StartMessage, JoinMessage, InputMessage } from './protocol';
import type { Snapshot } from './types';

type ResponseWith<T> = ({ ok: true } & T) | { ok: false; error: string };
export type CommandResult = ResponseWith<unknown>;
export type MatchResult = ResponseWith<{ url: string; ticket: string }>;
export type JoinResult = ResponseWith<{ roomCode: string; selfId: string; resumeToken: string }>;

export interface Ranking {
  persistent: boolean;
  entries: { nickname: string; wins: number; matches: number }[];
}

export interface ServerToClientEvents {
  snapshot: (snapshot: Snapshot) => void;
}

export interface ClientToServerEvents {
  join: (message: JoinMessage, ack: (result: JoinResult) => void) => void;
  input: (message: InputMessage) => void;
  start: (message: StartMessage, ack: (result: CommandResult) => void) => void;
  profile: (message: ProfileMessage, ack: (result: CommandResult) => void) => void;
  leave: (ack: () => void) => void;
  ping: (ack: () => void) => void;
}
