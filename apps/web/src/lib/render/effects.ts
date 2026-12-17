import {
  Color,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  TorusGeometry,
} from 'three';
import type { Group } from 'three';
import { MAX_PLAYERS_PER_ROOM, PULSE_RADIUS } from '@overload/shared';
import type { SimEvent, Snapshot, Vec2 } from '@overload/shared';
import type { Studio } from './paint';
import { CYAN, EMBER, GOLD, HALF, INK, IVORY, LED, PI, Part, TAU, group } from './paint';

function burstRing(studio: Studio, parent: Group, pulse: boolean) {
  const root = group(parent);
  studio.mesh(root, 'wave' + pulse, () => {
    const p = new Part();
    p.arc(pulse ? 0x3d8dfa : EMBER, 0, 0.5, 0, 100, 5, 0, TAU, LED).arc(
      IVORY,
      0,
      1,
      0,
      97,
      2,
      0,
      TAU,
      LED,
    );
    for (let i = 0; i < 6; i++)
      p.arc(pulse ? CYAN : GOLD, 0, 0.7, 0, 88, 3, (i * PI) / 3, 0.78, LED);
    return p;
  });
  root.visible = false;
  return { root, start: -Infinity, pulse };
}

export function shell(studio: Studio, parent: Group) {
  const mesh = new Mesh(
    studio.geometry('shield', () => new IcosahedronGeometry(47, 1)),
    studio.keep(
      new MeshBasicMaterial({
        color: 0x5aaeff,
        opacity: 0.24,
        transparent: true,
        depthWrite: false,
      }),
    ),
  );
  const outline = new Mesh(
    mesh.geometry,
    studio.keep(
      new MeshBasicMaterial({
        color: 0xb8ffff,
        wireframe: true,
        opacity: 0.53,
        transparent: true,
        depthWrite: false,
      }),
    ),
  );
  mesh.position.y = 33;
  mesh.add(outline);
  parent.add(mesh);
  return mesh;
}

function capsule() {
  const p = new Part();
  p.drum(INK, 0, 3, 0, 30, 12)
    .drum(IVORY, 0, 11, 0, 33, 14)
    .drum(EMBER, 0, 14, 0, 34, 6)
    .drum(INK, 0, 63, 0, 30, 9)
    .drum(IVORY, 0, 68, 0, 32, 10)
    .drum(GOLD, 0, 75, 0, 17, 7);
  for (const side of [-1, 1]) {
    p.box(0x467882, side * 27, 38, 0, 7, 49, 9, 2)
      .box(IVORY, side * 39, 12, 0, 18, 26, 18, 6)
      .box(EMBER, side * 39, 1, 0, 14, 22, 14, 5, LED);
  }
  return p;
}

function transferHalo() {
  const p = new Part();
  for (let i = 0; i < 4; i++) {
    p.add(new TorusGeometry(27, 3, 6, 10, 1.16), EMBER, 0, 0, 0, LED, 0, 0, i * HALF).add(
      new TorusGeometry(20, 2, 6, 10, 1.12),
      GOLD,
      0,
      0,
      0,
      LED,
      0,
      0,
      0.5 + i * HALF,
    );
  }
  return p;
}

interface Fleck {
  born: number;
  life: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  size: number;
  angle: number;
  color: Color;
}

class Pool {
  private readonly slots: Fleck[];
  private next = 0;
  private readonly mesh;
  private readonly dummy = new Object3D();
  constructor(studio: Studio, parent: Group, key: string, make: () => Part, limit: number) {
    this.mesh = studio.keep(
      new InstancedMesh(
        studio.geometry(key, () => make().finish()),
        studio.paint(),
        limit,
      ),
    );
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
    this.slots = Array.from({ length: limit }, () => ({
      born: -Infinity,
      life: 1,
      x: 0,
      y: 0,
      z: 0,
      dx: 0,
      dy: 0,
      dz: 0,
      size: 0,
      angle: 0,
      color: new Color(),
    }));
  }

  clear() {
    for (const p of this.slots) p.born = -Infinity;
  }
  spawn(
    now: number,
    life: number,
    color: number,
    size: number,
    x: number,
    y: number,
    z: number,
    dx = 0,
    dy = 0,
    dz = 0,
  ) {
    const p = this.slots[this.next]!;
    this.next = (this.next + 1) % this.slots.length;
    p.born = now;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.dx = dx;
    p.dy = dy;
    p.dz = dz;
    p.size = size;
    p.angle = this.next * 0.65;
    p.color.setHex(color).convertLinearToSRGB();
  }
  update(now: number, gravity: number) {
    let n = 0;
    for (const p of this.slots) {
      const age = now - p.born;
      if (age < 0 || age >= p.life) continue;
      const t = age / p.life;
      const obj = this.dummy;
      obj.position.set(p.x + p.dx * age, p.y + p.dy * age - gravity * age * age, p.z + p.dz * age);
      obj.scale.setScalar(p.size * (1 - t * t));
      obj.rotation.set(p.angle + age * 6, t * 4, p.angle + t * 5);
      obj.updateMatrix();
      this.mesh.setMatrixAt(n, obj.matrix);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

/** Effects consume confirmed event IDs only. A prediction replay never enters this path. */
export class Effects {
  private readonly mist;
  private readonly bolts;
  private readonly waves;
  private readonly ejector;
  private readonly halo;
  private last = -1;
  private launch = -Infinity;
  private source: SimEvent | null = null;
  private pass = -Infinity;
  private nextWave = 0;
  private arcAt = -Infinity;
  private match = '';
  private budget = 1;
  private readonly dashAt = new Map<string, number>();
  private celebration = false;
  readonly eject = { id: '', age: Infinity, x: 0, y: 0 };
  readonly received = { id: '', age: Infinity };
  shake = 0;
  constructor(studio: Studio, parent: Group) {
    this.mist = new Pool(
      studio,
      parent,
      'mist',
      () => new Part().ball(0xffffff, 0, 0, 0, 1, LED),
      88,
    );
    this.bolts = new Pool(
      studio,
      parent,
      'bolt',
      () =>
        new Part()
          .drum(0xffffff, 0, 0, 0, 0.75, 2.4)
          .drum(0xffffff, 0, 1, 0, 1.34, 0.9, 0, 0, 0, 1.34, 6),
      32,
    );
    this.waves = Array.from({ length: MAX_PLAYERS_PER_ROOM }, () =>
      burstRing(studio, parent, true),
    );
    this.waves.push(burstRing(studio, parent, false));
    this.ejector = studio.mesh(parent, 'capsule', capsule);
    this.halo = studio.mesh(parent, 'halo', transferHalo);
    this.ejector.visible = this.halo.visible = false;
  }
  private burst(pos: Vec2, now: number, winner: boolean) {
    for (let i = 0; i < 23 * this.budget; i++) {
      const a = i * 2.407;
      const dx = Math.cos(a),
        dz = Math.sin(a);
      this.bolts.spawn(
        now,
        winner ? 1.7 : 0.92,
        winner ? (i % 2 ? GOLD : CYAN) : i % 2 ? INK : GOLD,
        4,
        pos.x + dx * 26,
        21,
        pos.y + dz * 26,
        dx * 93,
        190 + (i % 5) * 29,
        dz * 93,
      );
      if (!winner) {
        this.mist.spawn(
          now,
          0.45 + (i % 5) * 0.075,
          i % 3 === 0 ? EMBER : i % 3 === 1 ? 0xffb74d : IVORY,
          10 + (i % 4) * 4,
          pos.x + dx * 21,
          12,
          pos.y + dz * 21,
          dx * 123,
          36 + (i % 6) * 19,
          dz * 123,
        );
      }
    }
  }
  private wave(event: SimEvent, t: number) {
    const pulse = event.type === 'pulse';
    const wave = this.waves[pulse ? this.nextWave++ % MAX_PLAYERS_PER_ROOM : MAX_PLAYERS_PER_ROOM]!;
    wave.start = t;
    wave.root.position.set(event.x, 1.4, event.y);
  }
  dash(id: string, pos: Vec2, now: number) {
    if (now - (this.dashAt.get(id) ?? -Infinity) < 0.013 / this.budget) return;
    this.dashAt.set(id, now);
    this.mist.spawn(now, 0.18, 0xc8fffd, 15, pos.x, 21, pos.y, 0, 4);
    this.mist.spawn(now, 0.15, CYAN, 8, pos.x, 9, pos.y, 0, 3);
  }
  step(pos: Vec2, now: number, dir: number, side: number) {
    const x = Math.cos(dir) * side * 9 - Math.sin(dir) * 13;
    const z = -Math.sin(dir) * side * 9 - Math.cos(dir) * 13;
    this.mist.spawn(now, 0.17, 0xe6fffb, 4.8, pos.x + x, 3, pos.y + z, x, 17, z);
  }
  update(s: Snapshot, t: number, positions: Map<string, Vec2>, still: boolean, low: boolean) {
    this.budget = low ? 0.58 : 1;
    if (s.matchId !== this.match) {
      this.match = s.matchId;
      this.source = null;
      this.last = -1;
      this.launch = this.pass = -Infinity;
      this.dashAt.clear();
      this.mist.clear();
      this.bolts.clear();
      this.celebration = false;
      for (const wave of this.waves) wave.start = -Infinity;
    }
    for (const event of s.events) {
      if (event.id <= this.last) continue;
      this.last = event.id;
      if (s.tick - event.tick > 18) continue;
      if (event.type === 'transfer') {
        this.source = event;
        this.pass = t;
        this.received.id = event.targetId ?? '';
      }
      if (event.type === 'elimination') {
        this.eject.id = event.playerId;
        this.eject.x = event.x;
        this.eject.y = event.y;
        this.launch = t;
        this.ejector.position.set(event.x, 0, event.y);
        if (!still) this.burst(event, t, false);
        this.wave(event, t);
      }
      if (event.type === 'pulse') this.wave(event, t);
    }
    if (still) {
      this.mist.clear();
      this.bolts.clear();
    }
    if (s.phase === 'podium' && !this.celebration && !still) {
      const winner = s.players.find((player) => player.id === s.podium[0]?.id);
      if (winner) this.burst(winner, t, true);
      this.celebration = true;
    }
    this.received.age = t - this.pass;
    this.eject.age = still ? Infinity : t - this.launch;
    this.ejector.visible = this.eject.age < 0.96;
    if (this.ejector.visible) {
      this.ejector.position.y = this.eject.age ** 2 * 950;
      this.ejector.rotation.y = this.eject.age * 4;
    }
    this.shake = still ? 0 : Math.max(0, 1 - (t - this.launch) * 4) * 6;
    this.halo.visible = this.received.age < 0.36 && !still;
    if (this.halo.visible && this.source) {
      const start = this.source;
      const end =
        positions.get(this.received.id) ?? s.players.find((p) => p.id === this.received.id);
      if (end) {
        const u = this.received.age / 0.36;
        this.halo.position.set(
          start.x + (end.x - start.x) * u,
          64 + Math.sin(u * PI) * 72,
          start.y + (end.y - start.y) * u,
        );
        this.halo.rotation.set(-0.95, 0.26, u * 5);
        this.halo.scale.setScalar(1 - u * 0.58);
        if (t - this.arcAt > 0.014) {
          this.arcAt = t;
          this.mist.spawn(
            t,
            0.18,
            u > 0.5 ? EMBER : GOLD,
            8,
            this.halo.position.x,
            this.halo.position.y,
            this.halo.position.z,
          );
        }
      }
    }
    for (const wave of this.waves) {
      const age = (t - wave.start) / 0.46;
      wave.root.visible = age <= 1;
      if (wave.root.visible) {
        const radius = wave.pulse ? PULSE_RADIUS : 110;
        const u = still ? 1 : Math.min(1, age * 1.4);
        wave.root.scale.setScalar((radius * (1 - (1 - u) ** 2)) / 100);
        wave.root.rotation.y = still ? 0 : age;
      }
    }
    this.mist.update(t, 0);
    this.bolts.update(t, 270);
  }
}
