import { TICK_RATE } from '@overload/shared';
import type { Phase, SimEvent, Snapshot, Vec2 } from '@overload/shared';
import { cues, playhead, spatial, warning } from './score';
import type { Cue, Track } from './score';

type Asset = Track | 'workshop';
type Voice = { source: AudioScheduledSourceNode; gain: GainNode };
type Song = Voice & { track: Track; anchor: number };

function createGraph(ctx: AudioContext) {
  const master = ctx.createGain(),
    effects = ctx.createGain(),
    music = ctx.createGain();
  const duck = ctx.createGain(),
    filter = ctx.createBiquadFilter(),
    limiter = ctx.createDynamicsCompressor();
  filter.type = 'lowpass';
  filter.frequency.value = 19000;
  filter.Q.value = -3;
  limiter.threshold.value = -8;
  limiter.knee.value = 6;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.14;
  effects.connect(master);
  music.connect(filter).connect(duck).connect(master);
  master.connect(limiter).connect(ctx.destination);
  return { ctx, master, effects, music, duck, filter, limiter };
}

function glide(control: AudioParam, value: number, now: number, time = 0.018) {
  control.cancelScheduledValues(now);
  control.setTargetAtTime(value, now, time);
}
function fade(voice: Voice, now: number, seconds: number) {
  const g = voice.gain.gain;
  g.cancelScheduledValues(now);
  g.setTargetAtTime(0, now, seconds / 5);
  voice.source.stop(now + seconds);
}

/** One mixer per mounted game. Audio runs on the device clock. Network
 * callbacks only change its targets and fire confirmed one-shots. */
export class Sound {
  private graph?: ReturnType<typeof createGraph>;
  private readonly buffers = new Map<Asset, AudioBuffer>();
  private readonly requested = new Set<Asset>();
  private readonly lifetime = new AbortController();
  private readonly voices = new Set<Voice>();
  private song?: Song;
  private volume = 0.45;
  private music = 0.8;
  private effects = 0.8;
  private phase: Phase = 'waiting';
  private match = '';
  private anchor = 0;
  private nextStep = 0;
  private foot = false;
  private lastWarning = 0;
  private lastPass = -1;
  private muffled = false;
  private get audible() {
    return this.volume > 0 && !document.hidden && !this.lifetime.signal.aborted;
  }
  unlock() {
    if (typeof AudioContext === 'undefined' || this.lifetime.signal.aborted) return;
    if (!this.graph) {
      try {
        this.graph = createGraph(new AudioContext({ latencyHint: 'interactive' }));
      } catch {
        return;
      }
      this.level(this.volume, this.music, this.effects);
    }
    const { ctx } = this.graph;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  }
  level(master: number, music: number, effects: number) {
    this.volume = master;
    this.music = music;
    this.effects = effects;
    const graph = this.graph;
    if (!graph) return;
    const now = graph.ctx.currentTime;
    glide(graph.master.gain, master, now);
    glide(graph.effects.gain, effects, now);
    glide(graph.music.gain, music, now);
    this.refresh();
  }
  private load(asset: Asset) {
    const graph = this.graph;
    if (!graph || this.requested.has(asset)) return;
    this.requested.add(asset);
    const { signal } = this.lifetime;
    void fetch('/audio/' + asset + '.mp3', { signal })
      .then((response) => {
        if (!response.ok) throw Error('Audio unavailable');
        return response.arrayBuffer();
      })
      .then((bytes) => graph.ctx.decodeAudioData(bytes))
      .then((buffer) => {
        if (signal.aborted) return;
        this.buffers.set(asset, buffer);
        // A different track may have become active during download.
        this.refresh();
      })
      .catch(() => {
        // The short oscillator cues stay available if the sprite cannot load.
        if (!signal.aborted) console.warn('Unable to load game audio:', asset);
      });
  }
  private get track(): Track {
    return this.phase === 'waiting' || this.phase === 'podium' ? 'cloud-dock' : 'relay-rush';
  }
  refresh() {
    const graph = this.graph;
    if (!graph) return;
    const { ctx } = graph;
    const now = ctx.currentTime;
    if (!this.audible || !this.effects) this.stopEffects();
    else this.load('workshop');
    const active = this.audible && this.music > 0;
    const track = this.track;
    if (this.song && (!active || track !== this.song.track || this.anchor !== this.song.anchor)) {
      fade(this.song, now, active ? 0.32 : 0.06);
      this.song = undefined;
    }
    if (!active || this.song) return;
    const buffer = this.buffers.get(track);
    if (!buffer) {
      this.load(track);
      return;
    }
    const delay =
      this.phase === 'podium' ? Math.max(0, 1.92 - (performance.now() - this.anchor) / 1000) : 0;
    const cursor = playhead(
      track,
      track === 'relay-rush' ? (performance.now() - this.anchor) / 1000 : 0,
    );
    const source = ctx.createBufferSource(),
      gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = cursor.start;
    source.loopEnd = Math.min(buffer.duration, cursor.end);
    source.connect(gain).connect(graph.music);
    const song = { track, source, gain, anchor: this.anchor };
    this.song = song;
    source.onended = () => {
      gain.disconnect();
      source.disconnect();
      if (this.song === song) this.song = undefined;
    };
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(
      track === 'relay-rush' ? 0.65 : 0.61,
      now + delay,
      delay ? 0.42 : 0.095,
    );
    source.start(now + delay, cursor.offset);
  }
  sync(snapshot: Snapshot | null, self: string) {
    const phase = snapshot?.phase ?? 'waiting';
    const match = snapshot?.matchId ?? '';
    const fresh = match !== this.match;
    const old = this.phase;
    if (fresh || !snapshot) {
      this.stopEffects();
      this.lastPass = -1;
      this.nextStep = this.lastWarning = 0;
    }
    if (phase !== old || fresh) {
      const before = this.track;
      this.phase = phase;
      this.match = match;
      this.lastWarning = 0;
      if (this.track !== before || (fresh && this.track === 'relay-rush') || phase === 'podium') {
        this.anchor =
          performance.now() +
          (snapshot && phase === 'countdown'
            ? ((snapshot.deadline - snapshot.tick) * 1000) / TICK_RATE
            : 0);
        this.refresh();
      }
      if (phase === 'podium' && snapshot) {
        const index = snapshot.podium.findIndex((p) => p.id === self);
        this.play(index > 0 ? 'out' : 'win', 0.82, 0, 1, 0.29);
      }
    }
    const muffled = phase === 'break';
    if (this.graph && this.muffled !== muffled) {
      this.muffled = muffled;
      glide(
        this.graph.filter.frequency,
        muffled ? 1250 : 19000,
        this.graph.ctx.currentTime,
        muffled ? 0.08 : 0.05,
      );
    }
  }
  private duck(amount: number, duration: number) {
    const graph = this.graph;
    if (!graph || !this.audible || !this.effects) return;
    const now = graph.ctx.currentTime;
    glide(graph.duck.gain, amount, now, 0.013);
    graph.duck.gain.setTargetAtTime(1, now + duration, 0.135);
  }
  private stopEffects() {
    if (!this.graph) return;
    const now = this.graph.ctx.currentTime;
    for (const voice of this.voices) fade(voice, now, 0.035);
    this.voices.clear();
    glide(this.graph.duck.gain, 1, now, 0.04);
  }
  private play(cue: Cue, volume: number, pan = 0, speed = 1, delay = 0) {
    const graph = this.graph;
    if (!graph || !this.audible || !this.effects || graph.ctx.state !== 'running') return;
    const { ctx } = graph;
    const bank = this.buffers.get('workshop');
    const at = ctx.currentTime + delay;
    if (this.voices.size >= 18) {
      const oldest = this.voices.values().next().value;
      if (oldest) {
        fade(oldest, ctx.currentTime, 0.02);
        this.voices.delete(oldest);
      }
    }
    const gain = ctx.createGain(),
      stereo = ctx.createStereoPanner();
    stereo.pan.value = pan;
    gain.connect(stereo).connect(graph.effects);
    let source: AudioScheduledSourceNode;
    if (bank) {
      const node = ctx.createBufferSource();
      const [start, length] = cues[cue];
      node.buffer = bank;
      node.playbackRate.value = speed;
      gain.gain.value = volume;
      source = node;
      node.connect(gain);
      node.start(at, start / 1000, length / 1000);
    } else {
      // Preserve timing during a cold load, without replaying stale sounds later.
      const node = ctx.createOscillator();
      const low =
        cue === 'out' || cue === 'reject' || cue === 'eject' || cue === 'bootA' || cue === 'bootB';
      const hz = low
        ? 190
        : cue === 'count'
          ? 660
          : cue === 'go'
            ? 1320
            : cue === 'fuse'
              ? 1175
              : 880;
      node.frequency.value = hz * speed;
      node.frequency.exponentialRampToValueAtTime(
        hz * (cue === 'pass' || cue === 'win' ? 1.5 : 0.79),
        at + 0.1,
      );
      gain.gain.value = 0;
      gain.gain.linearRampToValueAtTime(volume * 0.28, at + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
      node.connect(gain);
      node.start(at);
      node.stop(at + 0.14);
      source = node;
    }
    const voice = { source, gain };
    this.voices.add(voice);
    source.onended = () => {
      this.voices.delete(voice);
      source.disconnect();
      gain.disconnect();
      stereo.disconnect();
    };
  }
  click() {
    this.play('click', 0.32, 0, 0.98 + Math.random() * 0.065);
  }
  count() {
    this.play('count', 0.54);
  }
  fuse(seconds: number, carrier: boolean) {
    const beat = warning(seconds, carrier);
    if (beat && (!this.lastWarning || beat < this.lastWarning))
      this.play('fuse', carrier ? 0.44 : 0.19, 0, (carrier ? 1.06 : 0.86) + (3 - beat) * 0.06);
    if (beat) this.lastWarning = beat;
  }
  step(now: number) {
    if (now < this.nextStep || this.phase !== 'playing') return;
    this.foot = !this.foot;
    this.play(
      this.foot ? 'bootA' : 'bootB',
      0.128,
      this.foot ? -0.1 : 0.1,
      0.97 + Math.random() * 0.08,
    );
    this.nextStep = now + 170;
  }
  effect(event: SimEvent, self: string, listener?: Vec2) {
    const mine = event.playerId === self;
    const receiving = event.targetId === self;
    const { pan, gain } = spatial(event, listener);
    switch (event.type) {
      case 'transfer': {
        const now = performance.now();
        if (!mine && !receiving && now - this.lastPass < 235) return;
        this.lastPass = now;
        if (mine || receiving) this.duck(receiving ? 0.42 : 0.63, 0.19);
        this.play(
          receiving ? 'catch' : 'pass',
          receiving ? 0.94 : mine ? 0.78 : 0.16 + 0.26 * gain,
          mine || receiving ? 0 : pan,
          1 + ((event.id % 5) - 2) * 0.02,
        );
        break;
      }
      case 'elimination':
        this.duck(0.38, 0.42);
        this.play('eject', mine ? 0.88 : 0.68, mine ? 0 : pan * 0.55);
        if (this.phase === 'break') this.play('retract', 0.29, 0, 1, 0.53);
        break;
      case 'dash':
      case 'shield':
      case 'pulse':
        if (!mine && gain < 0.09) return;
        this.play(
          event.type,
          mine ? 0.72 : gain * 0.34,
          mine ? 0 : pan,
          mine ? 1 : 0.98 + (event.id % 4) * 0.015,
        );
        break;
      case 'rejected':
        if (mine) this.play('reject', 0.19);
        break;
      case 'phase':
        if (event.phase === 'playing') this.play('go', 0.48);
        break;
    }
  }
  dispose() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.buffers.clear();
    if (!this.graph) return;
    this.stopEffects();
    this.song?.source.stop();
    this.song = undefined;
    const { ctx, limiter } = this.graph;
    this.graph = undefined;
    limiter.disconnect();
    void ctx.close().catch(() => {});
  }
}
