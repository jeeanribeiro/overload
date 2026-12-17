import { stepBody, TICK_MS } from '@overload/shared';
import type {
  Ability,
  Action,
  InputMessage,
  PlayerSnapshot,
  Snapshot,
  Vec2,
} from '@overload/shared';

interface Sample extends Vec2 {
  input: InputMessage;
}
const MAX_PENDING = 120;
const RETRY_TICKS = 18;

/** Compare at the acknowledged command, then rebuild every future position with the
 * historical map tick. Effects only consume server events, never this replay. */
export class LocalPredictor {
  private body: PlayerSnapshot | null = null;
  private pending: Sample[] = [];
  private actions: { action: Action; expires: number }[] = [];
  private snapshot: Snapshot | null = null;
  private seq = 0;
  private actionId = 0;
  private accumulator = 0;
  private previous: number | null = null;
  private offset = { x: 0, y: 0 };
  private active = false;
  error: number | null = null;
  lastCorrection: number | null = null;
  readonly trail: Vec2[] = [];
  readonly correctionTimes: number[] = [];
  constructor(
    readonly selfId: string,
    private send: (input: InputMessage) => void,
  ) {}
  get count() {
    return this.pending.length;
  }
  get predicted(): Vec2 | null {
    return this.active ? this.body : null;
  }
  get display(): Vec2 | null {
    const p = this.predicted;
    return p ? { x: p.x + this.offset.x, y: p.y + this.offset.y } : null;
  }
  request(kind: Ability) {
    if (!this.active || this.actions.length >= 8) return false;
    this.actions.push({ action: { id: ++this.actionId, kind }, expires: this.seq + RETRY_TICKS });
    return true;
  }
  suspend() {
    this.previous = null;
    this.accumulator = 0;
    this.actions = [];
    this.pending = [];
    this.offset = { x: 0, y: 0 };
    this.error = null;
  }
  frame(now: number, move: Vec2) {
    const dt = Math.min(8 * TICK_MS, Math.max(0, now - (this.previous ?? now)));
    this.previous = now;
    const body = this.body,
      snapshot = this.snapshot;
    if (!this.active || !body || !snapshot) return;
    const decay = Math.exp(-dt / 48);
    this.offset.x *= decay;
    this.offset.y *= decay;
    this.accumulator += dt;
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      if (this.pending.length >= MAX_PENDING) break;
      this.seq++;
      while (this.actions[0] && this.actions[0].expires < this.seq) this.actions.shift();
      const input: InputMessage = {
        v: 1,
        matchId: snapshot.matchId,
        seq: this.seq,
        moveX: move.x,
        moveY: move.y,
        actions: this.actions.map((a) => a.action),
      };
      stepBody(body, input, snapshot.tick + this.pending.length, snapshot.bounds);
      this.pending.push({ input, x: body.x, y: body.y });
      this.send(input);
    }
  }
  reconcile(s: Snapshot, now: number) {
    const me = s.players.find((p) => p.id === this.selfId);
    const changed = this.snapshot?.matchId !== s.matchId;
    const before = this.display;
    const active = !!me?.alive && !me.spectator && s.phase === 'playing';
    if (changed || !active || this.snapshot?.roundNumber !== s.roundNumber) {
      this.suspend();
      this.trail.length = 0;
      if (changed) {
        this.seq = this.actionId = 0;
        this.lastCorrection = null;
        this.correctionTimes.length = 0;
      }
    }
    this.snapshot = s;
    this.active = active;
    this.body = me ? { ...me } : null;
    if (!me || !this.body) return;
    this.seq = Math.max(this.seq, me.lastSeq);
    this.actionId = Math.max(this.actionId, me.lastAction);
    if (!active) return;
    this.actions = this.actions.filter(({ action }) => action.id > me.lastAction);
    const pair = this.pending.find((p) => p.input.seq === me.lastSeq);
    this.error = pair ? Math.hypot(pair.x - me.x, pair.y - me.y) : null;
    this.pending = this.pending.filter((p) => p.input.seq > me.lastSeq);
    for (const [i, p] of this.pending.entries()) {
      stepBody(this.body, p.input, s.tick + i, s.bounds);
      p.x = this.body.x;
      p.y = this.body.y;
    }
    if (this.error !== null && this.error > 0.01) {
      this.lastCorrection = this.error;
      this.trail.push({ x: me.x, y: me.y });
      if (this.trail.length > 24) this.trail.shift();
      this.correctionTimes.push(now);
      if (this.correctionTimes.length > 120) this.correctionTimes.shift();
    }
    if (!changed && before && Math.hypot(before.x - this.body.x, before.y - this.body.y) < 105) {
      this.offset = { x: before.x - this.body.x, y: before.y - this.body.y };
    } else this.offset = { x: 0, y: 0 };
  }
}
