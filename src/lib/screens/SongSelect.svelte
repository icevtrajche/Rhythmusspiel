<script lang="ts">
  import { onDestroy } from 'svelte';
  import { fade } from 'svelte/transition';
  import { audio } from '../audio';
  import type { MusicHandle } from '../audio';
  import GrooveRadar from '../components/GrooveRadar.svelte';
  import { buildPlayConfig, modInfo, scoreMultiplier } from '../game/mods';
  import { DIFFICULTY_COLORS } from '../game/skin';
  import { DIFFICULTIES } from '../game/types';
  import type { Difficulty, Lamp, ModId } from '../game/types';
  import { jacketSvg } from '../jacket';
  import {
    RenderCancelled,
    SONGS,
    cancelStalePreviews,
    formatLength,
    getCharts,
    loadPreview,
    prefetchSongAudio,
    songLengthSec,
  } from '../library';
  import { loadRecords, recordKey } from '../records';
  import type { Settings } from '../settings';
  import ModPanel from './ModPanel.svelte';

  let {
    songId,
    difficulty,
    mods,
    settings,
    overlayOpen,
    onSong,
    onDifficulty,
    onMods,
    onPlay,
    onBack,
    onOptions,
    onTutorial,
    pickMode = false,
  }: {
    songId: string;
    difficulty: Difficulty;
    mods: ModId[];
    settings: Settings;
    overlayOpen: boolean;
    onSong: (id: string) => void;
    onDifficulty: (d: Difficulty) => void;
    onMods: (m: ModId[]) => void;
    onPlay: () => void;
    onBack: () => void;
    onOptions: () => void;
    onTutorial: () => void;
    /** Choosing the song for an online room instead of playing it. */
    pickMode?: boolean;
  } = $props();

  const SLOT_H = 86;
  const VISIBLE = 4;
  const LAMP_SHORT: Record<Lamp, string> = {
    none: '',
    failed: 'FAILED',
    clear: 'CLEAR',
    fc: 'FC',
    pfc: 'PFC',
    mfc: 'MFC',
  };

  const records = loadRecords();
  let modsOpen = $state(false);
  let shift = $state(0);
  let animate = $state(false);
  let previewing = $state(false);
  let preview: MusicHandle | null = null;
  let previewToken = 0;
  let lastWheel = 0;

  const index = $derived(Math.max(0, SONGS.findIndex((s) => s.id === songId)));
  const spec = $derived(SONGS[index]);
  const charts = $derived(getCharts(spec.id));
  const chart = $derived(charts[difficulty]);
  const jacket = $derived(jacketSvg(spec));
  const length = $derived(formatLength(songLengthSec(spec.id)));
  const best = $derived(records[recordKey(spec.id, difficulty)]);
  const multiplier = $derived(scoreMultiplier(mods));
  const slots = $derived(
    Array.from({ length: VISIBLE * 2 + 1 }, (_, k) => {
      const off = k - VISIBLE;
      const n = SONGS.length;
      return { off, song: SONGS[(((index + off) % n) + n) % n] };
    }),
  );

  function lampsFor(id: string): Lamp[] {
    return DIFFICULTIES.map((d) => records[recordKey(id, d)]?.lamp ?? 'none');
  }

  function move(delta: number) {
    if (delta === 0) return;
    const n = SONGS.length;
    const next = SONGS[(((index + delta) % n) + n) % n];
    animate = false;
    shift = delta * SLOT_H;
    onSong(next.id);
    audio.playSfx('move', 0.6);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        animate = true;
        shift = 0;
      }),
    );
  }

  function changeDifficulty(delta: number) {
    const i = DIFFICULTIES.indexOf(difficulty) + delta;
    if (i < 0 || i >= DIFFICULTIES.length) return;
    onDifficulty(DIFFICULTIES[i]);
    audio.playSfx('move', 0.6);
  }

  function pickDifficulty(d: Difficulty) {
    if (d === difficulty) {
      start();
      return;
    }
    onDifficulty(d);
    audio.playSfx('move', 0.6);
  }

  function start() {
    audio.playSfx('select', 0.8);
    stopPreview(0.4);
    onPlay();
  }

  function changeMods(m: ModId[]) {
    onMods(m);
    // DT/HT re-render the song at a new tempo, so get that started early.
    if (previewing) prefetchSongAudio(spec.id, buildPlayConfig(m).tempoScale);
  }

  function openMods() {
    modsOpen = true;
    audio.playSfx('select', 0.6);
  }

  function randomSong() {
    const delta = 1 + Math.floor(Math.random() * (SONGS.length - 1));
    move(delta);
  }

  function stopPreview(seconds = 0.3) {
    previewToken++;
    preview?.stop(seconds);
    preview = null;
    previewing = false;
  }

  async function startPreview(id: string) {
    const token = ++previewToken;
    cancelStalePreviews(id);
    try {
      const p = await loadPreview(id);
      if (token !== previewToken) return;
      preview?.stop(0.35);
      preview = audio.playMusic(p.buffer, {
        loop: { start: p.loopStart, end: p.loopEnd },
        fadeIn: 0.6,
        gain: 0.85,
      });
      previewing = true;
      prefetchSongAudio(id, buildPlayConfig(mods).tempoScale);
    } catch (err) {
      if (!(err instanceof RenderCancelled)) console.warn('Preview failed', err);
    }
  }

  $effect(() => {
    const id = spec.id;
    stopPreview(0.25);
    const timer = setTimeout(() => void startPreview(id), 220);
    return () => clearTimeout(timer);
  });

  onDestroy(() => stopPreview(0.3));

  function onKey(e: KeyboardEvent) {
    if (overlayOpen || modsOpen) return;
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        return;
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        changeDifficulty(-1);
        return;
      case 'ArrowRight':
        e.preventDefault();
        changeDifficulty(1);
        return;
      case 'Enter':
        e.preventDefault();
        start();
        return;
      case 'Tab':
        e.preventDefault();
        openMods();
        return;
      case 'Escape':
        e.preventDefault();
        audio.playSfx('back', 0.6);
        onBack();
        return;
    }
    if (e.code === 'KeyO') onOptions();
    else if (e.code === 'KeyT') onTutorial();
    else if (e.code === 'KeyR') randomSong();
  }

  function onWheel(e: WheelEvent) {
    const now = performance.now();
    if (now - lastWheel < 90 || Math.abs(e.deltaY) < 4) return;
    lastWheel = now;
    move(Math.sign(e.deltaY));
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="select arcade-bg">
  <header>
    <button class="back" onclick={onBack}>◀ {pickMode ? 'ROOM' : 'TITLE'}</button>
    <div class="skew-chip heading"><span>{pickMode ? 'PICK ROOM SONG' : 'SELECT MUSIC'}</span></div>
    <div class="header-right">
      <button class="btn small" onclick={onTutorial}>TUTORIAL</button>
      <button class="btn small" onclick={onOptions}>OPTIONS</button>
    </div>
  </header>

  <div class="body">
    <section class="info">
      <div class="top">
        <div class="jacket" class:playing={previewing}>
          {@html jacket}
          {#if spec.isNew}<span class="new-badge">NEW!</span>{/if}
        </div>
        <div class="meta">
          <div class="genre">{spec.genre.toUpperCase()}</div>
          <h2 class="title">{spec.title}</h2>
          <div class="artist">{spec.artist}</div>
          <div class="facts">
            <span><b>BPM</b>{spec.bpm}</span>
            <span><b>TIME</b>{length}</span>
            <span><b>NOTES</b>{chart.notes.length}</span>
          </div>
          <div class="best">
            {#if best && best.lamp !== 'none'}
              <span class="best-grade grade-{best.grade}">{best.grade}</span>
              <span class="best-stats">
                <b>{best.score.toLocaleString()}</b>
                <small>{best.accuracy.toFixed(2)}% · {LAMP_SHORT[best.lamp]}</small>
              </span>
            {:else}
              <span class="no-record">NO RECORD YET</span>
            {/if}
          </div>
        </div>
      </div>

      <div class="lower">
        <div class="diffs">
          {#each DIFFICULTIES as d}
            {@const c = charts[d]}
            {@const rec = records[recordKey(spec.id, d)]}
            <button
              class="diff"
              class:selected={d === difficulty}
              style:--dc={DIFFICULTY_COLORS[d]}
              onclick={() => pickDifficulty(d)}
            >
              <span class="d-name">{d.toUpperCase()}</span>
              <span class="d-level">{c.level}</span>
              <span class="feet">
                {#each Array(15) as _, k}
                  <i class:on={k < c.level}></i>
                {/each}
              </span>
              <span class="d-best">
                {#if rec && rec.lamp !== 'none'}
                  <b class="grade-{rec.grade}">{rec.grade}</b>
                  <small class="lamp-{rec.lamp}">{LAMP_SHORT[rec.lamp]}</small>
                {/if}
              </span>
            </button>
          {/each}
        </div>
        <div class="radar-box">
          <GrooveRadar radar={chart.radar} color={DIFFICULTY_COLORS[difficulty]} />
        </div>
      </div>
    </section>

    <section class="wheel" onwheel={onWheel}>
      <div class="wheel-track" class:animate style:transform="translateY({shift}px)">
        {#each slots as slot (slot.off)}
          <button
            class="banner"
            class:current={slot.off === 0}
            style:--y="{slot.off * SLOT_H}px"
            style:--c1={slot.song.theme.colors[0]}
            style:--c2={slot.song.theme.colors[1]}
            style:--dist={Math.abs(slot.off)}
            onclick={() => (slot.off === 0 ? start() : move(slot.off))}
          >
            <span class="b-inner">
              <span class="b-title">{slot.song.title}</span>
              <span class="b-artist">{slot.song.artist}</span>
              <span class="b-side">
                <span class="b-bpm">{slot.song.bpm} BPM</span>
                <span class="lamps">
                  {#each lampsFor(slot.song.id) as lamp, li}
                    <i class="lamp-{lamp}" style:--dc={DIFFICULTY_COLORS[DIFFICULTIES[li]]}></i>
                  {/each}
                </span>
              </span>
              {#if slot.song.isNew}<span class="b-new">NEW</span>{/if}
            </span>
          </button>
        {/each}
      </div>
      <div class="wheel-cursor" aria-hidden="true">▶</div>
    </section>
  </div>

  <footer>
    <button class="mods" onclick={openMods}>
      <span class="label">MODS</span>
      {#if mods.length === 0}
        <span class="none">NONE</span>
      {:else}
        {#each mods as m}
          <span class="chip" style:--mc={modInfo(m).color}>{m}</span>
        {/each}
        <span class="mult">×{multiplier.toFixed(2)}</span>
      {/if}
    </button>
    <span class="speed">SPEED ×{settings.scrollSpeed.toFixed(2)}</span>
    <span class="hints">
      <span><b class="kbd">↑↓</b>Song</span>
      <span><b class="kbd">←→</b>Difficulty</span>
      <span><b class="kbd">TAB</b>Mods</span>
      <span><b class="kbd">R</b>Random</span>
      <span><b class="kbd">O</b>Options</span>
      <span><b class="kbd">ENTER</b>Start</span>
    </span>
    <button class="btn go start" onclick={start}>{pickMode ? 'CHOOSE ✓' : 'START ▶'}</button>
  </footer>

  {#if modsOpen}
    <ModPanel {mods} onChange={changeMods} onClose={() => (modsOpen = false)} />
  {/if}

  {#if !previewing}
    <div class="loading-preview" transition:fade={{ duration: 150 }}>♪ loading preview…</div>
  {/if}
</div>

<style>
  .select {
    display: flex;
    flex-direction: column;
  }
  header {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 14px 22px;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.7), transparent);
  }
  .back {
    font: italic 900 13px var(--font-display);
    color: var(--dim);
  }
  .back:hover {
    color: #fff;
  }
  .heading {
    font: italic 900 22px var(--font-display);
    letter-spacing: 2px;
  }
  .header-right {
    margin-left: auto;
    display: flex;
    gap: 10px;
  }
  .btn.small {
    min-width: 0;
    padding: 7px 14px;
    font-size: 11px;
  }

  .body {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(360px, 46%) 1fr;
    gap: 18px;
    padding: 0 22px 10px;
  }

  /* ---------- info panel ---------- */
  .info {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
  }
  .top {
    display: flex;
    gap: 18px;
  }
  .jacket {
    position: relative;
    flex: 0 0 auto;
    width: clamp(150px, 17vw, 230px);
    aspect-ratio: 1;
    border-radius: 6px;
    overflow: hidden;
    box-shadow:
      0 0 0 2px rgba(255, 255, 255, 0.5),
      0 12px 30px rgba(0, 0, 0, 0.6);
    transform: perspective(600px) rotateY(8deg);
    transition: transform 0.3s;
  }
  .jacket.playing {
    animation: thump 0.9s ease-in-out infinite alternate;
  }
  @keyframes thump {
    to {
      transform: perspective(600px) rotateY(-4deg) scale(1.02);
    }
  }
  .jacket :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .new-badge {
    position: absolute;
    top: 8px;
    left: -26px;
    width: 100px;
    padding: 2px 0;
    text-align: center;
    font: italic 900 12px var(--font-display);
    color: #3a0019;
    background: var(--yellow);
    transform: rotate(-40deg);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
  }
  .meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .genre {
    font: italic 900 11px var(--font-display);
    letter-spacing: 2px;
    color: var(--cyan);
  }
  .title {
    margin: 0;
    font: italic 900 clamp(22px, 2.6vw, 34px) / 1.05 var(--font-display);
    text-shadow:
      0 3px 0 #000,
      0 0 18px rgba(255, 63, 164, 0.5);
  }
  .artist {
    color: var(--dim);
    font-size: 14px;
  }
  .facts {
    display: flex;
    gap: 12px;
    margin-top: 6px;
  }
  .facts span {
    display: flex;
    flex-direction: column;
    padding: 4px 10px;
    font: 700 16px var(--font-mono);
    background: rgba(0, 0, 0, 0.45);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .facts b {
    font: 700 9px var(--font-ui);
    letter-spacing: 1px;
    color: var(--muted);
  }
  .best {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: auto;
    padding-top: 8px;
  }
  .best-grade {
    font: italic 900 40px / 1 var(--font-display);
  }
  .best-stats {
    display: flex;
    flex-direction: column;
    font-family: var(--font-mono);
  }
  .best-stats small {
    color: var(--dim);
  }
  .no-record {
    font: italic 900 12px var(--font-display);
    color: var(--muted);
    letter-spacing: 1px;
  }

  .lower {
    display: grid;
    grid-template-columns: 1fr minmax(150px, 210px);
    gap: 14px;
    align-items: center;
  }
  .diffs {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .diff {
    display: grid;
    grid-template-columns: 82px 34px 1fr 64px;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    text-align: left;
    border-radius: 6px;
    background: linear-gradient(90deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.02));
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-left: 5px solid var(--dc);
    transition:
      transform 0.12s,
      background 0.12s;
  }
  .diff.selected {
    transform: translateX(10px);
    background: linear-gradient(90deg, color-mix(in srgb, var(--dc) 45%, transparent), rgba(255, 255, 255, 0.03));
    border-color: rgba(255, 255, 255, 0.5);
    border-left-color: var(--dc);
    box-shadow: 0 0 18px color-mix(in srgb, var(--dc) 45%, transparent);
  }
  .d-name {
    font: italic 900 13px var(--font-display);
    color: var(--dc);
    text-shadow: 0 1px 0 #000;
  }
  .diff.selected .d-name {
    color: #fff;
  }
  .d-level {
    font: italic 900 22px var(--font-display);
    text-align: center;
  }
  .feet {
    display: flex;
    gap: 2px;
  }
  .feet i {
    flex: 1;
    height: 10px;
    max-width: 12px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.08);
    transform: skewX(-15deg);
  }
  .feet i.on {
    background: linear-gradient(180deg, #fff, var(--dc));
    box-shadow: 0 0 6px var(--dc);
  }
  .d-best {
    display: flex;
    align-items: baseline;
    justify-content: flex-end;
    gap: 4px;
  }
  .d-best b {
    font: italic 900 18px var(--font-display);
  }
  .d-best small {
    font: 700 9px var(--font-mono);
    color: var(--dim);
  }
  .radar-box {
    padding: 4px;
  }

  /* grade colours */
  .grade-SS {
    color: #fff;
    text-shadow:
      0 0 12px #7df9ff,
      0 2px 0 #000;
  }
  .grade-S {
    color: var(--yellow);
    text-shadow: 0 2px 0 #000;
  }
  .grade-A {
    color: var(--green);
    text-shadow: 0 2px 0 #000;
  }
  .grade-B {
    color: var(--cyan);
  }
  .grade-C,
  .grade-D {
    color: var(--dim);
  }
  .grade-F {
    color: var(--red);
  }
  .lamp-mfc {
    color: #7df9ff !important;
  }
  .lamp-pfc {
    color: var(--yellow) !important;
  }
  .lamp-fc {
    color: var(--green) !important;
  }

  /* ---------- wheel ---------- */
  .wheel {
    position: relative;
    min-height: 0;
    overflow: hidden;
    mask-image: linear-gradient(180deg, transparent, #000 18%, #000 82%, transparent);
    -webkit-mask-image: linear-gradient(180deg, transparent, #000 18%, #000 82%, transparent);
  }
  .wheel-track {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
  }
  .wheel-track.animate {
    transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.3, 1);
  }
  .banner {
    position: absolute;
    left: calc(28px + var(--dist) * 14px);
    right: 6px;
    top: calc(var(--y) - 36px);
    height: 72px;
    padding: 0;
    text-align: left;
    transform: skewX(-12deg);
    border-radius: 4px;
    border: 1px solid rgba(255, 255, 255, 0.25);
    background:
      linear-gradient(180deg, rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0) 50%, rgba(0, 0, 0, 0.2) 51%),
      linear-gradient(90deg, color-mix(in srgb, var(--c1) 70%, #000), color-mix(in srgb, var(--c2) 55%, #000));
    opacity: calc(1 - var(--dist) * 0.16);
    filter: saturate(calc(1 - var(--dist) * 0.18));
    transition:
      left 0.16s,
      box-shadow 0.16s;
  }
  .banner.current {
    left: 0;
    height: 80px;
    top: calc(var(--y) - 40px);
    border: 2px solid #fff;
    box-shadow:
      0 0 0 3px color-mix(in srgb, var(--c1) 70%, transparent),
      0 0 30px color-mix(in srgb, var(--c1) 80%, transparent);
    z-index: 2;
  }
  .b-inner {
    position: relative;
    display: grid;
    grid-template-columns: 1fr auto;
    grid-template-rows: auto auto;
    height: 100%;
    padding: 10px 22px 8px 26px;
    transform: skewX(12deg);
  }
  .b-title {
    font: italic 900 21px / 1.1 var(--font-display);
    text-shadow: 0 2px 0 rgba(0, 0, 0, 0.8);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .b-artist {
    grid-row: 2;
    font-size: 12px;
    color: rgba(255, 255, 255, 0.8);
  }
  .b-side {
    grid-row: 1 / span 2;
    grid-column: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;
    gap: 6px;
  }
  .b-bpm {
    font: 700 12px var(--font-mono);
    padding: 1px 6px;
    background: rgba(0, 0, 0, 0.45);
    border-radius: 3px;
  }
  .lamps {
    display: flex;
    gap: 3px;
  }
  .lamps i {
    width: 12px;
    height: 7px;
    border-radius: 1px;
    background: rgba(0, 0, 0, 0.45);
    border: 1px solid rgba(255, 255, 255, 0.25);
  }
  .lamps i:not(.lamp-none):not(.lamp-failed) {
    background: var(--dc);
    box-shadow: 0 0 5px var(--dc);
  }
  .lamps i.lamp-failed {
    background: #5a1220;
  }
  .b-new {
    position: absolute;
    top: -9px;
    left: 18px;
    padding: 0 6px;
    font: italic 900 10px var(--font-display);
    color: #3a0019;
    background: var(--yellow);
    border-radius: 2px;
  }
  .wheel-cursor {
    position: absolute;
    left: -2px;
    top: 50%;
    margin-top: -12px;
    font-size: 20px;
    color: #fff;
    text-shadow: 0 0 10px var(--pink);
    animation: nudge 0.6s ease-in-out infinite alternate;
    z-index: 3;
  }
  @keyframes nudge {
    to {
      transform: translateX(6px);
    }
  }

  /* ---------- footer ---------- */
  footer {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 10px 22px;
    background: linear-gradient(0deg, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.45));
    border-top: 1px solid var(--line);
  }
  .mods {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid var(--line);
  }
  .mods:hover {
    background: rgba(255, 255, 255, 0.12);
  }
  .mods .label {
    font: italic 900 11px var(--font-display);
    color: var(--dim);
    margin-right: 4px;
  }
  .mods .none {
    font: 700 11px var(--font-mono);
    color: var(--muted);
  }
  .chip {
    padding: 1px 7px;
    font: italic 900 11px var(--font-display);
    color: #08080f;
    background: var(--mc);
    border-radius: 10px;
  }
  .mult {
    font: 700 12px var(--font-mono);
    color: var(--yellow);
  }
  .speed {
    font: 700 12px var(--font-mono);
    color: var(--dim);
  }
  .hints {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-left: auto;
    font-size: 12px;
    color: var(--dim);
  }
  .loading-preview {
    position: absolute;
    right: 24px;
    top: 64px;
    z-index: 3;
    font: 700 11px var(--font-mono);
    color: var(--muted);
  }

  @media (max-width: 900px) {
    .body {
      display: flex;
      flex-direction: column;
      overflow-y: auto;
    }
    .info {
      flex: none;
    }
    .wheel {
      flex: none;
      height: 380px;
    }
    .lower {
      grid-template-columns: 1fr;
    }
    .radar-box {
      display: none;
    }
    .hints {
      display: none;
    }
  }
  @media (max-width: 560px) {
    .top {
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .facts,
    .best {
      justify-content: center;
    }
    .header-right {
      display: none;
    }
    .speed {
      display: none;
    }
    .start {
      margin-left: auto;
    }
  }
</style>
