import type { Group } from 'three';
import { Color, InstancedMesh, Object3D, PlaneGeometry, Shape, ShapeGeometry } from 'three';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  FULL_ARENA,
  OBSTACLES,
  TILE_SIZE,
  TICK_RATE,
  clamp,
  movingObstacle,
  obstaclesAt,
} from '@overload/shared';
import type { Rect, Snapshot } from '@overload/shared';
import type { Studio } from './paint';
import {
  CYAN,
  DECK,
  EMBER,
  GOLD,
  HALF,
  INK,
  IVORY,
  LED,
  MATT,
  PI,
  Part,
  SATIN,
  TAU,
  group,
} from './paint';

const W = ARENA_WIDTH,
  H = ARENA_HEIGHT,
  S = TILE_SIZE;

function emblem() {
  const p = new Part();
  const mark = 0x6fa7ae;
  p.arc(0xb4d5d5, 0, 0.02, 0, 145, 145)
    .arc(mark, 0, 0.08, 0, 144, 3.3)
    .arc(0xfaf4d7, 0, 0.09, 0, 131, 14)
    .arc(0x6fa7ae, 0, 0.11, 0, 113, 5, 1.3, 4.98)
    .arc(0x6fa7ae, 0, 0.11, 0, 91, 10, 3.3, 5.21)
    .arc(IVORY, 0, 0.12, 0, 74, 74);
  for (let i = 0; i < 24; i++) {
    p.arc(i % 6 === 0 ? GOLD : mark, 0, 0.16, 0, 135, i % 6 === 0 ? 19 : 10, (i * TAU) / 24, 0.061);
  }
  const bolt = new Shape();
  bolt.moveTo(3, 53);
  bolt.lineTo(-41, -6);
  bolt.lineTo(-6, -6);
  bolt.lineTo(-19, -55);
  bolt.lineTo(42, 11);
  bolt.lineTo(5, 11);
  bolt.lineTo(20, 53);
  bolt.closePath();
  p.add(new ShapeGeometry(bolt), 0x417783, 0, 0.21, 0, SATIN, -HALF);
  return p;
}

function guard() {
  const p = new Part();
  p.box(INK, 0, -30, 8, S, 55, 18)
    .box(0x55838d, 0, -48, 8, S - 1, 13, 19)
    .box(INK, 0, -3, 10, S - 1, 12, 25)
    .box(0x579ca0, 0, 3.2, 2, S - 1, 2, 6)
    .box(0x21f6e1, 0, 4, 11, S - 3, 1, 5, 0, LED)
    .box(0x44c8c6, 0, -17, 18, S, 7, 2)
    .box(CYAN, 0, -16, 19, S, 3, 2, 0, LED)
    .box(0xeceecc, 0, -4, 21, S - 1, 9, 7)
    .box(0x264854, 0, -31, 20, 34, 14, 6)
    .box(0x587881, 0, -31, 23, 27, 6, 2);
  return p;
}

function cover(w: number, d: number, moving = false) {
  const p = new Part();
  const color = moving ? GOLD : 0x557f91;
  p.box(0x21465b, 0, 9, 0, w, 18, d, 6)
    .box(moving ? GOLD : CYAN, 0, 15, 0, w + 0.4, 4, d + 0.4, 2)
    .box(color, 0, 21, 0, w, 12, d, 5)
    .box(INK, 0, 27, 0, w - 14, 5, d - 14, 2)
    .box(moving ? GOLD : 0x6f96a6, 0, 29, 0, w - 18, 4, d - 18, 2);
  for (const s of [-1, 1]) {
    p.box(moving ? INK : IVORY, s * (w / 2 - 19), 31, 0, 11, 2, d - 19, 1);
    p.box(INK, s * (w / 2 - 19), 31.8, 0, 5, 0.7, 14, 0.3).box(
      moving ? GOLD : CYAN,
      s * (w / 2 - 19),
      32.35,
      0,
      2.6,
      0.5,
      10,
      0.2,
      LED,
    );
    for (const f of [-1, 1]) p.box(0x345970, s * (w / 2 - 8), 15, f * (d / 2 - 7), 18, 26, 17, 4);
  }
  for (let i = -2; i <= 2; i++) {
    p.box(
      INK,
      i * (w > 100 ? 9 : 5.4),
      31,
      0,
      w > 100 ? 4.8 : 3.2,
      2.5,
      moving ? 17 : d * 0.41,
      1,
      MATT,
      0,
      -0.145,
    );
  }
  return p;
}

function track() {
  const p = new Part();
  p.box(0x496a76, 0, 0, 0, 255, 0.3, 31).box(0x798e92, 0, 0.1, 0, 243, 0.5, 21);
  for (const s of [-1, 1]) {
    p.box(INK, 0, 0.45, 11 * s, 249, 0.3, 4).box(GOLD, 0, 0.65, 11 * s, 246, 0.2, 1.7);
  }
  for (let i = -7; i <= 7; i++) p.box(0xa4b7b2, i * 16, 0.46, 0, 4, 0.5, 17);
  return p;
}

function hazard() {
  const p = new Part();
  const face = new PlaneGeometry(1, 1);
  p.add(face, 0xdd7638, 0, 0.55, 0, LED, -HALF, 0, 0, S, 5)
    .add(face, 0xffcc4d, 0, 0.59, 0, LED, -HALF, 0, 0, S * 0.5, 4)
    .box(EMBER, 0, 0.61, -13, 10, 0.21, 4, 0, LED, 0, -0.55);
  return p;
}

function corner() {
  const p = new Part();
  p.drum(INK, 0, -62, 0, 18, 35, 0, 0, MATT, 23)
    .drum(CYAN, 0, -71, 0, 21, 8, 0, 0, LED)
    .drum(0x46868c, 0, -54, 0, 23, 19)
    .box(INK, 0, -24, 0, 50, 48, 50, 6)
    .box(GOLD, 0, 0, 0, 53, 14, 53, 5)
    .drum(0x254855, 0, 7, 0, 20, 4)
    .drum(0x70848a, 0, 10, 0, 16, 3)
    .drum(0xf8d446, 0, 12, 0, 11, 3)
    .box(INK, 0, 14, 0, 3, 2, 14);
  return p;
}

function coupler() {
  const p = new Part();
  // Gold safety marks sit outside the playable perimeter. The steel lip extends
  // below the deck so a drop is visible even from the far side.
  p.box(INK, 0, -19, 13, 109, 45, 29, 3)
    .box(0x658d96, 0, -31, 22, 92, 46, 19, 3)
    .box(0x123944, 0, -31, 29, 82, 29, 11, 2)
    .box(0x3ba6ab, 0, -22, 31, 76, 5, 8)
    .box(GOLD, 0, 5, 13, 92, 8, 27, 3)
    .box(INK, 0, 10, 14, 81, 2, 17)
    .box(IVORY, 0, -5, 25, 88, 19, 9, 3);
  for (let i = -2; i <= 2; i++) {
    p.box(GOLD, i * 15, 11.3, 14, 8, 1.4, 18, 0, LED, 0, -0.49);
    p.box(0x3b6870, i * 13, -39, 34, 6, 14, 5);
    p.box(CYAN, i * 13, -35, 37, 4, 5, 2, 0, LED);
  }
  for (const side of [-1, 1]) {
    p.box(0x476b79, side * 52, -18, 13, 15, 49, 32, 3)
      .drum(INK, side * 52, 9, 14, 5, 5, 0, 0, MATT, 5, 6)
      .drum(IVORY, side * 52, 12, 14, 3, 2, 0, 0, SATIN, 3, 6)
      .box(INK, side * 29, -5, 28, 19, 9, 6, 2)
      .box(CYAN, side * 29, -5, 31, 12, 4, 2, 0, LED);
  }
  return p;
}

// Sort from the center outward once. A shrinking deck then draws a strict
// prefix of the instance buffer and only the falling row needs new matrices.
const panels = Array.from({ length: (W * H) / (S * S) }, (_, index) => {
  const i = index % (W / S),
    j = Math.floor(index / (W / S));
  const x = (i + 0.5) * S,
    z = (j + 0.5) * S;
  return {
    x,
    z,
    edge: Math.min(x, z, W - x, H - z),
    pattern: (Math.floor(i / 2) + Math.floor(j / 2)) % 2,
  };
}).sort((a, b) => b.edge - a.edge);

function tiles(studio: Studio, parent: Group) {
  const geometry = studio.geometry('tile', () => {
    const p = new Part();
    p.add(new PlaneGeometry(S, S), 0x81a9ae, 0, -0.65, 0, MATT, -HALF).box(
      0xb0ced1,
      0,
      -2,
      0,
      S - 0.8,
      4,
      S - 0.8,
      0,
      DECK,
    );
    return p.finish();
  });
  const panel = studio.keep(new InstancedMesh(geometry, studio.paint(), (W * H) / (S * S)));
  const tint = new Color();
  panels.forEach(({ pattern }, i) => panel.setColorAt(i, tint.setScalar(pattern ? 0.977 : 1)));
  panel.frustumCulled = false;
  parent.add(panel);
  return panel;
}

function trim(studio: Studio, parent: Group, name: string, build: () => Part) {
  const mesh = studio.keep(
    new InstancedMesh(
      studio.geometry(name, () => build().finish()),
      studio.paint(),
      (2 * (W + H)) / S,
    ),
  );
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function border(mesh: InstancedMesh, b: Rect, dummy: Object3D) {
  let k = 0;
  for (let i = 0; i < 4; i++) {
    const length = i % 2 === 0 ? b.w : b.h;
    const angle = i * HALF;
    dummy.rotation.set(0, angle, 0);
    for (let j = S / 2; j < length; j += S) {
      const x = i === 0 || i === 2 ? b.x + j : i === 1 ? b.x + b.w : b.x;
      const z = i === 1 || i === 3 ? b.y + j : i === 0 ? b.y + b.h : b.y;
      dummy.position.set(x, 0, z);
      dummy.updateMatrix();
      mesh.setMatrixAt(k++, dummy.matrix);
    }
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
}

function lane() {
  const p = new Part();
  const face = new PlaneGeometry(1, 1);
  for (let i = -1; i <= 1; i++)
    for (const s of [-1, 1]) {
      p.add(face, 0xfef8de, i * 30, 0.22, s * 12, SATIN, -HALF, 0, s * 0.76, 10, 35);
    }
  for (const s of [-1, 1]) {
    p.box(0x639fa5, 0, 0.09, s * 54, 180, 0.08, 3).box(IVORY, 0, 0.23, s * 54, 73, 0.08, 3);
  }
  return p;
}

export class Arena {
  private readonly floor;
  private readonly rim;
  private readonly stripes;
  private readonly corners: Group[] = [];
  private readonly anchors: Group[] = [];
  private readonly covers: Group[] = [];
  private readonly lanes: Group[] = [];
  private readonly rail;
  private readonly slider;
  private readonly arrow;
  private readonly dummy = new Object3D();
  private inset = -1;
  private drop = 1;
  private warning = false;

  constructor(studio: Studio, parent: Group) {
    this.floor = tiles(studio, parent);
    this.rim = trim(studio, parent, 'guard', guard);
    this.stripes = trim(studio, parent, 'hazard', hazard);
    studio.mesh(parent, 'logo', emblem).position.set(W / 2, 0, H / 2);
    for (let i = 0; i < 4; i++) {
      const obj = group(parent);
      studio.mesh(obj, 'cap', corner);
      this.corners.push(obj);
      const mount = group(parent);
      for (const side of [-1, 1]) {
        const socket = studio.mesh(mount, 'anchor', coupler);
        socket.position.x = side;
      }
      this.anchors.push(mount);
      const sign = i % 2 === 0 ? -1 : 1;
      const annotation = group(parent);
      const arrow = studio.mesh(annotation, 'lane', lane);
      arrow.rotation.y = i < 2 ? sign * HALF : i === 2 ? 0 : PI;
      this.lanes.push(annotation);
    }
    for (const b of OBSTACLES) {
      const obj = group(parent, b.x + b.w / 2, 0, b.y + b.h / 2);
      studio.mesh(obj, 'cover' + b.w, () => cover(b.w, b.h));
      studio.shadow(obj, 13, -9, b.w + 90, b.h + 72);
      this.covers.push(obj);
    }
    const moving = movingObstacle(0, FULL_ARENA);
    this.rail = group(parent);
    this.slider = group(this.rail);
    this.arrow = group(this.rail);
    if (moving) {
      const center = moving.y + moving.h / 2;
      studio.mesh(this.rail, 'track', track).position.set(moving.x + moving.w / 2, 0, center);
      studio.mesh(this.slider, 'slider', () => cover(moving.w, moving.h, true));
      studio.shadow(this.slider, 12, -8, moving.w + 80, moving.h + 60, 1.2);
      studio.mesh(this.arrow, 'warningArrow', () => {
        const p = new Part();
        for (const side of [-1, 1]) p.box(GOLD, -4, 1, side * 6, 17, 1, 6, 0, LED, 0, side * 0.76);
        return p;
      });
    }
  }

  private positionTiles(b: Rect, fall: number, reset: boolean) {
    const dummy = this.dummy;
    const live = (b.w * b.h) / (S * S);
    const visible = fall < 1 ? ((b.w + 2 * S) * (b.h + 2 * S)) / (S * S) : live;
    const first = reset ? 0 : live;
    this.floor.count = visible;
    if (first === visible) return;
    for (let i = first; i < visible; i++) {
      const { x, z } = panels[i]!;
      const t = i < live ? 0 : clamp(fall * 1.3 - (Math.sin((x + z) * 0.078) + 1) * 0.15, 0, 1);
      dummy.position.set(x, -210 * t * t, z);
      dummy.rotation.set(t * 0.96, 0, 0);
      dummy.scale.setScalar(Math.max(0.001, 1 - t * t));
      dummy.updateMatrix();
      this.floor.setMatrixAt(i, dummy.matrix);
    }
    dummy.scale.setScalar(1);
    const attr = this.floor.instanceMatrix;
    attr.clearUpdateRanges();
    attr.addUpdateRange(first * 16, (visible - first) * 16);
    attr.needsUpdate = true;
  }

  frame(snapshot: Snapshot, dt: number, still: boolean) {
    const { bounds: b, nextBounds, tick, phase } = snapshot;
    const walls = obstaclesAt(tick, b);
    const resize = this.inset !== b.x;
    if (resize) {
      this.drop = this.inset >= 0 && b.x === this.inset + S && !still ? 0 : 1;
      this.inset = b.x;
      border(this.rim, b, this.dummy);
      this.corners.forEach((obj, i) => {
        obj.position.set(
          W / 2 + (i % 2 === 0 ? -1 : 1) * (b.w / 2 + 11),
          -3,
          H / 2 + (i < 2 ? -1 : 1) * (b.h / 2 + 11),
        );
      });
      this.anchors.forEach((mount, i) => {
        const size = i % 2 === 0 ? b.w : b.h;
        mount.visible = size >= 360;
        mount.rotation.y = i * HALF;
        mount.position.set(
          W / 2 + (i === 1 ? b.w / 2 : i === 3 ? -b.w / 2 : 0),
          0,
          H / 2 + (i === 0 ? b.h / 2 : i === 2 ? -b.h / 2 : 0),
        );
        for (const obj of mount.children) obj.position.x = Math.sign(obj.position.x) * size * 0.295;
      });
      this.lanes.forEach((obj, i) => {
        obj.visible = i < 2 ? b.w >= 880 : b.h >= 720;
        const s = i % 2 === 0 ? -1 : 1;
        obj.position.set(
          W / 2 + (i < 2 ? s * (b.w / 2 - 128) : 0),
          0,
          H / 2 + (i < 2 ? 0 : s * (b.h / 2 - 91)),
        );
      });
      this.covers.forEach((obj, i) => {
        obj.visible = walls.includes(OBSTACLES[i]!);
      });
    }
    if (resize || this.drop < 1) {
      this.drop = Math.min(1, this.drop + dt * 1.6);
      this.positionTiles(b, this.drop, resize);
    }
    const show =
      nextBounds.x > b.x &&
      (phase === 'break' || (phase === 'playing' && snapshot.deadline - tick < 3 * TICK_RATE));
    if (show && (resize || !this.warning)) border(this.stripes, nextBounds, this.dummy);
    this.warning = show;
    this.stripes.visible = show;

    const moving = movingObstacle(tick, b);
    this.rail.visible = !!moving;
    if (moving) {
      const x = moving.x + moving.w / 2;
      this.slider.position.set(x, 0, moving.y + moving.h / 2);
      const future = movingObstacle(tick + TICK_RATE, b);
      if (future) {
        const dir = future.x > moving.x ? 1 : -1;
        this.arrow.rotation.y = dir === 1 ? 0 : PI;
        this.arrow.position.set(x + dir * (moving.w / 2 + 19), 0, this.slider.position.z);
      }
    }
    return walls;
  }
}
