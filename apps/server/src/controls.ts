import { INPUT_QUEUE_MAX, idleInput } from '@overload/shared';
import type { InputMessage, PlayerInput } from '@overload/shared';

// A late direction is worse than standing still. Keep only a short tail of
// sequential inputs. Actions are retried by the sender until lastAction advances.
export class Controls {
  private queue: InputMessage[] = [];
  private latest = 0;
  private last = idleInput();
  private age = 0;

  push(input: InputMessage) {
    if (input.seq <= this.latest) return;
    this.latest = input.seq;
    if (this.queue.length >= INPUT_QUEUE_MAX) this.queue.shift();
    this.queue.push(input);
  }

  next(): PlayerInput {
    const input = this.queue.shift();
    if (input) {
      this.last = { seq: input.seq, moveX: input.moveX, moveY: input.moveY, actions: [] };
      this.age = 0;
      return input;
    }
    if (++this.age >= 12) {
      this.last.moveX = 0;
      this.last.moveY = 0;
    }
    return this.last;
  }
}
