import {
  AdditiveBlending,
  DataTexture,
  LinearFilter,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Group, Object3D } from 'three';
import type { Studio } from './paint';
import { CORE, EMBER, GOLD, HALF, INK, IVORY, LED, Part, PI, SATIN, TAU, group } from './paint';

function band(outer: boolean, hero: boolean) {
  const p = new Part(hero);
  const count = outer ? 5 : 3;
  const r = outer ? 22 : 17;
  for (let i = 0; i < count; i++) {
    const start = (i * TAU) / count;
    const span = (TAU / count) * (i === 0 ? 0.61 : 0.86);
    p.add(
      new TorusGeometry(r, outer ? 1.92 : 1.24, hero ? 10 : 6, hero ? 36 : 13, span),
      outer ? INK : 0xbd3013,
      0,
      0,
      0,
      SATIN,
      0,
      0,
      start,
    )
      .add(
        new TorusGeometry(r, outer ? 1.38 : 0.92, hero ? 8 : 4, hero ? 36 : 13, span * 0.93),
        outer ? EMBER : GOLD,
        0,
        0,
        outer ? 1.11 : 0.74,
        LED,
        0,
        0,
        start + 0.03,
      )
      .box(
        outer ? IVORY : GOLD,
        r * Math.cos(start),
        r * Math.sin(start),
        0,
        outer ? 5 : 3,
        2,
        outer ? 5 : 3,
        0.65,
        SATIN,
        0,
        0,
        start,
      )
      .arc(0xffdf71, 0, 0, outer ? 2.5 : 1.7, r + 0.48, 0.75, start + 0.14, span * 0.48, LED, 0);
  }
  return p;
}

function glow(studio: Studio) {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) - n / 2, Math.floor(i / n) - n / 2) / (n / 2);
    const strength = Math.max(0, 1 - r);
    data.set([255, 133, 25, Math.round(255 * strength * strength)], i * 4);
  }
  const map = studio.keep(new DataTexture(data, n, n));
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const s = new Sprite(
    studio.keep(
      new SpriteMaterial({ map, blending: AdditiveBlending, depthWrite: false, transparent: true }),
    ),
  );
  s.scale.setScalar(84);
  return s;
}

export class Reactor {
  readonly root: Group;
  private readonly outer: Group;
  private readonly inner: Group;
  private readonly light: Sprite;
  private readonly spin: Group;
  private phase = 0;
  private readonly point = new Vector3();
  constructor(
    private readonly studio: Studio,
    parent: Object3D,
    private readonly hero: boolean,
  ) {
    this.root = group(parent);
    this.outer = group(this.root);
    this.inner = group(this.root);
    this.spin = group(this.root);
    studio.mesh(this.root, 'orb' + hero, () => {
      const p = new Part(hero);
      p.ball(EMBER, 0, 0, 0, 13.6, CORE);
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3;
        p.box(
          0xa72e0b,
          5 * Math.sin(a),
          -5 * Math.cos(a),
          13.5,
          18.6,
          3.4,
          1.8,
          0.9,
          SATIN,
          0,
          0,
          a,
        ).box(
          0xfffbb9,
          5 * Math.sin(a),
          -5 * Math.cos(a),
          14.3,
          18.1,
          2.2,
          1.5,
          0.74,
          LED,
          0,
          0,
          a,
        );
      }
      p.box(0xfffbb9, 0, 2.6, 14, 2.3, 6, 2, 1, LED).ball(0xfffbb9, 0, -2, 14, 1.25, LED);
      return p;
    });
    studio.mesh(this.outer, 'outer' + hero, () => band(true, hero));
    studio.mesh(this.inner, 'inner' + hero, () => band(false, hero));
    this.light = glow(studio);
    this.light.position.z = 2;
    this.root.add(this.light);
    studio.mesh(this.spin, 'sparks', () => {
      const p = new Part();
      for (let i = 0; i < 14; i++) {
        const a = (i * TAU) / 14,
          r = 24 + 2 * Math.sin(i * 7);
        p.box(
          i % 2 ? EMBER : 0xffe581,
          r * Math.cos(a),
          r * Math.sin(a),
          5 * Math.sin(i * 11),
          1.3,
          3,
          0.9,
          0,
          LED,
          0,
          0,
          a - HALF,
        );
      }
      return p;
    });
  }
  animate(t: number, dt: number, seconds: number, still: boolean) {
    const speed = this.hero ? 1 : 1 + Math.max(0, 5 - seconds) * 0.56;
    this.phase += still ? 0 : dt * speed;
    const a = this.phase;
    const pulse = still ? 0 : Math.sin(a * 5.8);
    this.outer.rotation.set(-0.53 + 0.12 * Math.sin(a), -0.42, 0.7 + a * 1.8);
    this.inner.rotation.set(0.6, 0.58, PI - a * 1.46);
    this.spin.rotation.set(0.2, 0.23, a * 0.72);
    this.spin.scale.setScalar(1.06 + 0.08 * pulse);
    this.outer.scale.setScalar(1 + 0.05 * pulse);
    this.light.material.opacity = 0.54 + 0.22 * pulse;
    this.root.rotation.z = still ? 0 : 0.076 * Math.sin(t * 2.1);
    this.root.getWorldPosition(this.point);
    this.studio.reactor.value.copy(this.point);
  }
}
