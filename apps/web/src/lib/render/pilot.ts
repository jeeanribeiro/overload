import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Quaternion,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { Group, Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BASE_SPEED, PLAYER_COLORS } from '@overload/shared';
import type { Studio } from './paint';
import {
  CYAN,
  GLASS,
  GOLD,
  HALF,
  INK,
  IVORY,
  LED,
  MATT,
  Part,
  RUBBER,
  SATIN,
  STEEL,
  TRIM,
  group,
} from './paint';

const accentColors = [0x0cc1b5, 0xffb717, 0x9382ff];
export const pilotPaint = (index: number) =>
  Number.parseInt((PLAYER_COLORS[index] ?? '#42d6ca').slice(1), 16);

// Concentric superellipses give the visor a continuous cut line at every angle.
function visor(w: number, h: number, curve: number, z: number, detail: boolean) {
  const resolution = detail ? 72 : 20;
  const rings = detail ? 8 : 3;
  const vertices = [0, 0, z];
  const triangles: number[] = [];
  for (let row = 1; row <= rings + 2; row++) {
    const r = Math.min(1, row / rings) + (row > rings ? 0.03 : 0);
    const offset = row <= rings ? 0 : row === rings + 1 ? 0.74 : 9;
    for (let i = 0; i < resolution; i++) {
      const a = (2 * Math.PI * i) / resolution;
      const u = Math.cos(a),
        v = Math.sin(a);
      const k = r / (Math.abs(u) ** curve + Math.abs(v) ** curve) ** (1 / curve);
      const x = u * k * w * 0.5,
        y = v * k * h * 0.5;
      vertices.push(x, y, z - offset - x * x * 0.006 - y * y * 0.009);
      const current = 1 + (row - 1) * resolution + i;
      const next = i === resolution - 1 ? current - resolution + 1 : current + 1;
      if (row === 1) triangles.push(0, current, next);
      else
        triangles.push(
          current - resolution,
          current,
          next,
          current - resolution,
          next,
          next - resolution,
        );
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  return geo;
}

function helmet(skin: number, hero: boolean) {
  const p = new Part(hero);
  const w = skin === 2 ? 63 : skin === 1 ? 53 : 58;
  const h = skin === 1 ? 39 : 41;
  const r = skin === 2 ? 8 : 15;
  p.box(hero ? IVORY : TRIM, 0, 0, 0, w, h, 43, r)
    .box(INK, 0, -13, -2, w - 7, 14, 35, 7)
    .box(IVORY, 0, -12, 1, w - 5, 15, 37, 7)
    .box(INK, 0, 0, -15, w - 9, 28, 15, 7)
    .box(TRIM, 0, 0, -17, w - 11, 26, 14, 7)
    .box(INK, 0, 2, -23, 24, 7, 3, 1.5)
    .box(CYAN, 0, 2, -24.6, 17, 2, 1, 0, LED);
  if (skin === 2) {
    p.box(TRIM, 0, 17, -2, 65, 12, 39, 5)
      .box(INK, 0, 14, 17, 61, 4, 13, 2)
      .box(IVORY, 0, 17, 19, 61, 5, 13, 2);
  }
  const vh = skin === 1 ? 21 : 26,
    vw = w - 13;
  const curve = skin === 2 ? 4.8 : 3.35;
  if (hero) p.add(visor(vw + 6, vh + 6, curve, 25.3, hero), 0x879c9c, 0, -1, 0, MATT);
  p.add(visor(vw + 4, vh + 4, curve, 26.7, hero), RUBBER, 0, -1, 0, MATT).add(
    visor(vw, vh, curve, 28.1, hero),
    INK,
    0,
    -1,
    0,
    GLASS,
  );
  for (const side of [-1, 1]) {
    p.drum(RUBBER, side * (w / 2 - 1), 0, -1, 12, 5, 0, HALF, MATT)
      .drum(TRIM, side * (w / 2 + 2.4), 0, -1, 11, 4, 0, HALF)
      .drum(INK, side * (w / 2 + 4.5), 0, -1, 8, 2, 0, HALF)
      .drum(IVORY, side * (w / 2 + 5.6), 0, -1, 6, 2, 0, HALF);
    if (hero) {
      p.drum(STEEL, side * (w / 2 + 6.6), 0, -1, 3, 1, 0, HALF)
        .drum(INK, side * (w / 2 + 7), 0, -1, 1.55, 1.2, 0, HALF)
        .box(CYAN, side * (w / 2 + 7.65), 0, -1, 0.4, 0.72, 2, 0, LED)
        .box(TRIM, side * 16, 14, -6, 3, 13.6, 20, 1)
        .box(TRIM, side * 12.7, 14, -6, 1.2, 13.6, 20, 0.55)
        .box(INK, side * 10, -18, 8, 5, 3, 14, 1);
      for (let j = 0; j < 3; j++) {
        p.box(RUBBER, side * (w / 2 - 0.9), -2 + j * 3, -13, 2.2, 1.4, 5, 0.6);
        const x = (skin === 1 ? 11.6 : 13.3) + j * 1.65;
        p.box(
          GOLD,
          side * x,
          -5.6,
          28.37 - x * x * 0.006,
          0.95,
          2.55,
          0.85,
          0.4,
          LED,
          0.08,
          side * 0.19,
          -0.1,
        );
      }
    }
    if (skin === 1) {
      p.box(INK, side * 27, 15, -6, 9, 32, 12, 4, SATIN, -0.36, 0, -side * 0.31)
        .box(TRIM, side * 27, 16, -5, 10, 29, 11, 4, SATIN, -0.36, 0, -side * 0.31)
        .box(IVORY, side * 30, 25, -6, 7, 9, 10, 3, SATIN, -0.36, 0, -side * 0.31);
    }
  }
  return p;
}

function chest(hero: boolean, skin: number) {
  const p = new Part(hero);
  p.drum(RUBBER, 0, 13, 0, 9, 8)
    .box(RUBBER, 0, -12, 0, 25, 10, 19, 4)
    .box(INK, 0, 0, 0, 31, 25, 22, 9)
    .box(TRIM, 0, 1, 2, 34, 22, 22, 8)
    .box(hero ? IVORY : TRIM, 0, 2, 5, 30, 18, 18, 7)
    .box(INK, 0, 2, 12, 19, 10, 6, 3)
    .box(CYAN, 0, 2, 15, 12, 2, 1, 0.5, LED)
    .box(INK, 0, 1, -12, 31, 26, 16, 5)
    .box(TRIM, 0, 4, -18, 27, 19, 9, 4)
    .box(RUBBER, 0, 4, -22, 21, 12, 3, 1.5);
  for (const side of [-1, 1]) {
    p.drum(RUBBER, side * 15, 4, 0, 6, 11, 0, HALF, MATT).drum(GOLD, side * 8, -10, 8, 2, 4, HALF);
    if (hero) {
      p.drum(STEEL, side * 13, 3, -16, 4, 18)
        .box(INK, side * 6, -7, 10, 3, 5, 2, 1)
        .box(TRIM, side * 6, -7, 11, 1.5, 3, 1, 0.5)
        .box(RUBBER, side * 11, 3, 12, 2, 5, 2, 1)
        .drum(STEEL, side * 11, 3, 13, 1, 1, HALF);
    }
  }
  for (let i = -1; i <= 1; i++) p.box(CYAN, i * 5, 4, -23.5, 3, 7, 1, 0, LED);
  if (skin === 2) p.box(TRIM, 0, -4, 7, 39, 14, 17, 6).box(INK, 0, -4, 14, 24, 7, 6, 2);
  return p;
}

function boot(hero: boolean, skin: number) {
  const p = new Part(hero);
  const width = skin === 2 ? 21 : skin === 1 ? 15 : 18;
  p.drum(RUBBER, 0, 15, -3, 5, 17)
    .box(RUBBER, 0, 3, 0, width + 1, 6, 26, 3, MATT)
    .box(TRIM, 0, 6, 0, width + 1, 3.5, 26, 1.7)
    .box(IVORY, 0, 10, 0, width, 11, 25, 5)
    .box(TRIM, 0, 13, -5, width + 1, 9, 16, 4)
    .box(INK, 0, 8, 12, width - 7, 3, 2, 1);
  if (hero) {
    p.box(CYAN, 0, 8, 13, width - 10, 1, 1, 0.4, LED);
    for (const side of [-1, 1]) {
      p.drum(INK, (side * width) / 2, 12, -4, 4, 2, 0, HALF).drum(
        STEEL,
        side * (width / 2 + 1),
        12,
        -4,
        2.5,
        1,
        0,
        HALF,
      );
      for (let i = 0; i < 4; i++) p.box(INK, (side * width) / 2, 2, -7 + i * 5, 2, 3, 2, 0.7, MATT);
    }
  }
  return p;
}

function upperArm(hero: boolean, skin: number) {
  const p = new Part(hero);
  p.drum(RUBBER, 0, -9, 0, 4.5, 15)
    .box(TRIM, 0, -3, 0, skin === 2 ? 20 : 14, 13, skin === 2 ? 21 : 14, 5)
    .drum(INK, 0, -15, 0, 5.6, 12, 0, HALF, MATT);
  if (hero) {
    p.drum(STEEL, 0, -15, 0, 3.4, 13, 0, HALF)
      .drum(RUBBER, 0, -15, 0, 1.9, 14, 0, HALF)
      .drum(IVORY, 0, -7, 0, 7, 2.5);
  }
  return p;
}

function lowerArm(hero: boolean, side: number) {
  const p = new Part(hero);
  p.drum(IVORY, 0, -8, 0, 8, 11, 0, 0, SATIN, 6.5)
    .drum(TRIM, 0, -12, 0, 8.5, 5)
    .drum(RUBBER, 0, -15, 0, 5.5, 5)
    .box(INK, 0, -19, 0, 12, 9, 12, 4, MATT);
  if (hero) {
    p.drum(INK, 0, -6, 0, 7.25, 1)
      .drum(RUBBER, 0, -10, 0, 8, 1.3)
      .box(INK, side * 7, -8, 0, 3, 7, 7, 1.5)
      .box(GOLD, side * 8.5, -8, 0, 0.7, 3, 4, 0.3)
      .box(RUBBER, -side * 5, -19, 5, 6, 8, 5, 2, MATT, 0.45, 0.18);
    for (let i = -1; i <= 1; i++) {
      p.box(RUBBER, side * 2, -24, i * 4.5, 7, 7, 4, 1.9, MATT, 0, 0, -side * 0.22)
        .box(STEEL, side * 5, -24, i * 4.5, 2, 4, 3.5, 1)
        .box(INK, -side, -26.7, i * 4.5, 6, 4, 4, 1.7, MATT);
    }
  }
  return p;
}

function serial(studio: Studio, head: Group, skin: number) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#164756';
  ctx.font = '900 61px Arial, sans-serif';
  ctx.fillText('OL–0' + (skin + 1), 1, 55, 166);
  for (let i = 0; i < 6; i++) ctx.fillRect(187 + i * 11, 12, i % 2 ? 4 : 8, 42);
  const map = studio.keep(new CanvasTexture(c));
  map.colorSpace = SRGBColorSpace;
  const mesh = new Mesh(
    studio.geometry('serial', () => new PlaneGeometry(15, 3.75)),
    studio.keep(new MeshBasicMaterial({ map, transparent: true, depthWrite: false })),
  );
  mesh.position.set(0, skin === 2 ? 17 : 17.5, skin === 2 ? 26.1 : 18.7);
  mesh.rotation.x = skin === 2 ? 0 : -0.71;
  head.add(mesh);
}

export interface Pose {
  dt: number;
  t: number;
  speed: number;
  yaw: number;
  carrying: boolean;
  dash: number;
  pulse: number;
  startled: number;
  winner: boolean;
  still: boolean;
}

const up = new Vector3(0, -1, 0);
export class Pilot {
  readonly root: Group;
  private readonly torso: Group;
  private readonly head: Group;
  private readonly aerial: Group;
  private readonly eyes: Group;
  private readonly display: Mesh;
  private readonly neutral: BufferGeometry;
  private readonly smile: BufferGeometry;
  private readonly limbs: { side: number; foot: Group; arm: Group; hand: Group }[] = [];
  private readonly vector = new Vector3();
  private readonly wrist = new Quaternion();
  private stride = 0;
  private run = 0;
  private turn = 0;
  private lean = 0;

  constructor(
    studio: Studio,
    parent: Object3D,
    skin: number,
    index: number,
    private readonly hero = false,
  ) {
    this.root = group(parent);
    this.torso = group(this.root, 0, 34, 0);
    this.head = group(this.torso, 0, 33, 1);
    this.eyes = group(this.head, 0, -1, 27.9);
    this.aerial = group(this.head, skin === 2 ? -18 : 12, 17, -6);
    const trim = hero ? (accentColors[skin] ?? accentColors[0]) : pilotPaint(index);
    const key = (hero ? 'hero' : 'unit') + skin;
    studio.mesh(this.torso, key + 'body', () => chest(hero, skin), trim);
    studio.mesh(this.head, key + 'shell', () => helmet(skin, hero), trim);
    if (hero) serial(studio, this.head, skin);
    studio.mesh(
      this.aerial,
      key + 'antenna',
      () => {
        const p = new Part(hero);
        const length = skin === 2 ? 12 : 19;
        p.drum(INK, 0, 3, 0, 4, 6)
          .drum(STEEL, 0, length / 2, 0, 1.2, length)
          .drum(TRIM, 0, 6, 0, 3, 3);
        if (skin === 2) p.box(GOLD, 0, length + 1, 0, 11, 8, 7, 3);
        else
          p.ball(TRIM, 0, length, 0, 4.8)
            .drum(INK, 0, length - 0.3, 0, 5, 1.6)
            .ball(0x98ffff, 0, length + 1, 3, 2, LED);
        return p;
      },
      trim,
    );
    for (const side of [-1, 1]) {
      const foot = group(this.root, side * 12, 0, 2);
      const arm = group(this.torso, side * 19, 5, 0);
      const hand = group(arm, 0, -15, 0);
      this.limbs.push({ side, foot, arm, hand });
      studio.mesh(foot, key + 'boot', () => boot(hero, skin), trim);
      studio.mesh(arm, key + 'upper', () => upperArm(hero, skin), trim);
      studio.mesh(hand, key + 'lower' + side, () => lowerArm(hero, side), trim);
      if (hero) studio.shadow(foot, 2, -1, 44, 55);
    }
    this.display = studio.mesh(this.eyes, key + 'display', () => {
      const p = new Part(hero);
      for (const side of [-1, 1]) {
        const x = side * (skin === 1 ? 8.3 : 8.6);
        const angle = skin === 1 ? side * 0.25 : 0;
        const h = skin === 2 ? 8 : 12;
        const shape = new RoundedBoxGeometry(5.4, h, 6, hero ? 4 : 1, 2.7);
        p.add(shape, 0x47faeb, x, 0, -0.1, LED, 0, side * 0.125, angle, 1, 1, 0.27);
        if (hero)
          p.add(
            new RoundedBoxGeometry(3.6, h - 2.3, 4, 3, 1.8),
            0xd2ffff,
            x,
            0.32,
            0.55,
            LED,
            0,
            side * 0.125,
            angle,
            1,
            1,
            0.19,
          );
      }
      return p;
    });
    this.neutral = this.display.geometry;
    this.smile = studio.geometry('smile', () => {
      const p = new Part();
      for (const x of [-8.2, 8.2]) {
        p.arc(0x56fff1, x, -1.8, 0.78, 5.7, 3.2, 0.05, Math.PI - 0.1, LED, 0);
        for (const side of [-1, 1])
          p.ball(0x56fff1, x + side * 4.1, -1.55, 0.78, 1.57, LED, 1, 0.16);
      }
      return p.finish();
    });
  }
  pose(v: Pose) {
    const { dt, t, still } = v;
    const sin = Math.sin;
    const hero = this.hero;
    const clock = still ? 0 : t;
    const weight = 1 - Math.exp(-dt * 13);
    const delta = v.yaw - this.root.rotation.y;
    const steer = Math.atan2(sin(delta), Math.cos(delta));
    this.root.rotation.y += steer * (hero ? 1 : weight);
    this.run += (Math.min(v.speed / BASE_SPEED, 1) - this.run) * weight;
    this.turn += (steer * this.run - this.turn) * weight;
    this.stride += dt * Math.min(v.speed, BASE_SPEED) * 0.071;
    const stride = sin(this.stride) * this.run;
    const bounce = still ? 0 : Math.abs(stride) * 5.3 + sin(clock * 2.6) * 0.82;
    const jump = still ? 0 : v.startled * 7 + (v.winner ? Math.max(0, sin(t * 6)) * 15 : 0);
    const lift = hero ? sin(clock * 2.6) * 0.6 : 0;
    const lean = hero ? -0.065 : this.run * 0.26 + v.dash * 0.48 - v.pulse * 0.24;
    this.lean += (lean - this.lean) * weight;
    this.torso.rotation.set(
      this.lean,
      -stride * 0.12,
      hero ? -0.095 : Math.min(0.45, Math.max(-0.45, -this.turn * 0.45)),
    );
    this.torso.position.y = 34 + bounce + jump;
    this.head.rotation.set(
      (hero ? 0.13 : -0.36) - v.startled * 0.25 - this.lean * 0.77 + sin(clock * 2.3) * 0.027,
      hero ? 0.07 + sin(clock * 0.95) * 0.06 : stride * 0.17,
      hero ? 0.22 + sin(clock * 1.8) * 0.031 : -this.torso.rotation.z * 0.5,
    );
    this.aerial.rotation.set(
      -this.lean * 1.65 + sin(clock * 5.2) * 0.06,
      0,
      -0.34 + sin(clock * 2.4) * 0.065 + stride * 0.15,
    );
    this.display.geometry = v.winner ? this.smile : this.neutral;
    const blink = still || v.winner ? 1 : Math.min(1, Math.abs((clock % 4.9) - 4.25) * 11);
    this.eyes.scale.y = Math.max(0.11, blink * (1 + v.startled * 0.45));
    this.eyes.scale.x = v.carrying ? 0.92 : 1;
    this.eyes.position.y = -1 + v.startled * 1.4;
    for (const { side, foot, arm, hand } of this.limbs) {
      const forward = stride * side;
      const step = Math.max(0, Math.cos(this.stride) * side) * this.run;
      foot.position.set(
        side * (hero ? 14 : 12),
        step * 13 + jump,
        hero ? 2 - side * 7 : 2 + forward * 18,
      );
      foot.rotation.set(step * 0.48 - 0.18 * forward, side * (hero ? 0.42 : 0.16), 0);
      if (hero && side < 0) {
        // Reach out, palm up. The wrist pitch counteracts the elbow.
        arm.quaternion.setFromUnitVectors(up, this.vector.set(-0.41, -0.65, 0.68).normalize());
        arm.scale.y = 1.28;
        hand.quaternion
          .copy(arm.quaternion)
          .invert()
          .multiply(
            this.wrist.setFromUnitVectors(
              up,
              this.vector.set(-0.76, 0.14 + 0.02 * lift, 0.64).normalize(),
            ),
          );
      } else {
        const cheer = v.winner ? 1 + Math.sin(clock * 6) * 0.11 : 0;
        arm.rotation.set(
          hero ? 0.91 + lift * 0.04 : forward * 1.19 + v.dash * 0.9 - cheer * 0.85,
          0,
          side * (0.24 + v.pulse * 1.33 + v.startled * 0.9 + cheer * 1.95 + (hero ? 0.79 : 0)),
        );
        hand.rotation.set(hero ? -1.98 : -0.48 - v.pulse * 0.54, 0, -side * 0.36);
      }
    }
  }
}
