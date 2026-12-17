import { PerspectiveCamera } from 'three';
import type { Object3D } from 'three';
import { Reactor } from './core';
import type { RenderView } from './model';
import type { Studio } from './paint';
import { CYAN, GOLD, HALF, INK, IVORY, LED, Part, PI, SATIN, TAU, group } from './paint';
import { Pilot } from './pilot';
import { Horizon } from './sky';

function dais() {
  const p = new Part();
  p.drum(INK, 0, -24, 0, 89, 45, 0, 0, SATIN, 108, 40)
    .drum(CYAN, 0, -10, 0, 109, 5, 0, 0, LED, 109, 48)
    .drum(0x467681, 0, -4.5, 0, 111, 8, 0, 0, SATIN, 111, 48)
    .drum(0xbfd9d6, 0, -1.8, 0, 89, 3.6, 0, 0, SATIN, 89, 48)
    .arc(0x77b5b9, 0, 0.07, 0, 75, 9)
    .arc(IVORY, 0, 0.17, 0, 73, 1)
    .arc(0x81a9ae, 0, 0.05, 0, 55, 1.4)
    .arc(IVORY, 0, 0.05, 0, 52, 2.6);
  for (let i = 0; i < 32; i++) {
    const a = (i * TAU) / 32;
    const x = Math.sin(a),
      z = Math.cos(a);
    p.box(i % 4 === 0 ? GOLD : 0x9bbabd, x * 99, -4.5, z * 99, 18, 10, 22, 2, SATIN, 0, a)
      .box(INK, x * 99, 0.55, z * 99, 11, 0.55, 3, 0.2, SATIN, 0, a)
      .box(CYAN, x * 99, 0.91, z * 99, 9, 0.26, 1.87, 0, LED, 0, a)
      .box(INK, x * 99, -4, z * 110, 12, 4, 2, 0.87, SATIN, 0, a)
      .box(0xeffbfa, x * 81, 0, z * 81, 4, 0.34, 8, 0, SATIN, 0, a);
    if (i % 4 === 0) {
      p.box(0x98b1b6, x * 61, 0.12, z * 61, 0.39, 0.14, 10, 0, SATIN, 0, a);
    }
  }
  return p;
}

function deck() {
  const p = new Part();
  p.box(INK, 0, -32, 0, 488, 49, 152, 11)
    .box(0x50ced2, 0, -17, 0, 500, 21, 155, 5)
    .box(0xc2e5e7, 0, -7, 0, 514, 14, 159, 6);
  for (let i = -8; i <= 8; i++) {
    p.box(i % 4 === 0 ? GOLD : IVORY, i * 30, -12, 80, 28, 15, 9, 3)
      .box(INK, i * 30, -14, 84, 20, 4, 3)
      .box(0x86b8c4, i * 30, 0, 0, 1, 1, 134);
    if (i % 3 === 0) {
      p.drum(0x458392, i * 30, 12, -75, 7, 26).drum(GOLD, i * 30, 24, -75, 7, 6);
    }
  }
  p.drum(INK, 0, 16, -75, 2, 472, 0, HALF).drum(CYAN, 0, 21, -75, 2.5, 488, 0, HALF, LED);
  return p;
}

export class Showcase {
  readonly root;
  readonly camera = new PerspectiveCamera(35, 1, 1, 2400);
  private readonly heroes: Pilot[] = [];
  private readonly extras: Pilot[] = [];
  private readonly background: Horizon;
  private readonly core: Reactor;
  constructor(studio: Studio, parent: Object3D) {
    this.root = group(parent);
    this.background = new Horizon(studio, this.root, true);
    this.core = new Reactor(studio, this.root, true);
    studio.mesh(this.root, 'pod', dais);
    studio.shadow(this.root, 11, -13, 155, 94, 0.42);
    studio.shadow(this.root, 23, -22, 128, 78, 0.43);
    const platform = group(this.root, -10, -43, -224);
    platform.rotation.y = -0.13;
    studio.mesh(platform, 'deck', deck);
    for (let i = 0; i < 3; i++) this.heroes.push(new Pilot(studio, this.root, i, i, true));
    for (let i = 0; i < 2; i++) {
      const pilot = new Pilot(studio, platform, i + 1, i + 1);
      pilot.root.scale.setScalar(0.44);
      studio.shadow(pilot.root, 6, 0, 114, 83, 1.4);
      this.extras.push(pilot);
    }
  }
  frame(v: RenderView, dt: number, w: number, h: number) {
    const t = v.reducedMotion ? 0 : v.now / 1000;
    const aspect = w / h,
      portrait = aspect < 0.9;
    const zoom = portrait ? Math.max(238, 141 / aspect) : Math.max(146, 203 / aspect);
    // Keep the aerial clear of the audio controls in short landscape windows.
    const compact = !portrait && h < 510;
    const x = portrait ? 0.637 : compact ? 0.736 : 0.776;
    const y = portrait ? 0.271 : compact ? 0.5 : 0.47;
    const distance = zoom / (2 * Math.tan((this.camera.fov * PI) / 360));
    this.camera.position.set(0, 51 + distance * 0.168, distance);
    this.camera.lookAt(0, 51, 0);
    this.camera.setViewOffset(w, h, w * (0.5 - x), h * (0.5 - y), w, h);
    this.camera.updateProjectionMatrix();
    this.background.animate(t);
    this.heroes.forEach((pilot, i) => {
      pilot.root.visible = i === v.skin;
      if (pilot.root.visible)
        pilot.pose({
          dt,
          t,
          speed: 0,
          yaw: -0.54,
          carrying: true,
          dash: 0,
          pulse: 0,
          startled: 0,
          winner: false,
          still: v.reducedMotion,
        });
    });
    this.extras.forEach((pilot, i) => {
      const theta = t * 0.96 + i * PI;
      pilot.root.position.set(
        (i === 0 ? -183 : 121) + Math.sin(theta) * 24,
        0,
        Math.cos(theta) * 30,
      );
      pilot.pose({
        dt,
        t,
        speed: v.reducedMotion ? 0 : 164,
        yaw: HALF + theta,
        carrying: false,
        dash: 0,
        pulse: 0,
        startled: 0,
        winner: false,
        still: v.reducedMotion,
      });
    });
    this.core.root.position.set(-54.5 + Math.sin(t * 2.1), 56 + Math.sin(t * 2.6) * 2.3, 16);
    this.core.animate(t, dt, 10, v.reducedMotion);
    return this.camera;
  }
}
