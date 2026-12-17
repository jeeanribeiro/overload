import { SnapshotBuffer, TICK_RATE, TICK_MS } from '@overload/shared';
import type { Ability, Snapshot, MatchMessage, Vec2 } from '@overload/shared';
import type { Identity } from '../net/connection';
import { Connection } from '../net/connection';
import { Sound } from './audio';
import { Controls } from './input';
import { LocalPredictor } from './prediction';
import { Metrics } from './telemetry';
import type { Reading } from './telemetry';
import { Markers } from './markers';
import { CAMERA_YAW } from '../render/model';
import type { RenderView, RenderStats } from '../render/model';

interface Scene {
  draw: (view: RenderView) => RenderStats;
  dispose: () => void;
}
type Status = 'connecting' | 'reconnecting' | 'online' | 'offline' | 'idle';
interface Hooks {
  status: (status: Status, error?: string) => void;
  joined: (id: Identity) => void;
  hud: (hud: Hud | null) => void;
  stats: (value: Reading) => void;
  notice: (message: string) => void;
  graphics: (state: 'loading' | 'ready' | 'lost' | 'failed') => void;
}
function scoreboard(s: Snapshot, selfId: string, focusId: string, tick: number) {
  const self = s.players.find((p) => p.id === selfId);
  return {
    phase: s.phase,
    round: s.roundNumber,
    host: s.hostId === selfId,
    public: s.public,
    focusId,
    contestants: s.players.map(
      ({ nickname, id, bot, spectator, connected, skin, alive, colorIndex }) => ({
        nickname,
        id,
        bot,
        spectator,
        connected,
        skin,
        alive,
        colorIndex,
      }),
    ),
    podium: s.podium,
    carrier: s.carrierId,
    remaining: Math.max(0, (s.deadline - tick) / TICK_RATE),
    fuse: s.fuseTicks / TICK_RATE,
    watching: !self?.alive || self.spectator,
    transfers: self?.transfers ?? 0,
    cooldowns: {
      dash: Math.max(0, (self?.dashReady ?? 0) - tick) / TICK_RATE,
      shield: Math.max(0, (self?.shieldReady ?? 0) - tick) / TICK_RATE,
      pulse: Math.max(0, (self?.pulseReady ?? 0) - tick) / TICK_RATE,
    },
  };
}
export type Hud = ReturnType<typeof scoreboard>;

export class Session {
  private scene?: Scene;
  private readonly controller = new AbortController();
  private readonly buffer = new SnapshotBuffer();
  private readonly metrics = new Metrics();
  private readonly controls: Controls;
  private readonly markers: Markers;
  private connection?: Connection;
  private predictor: LocalPredictor | null = null;
  private latest: Snapshot | null = null;
  private received = 0;
  private lastHud = 0;
  private lastEvent = -1;
  private lastCount = -1;
  private raf = 0;
  private online = false;
  private lost = false;
  private focus = '';
  private self = '';
  private previousMove: Vec2 | null = null;
  private readonly empty = new Map<string, Vec2>();
  readonly audio = new Sound();
  debug: RenderView['debug'] = {
    colliders: false,
    authority: false,
    prediction: false,
    trail: false,
  };
  skin = 0;
  reducedMotion = false;
  blocked = false;
  constructor(
    private canvas: HTMLCanvasElement,
    layer: HTMLElement,
    stick: HTMLElement,
    private hooks: Hooks,
  ) {
    const signal = this.controller.signal;
    this.controls = new Controls(stick, signal, (kind) => this.action(kind));
    this.markers = new Markers(layer);
    window.addEventListener(
      'click',
      (event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null;
        if (button && !button.querySelector('.ability') && !button.hasAttribute('aria-disabled'))
          this.audio.click();
      },
      { signal, capture: true },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        this.controls.reset();
        this.predictor?.suspend();
        this.buffer.reset();
        this.audio.refresh();
        this.metrics.reset(performance.now());
      },
      { signal },
    );
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        this.lost = true;
        this.controls.reset();
        hooks.graphics('lost');
      },
      { signal },
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.lost = false;
        hooks.graphics('ready');
      },
      { signal },
    );
    void this.init();
  }
  private async init() {
    try {
      if (!this.canvas.getContext('webgl2', { antialias: true, alpha: false }))
        throw Error('WebGL 2 unavailable');
      const { createRenderer } = await import('../render/index');
      if (this.controller.signal.aborted) return;
      this.scene = createRenderer(this.canvas);
      this.metrics.reset(performance.now());
      this.draw(performance.now());
      if (!this.lost) this.hooks.graphics('ready');
    } catch (error) {
      console.warn('Graphics initialization failed', error);
      this.hooks.graphics('failed');
    }
  }
  connect(message: MatchMessage) {
    this.leave();
    const client = (this.connection = new Connection({
      joined: (id) => {
        this.self = id.selfId;
        this.predictor = new LocalPredictor(this.self, (input) => client.input(input));
        this.metrics.reset(performance.now());
        this.buffer.reset();
        this.hooks.joined(id);
      },
      snapshot: (s) => this.accept(s),
      status: (state, error) => {
        this.online = state === 'online';
        if (!this.online) {
          this.controls.reset();
          this.predictor?.suspend();
        }
        this.hooks.status(state, error);
      },
      rtt: (ms) => this.metrics.ping(ms),
    }));
    void client.open(message);
  }
  change(command: { bots: number } | { nickname: string; skin: number }) {
    void this.connection?.command(command).then((reply) => {
      if (!reply.ok) this.hooks.notice(reply.error);
    });
  }
  setDelay(ms: number) {
    if (
      import.meta.env.DEV &&
      this.connection &&
      this.latest?.players.every((p) => p.bot || p.id === this.self)
    )
      this.connection.latency = ms;
  }
  action(kind: Ability) {
    if (!this.blocked && this.online && !this.predictor?.request(kind))
      this.hooks.notice('Wait for the next round.');
  }
  watchNext() {
    const live = this.latest?.players.filter((p) => p.alive && !p.spectator) ?? [];
    this.focus = live[(live.findIndex((p) => p.id === this.focus) + 1) % live.length]?.id ?? '';
  }
  private accept(s: Snapshot) {
    const now = performance.now();
    const old = this.latest;
    if (old?.matchId === s.matchId && s.tick < old.tick) return;
    if (old?.matchId !== s.matchId) {
      this.lastEvent = this.lastCount = -1;
      this.focus = '';
      this.controls.reset();
    }
    this.latest = s;
    this.received = now;
    this.buffer.push(s, now, this.self);
    this.metrics.packet(now);
    this.predictor?.reconcile(s, now);
    const local = s.players.find((p) => p.id === this.self);
    if (local?.alive && !local.spectator) this.focus = this.self;
    else if (!s.players.some((p) => p.alive && p.id === this.focus))
      this.focus = s.carrierId ?? s.players.find((p) => p.alive)?.id ?? '';
    this.audio.sync(s, this.self);
    const listener = this.focus === this.self ? local : s.players.find((p) => p.id === this.focus);
    for (const event of s.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (s.tick - event.tick > 18) continue;
      const mine = event.playerId === this.self;
      this.audio.effect(event, this.self, listener);
      if (event.type === 'rejected' && mine)
        this.hooks.notice((event.ability ?? 'Ability') + ' unavailable');
      if (event.type === 'transfer' && mine) this.hooks.notice('Core passed!');
    }
    if (s.phase !== old?.phase || s.carrierId !== old?.carrierId) this.updateHud(now);
  }
  private updateHud(now: number) {
    const s = this.latest;
    if (!s) return;
    this.lastHud = now;
    const tick = s.tick + Math.max(0, Math.min(150, now - this.received)) / TICK_MS;
    const hud = scoreboard(s, this.self, this.focus, tick);
    if (s.phase === 'countdown' && Math.ceil(hud.remaining) !== this.lastCount) {
      this.lastCount = Math.ceil(hud.remaining);
      if (this.lastCount) this.audio.count();
    }
    if (s.phase === 'playing') this.audio.fuse(hud.remaining, s.carrierId === this.self);
    this.hooks.hud(hud);
  }
  private draw = (now: number) => {
    if (!this.scene || this.controller.signal.aborted) return;
    this.raf = requestAnimationFrame(this.draw);
    if (this.lost || document.hidden) return;
    const s = this.latest;
    const canPlay =
      this.online && !this.blocked && !!this.predictor?.predicted && now - this.received < 1200;
    if (!canPlay && this.controls.enabled) this.controls.reset();
    this.controls.enabled = canPlay;
    const move = this.controls.read(CAMERA_YAW);
    if (this.online && now - this.received < 1200) this.predictor?.frame(now, move);
    const positions = s ? this.buffer.sample(now) : this.empty;
    const display = this.predictor?.display;
    if (display) {
      positions.set(this.self, display);
      if (
        this.previousMove &&
        Math.hypot(display.x - this.previousMove.x, display.y - this.previousMove.y) > 0.1 &&
        (move.x || move.y)
      )
        this.audio.step(now);
      this.previousMove = display;
    }
    const mode = !s
      ? 'menu'
      : s.phase === 'waiting'
        ? 'lobby'
        : s.phase === 'podium'
          ? 'podium'
          : 'game';
    try {
      const stats = this.scene.draw({
        now,
        mode,
        skin: this.skin,
        snapshot: s,
        selfId: this.self,
        focusId: this.focus,
        positions,
        reducedMotion: this.reducedMotion,
        debug: this.debug,
        predicted: this.predictor?.predicted ?? null,
        corrections: this.predictor?.trail ?? [],
      });
      this.markers.draw(s, this.self, stats.labels, this.focus);
      const reading = this.metrics.report(
        now,
        stats,
        this.predictor,
        s?.tickRate ?? null,
        this.buffer.size,
      );
      if (reading) this.hooks.stats(reading);
      if (s && now - this.lastHud >= 66) this.updateHud(now);
    } catch (error) {
      this.lost = true;
      console.warn('The arena could not be drawn.', error);
      this.hooks.graphics('failed');
    }
  };
  leave(explicit = true) {
    this.connection?.dispose(explicit);
    this.connection = undefined;
    this.online = false;
    this.latest = null;
    if (explicit) this.audio.sync(null, '');
    this.self = this.focus = '';
    this.previousMove = null;
    this.controls.reset();
    this.buffer.reset();
    this.predictor = null;
    this.metrics.reset(performance.now());
    this.hooks.hud(null);
    this.hooks.status('idle');
  }
  dispose() {
    if (this.controller.signal.aborted) return;
    this.controller.abort();
    cancelAnimationFrame(this.raf);
    this.leave(false);
    this.scene?.dispose();
    this.markers.dispose();
    this.audio.dispose();
  }
}
