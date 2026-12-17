<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { TICK_RATE, MAX_NICKNAME_LENGTH } from '@overload/shared';
  import type { MatchMessage, Ranking } from '@overload/shared';
  import type { Identity } from '../net/connection';
  import {
    connected,
    signIn,
    signOut,
    readProfile,
    observeAccount,
    observeLobby,
    observeRanking,
  } from '../net/social';
  import { Session } from '../game/session';
  import type { Hud } from '../game/session';
  import type { Reading } from '../game/telemetry';
  import Icon from './Icon.svelte';
  import Logo from './Logo.svelte';
  import GameHud from './Hud.svelte';
  import Engineering from './Engineering.svelte';
  import '@fontsource/lilita-one/latin.css';
  import '@fontsource-variable/nunito';
  import './style.css';

  type Dialog =
    'profile' | 'join' | 'settings' | 'help' | 'ranking' | 'invite' | 'menu' | 'account';
  type State = 'idle' | 'connecting' | 'online' | 'offline' | 'reconnecting';
  let { invitation = '', ranking = false }: { invitation?: string; ranking?: boolean } = $props();
  let canvas: HTMLCanvasElement,
    markers: HTMLDivElement,
    stick: HTMLDivElement,
    dialog: HTMLDialogElement;
  let session = $state.raw<Session>();
  let hud = $state.raw<Hud | null>(null);
  let status = $state<State>('idle');
  let graphics = $state<'loading' | 'ready' | 'lost' | 'failed'>('loading');
  let identity = $state.raw<Identity>();
  let lastRequest = $state.raw<MatchMessage>();
  let error = $state(''),
    notice = $state(''),
    code = $state(''),
    email = $state(''),
    accountMessage = $state('');
  let modal = $state<Dialog | null>(null);
  let nick = $state(''),
    skin = $state(0),
    nameDraft = $state(''),
    botCount = $state(5);
  let mute = $state(false),
    volume = $state(45),
    music = $state(80),
    effects = $state(80),
    reduced = $state(false),
    inspect = $state(false),
    lag = $state(0);
  let access = $state<string>();
  let accountReady = $state(!connected);
  let pendingInvitation = $state('');
  let presence = $state<number | null>(null);
  let stats = $state.raw<Reading>();
  let debug = $state({ colliders: false, authority: false, prediction: false, trail: false });
  let scores = $state.raw<Ranking | null>();
  let copyFailed = $state(false),
    copied = $state(false),
    timer: ReturnType<typeof setTimeout>;
  const webAudio = typeof AudioContext !== 'undefined';
  const skins = ['Bolt', 'Echo', 'Tank'];
  const solo = $derived(hud?.contestants.filter((p) => !p.bot).length === 1);
  const waiting = $derived(hud?.phase === 'waiting');
  const results = $derived(hud?.phase === 'podium');
  const home = $derived(!hud && status === 'idle');
  const inGame = $derived(!!hud && !waiting && !results);
  const me = $derived(identity?.selfId ?? '');
  const room = $derived(identity?.roomCode ?? '');
  const url = $derived(location.origin + '/room/' + room);
  const humans = $derived(hud?.contestants.filter((p) => !p.bot && p.connected).length ?? 0);
  const maxBots = $derived(Math.max(0, 8 - humans));
  const myResult = $derived(hud?.podium.find((p) => p.id === me));
  const ready = $derived(graphics === 'ready' && accountReady);

  const title = $derived(
    modal === 'menu'
      ? 'Game menu'
      : modal === 'join'
        ? 'Join room'
        : modal === 'ranking'
          ? 'Ranking'
          : modal === 'settings'
            ? 'Settings'
            : modal === 'profile'
              ? 'Your pilot'
              : modal === 'invite'
                ? 'Invite friends'
                : modal === 'account'
                  ? 'Player account'
                  : 'How to play',
  );

  function getValue(key: string, local = true) {
    try {
      return (local ? localStorage : sessionStorage).getItem('overload.' + key) ?? '';
    } catch {
      return '';
    }
  }
  function save(key: string, value: string, local = true) {
    try {
      (local ? localStorage : sessionStorage).setItem('overload.' + key, value);
    } catch {
      /* Storage is optional. */
    }
  }
  function savedLevel(key: string, fallback: number) {
    const level = Number(getValue(key) || fallback);
    return Number.isInteger(level) && level >= 0 && level <= 100 ? level : fallback;
  }
  function notify(message: string) {
    notice = message;
    clearTimeout(timer);
    timer = setTimeout(() => {
      notice = '';
    }, 1800);
  }
  function close() {
    modal = null;
    if (location.pathname === '/ranking') void goto(resolve('/'), { shallow: true, replace: true });
  }
  function show(page: Dialog) {
    nameDraft = nick;
    code = '';
    copied = copyFailed = false;
    accountMessage = '';
    modal = page;
    if (page === 'ranking' && home)
      void goto(resolve('/ranking'), { shallow: true, replace: true });
  }
  function toggleInspect() {
    inspect = !inspect;
  }
  function leave() {
    if (room) save('room.' + room, '', false);
    close();
    identity = undefined;
    error = notice = '';
    lag = 0;
    inspect = false;
    lastRequest = undefined;
    session?.leave();
    void goto(resolve('/'), { shallow: true, replace: true });
  }
  function join(
    mode: MatchMessage['mode'],
    roomCode?: string,
    resumeToken?: string,
    guest = false,
  ) {
    close();
    if (mode !== 'resume' && !roomCode) session?.audio.unlock();
    error = notice = '';
    copied = copyFailed = false;
    lag = 0;
    lastRequest = {
      v: 1,
      mode,
      nickname: nick,
      skin,
      roomCode,
      resumeToken,
      accessToken: guest ? undefined : access,
    };
    session?.connect(lastRequest);
  }
  function retry() {
    if (identity) join('resume', room, identity.resumeToken);
    else if (lastRequest) join(lastRequest.mode, lastRequest.roomCode, lastRequest.resumeToken);
  }
  function start() {
    if (hud?.public && !hud.host) {
      leave();
      join('play');
      return;
    }
    const previous = hud?.contestants.filter((p) => p.bot).length ?? 0;
    session?.change({ bots: Math.min(results ? previous : botCount, maxBots) });
  }
  function saveName() {
    if (!nameDraft.trim()) return;
    nick = nameDraft.trim();
    save('name', nick);
    if (waiting) session?.change({ nickname: nick, skin });
    close();
  }
  function selectPilot(step: number) {
    skin = (skin + step + skins.length) % skins.length;
    save('skin', String(skin));
    if (waiting) session?.change({ nickname: nick, skin });
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
      copyFailed = false;
    } catch {
      copyFailed = true;
      copied = false;
    }
  }
  async function account() {
    try {
      if (access) {
        await signOut();
        accountMessage = 'Signed out on this device.';
      } else {
        await signIn(email);
        accountMessage = 'Check your inbox for your sign-in link.';
      }
    } catch {
      accountMessage = 'Accounts are unavailable. You can still play as a guest.';
    }
  }

  onMount(() => {
    nick =
      getValue('name') ||
      ['Jet', 'Pico', 'Nova', 'Kite', 'Comet', 'Juno'][Math.floor(Math.random() * 6)] +
        String(Math.floor(10 + Math.random() * 90));
    skin = [1, 2].includes(Number(getValue('skin'))) ? Number(getValue('skin')) : 0;
    mute = getValue('mute') === '1';
    volume = savedLevel('volume', 45);
    music = savedLevel('music', 80);
    effects = savedLevel('effects', 80);
    reduced = getValue('motion')
      ? getValue('motion') === '1'
      : matchMedia('(prefers-reduced-motion:reduce)').matches;
    const controller = new AbortController();
    const signal = controller.signal;
    // Restore a returning player before accepting an invitation. A stalled
    // identity service must still leave a route into guest play.
    const authWait = connected
      ? setTimeout(() => {
          accountReady = true;
        }, 2200)
      : undefined;
    function accountLoaded() {
      clearTimeout(authWait);
      accountReady = true;
    }
    observeAccount(signal, (value) => {
      const shouldRestore = !!value && !access;
      access = value;
      if (shouldRestore)
        void readProfile()
          .then((profile) => {
            if (!signal.aborted && profile && home && !modal) {
              nick = profile.nickname;
              skin = profile.skin;
            }
          })
          .catch(() => {
            /* Keep the local pilot if profiles are offline. */
          })
          .finally(accountLoaded);
      else accountLoaded();
    });
    const engine = (session = new Session(canvas, markers, stick, {
      status: (s, e) => {
        status = s;
        error = e ?? '';
      },
      joined: (who) => {
        identity = who;
        save('room.' + who.roomCode, who.resumeToken, false);
        void goto(resolve('/room/[code]', { code: who.roomCode }), {
          shallow: true,
          replace: true,
        });
      },
      hud: (value) => {
        if (hud?.phase !== value?.phase) {
          if (value?.phase === 'countdown' || value?.phase === 'podium') {
            close();
            (document.activeElement as HTMLElement | null)?.blur();
          }
          if (value?.phase === 'waiting') botCount = 5;
        }
        hud = value;
      },
      notice: notify,
      stats: (value) => {
        stats = value;
      },
      graphics: (g) => {
        graphics = g;
      },
    }));
    function unlock() {
      engine.audio.unlock();
    }
    window.addEventListener('pointerdown', unlock, { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        unlock();
        if (e.repeat || e.target instanceof HTMLInputElement) return;
        if (e.code === 'Escape') {
          if (modal) return;
          if (inspect) inspect = false;
          else if (inGame) show('menu');
        }
        if (
          !modal &&
          (e.code === 'F3' || e.code === 'Backquote' || (e.shiftKey && e.code === 'KeyI'))
        ) {
          e.preventDefault();
          toggleInspect();
        }
      },
      { signal },
    );
    const legacy = /^#[a-zA-Z0-9]{4}$/.test(location.hash) ? location.hash.slice(1) : '';
    const incoming = (invitation || legacy).toUpperCase();
    if (incoming) {
      if (/^[A-Z0-9]{4}$/.test(incoming)) {
        pendingInvitation = incoming;
      } else {
        show('join');
        notice = 'Use the four characters on the room screen.';
      }
    } else if (ranking) show('ranking');
    return () => {
      controller.abort();
      engine.dispose();
      clearTimeout(timer);
      clearTimeout(authWait);
    };
  });
  $effect(() => {
    if (ready && pendingInvitation && session) {
      const incoming = pendingInvitation;
      pendingInvitation = '';
      untrack(() => {
        const token = getValue('room.' + incoming, false);
        if (token) join('resume', incoming, token);
        else join('join', incoming);
      });
    }
  });
  $effect(() => {
    if (!session) return;
    session.audio.level(mute ? 0 : volume / 100, music / 100, effects / 100);
    save('volume', String(volume));
    save('music', String(music));
    save('effects', String(effects));
    save('mute', mute ? '1' : '0');
  });
  $effect(() => {
    if (!session) return;
    session.reducedMotion = reduced;
    save('motion', reduced ? '1' : '0');
    session.skin = skin;
    session.blocked = !!modal || !ready;
    session.debug = inspect
      ? debug
      : { colliders: false, authority: false, prediction: false, trail: false };
    session.setDelay(lag);
  });
  $effect(() => {
    if (!dialog) return;
    if (modal && !dialog.open) dialog.showModal();
    if (!modal && dialog.open) dialog.close();
  });
  $effect(() => {
    if (modal !== 'ranking') return;
    const controller = new AbortController();
    scores = undefined;
    observeRanking(controller.signal, (value) => {
      scores = value;
    });
    return () => controller.abort();
  });
  $effect(() => {
    if (!waiting || !access || !room) return;
    const controller = new AbortController();
    void observeLobby(room, controller.signal, (count) => {
      presence = count;
    });
    return () => {
      controller.abort();
      presence = null;
    };
  });
</script>

{#snippet mixLevel(label: string, level: number, change: (value: number) => void)}
  <label class="mixLevel">
    {label}
    <input
      type="range"
      min="0"
      max="100"
      value={level}
      aria-label={label}
      aria-valuetext="{level}%"
      style:--level="{level}%"
      oninput={(e) => change(e.currentTarget.valueAsNumber)}
    />
    <span aria-hidden="true">{level}%</span>
  </label>
{/snippet}

{#snippet switcher()}
  <div class="switcher">
    <button class="quiet" aria-label="Previous appearance" onclick={() => selectPilot(-1)}
      ><Icon name="left" /></button
    >
    <strong>{skins[skin]}</strong>
    <button class="quiet" aria-label="Next appearance" onclick={() => selectPilot(1)}
      ><Icon name="right" /></button
    >
  </div>
{/snippet}

{#snippet invitationControls()}
  <div class="row invite">
    <span>Room <strong data-testid="room-code">{room}</strong></span>
    <button onclick={copy}
      ><Icon name="copy" size={19} /><span aria-live="polite"
        >{copied ? 'Copied!' : 'Copy link'}</span
      ></button
    >
  </div>
  {#if copyFailed}<label
      >Copy this link<input readonly value={url} onfocus={(e) => e.currentTarget.select()} /></label
    >{/if}
{/snippet}

<main class:arena={inGame} class:reduced>
  <canvas
    bind:this={canvas}
    style:opacity={graphics === 'loading' ? 0 : 1}
    aria-label="Floating power station arena"
  ></canvas>
  <div class="labels" bind:this={markers} aria-hidden="true"></div>
  <div class="stick" bind:this={stick} hidden aria-hidden="true"><div></div></div>

  {#if home || waiting || results}
    <div class="mist" class:lobby={waiting || results}></div>
    <div class="tools">
      <button
        class="roundBtn"
        aria-label={mute ? 'Enable sound' : 'Mute sound'}
        onclick={() => (mute = !mute)}><Icon name={mute ? 'mute' : 'sound'} /></button
      >
      <button class="roundBtn" aria-label="Settings" onclick={() => show('settings')}
        ><Icon name="settings" /></button
      >
    </div>
  {/if}
  {#if home}
    <button class="profile" onclick={() => show('profile')} aria-label={'Edit pilot ' + nick}
      ><Icon name="pilot" size={25} /><span>{nick}</span><Icon name="edit" size={16} /></button
    >
    <section class="start">
      <h1><Logo /></h1>
      <p class="tagline">Pass the core before it blows.</p>
      <div class="actions">
        <button class="primary play" disabled={!ready} onclick={() => join('play')}
          ><Icon name="play" size={32} />{ready ? 'Play now' : 'Loading arena…'}</button
        >
        <div class="pair">
          <button onclick={() => join('create')} disabled={!ready}
            ><Icon name="add" />Create room</button
          >
          <button onclick={() => show('join')} disabled={!ready}
            ><Icon name="join" />Join room</button
          >
        </div>
        <button class="quiet help" onclick={() => show('help')}
          ><Icon name="help" size={21} />How to play</button
        >
      </div>
    </section>
    <nav class="utility">
      <button class="subtle" onclick={() => show('ranking')}
        ><Icon name="rank" size={20} />Ranking</button
      >
      <button class="subtle" onclick={toggleInspect}
        ><Icon name="graph" size={21} />Engineering view</button
      >
    </nav>
  {:else if hud && waiting}
    <section class="sheet lobbySheet">
      <div class="row">
        <h2>Private room</h2>
        <button class="quiet" aria-label="Leave" onclick={leave}><Icon name="leave" /></button>
      </div>
      {@render invitationControls()}
      <div class="row pilotStrip">
        <button class="quiet" onclick={() => show('profile')}
          ><Icon name="pilot" /><span>{nick}</span><Icon name="edit" size={16} /></button
        >{@render switcher()}
      </div>
      <div class="row">
        <h3>Pilots · {hud.contestants.length}/8</h3>
        {#if presence !== null}<small>{presence} accounts online</small>{/if}
      </div>
      <ul class="pilots">
        {#each hud.contestants as p (p.id)}
          <li>
            <i class={'avatar c' + p.colorIndex}></i><span>{p.nickname}</span>{#if !p.connected}
              · Away{:else if p.id === me}
              · You{/if}
          </li>
        {/each}
      </ul>
      {#if hud.host}
        <div class="row">
          <label for="bot-count">Bots</label><select
            id="bot-count"
            value={Math.min(botCount, maxBots)}
            onchange={(e) => (botCount = Number(e.currentTarget.value))}
          >
            {#each Array.from({ length: maxBots + 1 }, (_, i) => i) as i (i)}<option value={i}
                >{i}</option
              >{/each}
          </select>
        </div>
        {#if humans + botCount < 2}<small>Invite another pilot or add a bot to start.</small>{/if}
        <button class="primary" disabled={!ready || humans + botCount < 2} onclick={start}
          ><Icon name="play" />Start match</button
        >
      {:else}<p class="tip" role="status">Waiting for the host to start</p>{/if}
    </section>
  {:else if hud && results}
    <section class="sheet resultSheet">
      <div class="row">
        <h2>
          {myResult?.place === 1
            ? 'You won!'
            : myResult
              ? 'You finished #' + myResult.place
              : 'Match over'}
        </h2>
        <Icon name="rank" size={34} />
      </div>
      <div class="winner"><Icon name="pilot" size={25} />{hud.podium[0]?.nickname} wins!</div>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users scroll the table in landscape.) -->
      <div class="standings" role="region" aria-label="Final standings" tabindex="0">
        <table>
          <thead
            ><tr
              ><th scope="col">Pilot</th><th scope="col">Survived</th><th scope="col">Passes</th
              ></tr
            ></thead
          >
          <tbody>
            {#each hud.podium as p (p.id)}
              <tr class:highlight={p.id === me}
                ><td
                  ><b>{p.place}</b> <span>{p.nickname}</span>
                  {p.bot ? 'BOT' : p.id === me ? 'YOU' : p.abandoned ? 'LEFT' : ''}</td
                ><td>{(p.survivalTicks / TICK_RATE).toFixed(1)} s</td><td>{p.transfers}</td></tr
              >
            {/each}
          </tbody>
        </table>
      </div>
      {#if hud.host || hud.public}
        <button class="primary" onclick={start}><Icon name="again" />Play again</button>
      {:else}
        <p class="tip">Ready for the host’s next match</p>
      {/if}
      <div class="pair">
        <button
          onclick={() => {
            if (hud?.public) {
              leave();
              join('create');
            } else show('invite');
          }}><Icon name="copy" size={18} />Invite friends</button
        >
        <button onclick={leave}><Icon name="leave" size={18} />Leave</button>
      </div>
    </section>
  {:else if hud}
    <GameHud
      {hud}
      self={me}
      trigger={(kind) => session?.action(kind)}
      watch={() => session?.watchNext()}
      {leave}
      inspect={toggleInspect}
      settings={() => show('menu')}
    />
  {/if}

  {#if inspect}
    <Engineering data={stats} bind:debug close={toggleInspect} solo={!!solo} bind:lag />
  {/if}
  {#if notice && !modal}<div role="status" class="toast">{notice}</div>{/if}
  {#if graphics === 'failed' || graphics === 'lost'}
    <section class="blocking">
      <h2>{graphics === 'lost' ? 'Graphics paused' : 'WebGL 2 required'}</h2>
      <p>
        {graphics === 'lost'
          ? 'Waiting for your graphics device to reconnect.'
          : 'Enable hardware acceleration or use a browser with WebGL 2 support. Reload to try again.'}
      </p>
      <button class="primary" onclick={() => location.reload()}>Reload</button>
    </section>
  {:else if status === 'offline'}
    <section class="blocking">
      <h2>Can’t join</h2>
      <p role="alert">{error}</p>
      <div class="pair">
        <button class="primary" onclick={retry}>Retry</button><button onclick={leave}>Leave</button>
      </div>
      {#if lastRequest?.accessToken && lastRequest.mode !== 'resume'}<button
          onclick={() => {
            if (lastRequest) join(lastRequest.mode, lastRequest.roomCode, undefined, true);
          }}>Play as a guest</button
        >{/if}
      {#if room || lastRequest?.roomCode}<button
          class="quiet"
          onclick={() => {
            const target = room || lastRequest?.roomCode;
            leave();
            join('join', target);
          }}>Join as a new pilot</button
        >{/if}
    </section>
  {:else if status === 'connecting' || status === 'reconnecting' || (status === 'online' && !hud)}
    <section class="blocking">
      <h2 role="status">{status === 'reconnecting' ? 'Reconnecting…' : 'Joining arena…'}</h2>
      <button onclick={leave}>Cancel</button>
    </section>
  {/if}

  <dialog
    bind:this={dialog}
    class:soundMenu={modal === 'menu' || modal === 'settings'}
    aria-labelledby="panelTitle"
    oncancel={close}
  >
    <div class="row">
      <h2 id="panelTitle">{title}</h2>
      <button class="quiet" aria-label="Close" onclick={close}><Icon name="close" /></button>
    </div>
    {#if modal === 'join'}
      <form
        onsubmit={(e) => {
          e.preventDefault();
          join('join', code.toUpperCase());
        }}
      >
        <label
          >Room code<input
            class="code"
            bind:value={code}
            placeholder="ABCD"
            autocapitalize="characters"
            pattern={'[a-zA-Z0-9]{4}'}
            required
            maxlength="4"
            autocomplete="off"
          /></label
        >
        <button class="primary" disabled={code.length !== 4}>Join room</button>
      </form>
    {:else if modal === 'help'}
      <p>
        Touch another pilot to pass the core. The timer keeps running. Whoever holds it at zero is
        out. Be the last pilot standing.
      </p>
      <ul class="instructions">
        <li>
          <Icon name="pilot" /><span><b>Move</b> with WASD, arrows or a left thumb drag.</span>
        </li>
        <li><Icon name="dash" /><span><b>Dash · Space</b> Boost forward every 3 seconds.</span></li>
        <li>
          <Icon name="shield" /><span
            ><b>Shield · Q</b> Block catches for 1 second. You keep any core you already have.</span
          >
        </li>
        <li><Icon name="pulse" /><span><b>Pulse · E</b> Push nearby pilots away.</span></li>
      </ul>
      <p>
        On touchscreens, tap the matching icons. Watch the yellow barrier and the shrinking edge.
      </p>
      <button class="primary" onclick={close}>Got it</button>
    {:else if modal === 'menu' || modal === 'settings'}
      <div class="mix" class:muted={mute}>
        {#if !webAudio}<p role="status">
            This browser has no Web Audio. The game will run silently.
          </p>{/if}
        {#if inGame}<p>The match continues while this menu is open.</p>{/if}
        <label class="row">
          <Icon name={mute ? 'mute' : 'sound'} /> Sound
          <span aria-hidden="true">{mute ? 'Off' : 'On'}</span>
          <input
            type="checkbox"
            aria-label="Sound"
            checked={!mute}
            onchange={(e) => (mute = !e.currentTarget.checked)}
          />
        </label>
        {@render mixLevel('Master volume', volume, (v) => (volume = v))}
        {@render mixLevel('Music', music, (v) => (music = v))}
        {@render mixLevel('Effects', effects, (v) => (effects = v))}
      </div>
      <div class="soundChoices">
        <label class="row">Reduce motion<input type="checkbox" bind:checked={reduced} /></label>
        {#if inGame}
          <button
            onclick={() => {
              close();
              toggleInspect();
            }}><Icon name="graph" />Engineering view</button
          >
          <button onclick={leave}><Icon name="leave" />Leave</button>
        {/if}
        <button class="primary" onclick={close}>{inGame ? 'Resume' : 'Done'}</button>
      </div>
    {:else if modal === 'profile'}
      <form
        onsubmit={(e) => {
          e.preventDefault();
          saveName();
        }}
      >
        <label
          >Pilot name<input
            bind:value={nameDraft}
            required
            maxlength={MAX_NICKNAME_LENGTH}
            autocomplete="off"
          /></label
        >
        <div class="row">Appearance {@render switcher()}</div>
        <button class="primary" disabled={!nameDraft.trim()}>Save</button>
      </form>
      {#if connected && home}<button class="quiet" onclick={() => show('account')}
          >{access ? 'Manage account' : 'Sign in'}</button
        >{/if}
    {:else if modal === 'account'}
      <form
        onsubmit={(e) => {
          e.preventDefault();
          void account();
        }}
      >
        {#if !access}<label
            >Email<input type="email" required bind:value={email} autocomplete="email" /></label
          >{/if}
        <button class="primary">{access ? 'Sign out' : 'Email a sign-in link'}</button>
        <p aria-live="polite">{accountMessage}</p>
      </form>
    {:else if modal === 'invite'}
      {@render invitationControls()}
    {:else if modal === 'ranking'}
      {#if scores}
        <p>
          {scores.persistent
            ? 'Competitive wins in signed-in, human-only matches.'
            : 'Practice included. Scores reset when this server restarts.'}
        </p>
        {#if scores.entries.length}
          <table>
            <thead><tr><th>Pilot</th><th>Wins</th><th>Matches</th></tr></thead>
            <tbody
              >{#each scores.entries as p, i}<tr
                  ><td>{i + 1}. {p.nickname}</td><td>{p.wins}</td><td>{p.matches}</td></tr
                >{/each}</tbody
            >
          </table>
        {:else}<p>Finish a match to get on the board.</p>{/if}
      {:else if scores === null}<p>Ranking is unavailable. You can still play.</p>{:else}<p>
          Loading scores…
        </p>{/if}
    {/if}
  </dialog>
</main>
