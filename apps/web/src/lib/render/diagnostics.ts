import {
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import type { Group } from 'three';
import { PLAYER_RADIUS } from '@overload/shared';
import type { Rect, Snapshot, Vec2 } from '@overload/shared';
import type { RenderView } from './model';
import type { Studio } from './paint';
import { TAU } from './paint';

const COLLIDER = 0x173e5b,
  AUTHORITY = 0xff4f94,
  PREDICTION = 0x00f4de,
  TRAIL = 0xffcd3a;

/** A pooled strip of triangles keeps debug lines legible on WebGL implementations
 * where lineWidth is limited to a single physical pixel. */
export class Diagnostics {
  private readonly positions = new Float32BufferAttribute(new Float32Array(4096 * 3), 3).setUsage(
    DynamicDrawUsage,
  );
  private readonly colors = new Float32BufferAttribute(new Float32Array(4096 * 3), 3).setUsage(
    DynamicDrawUsage,
  );
  private readonly color = new Color();
  private readonly mesh;
  private count = 0;
  constructor(studio: Studio, parent: Group) {
    const geo = studio.geometry('debug', () =>
      new BufferGeometry()
        .setAttribute('position', this.positions)
        .setAttribute('color', this.colors),
    );
    this.mesh = new Mesh(
      geo,
      studio.keep(
        new MeshBasicMaterial({
          depthTest: false,
          depthWrite: false,
          transparent: true,
          side: DoubleSide,
          vertexColors: true,
        }),
      ),
    );
    this.mesh.renderOrder = 20;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  private point(x: number, z: number) {
    const i = this.count++;
    this.positions.setXYZ(i, x, 1, z);
    this.colors.setXYZ(i, this.color.r, this.color.g, this.color.b);
  }
  private segment(x: number, y: number, u: number, v: number, width: number) {
    const dx = u - x,
      dy = v - y;
    const scale = width / (Math.hypot(dx, dy) || 1);
    const a = -dy * scale,
      b = dx * scale;
    this.point(x - a, y - b);
    this.point(x + a, y + b);
    this.point(u - a, v - b);
    this.point(u - a, v - b);
    this.point(x + a, y + b);
    this.point(u + a, v + b);
  }
  private ring(pos: Vec2, r: number, width: number, n = 32) {
    let x = pos.x + r,
      y = pos.y;
    for (let i = 1; i <= n; i++) {
      const angle = (i * TAU) / n;
      const u = pos.x + Math.cos(angle) * r,
        v = pos.y + Math.sin(angle) * r;
      this.segment(x, y, u, v, width);
      x = u;
      y = v;
    }
  }
  private rect(b: Rect) {
    const { x, y, w, h } = b;
    this.segment(x, y, x + w, y, 2);
    this.segment(x + w, y, x + w, y + h, 2);
    this.segment(x + w, y + h, x, y + h, 2);
    this.segment(x, y + h, x, y, 2);
  }
  frame(v: RenderView, s: Snapshot, walls: readonly Rect[]) {
    this.count = 0;
    const debug = v.debug;
    if (debug.colliders) {
      this.color.setHex(COLLIDER);
      this.rect(s.bounds);
      for (const wall of walls) this.rect(wall);
      for (const p of s.players) if (p.alive && !p.spectator) this.ring(p, PLAYER_RADIUS, 1.6);
    }
    if (debug.trail) {
      this.color.setHex(TRAIL);
      for (let i = Math.max(0, v.corrections.length - 24); i < v.corrections.length; i++) {
        this.ring(v.corrections[i]!, 4, 2.8, 8);
      }
    }
    if (debug.authority) {
      const self = s.players.find((p) => p.id === v.selfId && p.alive);
      if (self) {
        this.color.setHex(AUTHORITY);
        this.ring(self, PLAYER_RADIUS + 6, 2.4);
        this.segment(self.x - 6, self.y, self.x + 6, self.y, 2);
        this.segment(self.x, self.y - 6, self.x, self.y + 6, 2);
      }
    }
    if (debug.prediction && v.predicted) {
      this.color.setHex(PREDICTION);
      this.ring(v.predicted, PLAYER_RADIUS - 5, 2.5);
      this.ring(v.predicted, 4, 1.8);
    }
    this.mesh.visible = this.count > 0;
    if (this.count) {
      this.mesh.geometry.setDrawRange(0, this.count);
      for (const attribute of [this.positions, this.colors]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, this.count * 3);
        attribute.needsUpdate = true;
      }
    }
  }
}
