<script lang="ts">
  import { INTERP_DELAY_MS, TICK_RATE, SNAPSHOT_RATE } from '@overload/shared';
  import type { Reading } from '../game/telemetry';
  import type { RenderView } from '../render/model';
  import Icon from './Icon.svelte';
  let {
    data,
    debug = $bindable(),
    close,
    solo,
    lag = $bindable(),
  }: {
    data?: Reading;
    debug: RenderView['debug'];
    close: () => void;
    solo: boolean;
    lag: number;
  } = $props();
  function n(value: number | null | undefined, unit = '', digits = 1) {
    return value == null ? '—' : value.toFixed(digits) + unit;
  }
  const dev = import.meta.env.DEV;
  let compact = $state(matchMedia('(max-aspect-ratio:9/10), (max-height:540px)').matches);
</script>

<aside class="tech" class:compact aria-label="Engineering view">
  <div class="row">
    <h2>Engineering view</h2>
    <button
      aria-label={compact ? 'Expand metrics' : 'Collapse metrics'}
      class="quiet"
      onclick={() => (compact = !compact)}><Icon name={compact ? 'add' : 'minus'} /></button
    >
    <button aria-label="Close Engineering view" class="quiet" onclick={close}
      ><Icon name="close" /></button
    >
  </div>
  {#if compact}
    <div class="summary">
      {n(data?.fps, ' FPS')} · {n(data?.rtt, ' ms')} RTT · {n(data?.tickRate, ' Hz')}
    </div>
    <small
      >Last second · {n(data?.snapshots, '', 0)} snapshots · {data?.pending ?? '—'} pending</small
    >
  {:else}
    <p>Client prediction moves your pilot immediately while the server checks each command.</p>
    <dl>
      <dt>RTT · variation</dt>
      <dd>{n(data?.rtt, ' ms')} · {n(data?.jitter, ' ms')}</dd>
      <dt>Server · target</dt>
      <dd>{n(data?.tickRate, ' Hz')} · {TICK_RATE} Hz</dd>
      <dt>Snapshots · target</dt>
      <dd>{n(data?.snapshots, '/s', 0)} · {SNAPSHOT_RATE}/s</dd>
      <dt>Interpolation · buffer</dt>
      <dd>{INTERP_DELAY_MS} ms · {data?.buffer ?? 0}</dd>
      <dt>Prediction error</dt>
      <dd>{n(data?.error, ' u', 2)}</dd>
      <dt>Pending · fixes / 5 s</dt>
      <dd>{data?.pending ?? '—'} · {data?.corrections ?? '—'}</dd>
      <dt>Last correction</dt>
      <dd>{n(data?.latest, ' u', 2)}</dd>
      <dt>Scene FPS</dt>
      <dd>{n(data?.fps)}</dd>
      <dt>Frame avg · p95</dt>
      <dd>{n(data?.average, ' ms')} · {n(data?.p95, ' ms')}</dd>
      <dt>Calls · triangles</dt>
      <dd>{data?.calls ?? '—'} · {data?.triangles.toLocaleString('en-US') ?? '—'}</dd>
      <dt>Pixels · DPR</dt>
      <dd>{data ? data.width + ' × ' + data.height : '—'} · {n(data?.dpr, '', 2)}</dd>
      <dt>Objects · geo · maps</dt>
      <dd>{data?.objects ?? '—'} · {data?.geometries ?? '—'} · {data?.textures ?? '—'}</dd>
    </dl>
    <p>
      Rates over 1 s. Frames over {n(data?.window, ' ms', 0)}. Variation uses up to 10 pings. Error
      compares the same input in world units. — means no sample.
    </p>
    <div class="checks">
      <label><input type="checkbox" bind:checked={debug.colliders} />Bounds & walls</label>
      <label><input type="checkbox" bind:checked={debug.authority} />Last received</label>
      <label><input type="checkbox" bind:checked={debug.prediction} />Predicted</label>
      <label><input type="checkbox" bind:checked={debug.trail} />Corrections</label>
    </div>
    {#if dev && solo}
      <label
        >Added training RTT <select bind:value={lag}
          ><option value={0}>0 ms</option><option value={80}>80 ms</option><option value={160}
            >160 ms</option
          ></select
        ></label
      >
    {/if}
  {/if}
</aside>

<style>
  .tech {
    position: absolute;
    z-index: 12;
    left: var(--edge);
    top: calc(var(--top) + 76px);
    width: min(354px, 100vw - 2 * var(--edge));
    max-height: calc(100dvh - var(--top) - 110px);
    overflow: auto;
    padding: 12px 17px 16px;
    color: white;
    background: #10333ff5;
    border-radius: 20px;
    border: 2px solid #fff5da;
    box-shadow: 0 6px 14px #082c4240;
    font:
      750 14px/1.45 'Nunito Variable',
      sans-serif;
    pointer-events: auto;
    user-select: text;
  }
  h2 {
    font-size: 21px;
  }
  .summary {
    font-weight: 1000;
    color: #ffdf79;
    font-size: 15px;
  }
  .tech .row {
    position: sticky;
    top: 0;
    background: #10333f;
    border-radius: 10px;
  }
  .tech.compact {
    padding: 6px 14px 12px;
  }
  .tech small {
    font-size: 13px;
  }
  .tech .quiet {
    min-height: 48px;
    min-width: 48px;
  }
  .tech:focus-within {
    outline-color: white;
  }
  @media (max-width: 415px), (max-height: 550px) {
    h2 {
      font-size: 18px;
    }
    .tech .row {
      gap: 0;
    }
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    margin: 9px 0;
    row-gap: 3px;
  }
  dd {
    text-align: right;
    margin: 0;
    color: #ffdf79;
    font-variant-numeric: tabular-nums;
  }
  p {
    font-size: 13px;
    line-height: 1.3;
    color: #d4ebed;
    margin: 6px 0;
  }
  select {
    color: #123944;
  }
  .checks {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  label {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 37px;
    cursor: pointer;
  }
  input {
    accent-color: var(--yellow);
    width: 17px;
    height: 17px;
  }
  label:nth-child(2) {
    color: #ff95c6;
  }
  label:nth-child(3) {
    color: #50eadd;
  }
  label:nth-child(4) {
    color: #ffcd3a;
  }
  @media (max-height: 550px) {
    .tech {
      top: 8px;
      max-height: calc(100dvh - 16px);
      width: min(41vw, 340px);
      font-size: 12px;
      padding: 6px 10px;
    }
  }
  @media (max-aspect-ratio: 9/10) {
    .tech {
      max-height: 37dvh;
      top: calc(var(--top) + 98px);
      font-size: 13px;
    }
  }
</style>
