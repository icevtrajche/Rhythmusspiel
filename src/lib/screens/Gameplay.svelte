<script lang="ts">
  import { onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { audio } from '../audio';
  import type { MusicHandle } from '../audio';
  import { buildPlayConfig, modInfo } from '../game/mods';
  import { GameSession } from '../game/session';
  import { DIFFICULTY_COLORS } from '../game/skin';
  import type { Difficulty, ModId, PlayResult } from '../game/types';
  import { jacketSvg } from '../jacket';
  import { getChart, getSpec, loadSongAudio } from '../library';
  import type { Settings } from '../settings';
  import type { Room } from '../online/room';
  import { roundSeed } from '../online/room';
  import type { Standing } from '../online/roomLogic';

  let {
    songId,
    difficulty,
    mods,
    settings,
    onFinish,
    onRetry,
    onQuit,
    online = null,
  }: {
    songId: string;
    difficulty: Difficulty;
    mods: ModId[];
    settings: Settings;
    onFinish: (result: PlayResult, music: MusicHandle | null) => void;
    onRetry: () => void;
    onQuit: () => void;
    /** Set for an online versus round: no pausing, synced start, live scores. */
    online?: { room: Room; round: number } | null;
  } = $props();

  const TIPS = [
    'Hit late on average? Raise the audio offset in OPTIONS.',
    'NC is DT with the pitch turned up — the true nightcore experience.',
    'Freeze arrows: keep holding until the green tail has passed.',
    'Combo ×4 needs a 50 combo. A miss drops you back to ×1!',
    'The UR bar shows your timing spread. Lower UR = steadier hands.',
    'Reverse (RV) gives you the classic upscroll arcade view.',
    'Flashlight shrinks as your combo grows. Stay calm.',
  ];

  const spec = $derived(getSpec(songId));
  const chart = $derived(getChart(songId, difficulty));
  const jacket = $derived(jacketSvg(spec));
  const tip = TIPS[Math.floor(Math.random() * TIPS.length)];

  let canvas: HTMLCanvasElement;
  let session: GameSession | null = null;
  let phase = $state<'loading' | 'playing' | 'error'>('loading');
  let progress = $state(0);
  let error = $state('');
  let menu = $state<'none' | 'paused' | 'countdown'>('none');
  let pauseIndex = $state(0);
  let countdown = $state(0);
  let countdownToken = 0;
  let destroyed = false;
  let waiting = $state(false);
  let rivals = $state<Standing[]>([]);
  let liveTimer: ReturnType<typeof setInterval> | null = null;
  let unsubRoom: (() => void) | null = null;

  const PAUSE_ITEMS = $derived(online ? (['CONTINUE', 'QUIT'] as const) : (['CONTINUE', 'RETRY', 'QUIT'] as const));

  /** Online: report "loaded", then wait for the host's go signal. */
  function waitForGo(room: Room, round: number): Promise<number> {
    return new Promise((resolve) => {
      let done = false;
      const off = room.subscribe((snap) => {
        if (done || snap.round !== round || snap.phase !== 'playing') return;
        done = true;
        queueMicrotask(() => off());
        resolve(snap.startAt);
      });
    });
  }

  function startLiveFeed(room: Room, startPerf: number, lengthMs: number) {
    liveTimer = setInterval(() => {
      const eng = session?.engine;
      if (!eng) return;
      room.sendLive({
        score: eng.score,
        combo: eng.combo,
        accuracy: eng.accuracy,
        life: eng.life,
        failed: eng.failed,
        progress: Math.max(0, Math.min(1, (performance.now() - startPerf) / lengthMs)),
      });
    }, 300);
  }

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  async function begin() {
    try {
      await audio.unlock();
      const startedAt = performance.now();
      const play = buildPlayConfig($state.snapshot(mods) as ModId[]);
      const buffer = await loadSongAudio(songId, play.tempoScale, (p) => (progress = p));
      const rest = 1500 - (performance.now() - startedAt);
      if (rest > 0) await sleep(rest);
      if (destroyed) return;
      let leadInMs: number | undefined;
      if (online) {
        const { room, round } = online;
        unsubRoom = room.subscribe((snap) => (rivals = snap.standings));
        waiting = true;
        const go = waitForGo(room, round);
        await room.reportLoaded(round);
        const startAt = await go;
        waiting = false;
        if (destroyed) return;
        leadInMs = Math.max(300, startAt - Date.now());
      }
      const s = getSpec(songId);
      phase = 'playing';
      const chartNow = getChart(songId, difficulty);
      session = new GameSession({
        canvas,
        chart: chartNow,
        leadInMs,
        seed: online ? roundSeed(online.room.code, online.round) : undefined,
        song: { id: s.id, title: s.title, artist: s.artist, bpm: s.bpm, colors: s.theme.colors, pattern: s.theme.pattern },
        difficulty,
        buffer,
        play,
        settings: $state.snapshot(settings) as Settings,
        onComplete: (result) => {
          stopLiveFeed();
          online?.room.sendFinal(result);
          onFinish(result, session?.takeMusic() ?? null);
        },
        onPauseRequest: togglePause,
      });
      session.start();
      if (online) startLiveFeed(online.room, performance.now() + (leadInMs ?? 0), chartNow.songLengthMs / play.rate);
    } catch (err) {
      console.error(err);
      error = err instanceof Error ? err.message : String(err);
      phase = 'error';
    }
  }

  /** Leaving mid-song; online that counts as giving up the round. */
  function quit() {
    if (online) {
      const eng = session?.engine;
      stopLiveFeed();
      online.room.forfeit(
        eng ? { score: eng.score, combo: eng.combo, accuracy: eng.accuracy, life: 0, failed: true, progress: 0 } : undefined,
      );
    }
    onQuit();
  }

  function stopLiveFeed() {
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = null;
  }

  function togglePause() {
    if (!session || session.isOver) return;
    if (online) {
      // Online rounds can't be paused: the menu only offers to give up.
      menu = menu === 'none' ? 'paused' : 'none';
      pauseIndex = 0;
      return;
    }
    if (menu === 'none') {
      session.pause();
      menu = 'paused';
      pauseIndex = 0;
      audio.playSfx('back', 0.5);
    } else if (menu === 'paused') {
      void resumeWithCountdown();
    } else {
      countdownToken++;
      menu = 'paused';
    }
  }

  async function resumeWithCountdown() {
    const token = ++countdownToken;
    menu = 'countdown';
    for (let c = 3; c >= 1; c--) {
      countdown = c;
      await sleep(500);
      if (token !== countdownToken || destroyed) return;
    }
    menu = 'none';
    await session?.resume();
  }

  function choosePause(i: number) {
    const item = PAUSE_ITEMS[i];
    audio.playSfx('select', 0.6);
    if (item === 'CONTINUE') {
      if (online) menu = 'none';
      else void resumeWithCountdown();
    } else if (item === 'RETRY') onRetry();
    else quit();
  }

  function onKey(e: KeyboardEvent) {
    if (phase === 'error' && (e.key === 'Escape' || e.key === 'Enter')) {
      e.preventDefault();
      quit();
      return;
    }
    if (phase === 'loading' && e.key === 'Escape') {
      e.preventDefault();
      quit();
      return;
    }
    if (menu !== 'paused') return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = e.key === 'ArrowUp' ? -1 : 1;
      pauseIndex = (pauseIndex + d + PAUSE_ITEMS.length) % PAUSE_ITEMS.length;
      audio.playSfx('move', 0.5);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choosePause(pauseIndex);
    }
  }

  onMount(() => {
    void begin();
    return () => {
      destroyed = true;
      countdownToken++;
      stopLiveFeed();
      unsubRoom?.();
      session?.destroy();
      session = null;
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="gameplay">
  <canvas bind:this={canvas}></canvas>

  {#if phase === 'loading'}
    <div class="stage" transition:fade={{ duration: 250 }}>
      <div class="stage-card" in:fly={{ x: -60, duration: 350 }}>
        <div class="stage-label skew-chip"><span>STAGE</span></div>
        <div class="stage-body">
          <div class="jacket">{@html jacket}</div>
          <div class="stage-info">
            <div class="genre">{spec.genre.toUpperCase()}</div>
            <h2>{spec.title}</h2>
            <div class="artist">{spec.artist}</div>
            <div class="diff" style:--dc={DIFFICULTY_COLORS[difficulty]}>
              {difficulty.toUpperCase()} <b>{chart.level}</b>
            </div>
            {#if mods.length}
              <div class="mods">
                {#each mods as m}
                  <span style:--mc={modInfo(m).color}>{m}</span>
                {/each}
              </div>
            {/if}
          </div>
        </div>
        <div class="bar"><i style:width="{Math.round(progress * 100)}%"></i></div>
        <div class="status">
          {#if waiting}
            WAITING FOR OTHER PLAYERS…
          {:else}
            {progress < 1 ? 'SYNTHESIZING MUSIC…' : 'READY!'} {Math.round(progress * 100)}%
          {/if}
        </div>
        <div class="tip">TIP: {tip}</div>
      </div>
    </div>
  {:else if phase === 'error'}
    <div class="stage">
      <div class="stage-card error">
        <h2>Couldn’t start the song</h2>
        <p>{error}</p>
        <button class="btn" onclick={quit}>BACK</button>
      </div>
    </div>
  {/if}

  {#if menu === 'paused'}
    <div class="overlay" transition:fade={{ duration: 100 }}>
      <div class="pause panel" role="dialog" aria-modal="true" aria-label="Paused">
        <div class="skew-chip"><span>{online ? 'VERSUS' : 'PAUSED'}</span></div>
        {#if online}<p class="note">Online rounds keep playing — quitting gives up this round.</p>{/if}
        {#each PAUSE_ITEMS as item, i}
          <button class="pause-item" class:active={i === pauseIndex} onclick={() => choosePause(i)} onmouseenter={() => (pauseIndex = i)}>
            {item}
          </button>
        {/each}
        <small><b class="kbd">ESC</b>continue</small>
      </div>
    </div>
  {:else if menu === 'countdown'}
    <div class="countdown">
      {#key countdown}
        <span in:fly={{ y: -20, duration: 200 }}>{countdown}</span>
      {/key}
    </div>
  {/if}

  {#if online && phase === 'playing' && rivals.length}
    <ol class="rivals" aria-label="Live standings">
      {#each rivals.slice(0, 6) as r (r.id)}
        <li class:me={r.id === online.room.me.id} class:out={r.failed || r.left}>
          <b class="place">{r.place}</b>
          {#if r.avatar}<img src={r.avatar} alt="" />{/if}
          <span class="who">{r.id === online.room.me.id ? 'YOU' : r.name}</span>
          <span class="pts">{r.failed ? 'FAILED' : r.left ? 'LEFT' : r.score.toLocaleString('en-US')}</span>
          <i style:width="{Math.round(r.progress * 100)}%"></i>
        </li>
      {/each}
    </ol>
  {/if}
</div>

<style>
  .gameplay {
    position: absolute;
    inset: 0;
    background: #000;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .stage {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 20px;
    background:
      repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.03) 0 14px, transparent 14px 28px),
      radial-gradient(ellipse at 30% 20%, rgba(255, 63, 164, 0.35), transparent 60%),
      #07060f;
  }
  .stage-card {
    position: relative;
    width: min(620px, 94vw);
    padding: 26px 28px 20px;
    border-radius: 12px;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.02) 50%, rgba(0, 0, 0, 0.2)), rgba(16, 13, 34, 0.92);
    border: 1px solid var(--line);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.3),
      0 20px 60px rgba(0, 0, 0, 0.6);
  }
  .stage-label {
    position: absolute;
    top: -16px;
    left: 22px;
    font: italic 900 18px var(--font-display);
    letter-spacing: 4px;
  }
  .stage-body {
    display: flex;
    gap: 20px;
    align-items: center;
  }
  .jacket {
    width: 150px;
    flex: 0 0 auto;
    aspect-ratio: 1;
    border-radius: 6px;
    overflow: hidden;
    box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.5);
  }
  .jacket :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .stage-info {
    min-width: 0;
  }
  .genre {
    font: italic 900 11px var(--font-display);
    letter-spacing: 2px;
    color: var(--cyan);
  }
  h2 {
    margin: 2px 0;
    font: italic 900 28px / 1.1 var(--font-display);
    text-shadow: 0 3px 0 #000;
  }
  .artist {
    color: var(--dim);
  }
  .diff {
    display: inline-block;
    margin-top: 10px;
    padding: 2px 10px;
    font: italic 900 14px var(--font-display);
    color: #0a0a12;
    background: var(--dc);
    border-radius: 4px;
  }
  .mods {
    display: flex;
    gap: 4px;
    margin-top: 8px;
  }
  .mods span {
    padding: 1px 7px;
    font: italic 900 11px var(--font-display);
    color: #0a0a12;
    background: var(--mc);
    border-radius: 10px;
  }
  .bar {
    height: 8px;
    margin-top: 22px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--cyan), var(--pink));
    box-shadow: 0 0 12px var(--pink);
    transition: width 0.15s;
  }
  .status {
    margin-top: 6px;
    font: 700 12px var(--font-mono);
    color: var(--dim);
  }
  .tip {
    margin-top: 12px;
    font-size: 13px;
    color: var(--yellow);
  }
  .error p {
    color: var(--dim);
  }
  .pause {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    width: 300px;
    padding: 30px 22px 16px;
  }
  .pause .skew-chip {
    align-self: center;
    margin-bottom: 10px;
    font: italic 900 22px var(--font-display);
    letter-spacing: 4px;
  }
  .pause-item {
    padding: 10px;
    font: italic 900 20px var(--font-display);
    color: var(--dim);
    border-radius: 6px;
  }
  .pause-item.active {
    color: #fff;
    background: linear-gradient(90deg, transparent, rgba(255, 63, 164, 0.55), transparent);
    text-shadow: 0 0 10px rgba(255, 255, 255, 0.8);
  }
  .pause small {
    margin-top: 8px;
    text-align: center;
    color: var(--muted);
  }
  .countdown {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    font: italic 900 140px var(--font-display);
    color: #fff;
    text-shadow:
      0 0 30px var(--pink),
      0 6px 0 #000;
  }
  .note {
    margin: -4px 0 6px;
    font-size: 12px;
    text-align: center;
    color: var(--dim);
  }
  .rivals {
    position: absolute;
    top: 82px;
    right: 12px;
    width: 210px;
    margin: 0;
    padding: 0;
    list-style: none;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .rivals li {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px 6px;
    border-radius: 4px;
    background: rgba(8, 6, 20, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.12);
    font: 700 12px var(--font-mono);
    overflow: hidden;
  }
  .rivals li.me {
    border-color: var(--pink);
    box-shadow: 0 0 10px rgba(255, 63, 164, 0.45);
  }
  .rivals li.out {
    opacity: 0.5;
  }
  .rivals .place {
    font: italic 900 15px var(--font-display);
    color: var(--yellow);
    width: 14px;
  }
  .rivals img {
    width: 18px;
    height: 18px;
    border-radius: 50%;
  }
  .rivals .who {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rivals i {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: linear-gradient(90deg, var(--cyan), var(--pink));
  }
  @media (max-width: 760px) {
    .rivals {
      top: 70px;
      width: 150px;
      font-size: 11px;
    }
    .rivals img {
      display: none;
    }
  }
  @media (max-width: 520px) {
    .stage-body {
      flex-direction: column;
      text-align: center;
    }
  }
</style>
