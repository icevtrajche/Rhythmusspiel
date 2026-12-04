<script lang="ts">
  import { onMount } from 'svelte';
  import { fly } from 'svelte/transition';
  import { audio } from '../audio';
  import { modInfo, scoreMultiplier } from '../game/mods';
  import { DIFFICULTY_COLORS } from '../game/skin';
  import { jacketSvg } from '../jacket';
  import { getChart, getSpec } from '../library';
  import { Room } from '../online/room';
  import type { RoomSnapshot } from '../online/room';
  import { makeRoomCode, normalizeRoomCode } from '../online/roomLogic';
  import type { MemberMeta, RoomSettings } from '../online/roomLogic';
  import { currentUser, onlineConfigured, onUserChange, signInWithGitHub, signOut } from '../online/supabase';
  import type { OnlineUser } from '../online/supabase';

  let {
    room,
    defaults,
    inviteCode,
    onRoom,
    onPickSong,
    onBack,
  }: {
    room: Room | null;
    /** Song, difficulty and mods to start a new room with. */
    defaults: RoomSettings;
    /** Code from an invite link, joined right after login. */
    inviteCode: string | null;
    onRoom: (room: Room | null) => void;
    onPickSong: () => void;
    onBack: () => void;
  } = $props();

  let user = $state<OnlineUser | null>(null);
  let checking = $state(onlineConfigured);
  let busy = $state(false);
  let error = $state('');
  let codeInput = $state('');
  let snap = $state.raw<RoomSnapshot | null>(null);
  let copied = $state(false);

  const STATUS_LABEL: Record<string, string> = {
    lobby: '',
    loading: 'LOADING',
    playing: 'PLAYING',
    results: 'RESULTS',
  };

  const spec = $derived(snap?.settings ? getSpec(snap.settings.songId) : null);
  const level = $derived(snap?.settings ? getChart(snap.settings.songId, snap.settings.difficulty).level : 0);
  const others = $derived(snap ? snap.members.filter((m) => m.id !== snap!.me.id) : []);
  const meMember = $derived(snap?.members.find((m) => m.id === snap!.me.id) ?? null);
  const everyoneReady = $derived(others.filter((m) => m.status === 'lobby').every((m) => m.ready));
  const readyCount = $derived(others.filter((m) => m.ready).length);
  const roundBusy = $derived(!!snap && snap.hostStatus !== null && snap.hostStatus !== 'lobby' && !snap.isHost);
  const finished = $derived(!!snap && snap.standings.length > 0 && snap.standings.every((s) => s.final || s.left));

  $effect(() => {
    const r = room;
    if (!r) {
      snap = null;
      return;
    }
    return r.subscribe((s) => (snap = s));
  });

  onMount(() => {
    if (!onlineConfigured) return;
    let off: (() => void) | null = null;
    let alive = true;
    void (async () => {
      try {
        user = await currentUser();
        off = await onUserChange((u) => (user = u));
        if (!alive) off();
        if (user && inviteCode && !room) await join(inviteCode);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      } finally {
        checking = false;
      }
    })();
    return () => {
      alive = false;
      off?.();
    };
  });

  async function login() {
    busy = true;
    error = '';
    try {
      await signInWithGitHub(); // navigates away to GitHub
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      busy = false;
    }
  }

  async function logout() {
    if (room) await leave();
    await signOut();
    user = null;
  }

  async function join(code: string) {
    if (!user || busy) return;
    busy = true;
    error = '';
    try {
      const r = await Room.join(code, user, defaults);
      onRoom(r);
      const url = new URL(location.href);
      url.searchParams.set('room', code);
      history.replaceState(null, '', url);
      audio.playSfx('select', 0.6);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  function create() {
    void join(makeRoomCode());
  }

  function submitCode(e: SubmitEvent) {
    e.preventDefault();
    const code = normalizeRoomCode(codeInput);
    if (!code) {
      error = 'Room codes are 5 letters/numbers, like K7QXM.';
      return;
    }
    void join(code);
  }

  async function leave() {
    const r = room;
    onRoom(null);
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url);
    await r?.leave();
  }

  function inviteLink(code: string): string {
    const url = new URL(location.href);
    url.hash = '';
    url.search = '';
    url.searchParams.set('room', code);
    return url.toString();
  }

  async function copyInvite() {
    if (!snap) return;
    try {
      await navigator.clipboard.writeText(inviteLink(snap.code));
      copied = true;
      setTimeout(() => (copied = false), 1600);
    } catch {
      error = `Copy this link: ${inviteLink(snap.code)}`;
    }
  }

  function toggleReady() {
    if (!room || !meMember) return;
    audio.playSfx(meMember.ready ? 'back' : 'select', 0.6);
    void room.setReady(!meMember.ready);
  }

  function start() {
    if (!room) return;
    audio.playSfx('select', 0.8);
    void room.start();
  }

  function statusOf(m: MemberMeta): string {
    if (m.status !== 'lobby') return STATUS_LABEL[m.status];
    if (snap && m.id === snap.hostId) return 'HOST';
    return m.ready ? 'READY' : 'NOT READY';
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      audio.playSfx('back', 0.5);
      if (room) void leave();
      else onBack();
    }
  }
</script>

<svelte:window onkeydown={onKey} onpointerdown={() => void audio.unlock()} />

<div class="online arcade-bg">
  <header>
    <button class="back" onclick={() => (room ? void leave() : onBack())}>◀ {room ? 'LEAVE ROOM' : 'TITLE'}</button>
    <div class="skew-chip heading"><span>ONLINE VERSUS</span></div>
    <div class="header-right">
      {#if user}
        <span class="me">
          {#if user.avatar}<img src={user.avatar} alt="" />{/if}
          {user.name}
        </span>
        <button class="btn small" onclick={logout}>LOG OUT</button>
      {/if}
    </div>
  </header>

  <div class="body">
    {#if !onlineConfigured}
      <div class="card panel" in:fly={{ y: 20, duration: 250 }}>
        <h2>Online play isn’t switched on yet</h2>
        <p>
          This copy of BEATDROP has no multiplayer server connected. The owner adds a free Supabase project
          (see “Online multiplayer” in the README) and it lights up here. Single player works as normal.
        </p>
        <button class="btn" onclick={onBack}>BACK</button>
      </div>
    {:else if checking}
      <div class="card panel"><p class="dim">Connecting…</p></div>
    {:else if !user}
      <div class="card panel" in:fly={{ y: 20, duration: 250 }}>
        <h2>Sign in to play online</h2>
        <p>Log in with your GitHub account, then create a room and send the code (or invite link) to your friends.</p>
        {#if inviteCode}<p class="invite">You were invited to room <b>{inviteCode}</b>.</p>{/if}
        <button class="btn primary github" onclick={login} disabled={busy}>
          <svg viewBox="0 0 16 16" aria-hidden="true"
            ><path
              fill="currentColor"
              d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
            /></svg
          >
          {busy ? 'OPENING GITHUB…' : 'LOGIN WITH GITHUB'}
        </button>
      </div>
    {:else if !room || !snap}
      <div class="card panel join" in:fly={{ y: 20, duration: 250 }}>
        <h2>Start or join a room</h2>
        <button class="btn primary big" onclick={create} disabled={busy}>CREATE ROOM</button>
        <div class="or">or join with a code</div>
        <form onsubmit={submitCode}>
          <input
            bind:value={codeInput}
            placeholder="K7QXM"
            maxlength="7"
            autocomplete="off"
            spellcheck="false"
            aria-label="Room code"
          />
          <button class="btn" type="submit" disabled={busy}>JOIN</button>
        </form>
      </div>
    {:else}
      <div class="room" in:fly={{ y: 20, duration: 250 }}>
        <section class="left">
          <div class="code panel">
            <small>ROOM CODE</small>
            <div class="code-value">{snap.code}</div>
            <button class="btn small" onclick={copyInvite}>{copied ? 'LINK COPIED ✓' : 'COPY INVITE LINK'}</button>
            {#if !snap.connected}<div class="warn">Reconnecting…</div>{/if}
          </div>

          {#if spec && snap.settings}
            <div class="song panel">
              <div class="jacket">{@html jacketSvg(spec, false)}</div>
              <div class="song-info">
                <small>{snap.isHost ? 'YOUR PICK' : 'HOST’S PICK'}</small>
                <h3>{spec.title}</h3>
                <div class="dim">{spec.artist} · {spec.bpm} BPM</div>
                <div class="tags">
                  <span class="diff" style:--dc={DIFFICULTY_COLORS[snap.settings.difficulty]}>
                    {snap.settings.difficulty.toUpperCase()} <b>{level}</b>
                  </span>
                  {#each snap.settings.mods as m}
                    <span class="mod" style:--mc={modInfo(m).color}>{m}</span>
                  {/each}
                  {#if snap.settings.mods.length}<span class="dim">×{scoreMultiplier(snap.settings.mods).toFixed(2)}</span>{/if}
                </div>
                {#if snap.isHost && snap.phase === 'lobby'}
                  <button class="btn small" onclick={onPickSong}>CHANGE SONG</button>
                {/if}
              </div>
            </div>
          {/if}
        </section>

        <section class="right">
          <div class="players panel">
            <h3>PLAYERS <span class="dim">{snap.members.length}</span></h3>
            <ul>
              {#each snap.members as m (m.id)}
                <li class:you={m.id === snap.me.id}>
                  {#if m.avatar}<img src={m.avatar} alt="" />{:else}<span class="ph"></span>{/if}
                  <span class="name">{m.name}{m.id === snap.me.id ? ' (you)' : ''}</span>
                  <span
                    class="status"
                    class:ready={m.ready || m.id === snap.hostId}
                    class:host={m.id === snap.hostId && m.status === 'lobby'}>{statusOf(m)}</span
                  >
                </li>
              {/each}
            </ul>
            {#if snap.members.length === 1}
              <p class="dim hint">Send the code or invite link to a friend. You can also start alone to try it out.</p>
            {/if}
          </div>

          {#if snap.standings.length}
            <div class="standings panel">
              <h3>ROUND {snap.round} {finished ? 'RESULTS' : '— LIVE'}</h3>
              <ol>
                {#each snap.standings as s (s.id)}
                  <li class:winner={finished && s.place === 1 && !s.failed} class:out={s.failed || s.left}>
                    <b class="place">{finished && s.place === 1 && !s.failed ? '👑' : s.place}</b>
                    <span class="name">{s.name}</span>
                    <span class="acc">{s.accuracy.toFixed(2)}%</span>
                    <span class="score">{s.score.toLocaleString('en-US')}</span>
                    <span class="tag">
                      {#if s.left}LEFT{:else if s.final}{s.failed ? 'FAILED' : s.final.grade}{:else}{Math.round(s.progress * 100)}%{/if}
                    </span>
                  </li>
                {/each}
              </ol>
            </div>
          {/if}

          <div class="actions">
            {#if snap.isHost}
              <button class="btn go big" onclick={start} disabled={!everyoneReady || snap.phase !== 'lobby' || !snap.settings}>
                {everyoneReady ? 'START ROUND ▶' : `WAITING… ${readyCount}/${others.length} READY`}
              </button>
              {#if !everyoneReady}
                <button class="btn small" onclick={start} disabled={snap.phase !== 'lobby'}>START ANYWAY</button>
              {/if}
            {:else if roundBusy}
              <div class="dim">A round is in progress — you’ll join the next one.</div>
            {:else}
              <button class="btn big" class:primary={!meMember?.ready} onclick={toggleReady}>
                {meMember?.ready ? 'READY ✓ (click to cancel)' : 'READY UP'}
              </button>
            {/if}
          </div>
        </section>
      </div>
    {/if}

    {#if error}<div class="error">{error}</div>{/if}
  </div>
</div>

<style>
  .online {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  header {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 18px;
  }
  .back {
    font: italic 900 14px var(--font-display);
    color: var(--dim);
  }
  .back:hover {
    color: #fff;
  }
  .heading {
    font: italic 900 20px var(--font-display);
    letter-spacing: 3px;
  }
  .header-right {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .me {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 700;
  }
  .me img,
  li img,
  .ph {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    flex: 0 0 auto;
  }
  .ph {
    background: linear-gradient(135deg, var(--cyan), var(--pink));
  }
  .body {
    position: relative;
    z-index: 1;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 10px 18px 24px;
  }
  .card {
    width: min(480px, 94vw);
    padding: 26px 28px;
    text-align: center;
  }
  .card h2 {
    margin: 0 0 10px;
    font: italic 900 24px var(--font-display);
  }
  .card p {
    color: var(--dim);
    line-height: 1.5;
  }
  .invite b {
    color: var(--yellow);
    font-family: var(--font-mono);
  }
  .github {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    margin-top: 8px;
  }
  .github svg {
    width: 20px;
    height: 20px;
  }
  .join {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }
  .btn.small {
    min-width: 0;
    padding: 7px 14px;
    font-size: 11px;
  }
  .big {
    padding: 12px 28px;
    font-size: 18px;
  }
  .or {
    color: var(--muted);
    font-size: 13px;
  }
  form {
    display: flex;
    gap: 8px;
  }
  input {
    width: 150px;
    padding: 8px 12px;
    font: 900 22px var(--font-mono);
    letter-spacing: 4px;
    text-transform: uppercase;
    text-align: center;
    color: #fff;
    background: rgba(0, 0, 0, 0.45);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  input:focus {
    outline: 2px solid var(--cyan);
  }
  .room {
    width: min(980px, 100%);
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    gap: 16px;
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .panel h3 {
    margin: 0 0 10px;
    font: italic 900 15px var(--font-display);
    letter-spacing: 2px;
  }
  .code {
    padding: 16px 18px;
    text-align: center;
  }
  .code small,
  .song small {
    font: italic 900 11px var(--font-display);
    letter-spacing: 2px;
    color: var(--cyan);
  }
  .code-value {
    margin: 4px 0 10px;
    font: 900 46px var(--font-mono);
    letter-spacing: 10px;
    color: var(--yellow);
    text-shadow: 0 0 18px rgba(255, 210, 63, 0.5);
  }
  .warn {
    margin-top: 8px;
    color: var(--red);
    font-size: 13px;
  }
  .song {
    display: flex;
    gap: 14px;
    padding: 14px;
    align-items: center;
  }
  .jacket {
    width: 110px;
    flex: 0 0 auto;
    aspect-ratio: 1;
    border-radius: 6px;
    overflow: hidden;
    box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.4);
  }
  .jacket :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .song-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .song-info h3 {
    margin: 0;
    font: italic 900 20px / 1.1 var(--font-display);
    letter-spacing: 0;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin: 2px 0 4px;
  }
  .diff {
    padding: 1px 8px;
    font: italic 900 12px var(--font-display);
    color: #0a0a12;
    background: var(--dc);
    border-radius: 4px;
  }
  .mod {
    padding: 1px 7px;
    font: italic 900 11px var(--font-display);
    color: #0a0a12;
    background: var(--mc);
    border-radius: 10px;
  }
  .players,
  .standings {
    padding: 14px 16px;
  }
  ul,
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.05);
  }
  li.you {
    box-shadow: inset 0 0 0 1px var(--pink);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
  }
  .status {
    font: italic 900 12px var(--font-display);
    color: var(--muted);
  }
  .status.ready {
    color: var(--green);
  }
  .status.host {
    color: var(--yellow);
  }
  .hint {
    margin: 10px 0 0;
    font-size: 13px;
  }
  .standings li {
    font-family: var(--font-mono);
    font-size: 13px;
  }
  .standings li.winner {
    background: linear-gradient(90deg, rgba(255, 210, 63, 0.3), rgba(255, 210, 63, 0.05));
    box-shadow: inset 0 0 0 1px var(--yellow);
  }
  .standings li.out {
    opacity: 0.55;
  }
  .place {
    width: 22px;
    font: italic 900 16px var(--font-display);
    color: var(--yellow);
    text-align: center;
  }
  .acc {
    color: var(--dim);
  }
  .score {
    min-width: 80px;
    text-align: right;
    font-weight: 900;
  }
  .tag {
    min-width: 46px;
    text-align: right;
    font: italic 900 12px var(--font-display);
    color: var(--cyan);
  }
  .actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .actions .dim {
    text-align: center;
  }
  .dim {
    color: var(--dim);
  }
  .error {
    max-width: 560px;
    padding: 8px 14px;
    border-radius: 6px;
    color: #fff;
    background: rgba(255, 51, 85, 0.25);
    border: 1px solid var(--red);
    word-break: break-word;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  @media (max-width: 760px) {
    .room {
      grid-template-columns: minmax(0, 1fr);
    }
    .heading {
      display: none;
    }
    .me {
      display: none;
    }
    .acc {
      display: none;
    }
  }
</style>
