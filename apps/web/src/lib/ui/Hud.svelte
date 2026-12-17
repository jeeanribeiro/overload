<script lang="ts">
  import type { Hud } from '../game/session';
  import type { Ability } from '@overload/shared';
  import { TICK_RATE, SHIELD_COOLDOWN, PULSE_COOLDOWN, DASH_COOLDOWN } from '@overload/shared';
  import Icon from './Icon.svelte';

  let {
    hud,
    self,
    trigger,
    watch,
    leave,
    inspect,
    settings,
  }: {
    hud: Hud;
    self: string;
    trigger: (kind: Ability) => void;
    watch: () => void;
    leave: () => void;
    inspect: () => void;
    settings: () => void;
  } = $props();
  const live = $derived(hud.contestants.filter((p) => p.alive && !p.spectator));
  const me = $derived(hud.podium.find((p) => p.id === self));
  const own = $derived(self === hud.carrier);
  const carrier = $derived(live.find((p) => p.id === hud.carrier));
  const target = $derived(live.find((p) => p.id === hud.focusId));
  const out = $derived(hud.podium.find((p) => p.place === live.length + 1));
  const danger = $derived(hud.remaining <= 3 && hud.phase === 'playing');
  const skills = [
    { kind: 'shield', name: 'Shield', key: 'Q', cd: SHIELD_COOLDOWN / TICK_RATE },
    { kind: 'dash', name: 'Dash', key: 'Space', cd: DASH_COOLDOWN / TICK_RATE },
    { kind: 'pulse', name: 'Pulse', key: 'E', cd: PULSE_COOLDOWN / TICK_RATE },
  ] as const;
</script>

<div class="hud" class:danger class:own>
  <div class="matchInfo">
    <div class="live"><Icon name="pilot" size={23} />{live.length} <span>alive</span></div>
    <div class="round">Round {hud.round}</div>
  </div>
  <div class="clockbox">
    <div class="clock">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="44" fill="#123944" stroke="#123944" stroke-width="11" />
        <circle
          cx="50"
          cy="50"
          r="45"
          stroke="#fff5da"
          stroke-width="5"
          stroke-dasharray="64 6.69"
          transform="rotate(13 50 50)"
          fill="none"
        />
        <circle cx="50" cy="50" r="37" stroke="#315561" stroke-width="5" fill="none" />
        <circle
          cx="50"
          cy="50"
          r="37"
          stroke={danger ? '#ff6c40' : '#ffcf48'}
          stroke-width="5"
          stroke-dasharray="232.479"
          stroke-dashoffset={232.479 * (1 - Math.min(1, hud.remaining / hud.fuse))}
          transform="rotate(-90 50 50)"
          fill="none"
        />
      </svg>
      <strong data-testid="clock"
        >{hud.phase === 'break'
          ? '–'
          : danger
            ? hud.remaining.toFixed(1)
            : Math.ceil(hud.remaining)}</strong
      >
    </div>
    {#if hud.phase === 'playing'}
      <div class="possession" aria-live="polite">
        <Icon name="warning" size={17} />{own
          ? 'You have the core!'
          : (carrier?.nickname ?? 'Pilot') + ' has the core'}
      </div>
    {/if}
  </div>
  <div class="tools">
    <button class="roundBtn" aria-label="Engineering view" onclick={inspect}
      ><Icon name="graph" /></button
    >
    <button class="roundBtn" aria-label="Game menu" onclick={settings}><Icon name="menu" /></button>
  </div>
  {#if hud.phase === 'countdown'}
    <div class="announcement" role="status">
      Get ready!<small
        >{hud.watching ? 'Watching this match' : 'Touch a rival to pass the core.'}</small
      >
    </div>
  {:else if hud.phase === 'break'}
    <div class="announcement" role="status">
      {out?.nickname ?? 'Pilot'} is out!<small>Arena shrinking</small>
    </div>
  {/if}
  {#if hud.watching}
    <div class="spectator">
      <strong
        >{me
          ? 'You finished #' + me.place + ' · ' + (me.survivalTicks / TICK_RATE).toFixed(1) + ' s'
          : 'Spectating'}</strong
      >
      <div class="row">
        <button onclick={watch} aria-label="Next pilot"
          >{target?.nickname ?? 'Next pilot'}<Icon name="right" size={18} /></button
        >
        <button onclick={leave}><Icon name="leave" />Leave</button>
      </div>
    </div>
  {:else}
    <div class="moveHint"><span>W A S D</span> Move</div>
    <div class="stickHint" aria-hidden="true"><i></i></div>
    <div class="skills">
      {#each skills as skill (skill.kind)}
        {@const cooldown = hud.cooldowns[skill.kind]}
        <button
          class={'skill ' + skill.kind}
          class:charging={cooldown > 0}
          title={skill.name + ' · ' + skill.key}
          aria-label={skill.name}
          aria-disabled={cooldown > 0}
          style:--charge={(1 - cooldown / skill.cd) * 360 + 'deg'}
          onpointerdown={(e) => {
            if (e.button === 0) {
              e.preventDefault();
              trigger(skill.kind);
            }
          }}
          onclick={(e) => {
            if (e.detail === 0) trigger(skill.kind);
          }}
        >
          <span class="ability"
            ><Icon name={skill.kind} size={skill.kind === 'dash' ? 34 : 27} />{#if cooldown > 0}<b
                >{cooldown.toFixed(1)}</b
              >{/if}</span
          >
          <span class="abilityName">{skill.name} <kbd>{skill.key}</kbd></span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .hud {
    position: absolute;
    inset: 0;
    pointer-events: none;
    user-select: none;
  }
  .hud button {
    pointer-events: auto;
    touch-action: none;
  }
  .matchInfo {
    position: absolute;
    top: var(--top);
    left: var(--edge);
    display: flex;
    gap: 9px;
    align-items: center;
  }
  .live,
  .round,
  .possession,
  .moveHint {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 9px 15px;
    border-radius: 22px;
    background: var(--ink);
    color: white;
    font-weight: 950;
    box-shadow: 0 3px 0 #12394426;
  }
  .live :global(svg) {
    color: var(--pool);
  }
  .round {
    background: var(--paper);
    color: var(--ink);
  }
  .clockbox {
    position: absolute;
    top: max(7px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    flex-direction: column;
  }
  .clock {
    width: clamp(68px, 9.9vh, 100px);
    display: grid;
    place-items: center;
    filter: drop-shadow(0 3px 0 #12394440);
  }
  .clock > * {
    grid-area: 1/1;
  }
  .clock svg {
    width: 100%;
  }
  .clock strong {
    font: 400 clamp(28px, 4.5vh, 46px)/1 var(--display);
    color: var(--paper);
    font-variant-numeric: tabular-nums;
  }
  .danger strong {
    color: #ff9d61;
    font-size: clamp(22px, 3.8vh, 37px);
  }
  .possession {
    font-size: 15px;
    padding: 6px 13px;
    margin-top: 3px;
    white-space: nowrap;
  }
  .possession :global(svg) {
    color: #ff9a60;
  }
  .own .possession {
    background: #af2b10;
    color: white;
  }
  .own .possession :global(svg) {
    color: var(--yellow);
  }
  .announcement,
  .spectator {
    position: absolute;
    left: 50%;
    transform: translate(-50%, -50%);
    top: 44%;
    text-align: center;
    background: var(--ink);
    color: var(--paper);
    border: 3px solid var(--paper);
    box-shadow: 0 5px 0 #12394452;
    border-radius: 26px;
    min-width: 260px;
    padding: 20px 30px;
    font: 400 clamp(28px, 4vw, 55px)/1 var(--display);
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    font: 850 16px/1.3 var(--body);
    margin-top: 8px;
    color: var(--yellow);
  }
  .spectator {
    top: auto;
    bottom: var(--bottom);
    transform: translateX(-50%);
    font: 900 18px/1.3 var(--body);
    padding: 12px 15px;
    min-width: min(355px, 96vw);
  }
  .spectator .row {
    margin-top: 8px;
  }
  .spectator button {
    color: var(--ink);
    font-size: 15px;
    padding: 0 10px;
    flex: auto;
    min-height: 48px;
  }
  .moveHint {
    position: absolute;
    left: var(--edge);
    bottom: var(--bottom);
    font-size: 15px;
    gap: 9px;
  }
  .moveHint span {
    color: var(--pool);
    font-weight: 1000;
  }
  .skills {
    position: absolute;
    bottom: var(--bottom);
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: end;
    gap: 8px;
  }
  .skill {
    display: flex;
    flex-direction: column;
    gap: 4px;
    border: 0;
    box-shadow: none;
    background: none;
    padding: 0;
    min-width: 100px;
    touch-action: none;
    text-align: center;
  }
  .ability {
    position: relative;
    border-radius: 50%;
    background: var(--paper);
    width: 54px;
    height: 54px;
    display: grid;
    place-items: center;
    box-shadow:
      inset 0 -4px #c1d4ce,
      0 3px var(--ink);
    border: 3px solid var(--ink);
  }
  .dash .ability {
    width: 66px;
    height: 66px;
    background: var(--yellow);
    box-shadow:
      inset 0 -4px #e99f30,
      0 3px var(--ink);
  }
  .abilityName {
    border-radius: 20px;
    font: 950 14px/1.3 var(--body);
    background: var(--ink);
    color: #fff;
    padding: 3px 8px;
    margin-top: 1px;
  }
  kbd {
    font: inherit;
    color: var(--yellow);
    margin-left: 1px;
  }
  .charging .ability {
    background: conic-gradient(var(--pool) var(--charge), #416270 0);
    box-shadow: 0 3px var(--ink);
  }
  .charging .ability :global(svg) {
    visibility: hidden;
  }
  .ability b {
    position: absolute;
    display: grid;
    place-items: center;
    inset: 4px;
    border-radius: 50%;
    background: var(--ink);
    color: white;
    font: 400 21px var(--display);
  }
  .stickHint {
    display: none;
  }
  @media (max-width: 750px), (pointer: coarse), (max-height: 540px) {
    .matchInfo {
      gap: 5px;
      flex-direction: column;
      align-items: start;
    }
    .live,
    .round {
      font-size: 13px;
      padding: 6px 10px;
    }
    .skills {
      right: var(--edge);
      left: auto;
      bottom: var(--bottom);
      transform: none;
      width: 155px;
      height: 146px;
    }
    .skill {
      position: absolute;
      min-width: 54px;
    }
    .shield {
      left: 0;
      bottom: 0;
    }
    .dash {
      right: 0;
      bottom: 0;
    }
    .pulse {
      right: 8px;
      bottom: 82px;
    }
    .dash .ability {
      width: 74px;
      height: 74px;
    }
    .abilityName,
    .moveHint {
      display: none;
    }
    .stickHint {
      display: grid;
      place-items: center;
      width: 92px;
      height: 92px;
      border-radius: 50%;
      border: 3px dashed #12394480;
      background: #effffc63;
      position: absolute;
      left: calc(var(--edge) + 11px);
      bottom: calc(var(--bottom) + 17px);
    }
    .stickHint i {
      border-radius: 50%;
      width: 40px;
      height: 40px;
      background: #1239448c;
      border: 3px solid #fff5da;
    }
    :global(.stick:not([hidden]) ~ .hud) .stickHint {
      display: none;
    }
    .clock {
      width: 68px;
    }
    .possession {
      font-size: 13px;
    }
    .clock strong {
      font-size: 27px;
    }
    .danger strong {
      font-size: 22px;
    }
  }
  @media (max-height: 500px) {
    .clockbox {
      flex-direction: row;
      gap: 3px;
    }
    .clock {
      width: 56px;
    }
    .clock strong {
      font-size: 22px;
    }
    .danger strong {
      font-size: 18px;
    }
    .spectator {
      padding: 4px 12px;
      display: flex;
      align-items: center;
      font-size: 14px;
      gap: 10px;
      width: max-content;
    }
    .spectator .row {
      margin: 0;
    }
    .announcement {
      padding: 12px;
      top: 50%;
    }
  }
</style>
