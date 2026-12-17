import { Group, InstancedMesh, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_PLAYERS_PER_ROOM,
  TILE_SIZE,
  addPlayer,
  createRoomState,
  createSnapshot,
  defaultSimOptions,
  startMatch,
  stepRoom,
} from '@overload/shared';
import type { SimEvent, Snapshot } from '@overload/shared';
import { Effects } from '../src/lib/render/effects';
import type { RenderStats, RenderView } from '../src/lib/render/model';
import { Studio } from '../src/lib/render/paint';
import { World } from '../src/lib/render/world';

function match() {
  const state = createRoomState();
  const options = { ...defaultSimOptions(), countdownTicks: 1, breakTicks: 1, fuseTicks: 3 };
  for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++)
    addPlayer(state, String(i), 'Racer', options, i % 3);
  const snapshot = (events: SimEvent[]) =>
    createSnapshot(state, { hostId: '0', public: true, tickRate: null, events });
  return { state, options, snapshot };
}

function view(snapshot: Snapshot): RenderView {
  return {
    now: snapshot.tick * 17,
    mode: snapshot.phase === 'podium' ? 'podium' : 'game',
    snapshot,
    skin: 0,
    selfId: '0',
    focusId: '0',
    positions: new Map(),
    reducedMotion: true,
    debug: { authority: true, prediction: true, colliders: true, trail: true },
    predicted: { x: 203, y: 230 },
    corrections: [{ x: 204, y: 232 }],
  };
}

describe('Three.js scene graph', () => {
  it('keeps the same nodes through shrink and rematch and draws only active panels', () => {
    const { state, options, snapshot } = match();
    const scene = new Scene(),
      studio = new Studio();
    const world = new World(studio, scene);
    const objects = scene.getObjectsByProperty('isObject3D', true).length;
    const tiles = scene
      .getObjectsByProperty('isInstancedMesh', true)
      .find(
        (obj): obj is InstancedMesh =>
          obj instanceof InstancedMesh &&
          obj.instanceMatrix.count === (ARENA_WIDTH * ARENA_HEIGHT) / (TILE_SIZE * TILE_SIZE),
      );
    if (!tiles) throw Error('Missing instanced floor');
    let disposed = 0;
    tiles.geometry.addEventListener('dispose', () => disposed++);
    for (let i = 0; i < 2; i++) {
      startMatch(state, 'match' + i, 11, options);
      for (let tick = 0; tick < 48; tick++) {
        const s = snapshot(stepRoom(state, options));
        const labels: RenderStats['labels'] = [];
        const camera = world.frame(view(s), s, 0.017, 1440, 900, false, labels);
        scene.updateMatrixWorld();
        expect(tiles.count).toBe((s.bounds.w * s.bounds.h) / (TILE_SIZE * TILE_SIZE));
        expect(labels).toHaveLength(s.players.filter((p) => p.alive).length);
        expect(camera.projectionMatrix.elements.every(Number.isFinite)).toBe(true);
        if (s.phase !== 'podium') {
          for (const pilot of s.players.filter((p) => p.alive)) {
            const point = new Vector3(pilot.x, 25, pilot.y).project(camera);
            expect(Math.abs(point.x)).toBeLessThan(1);
            expect(Math.abs(point.y)).toBeLessThan(1);
          }
        } else break;
      }
      expect(state.phase).toBe('podium');
      expect(scene.getObjectsByProperty('isObject3D', true)).toHaveLength(objects);
    }
    studio.dispose();
    studio.dispose();
    expect(disposed).toBe(1);
  });

  it('deduplicates transfers within a match and resets IDs for the next one', () => {
    const { snapshot } = match();
    const studio = new Studio();
    const fx = new Effects(studio, new Group());
    const s = snapshot([
      { id: 9, playerId: 'a', targetId: 'b', tick: 0, x: 5, y: 6, type: 'transfer' },
    ]);
    const positions = new Map([['b', { x: 23, y: 28 }]]);
    fx.update(s, 1, positions, false, false);
    fx.update(s, 1.25, positions, false, false);
    expect(fx.received).toEqual({ id: 'b', age: 0.25 });
    fx.update({ ...s, matchId: 'new' }, 1.5, positions, false, false);
    expect(fx.received.age).toBe(0);
    studio.dispose();
  });
});
