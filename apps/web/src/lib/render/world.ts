import { ExtrudeGeometry, OrthographicCamera, Shape, Vector3 } from 'three';
import type { Group, Object3D } from 'three';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DASH_TICKS,
  MAX_PLAYERS_PER_ROOM,
  PLAYER_RADIUS,
  PULSE_COOLDOWN,
  TICK_RATE,
  clamp,
} from '@overload/shared';
import type { PlayerSnapshot, Snapshot, Vec2 } from '@overload/shared';
import { Arena } from './arena';
import { Reactor } from './core';
import { Diagnostics } from './diagnostics';
import { Effects, shell } from './effects';
import { CAMERA_YAW } from './model';
import type { RenderStats, RenderView } from './model';
import type { Studio } from './paint';
import { CYAN, EMBER, GOLD, INK, IVORY, LED, Part, TAU, group } from './paint';
import { Pilot } from './pilot';
import { Horizon } from './sky';

const X = ARENA_WIDTH / 2,
  Z = ARENA_HEIGHT / 2;
const ELEVATION = 0.892;
const sinX = Math.sin(CAMERA_YAW),
  cosX = Math.cos(CAMERA_YAW);
const reach = PLAYER_RADIUS;
function target() {
  const p = new Part();
  p.arc(0x983528, 0, 0.8, 0, reach + 26, 11, 0, TAU, LED).arc(
    EMBER,
    0,
    0.9,
    0,
    reach + 25,
    8,
    0,
    TAU,
    LED,
  );
  for (let i = 0; i < 10; i++) {
    p.arc(GOLD, 0, 1, 0, reach + 25, 6, (TAU * i) / 10, 0.22, LED);
  }
  return p;
}

function marker() {
  const p = new Part();
  p.arc(INK, 0, 1.1, 0, reach + 13, 11, 0, TAU, LED)
    .arc(CYAN, 0, 1.4, 0, reach + 11, 6, 0, TAU, LED)
    .arc(IVORY, 0, 1.5, 0, reach + 10, 1.8, 0, TAU, LED);
  return p;
}

class Driver {
  readonly root;
  private readonly models: Pilot[] = [];
  private readonly shield;
  private readonly shadow;
  private id = '';
  private x = 0;
  private y = 0;
  private yaw = 0;
  private stepAt = 0;
  private side = 1;
  constructor(studio: Studio, parent: Group, index: number) {
    this.root = group(parent);
    this.shadow = studio.shadow(this.root, 8, -6, 106, 87, 1.12);
    for (let i = 0; i < 3; i++) {
      const unit = new Pilot(studio, this.root, i, index);
      unit.root.scale.setScalar(0.767);
      this.models.push(unit);
    }
    this.shield = shell(studio, this.root);
  }
  update(
    v: RenderView,
    s: Snapshot,
    p: PlayerSnapshot,
    position: Vec2,
    dt: number,
    fx: Effects,
    eject: boolean,
  ) {
    this.root.visible = true;
    const t = v.now / 1000;
    const changed = p.id !== this.id;
    this.id = p.id;
    const dx = position.x - this.x,
      dy = position.y - this.y;
    const speed = changed ? 0 : Math.hypot(dx, dy) / Math.max(0.001, dt);
    this.x = position.x;
    this.y = position.y;
    const winner = s.phase === 'podium' && s.podium[0]?.id === p.id;
    if (changed || winner || s.phase === 'countdown') this.yaw = CAMERA_YAW;
    else if (speed > 7 && speed < 1900) this.yaw = Math.atan2(dx, dy);
    this.root.position.set(this.x, eject ? fx.eject.age ** 2 * 950 : 0, this.y);
    this.shadow.visible = !eject;
    this.shield.visible = p.shieldUntil > s.tick && !eject;
    const dash = clamp((p.dashUntil - s.tick) / DASH_TICKS, 0, 1);
    const pulse = clamp((p.pulseReady - PULSE_COOLDOWN + 24 - s.tick) / 24, 0, 1);
    if (!v.reducedMotion) {
      if (dash) fx.dash(p.id, position, t);
      else if (speed > 120 && t - this.stepAt > 0.175) {
        this.stepAt = t;
        this.side *= -1;
        fx.step(position, t, this.yaw, this.side);
      }
    }
    for (let i = 0; i < this.models.length; i++) {
      const pilot = this.models[i]!;
      pilot.root.visible = i === p.skin;
      if (!pilot.root.visible) continue;
      if (changed) pilot.root.rotation.y = this.yaw;
      pilot.pose({
        dt,
        t,
        speed: Math.min(300, speed),
        yaw: this.yaw,
        carrying: s.carrierId === p.id,
        dash,
        pulse,
        startled: fx.received.id === p.id ? Math.max(0, 1 - fx.received.age * 2.6) : 0,
        winner,
        still: v.reducedMotion,
      });
    }
  }
}

export class World {
  readonly root;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 6800);
  private readonly deck;
  private readonly horizon;
  private readonly core;
  private readonly local;
  private readonly threat;
  private readonly effects;
  private readonly overlay;
  private readonly drivers: Driver[] = [];
  private readonly point = new Vector3();
  private readonly labels: RenderStats['labels'] = [];
  private match = '';
  private height = 0;
  private centerX = X;
  private centerZ = Z;
  private aspect = 0;
  private celebration = 0;
  private readonly crown;
  constructor(
    private readonly studio: Studio,
    scene: Object3D,
  ) {
    this.root = group(scene);
    this.horizon = new Horizon(studio, this.root, false);
    this.deck = new Arena(studio, this.root);
    this.core = new Reactor(studio, this.root, false);
    this.local = studio.mesh(this.root, 'self', marker);
    this.threat = studio.mesh(this.root, 'target', target);
    this.effects = new Effects(studio, this.root);
    this.crown = studio.mesh(this.root, 'crown', () => {
      const p = new Part();
      p.drum(0xcc7b11, 0, 0, 0, 18, 3, 0, 0, 0.68, 18, 28)
        .drum(GOLD, 0, 4, 0, 18, 8, 0, 0, 0.8, 19, 28)
        .drum(0xffed7c, 0, 2, 0, 18.8, 1.7, 0, 0, 0.71, 19.1, 28);
      const cusp = new Shape();
      cusp.moveTo(-8.5, 0);
      cusp.lineTo(8.5, 0);
      cusp.lineTo(0, 12);
      cusp.closePath();
      const spike = new ExtrudeGeometry(cusp, {
        depth: 2,
        bevelThickness: 0.65,
        bevelSize: 0.45,
        bevelSegments: 2,
      });
      for (let i = 0; i < 7; i++) {
        const a = (i * TAU) / 7;
        const x = Math.sin(a),
          z = Math.cos(a);
        p.add(spike, GOLD, x * 15.7, 6, z * 15.7, 0.65, 0.29, a)
          .ball(0xffec88, x * 20.2, 17, z * 20.2, 2.25, 0.83)
          .box(CYAN, x * 18.5, 5, z * 18.5, 3, 3, 2, 0.5, 0.64, 0, a, 0.785);
      }
      return p;
    });
    this.overlay = new Diagnostics(studio, this.root);
    for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++)
      this.drivers.push(new Driver(studio, this.root, i));
    for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) this.labels.push({ id: '', x: 0, y: 0 });
  }

  private frameCamera(v: RenderView, s: Snapshot, dt: number, w: number, h: number) {
    const aspect = w / h;
    const b = s.bounds,
      cam = this.camera;
    const portrait = aspect < 0.9;
    const follow = v.positions.get(v.focusId) ?? s.players.find((p) => p.id === v.focusId);
    const projectedW = b.w * cosX + b.h * sinX;
    const projectedH = (b.h * cosX + b.w * sinX) * Math.sin(ELEVATION);
    const fitH = (projectedH + 32) / 0.82;
    // In short landscape viewports the stick and abilities flank the arena.
    const gutter = h <= 540 ? Math.min(0.3 * w, 270) : 0;
    const fitW = Math.max((projectedW + 115) / aspect, ((projectedW + 46) * h) / (w - gutter));
    const targetH = portrait ? Math.max(fitH * 1.1, 456 / aspect) : Math.max(fitH, fitW);
    const left = Math.max(0, (projectedW - targetH * aspect) * 0.5 + 90);
    const aimX = follow && portrait ? clamp(follow.x - X, -left, left) : 0;
    const aimZ = follow && portrait ? (follow.y - Z) * 0.22 : 0;
    const snap =
      v.reducedMotion || this.match !== s.matchId || this.height === 0 || this.aspect !== aspect;
    const shake = this.effects.shake;
    const winner = s.phase === 'podium' ? s.players.find((p) => p.id === s.podium[0]?.id) : null;
    const show = winner && this.effects.eject.age > 0.42;
    this.celebration += ((show ? 1 : 0) - this.celebration) * (snap ? 1 : 1 - Math.exp(-dt * 3.6));
    const blend = this.celebration;
    const elevation = ELEVATION - 0.51 * blend;
    this.crown.visible = !!winner;
    if (winner) {
      const time = v.reducedMotion ? 0 : v.now / 1000;
      this.crown.position.set(winner.x, 102 + Math.max(0, Math.sin(time * 6)) * 9, winner.y);
      this.crown.rotation.set(0.06, time * 0.72, -0.11);
    }
    this.match = s.matchId;
    this.aspect = aspect;
    this.height += (targetH - this.height) * (snap ? 1 : 1 - Math.exp(-dt * 5));
    const track = snap ? 1 : 1 - Math.exp(-dt * 11);
    this.centerX += (X + aimX - this.centerX) * track;
    this.centerZ += (Z + aimZ - this.centerZ) * track;
    const x =
      this.centerX +
      shake * Math.sin(v.now * 0.073) +
      ((winner?.x ?? this.centerX) - this.centerX) * blend;
    const z =
      this.centerZ +
      shake * Math.cos(v.now * 0.055) +
      ((winner?.y ?? this.centerZ) - this.centerZ) * blend;
    const y = (portrait ? -28 : 14) * (1 - blend) + 54 * blend;
    // A long result table can occupy 76% of portrait height. Keep the crown,
    // jump and feet inside the remaining area even after a full eight-way match.
    const stage = clamp(1 - (345 + s.podium.length * 34) / h, 0.206, 0.45);
    const height = this.height * (1 - blend) + (portrait ? 143 / stage : 207) * blend;
    const offsetX = portrait ? 0 : blend * 0.236;
    const offsetY = portrait ? blend * (0.5 - stage * 0.575) : 0;
    cam.left = -height * aspect * (0.5 + offsetX);
    cam.right = height * aspect * (0.5 - offsetX);
    cam.top = height * (0.5 - offsetY);
    cam.bottom = -height * (0.5 + offsetY);
    cam.position.set(x + 2400 * sinX, y + 2400 * Math.tan(elevation), z + 2400 * cosX);
    cam.lookAt(x, y, z);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    return cam;
  }

  frame(
    v: RenderView,
    s: Snapshot,
    dt: number,
    w: number,
    h: number,
    low: boolean,
    labels: RenderStats['labels'],
  ) {
    const t = v.now / 1000;
    this.horizon.animate(v.reducedMotion ? 0 : t);
    this.studio.limits.value.set(
      s.bounds.x,
      s.bounds.y,
      s.bounds.x + s.bounds.w,
      s.bounds.y + s.bounds.h,
    );
    const walls = this.deck.frame(s, dt, v.reducedMotion);
    this.effects.update(s, t, v.positions, v.reducedMotion, low);
    const camera = this.frameCamera(v, s, dt, w, h);
    this.local.visible = this.threat.visible = this.core.root.visible = false;
    this.studio.reactor.value.set(0, -500, 0);
    for (const unit of this.drivers) unit.root.visible = false;
    for (const player of s.players) {
      const eject = this.effects.eject.id === player.id && this.effects.eject.age < 0.96;
      if (player.spectator || (!player.alive && !eject)) continue;
      const driver = this.drivers[player.colorIndex];
      if (!driver) continue;
      // An interpolated pilot might still be moving when the confirmed capsule launches.
      const pos = eject ? this.effects.eject : (v.positions.get(player.id) ?? player);
      driver.update(v, s, player, pos, dt, this.effects, eject);
      if (!player.alive) continue;
      if (player.id === v.selfId && s.phase !== 'podium') {
        this.local.visible = true;
        this.local.position.set(pos.x, 0, pos.y);
      }
      const carrier = s.carrierId === player.id;
      if (carrier) {
        this.threat.visible = this.core.root.visible = true;
        this.threat.position.set(pos.x, 0, pos.y);
        this.threat.rotation.y = v.reducedMotion ? 0 : t * 1.7;
        this.core.root.position.set(
          pos.x,
          79 + (v.reducedMotion ? 0 : Math.sin(t * 4) * 3),
          pos.y - 24,
        );
        this.core.root.rotation.set(-ELEVATION, CAMERA_YAW, 0, 'YXZ');
        this.core.root.scale.setScalar(1.1);
        this.core.animate(t, dt, (s.deadline - s.tick) / TICK_RATE, v.reducedMotion);
      }
      const label = this.labels[labels.length];
      if (!label) continue;
      const point = this.point
        .set(pos.x, carrier ? 113 : 83, pos.y - (carrier ? 35 : 9))
        .project(camera);
      label.id = player.id;
      label.x = w * (point.x + 1) * 0.5;
      label.y = h * (1 - point.y) * 0.5 - 3;
      labels.push(label);
    }
    this.overlay.frame(v, s, walls);
    return camera;
  }
}
