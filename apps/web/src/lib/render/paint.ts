import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  Euler,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
} from 'three';
import type { InstancedMesh, Material, Texture, Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const IVORY = 0xfff3d7,
  TRIM = -1,
  INK = 0x133844,
  RUBBER = 0x162733,
  STEEL = 0x527481,
  GOLD = 0xffc334,
  CYAN = 0x28efe5,
  EMBER = 0xff5b1c;
export const PI = Math.PI,
  HALF = PI / 2,
  TAU = 2 * PI;
export const MATT = 0,
  SATIN = 0.55,
  GLASS = 1,
  LED = 2,
  CORE = 3,
  CLOUD = 4,
  DECK = 5;

export function group(parent: Object3D, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * One geometry per rigid joint. Pack paint and finish into vertices so changing
 * the color of a chassis never splits it into dozens of draw calls.
 */
export class Part {
  private positions: number[] = [];
  private normals: number[] = [];
  private paints: number[] = [];
  private indices: number[] = [];
  constructor(readonly detail = false) {}

  add(
    g: BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    finish = SATIN,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) {
    const mat = new Matrix4().compose(
      new Vector3(x, y, z),
      new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')),
      new Vector3(sx, sy, sz),
    );
    const norm = new Matrix3().getNormalMatrix(mat);
    const v = new Vector3();
    const pos = g.getAttribute('position'),
      n = g.getAttribute('normal');
    const offset = this.positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      this.positions.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyNormalMatrix(norm);
      this.normals.push(v.x, v.y, v.z);
      this.paints.push(
        color === TRIM ? -1 : (color >> 16) / 255,
        ((color >> 8) & 255) / 255,
        (color & 255) / 255,
        finish,
      );
    }
    for (let i = 0; i < (g.index?.count ?? pos.count); i++)
      this.indices.push((g.index?.getX(i) ?? i) + offset);
    return this;
  }
  box(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    finish = SATIN,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const g =
      r > 0
        ? new RoundedBoxGeometry(w, h, d, this.detail ? (r > 4 ? 4 : 2) : 1, r)
        : new BoxGeometry(w, h, d);
    return this.add(g, color, x, y, z, finish, rx, ry, rz);
  }
  drum(
    color: number,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    rx = 0,
    rz = 0,
    finish = SATIN,
    top = r,
    sides = this.detail ? 32 : 12,
  ) {
    return this.add(new CylinderGeometry(top, r, h, sides), color, x, y, z, finish, rx, 0, rz);
  }
  ball(color: number, x: number, y: number, z: number, r: number, finish = SATIN, sy = 1, sz = 1) {
    return this.add(
      new SphereGeometry(r, this.detail ? 31 : 10, this.detail ? 19 : 7),
      color,
      x,
      y,
      z,
      finish,
      0,
      0,
      0,
      1,
      sy,
      sz,
    );
  }
  arc(
    color: number,
    x: number,
    y: number,
    z: number,
    r: number,
    w: number,
    start = 0,
    angle = TAU,
    finish = SATIN,
    rx = -HALF,
  ) {
    return this.add(
      new RingGeometry(
        r - w,
        r,
        Math.max(4, Math.ceil(angle * (this.detail ? 24 : 10))),
        1,
        start,
        angle,
      ),
      color,
      x,
      y,
      z,
      finish,
      rx,
    );
  }
  finish() {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('paint', new Float32BufferAttribute(this.paints, 4));
    geo.setIndex(this.indices);
    return geo;
  }
}

// This pass shades directly in display RGB. The painted toys have an overhead
// softbox and a cool edge light. The core contributes a warm local bounce.
const vertexShader = `
attribute vec4 paint;
varying vec4 vPaint;
varying vec3 vPos;
varying vec3 vNormal;
uniform vec3 accent;
void main(){
  vec4 pos=vec4(position,1.);
  vec3 n=normal;
  vPaint=vec4(paint.x<0. ? accent : paint.rgb,paint.w);
  #ifdef USE_INSTANCING
    pos=instanceMatrix * pos;
    n=mat3(instanceMatrix)*n;
  #endif
  #ifdef USE_INSTANCING_COLOR
    vPaint.rgb *= instanceColor;
  #endif
  vec4 world = modelMatrix * pos;
  vPos = world.xyz;
  vNormal = normalize(normalMatrix * n);
  gl_Position=projectionMatrix*viewMatrix*world;
}`;
const fragmentShader = `
varying vec4 vPaint;
varying vec3 vPos;
varying vec3 vNormal;
uniform vec3 reactor;
uniform float haze;
uniform vec4 limits;
void main(){
  vec3 n=normalize(vNormal);
  vec3 viewDir=isOrthographic? vec3(0.,0.,1.) : normalize(-(viewMatrix*vec4(vPos,1.)).xyz);
  vec3 light=normalize(mat3(viewMatrix)*vec3(-.65,1.,.48));
  float facing=max(dot(n,viewDir),0.);
  float rim=pow(1.-min(1.,facing),3.);
  float lambert=dot(n,light);
  float f=vPaint.w;
  vec3 tint=vPaint.rgb;
  vec3 col=tint;
  if(f<1.5){
    float up=dot(n,viewMatrix[1].xyz);
    float shade=smoothstep(-.4,.95,lambert);
    vec3 ambient=vec3(.44,.543,.661)+up*vec3(.093,.09,.10);
    col=tint*(ambient+vec3(.52,.394,.27)*shade);
    float spec=max(dot(n,normalize(light+viewDir)),0.);
    col+=f*(.117*pow(spec,17.)+.46*pow(spec,128.))*vec3(1.,.974,.875);
    col+=(.075+f*.21)*rim*vec3(.67,.92,1.);
    col+=.012*(1.-max(0.,up))*vec3(.28,.62,.86);
    if(f>.95){
      col=mix(vec3(.017,.075,.104),vec3(.045,.161,.203),smoothstep(-.43,.15,n.y));
      vec2 reflected=reflect(-viewDir,n).xy;
      col+=vec3(.55,.87,.97)*(.5*rim+.126*smoothstep(-.29,-.23,reflected.y-reflected.x*.21));
      col+=.44*pow(spec,56.);
      col+=vec3(.2,.83,.96)*.13*smoothstep(.68,.92,-n.y);
    }
    vec3 toCore=reactor-vPos;
    float reach=max(0.,1.-length(toCore)/99.);
    float receive=.14+max(0.,dot(n,mat3(viewMatrix)*normalize(toCore)));
    col+=vec3(1.,.295,.051)*reach*reach*receive*1.13;
  } else if(f>4.5) {
    vec2 edge = min(vPos.xz-limits.xy,limits.zw-vPos.xz);
    float d = min(edge.x,edge.y);
    vec2 seam = abs(mod(vPos.xz + 40.,80.)-40.);
    float bolt = length(abs(seam-vec2(5.)));
    float inset = min(seam.x,seam.y);
    float trim = 1.-smoothstep(.0,1.9,inset);
    float border = 1.-smoothstep(38.,42.,d);
    float drop = 1.-smoothstep(0.,16.,d);
    float center = 1.-smoothstep(0.,640.,length(vPos.xz-(limits.xy+limits.zw)*.5));
    col=tint * (.934 + .097*center);
    col=mix(col,vec3(.24,.54,.59),border*.48);
    col=mix(col,vec3(.15,.32,.38),.22*trim+.4*drop+.46*(1.-smoothstep(.6,1.8,bolt)));
    if(abs(d-36.)<1.45)col=mix(col,vec3(.82,.95,.83),.62);
    if(abs(d-24.)<2.2 && mod(max(edge.x,edge.y)+9.,80.)<18.)col=mix(col,vec3(.13,.34,.395),.77);
  } else if(f>3.5){
    col=mix(tint,vec3(1.,.999,.968),smoothstep(-.36,1.,lambert));
  } else if(f>2.5){
    col=mix(vec3(1.,.16,.045),vec3(1.,.6,.047),pow(facing,3.));
    col+=vec3(1.,.4,.1)*rim;
    col+=.56*pow(max(0.,dot(n,normalize(light+viewDir))),32.);
  }
  float farFade=smoothstep(388.,1080.,distance(cameraPosition,vPos))*haze;
  if(f>3.5) farFade*=.29;
  float cloudBank=(1.-haze)*smoothstep(20.,497.,-vPos.y);
  float farSide=(1.-haze)*smoothstep(12.,98.,-vPos.y);
  gl_FragColor=vec4(mix(col,vec3(.515,.813,.957),farFade+cloudBank*.46+farSide*.205),1.);
}`;

export class Studio {
  private geometries = new Map<string, BufferGeometry>();
  private colors = new Map<number, ShaderMaterial>();
  private resources = new Set<Material | Texture | InstancedMesh>();
  readonly reactor = { value: new Vector3(0, -500, 0) };
  readonly haze = { value: 0 };
  readonly limits = { value: new Vector4() };

  keep<T extends Material | Texture | InstancedMesh>(item: T): T {
    this.resources.add(item);
    return item;
  }
  geometry(name: string, create: () => BufferGeometry) {
    let g = this.geometries.get(name);
    if (!g) {
      g = create();
      this.geometries.set(name, g);
    }
    return g;
  }
  paint(accent = 0x08bfb6) {
    let mat = this.colors.get(accent);
    if (!mat) {
      mat = this.keep(
        new ShaderMaterial({
          vertexShader,
          fragmentShader,
          uniforms: {
            reactor: this.reactor,
            haze: this.haze,
            limits: this.limits,
            accent: { value: new Color(accent).convertLinearToSRGB() },
          },
        }),
      );
      this.colors.set(accent, mat);
    }
    return mat;
  }
  mesh(parent: Object3D, name: string, build: () => Part, accent?: number) {
    const mesh = new Mesh(
      this.geometry(name, () => build().finish()),
      this.paint(accent),
    );
    parent.add(mesh);
    return mesh;
  }
  private shadowMat?: MeshBasicMaterial;
  shadow(parent: Object3D, x: number, z: number, w: number, d: number, y = 0.56) {
    if (!this.shadowMat) {
      const n = 64,
        data = new Uint8Array(n * n * 4);
      for (let i = 0; i < n * n; i++) {
        const r = Math.hypot((i % n) - n / 2, Math.floor(i / n) - n / 2) / (n / 2);
        data.set([255, 255, 255, Math.round(164 * Math.max(0, 1 - r * r) ** 2)], i * 4);
      }
      const map = this.keep(new DataTexture(data, n, n));
      map.magFilter = map.minFilter = LinearFilter;
      map.needsUpdate = true;
      this.shadowMat = this.keep(
        new MeshBasicMaterial({ color: 0x0b3244, map, transparent: true, depthWrite: false }),
      );
    }
    const mesh = new Mesh(
      this.geometry('quad', () => new PlaneGeometry()),
      this.shadowMat,
    );
    mesh.position.set(x, y, z);
    mesh.rotation.x = -HALF;
    mesh.scale.set(w, d, 1);
    parent.add(mesh);
    return mesh;
  }
  dispose() {
    this.geometries.forEach((g) => g.dispose());
    this.resources.forEach((r) => r.dispose());
    this.geometries.clear();
    this.resources.clear();
    this.colors.clear();
  }
}
