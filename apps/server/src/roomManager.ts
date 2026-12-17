import { randomInt } from 'node:crypto';
import { ROOM_CODE_LENGTH } from '@overload/shared';
import type { Intent } from './join';
import type { RecordWriter } from './records';
import { Room } from './room';
import type { RoomOptions } from './room';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ROOMS = 200;

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  constructor(
    private readonly records: RecordWriter,
    private readonly options: RoomOptions = {},
  ) {}

  get size() {
    return this.rooms.size;
  }
  get(code: string) {
    return this.rooms.get(code);
  }

  private candidate(intent: Intent) {
    if (intent.mode === 'play')
      return [...this.rooms.values()].find((r) => r.canMatch && !r.unavailable(intent));
    return intent.roomCode ? this.rooms.get(intent.roomCode) : undefined;
  }

  unavailable(intent: Intent): string | null {
    const candidate = this.candidate(intent);
    if (candidate) return candidate.unavailable(intent);
    if (intent.roomCode) return 'Room not found. Check your invite.';
    if (this.rooms.size >= MAX_ROOMS) return 'Server full. Please try again later.';
    return null;
  }

  acquire(intent: Intent): Room | string {
    // Check again at redemption. A ticket is a short lease on identity, not a
    // promise that an unclaimed seat will remain free during the handshake.
    const error = this.unavailable(intent);
    if (error) return error;
    const candidate = this.candidate(intent);
    if (candidate) return candidate;
    let code: string;
    do {
      code = Array.from(
        { length: ROOM_CODE_LENGTH },
        () => ALPHABET[randomInt(ALPHABET.length)],
      ).join('');
    } while (this.rooms.has(code));
    const room = new Room(
      code,
      intent.mode === 'play',
      this.records,
      () => this.rooms.delete(code),
      this.options,
    );
    this.rooms.set(code, room);
    return room;
  }

  closeAll() {
    for (const room of this.rooms.values()) room.stop();
    this.rooms.clear();
  }
}
