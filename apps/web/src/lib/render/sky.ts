import { Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, TorusGeometry } from 'three';
import type { Group, Object3D } from 'three';
import type { Studio } from './paint';
import { CLOUD, GOLD, HALF, INK, IVORY, LED, MATT, Part, SATIN, STEEL, TAU, group } from './paint';

const WHITE = 0xe5edf0;
const BLUE = 0x4790ac;
export function sky(studio: Studio, parent: Object3D) {
  const m = studio.keep(
    new ShaderMaterial({
      depthTest: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv;
    void main(){vUv=uv;gl_Position=vec4(position.xy*2.,1.,1.);}`,
      fragmentShader: `varying vec2 vUv;
    void main(){
      vec3 col=mix(vec3(.8,.958,1.),vec3(.24,.68,.93),smoothstep(.0,1.04,vUv.y));
      col+=vec3(.18,.074,.04)*pow(1.-vUv.x,1.4);
      gl_FragColor=vec4(col,1.);
    }`,
    }),
  );
  const mesh = new Mesh(
    studio.geometry('quad', () => new PlaneGeometry()),
    m,
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;
  parent.add(mesh);
}

function cloud(which: number) {
  const p = new Part();
  const sphere = new SphereGeometry(1, 15, 9);
  for (let i = 0; i < 9; i++) {
    const u = i / 8 - 0.5;
    const x = u * 418;
    const y = 36 * Math.sin(i * 7 + which);
    const r = (54 + 18 * Math.cos(i * 9 + which)) * (1.45 - Math.abs(u));
    p.add(sphere, 0x9bd0ee, x, y, Math.sin(i * 3.5) * 49, CLOUD, 0, 0, 0, r * 1.22, r, r);
  }
  return p;
}

function balloon() {
  const p = new Part();
  p.ball(IVORY, 0, 0, 0, 76, SATIN, 0.39, 0.39)
    .ball(GOLD, -19, 0.2, 0, 59, SATIN, 0.51, 0.51)
    .drum(INK, 0, -3, 0, 15, 68)
    .box(BLUE, 0, -39, 0, 59, 17, 25, 6)
    .box(WHITE, 0, -45, 0, 50, 9, 22, 4)
    .box(INK, 0, -38, 0, 47, 6, 27, 2)
    .box(BLUE, 60, 17, 0, 31, 32, 8, 4, SATIN, 0, 0, -0.36)
    .box(BLUE, 60, 0, 0, 31, 6, 54, 3);
  for (const side of [-1, 1]) {
    p.drum(WHITE, 0, -32, side * 23, 5, 43, 0, HALF)
      .drum(INK, 1, -32, side * 23, 5.5, 27, 0, HALF)
      .drum(BLUE, side * 12, 0, 0, 30, 6, 0, HALF, SATIN, 30, 32);
  }
  return p;
}

function station() {
  const p = new Part();
  p.drum(BLUE, 0, -152, 0, 44, 300, 0, 0, SATIN, 85, 8)
    .drum(WHITE, 0, -64, 0, 77, 102, 0, 0, SATIN, 99, 8)
    .drum(INK, 0, -56, 0, 88, 44, 0, 0, MATT, 98, 8)
    .drum(GOLD, 0, -34, 0, 98, 16, 0, 0, SATIN, 100, 8)
    .drum(WHITE, 0, -12, 0, 119, 24, 0, 0, SATIN, 119, 8)
    .drum(BLUE, 0, 2, 0, 86, 5, 0, 0, SATIN, 86, 8)
    .drum(IVORY, 0, 52, 0, 53, 111, 0, 0, SATIN, 43, 8)
    .drum(BLUE, 0, 84, 0, 48, 16, 0, 0, SATIN, 48, 8)
    .drum(WHITE, 0, 109, 0, 58, 31, 0, 0, SATIN, 62, 8)
    .drum(GOLD, 0, 128, 0, 49, 9, 0, 0, SATIN, 49, 8)
    .drum(STEEL, 0, 142, 0, 20, 24);
  for (let i = 0; i < 5; i++) {
    p.box(BLUE, -25 + i * 12, 19, 40, 6, 26, 18, 1);
  }
  for (const side of [-1, 1]) {
    p.drum(INK, side * 74, 51, 0, 4, 120)
      .drum(WHITE, side * 74, 25, 0, 13, 49)
      .drum(GOLD, side * 74, 58, 0, 6, 19)
      .ball(0xfffa7d, side * 74, 112, 0, 6, LED);
  }
  return p;
}

function rotor() {
  const p = new Part();
  p.drum(BLUE, 0, 0, 0, 21, 14)
    .drum(GOLD, 0, 8, 0, 15, 9)
    .add(new TorusGeometry(119, 6, 6, 48), WHITE, 0, 0, 0, SATIN, HALF);
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    p.box(WHITE, 64 * Math.cos(a), 0, -64 * Math.sin(a), 95, 7, 27, 3, 0.55, 0.24, a, -0.06).box(
      GOLD,
      99 * Math.cos(a),
      0,
      -99 * Math.sin(a),
      13,
      8,
      28,
      2,
      0.55,
      0.24,
      a,
      -0.06,
    );
  }
  return p;
}

export class Horizon {
  private readonly airships: Group[] = [];
  private readonly blades: Group[] = [];
  private readonly banks: Group[] = [];
  constructor(
    studio: Studio,
    parent: Object3D,
    private readonly menu: boolean,
  ) {
    // Each group of clouds shares one of three silhouettes.
    const clouds = menu
      ? [
          [-680, 87, -790, 0.97],
          [-416, 96, -910, 0.68],
          [-63, 37, -1140, 0.87],
          [338, 143, -905, 0.76],
          [-277, -94, -522, 1.16],
          [266, -124, -606, 0.82],
          [-47, -20, -921, 0.62],
        ]
      : [
          [-189, -390, -280, 1.05],
          [521, -370, -322, 1.35],
          [1250, -380, -405, 1.39],
          [-231, -401, 361, 1.2],
          [1653, -404, 36, 1.4],
          [1367, -378, 629, 1.35],
          [691, -346, 863, 1.42],
          [-134, -356, 743, 1.29],
        ];
    for (const [i, row] of clouds.entries()) {
      const [x, y, z, s] = row;
      const bank = group(parent, x, y, z);
      bank.scale.setScalar(s ?? 1);
      studio.mesh(bank, 'cloud' + (i % 3), () => cloud(i % 3)).renderOrder = 32;
      this.banks.push(bank);
    }
    const balloons = menu
      ? [
          [-203, 132, -478, 0.71],
          [107, 85, -311, 0.36],
        ]
      : [
          [1250, -68, 52, 1.2],
          [71, -70, 723, 0.78],
        ];
    balloons.forEach(([x, y, z, s], i) => {
      const carrier = group(parent, x, y, z);
      const craft = group(carrier);
      craft.scale.setScalar(s ?? 1);
      craft.rotation.y = i === 0 ? 0.28 : -0.74;
      craft.rotation.z = -0.11;
      studio.mesh(craft, 'aerostat', balloon);
      this.airships.push(carrier);
    });
    const towers = menu
      ? [
          [-408, -124, -524, 1.12],
          [-96, -128, -641, 0.84],
          [137, -103, -419, 0.92],
        ]
      : [
          [-119, -213, 263, 1.16],
          [1464, -231, 449, 1.47],
          [942, -263, 925, 0.95],
          [259, -278, -286, 1.45],
        ];
    for (const [x, y, z, s] of towers) {
      const hub = group(parent, x, y, z);
      hub.scale.setScalar(s ?? 1);
      studio.mesh(hub, 'tower', station);
      const fan = group(hub, 0, 155, 0);
      studio.mesh(fan, 'propeller', rotor);
      this.blades.push(fan);
    }
  }
  animate(t: number) {
    this.airships.forEach((craft, i) => {
      const obj = craft.children[0];
      if (!obj) return;
      obj.position.set(Math.sin(t * 0.27 + i) * 29, Math.sin(t * 0.64 + i) * 8, 0);
    });
    this.blades.forEach((blade, i) => {
      blade.rotation.y = (i % 2 ? 1 : -1) * t * 0.57;
    });
    this.banks.forEach((bank, i) => {
      const cloud = bank.children[0];
      if (cloud) cloud.position.x = Math.sin(t * 0.085 + i) * (this.menu ? 20 : 56);
    });
  }
}
