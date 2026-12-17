import { describe, it, expect } from 'vitest';
import {
  addPlayer,
  createRoomState,
  createSnapshot,
  defaultSimOptions,
  startMatch,
  stepRoom,
  TICK_MS,
  stepBody,
} from '@overload/shared';
import type { InputMessage } from '@overload/shared';
import { LocalPredictor } from '../src/lib/game/prediction';
import { cameraMove } from '../src/lib/game/input';
import { Metrics } from '../src/lib/game/telemetry';

function run() {
  const world = createRoomState(),
    options = { ...defaultSimOptions(), countdownTicks: 1 };
  const self = addPlayer(world, 'pilot', 'Ada', options);
  addPlayer(world, 'rival', 'Bo', options);
  startMatch(world, 'm1', 0, options);
  stepRoom(world, options);
  const snap = () =>
    createSnapshot(world, { events: [], hostId: 'pilot', public: false, tickRate: null });
  const sent: InputMessage[] = [];
  const predictor = new LocalPredictor('pilot', (i) => sent.push(i));
  predictor.reconcile(snap(), 0);
  const frame = (at: number) => predictor.frame(at, { x: 1, y: 0 });
  frame(0);
  return { predictor, frame, self, world, snap, sent, options };
}
describe('fixed-step prediction', () => {
  it('rotates normalized movement with the camera', () => {
    const up = cameraMove(0, -1, 0.132);
    expect(up.x * Math.cos(0.132) - up.y * Math.sin(0.132)).toBeCloseTo(0);
    const diag = cameraMove(1, -1, 0.132);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1);
  });
  it('replays only unacknowledged movement, at the correct wall tick', () => {
    const { predictor, frame, self, world, snap, sent, options } = run();
    frame(5 * TICK_MS + 1);
    expect(sent).toHaveLength(5);
    for (const input of sent.slice(0, 3)) {
      self.input = input;
      stepRoom(world, options);
    }
    self.x += 6;
    predictor.reconcile(snap(), 85);
    expect(predictor.count).toBe(2);
    expect(predictor.error).toBeCloseTo(6);
    expect(predictor.trail).toHaveLength(1);
    const expected = { ...self };
    for (const [i, input] of sent.slice(3).entries())
      stepBody(expected, input, world.tick + i, world.bounds);
    expect(predictor.predicted?.x).toBeCloseTo(expected.x);
    predictor.reconcile(snap(), 91);
    expect(predictor.error).toBeNull();
    expect(predictor.trail).toHaveLength(1);
  });
  it('survives losing the first ability packet without a second activation', () => {
    const { predictor, frame, self, world, snap, sent, options } = run();
    predictor.request('dash');
    frame(55);
    expect(sent[1]?.actions).toEqual([{ kind: 'dash', id: 1 }]);
    self.input = sent[1]!;
    expect(stepRoom(world, options).filter((e) => e.type === 'dash')).toHaveLength(1);
    predictor.reconcile(snap(), 56);
    self.input = sent[2]!;
    expect(stepRoom(world, options).filter((e) => e.type === 'dash')).toHaveLength(0);
    frame(72);
    expect(sent[3]?.actions).toEqual([]);
  });
  it('bounds stalled queues and throws away old inputs on respawn', () => {
    const { predictor, frame, snap, sent } = run();
    for (let i = 1; i <= 100; i++) frame(i * 200);
    expect(predictor.count).toBe(120);
    predictor.reconcile({ ...snap(), matchId: 'm2' }, 21000);
    expect(predictor.count).toBe(0);
    frame(21001);
    frame(21020);
    expect(sent.at(-1)?.seq).toBe(1);
    predictor.reconcile({ ...snap(), phase: 'podium' }, 21100);
    expect(predictor.predicted).toBeNull();
    expect(predictor.request('shield')).toBe(false);
  });
  it('reports intervals, not the refresh target, and leaves missing samples blank', () => {
    const m = new Metrics();
    m.reset(0);
    let last;
    for (let i = 0; i <= 50; i++)
      last = m.report(
        i * 20,
        {
          dpr: 1,
          width: 100,
          height: 100,
          calls: 7,
          triangles: 123,
          objects: 5,
          geometries: 3,
          textures: 1,
          labels: [],
        },
        null,
        null,
        0,
      );
    expect(last).toMatchObject({ fps: 50, p95: 20, average: 20, snapshots: null, calls: 7 });
    expect(last?.rtt).toBeUndefined();
  });
});
