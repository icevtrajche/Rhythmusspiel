<script lang="ts">
  import { onMount } from 'svelte';
  import { backOut, cubicOut } from 'svelte/easing';
  import { Tween } from 'svelte/motion';
  import { fly, scale } from 'svelte/transition';
  import { audio } from '../audio';
  import type { MusicHandle } from '../audio';
  import { buildPlayConfig, modInfo } from '../game/mods';
  import { drawResultsGraph } from '../game/resultsGraph';
  import { DIFFICULTY_COLORS, JUDGE_COLORS, JUDGE_LABEL } from '../game/skin';
  import { JUDGEMENTS } from '../game/types';
  import type { PlayResult } from '../game/types';
  import { jacketSvg } from '../jacket';
  import { getSpec } from '../library';
  import type { SaveOutcome } from '../records';

  let {
    result,
    outcome,
    music,
    offsetMs,
    onRetry,
    onContinue,
    onApplyOffset,
    online = false,
  }: {
    result: PlayResult;
    outcome: SaveOutcome | null;
    music: MusicHandle | null;
    offsetMs: number;
    onRetry: () => void;
    onContinue: () => void;
    onApplyOffset: (deltaMs: number) => void;
    /** After an online round: no retry, continue goes back to the room. */
    online?: boolean;
  } = $props();

  const spec = $derived(getSpec(result.songId));
  const jacket = $derived(jacketSvg(spec, false));
  const total = $derived(
    JUDGEMENTS.reduce((a, j) => a + result.counts[j], 0) + result.holdsOk + result.holdsNg,
  );
  const hitCount = $derived(result.hits.filter((h) => h.judgement !== 'miss').length);
  const suggested = $derived(Math.round(result.meanOffset));
  const suggestOffset = $derived(!result.autoplay && hitCount >= 20 && Math.abs(result.meanOffset) >= 6);
  const lampText = $derived(
    result.failed
      ? 'FAILED'
      : result.lamp === 'mfc'
        ? 'MARVELOUS FULL COMBO'
        : result.lamp === 'pfc'
          ? 'PERFECT FULL COMBO'
          : result.lamp === 'fc'
            ? 'FULL COMBO'
            : 'CLEAR',
  );
  const previousBest = $derived(outcome?.previous?.score ?? 0);

  const shownScore = new Tween(0, { duration: 1500, easing: cubicOut });
  let canvas: HTMLCanvasElement;
  let applied = $state(false);

  function draw() {
    if (canvas) drawResultsGraph(canvas, result, buildPlayConfig(result.mods).windows);
  }

  function applyOffset() {
    onApplyOffset(suggested);
    applied = true;
    audio.playSfx('select', 0.6);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      audio.playSfx('select', 0.6);
      onContinue();
    } else if (e.code === 'KeyR' && !online) {
      e.preventDefault();
      audio.playSfx('select', 0.6);
      onRetry();
    }
  }

  onMount(() => {
    shownScore.target = result.score;
    music?.fadeTo(0.35, 2);
    if (!result.failed) audio.playSfx('clear', 0.35);
    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      music?.stop(0.8);
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="results arcade-bg">
  <header>
    <div class="skew-chip"><span>RESULTS</span></div>
    <div class="song">
      <b>{spec.title}</b>
      <span>{spec.artist}</span>
    </div>
    <span class="diff" style:--dc={DIFFICULTY_COLORS[result.difficulty]}>
      {result.difficulty.toUpperCase()} {result.level}
    </span>
    {#each result.mods as m}
      <span class="mod" style:--mc={modInfo(m).color}>{m}</span>
    {/each}
  </header>

  <div class="main">
    <section class="left">
      <div class="jacket">{@html jacket}</div>
      <div class="grade grade-{result.grade}" in:scale={{ start: 2.6, duration: 520, delay: 350, easing: backOut }}>
        {result.grade}
      </div>
      <div class="lamp lamp-{result.failed ? 'failed' : result.lamp}" in:fly={{ y: 16, duration: 300, delay: 700 }}>
        {lampText}
      </div>
      {#if outcome?.newBest}
        <div class="new-record" in:fly={{ y: -10, duration: 300, delay: 900 }}>★ NEW RECORD ★</div>
      {:else if result.autoplay}
        <div class="note">Autoplay — not saved</div>
      {/if}
    </section>

    <section class="right">
      <div class="score panel">
        <span class="label">SCORE</span>
        <span class="value">{Math.round(shownScore.current).toLocaleString()}</span>
        {#if previousBest > 0 && !result.autoplay}
          <span class="delta" class:up={result.score > previousBest}>
            BEST {previousBest.toLocaleString()} ({result.score >= previousBest ? '+' : ''}{(result.score - previousBest).toLocaleString()})
          </span>
        {/if}
      </div>

      <div class="stats">
        <div class="stat panel"><span>ACCURACY</span><b>{result.accuracy.toFixed(2)}%</b></div>
        <div class="stat panel"><span>MAX COMBO</span><b>{result.maxCombo}</b></div>
        <div class="stat panel"><span>UNSTABLE RATE</span><b>{result.unstableRate.toFixed(2)}</b></div>
        <div class="stat panel">
          <span>AVG TIMING</span>
          <b>{result.meanOffset >= 0 ? '+' : ''}{result.meanOffset.toFixed(1)}ms</b>
          <small>{result.early} early · {result.late} late</small>
        </div>
      </div>

      <div class="breakdown panel">
        {#each JUDGEMENTS as j}
          <div class="row" style:--jc={JUDGE_COLORS[j][1]}>
            <span class="j">{JUDGE_LABEL[j]}</span>
            <span class="bar"><i style:width="{total ? (result.counts[j] / total) * 100 : 0}%"></i></span>
            <b>{result.counts[j]}</b>
          </div>
        {/each}
        <div class="row" style:--jc="#5dffa0">
          <span class="j">FREEZE OK</span>
          <span class="bar"><i style:width="{total ? (result.holdsOk / total) * 100 : 0}%"></i></span>
          <b>{result.holdsOk}</b>
        </div>
        <div class="row" style:--jc="#ff5a6e">
          <span class="j">FREEZE NG</span>
          <span class="bar"><i style:width="{total ? (result.holdsNg / total) * 100 : 0}%"></i></span>
          <b>{result.holdsNg}</b>
        </div>
      </div>
    </section>
  </div>

  <section class="graph panel">
    <canvas bind:this={canvas}></canvas>
  </section>

  <footer>
    {#if suggestOffset}
      <div class="offset">
        {#if applied}
          Offset set to {offsetMs > 0 ? '+' : ''}{offsetMs}ms. Try another song!
        {:else}
          You hit {Math.abs(result.meanOffset).toFixed(1)}ms {result.meanOffset > 0 ? 'late' : 'early'} on average.
          <button class="link" onclick={applyOffset}>
            Adjust offset by {suggested > 0 ? '+' : ''}{suggested}ms
          </button>
        {/if}
      </div>
    {/if}
    {#if !online}
      <button class="btn" onclick={onRetry}><b class="kbd">R</b>RETRY</button>
    {/if}
    <button class="btn primary" onclick={onContinue}>{online ? 'VERSUS RESULTS ▶' : 'CONTINUE ▶'}</button>
  </footer>
</div>

<style>
  .results {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 0 22px 14px;
    overflow-y: auto;
  }
  header {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 14px;
    padding-top: 16px;
  }
  header .skew-chip {
    font: italic 900 22px var(--font-display);
    letter-spacing: 3px;
  }
  .song {
    display: flex;
    flex-direction: column;
  }
  .song b {
    font: italic 900 20px var(--font-display);
  }
  .song span {
    font-size: 12px;
    color: var(--dim);
  }
  .diff {
    padding: 2px 10px;
    font: italic 900 13px var(--font-display);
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
  .main {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(240px, 34%) 1fr;
    gap: 20px;
  }
  .left {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .jacket {
    width: min(200px, 60vw);
    aspect-ratio: 1;
    border-radius: 6px;
    overflow: hidden;
    box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.5);
    opacity: 0.85;
  }
  .jacket :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .grade {
    margin-top: -64px;
    font: italic 900 120px / 1 var(--font-display);
    letter-spacing: -6px;
    background-clip: text;
    -webkit-background-clip: text;
    color: transparent;
    background-image: linear-gradient(180deg, #ffffff 0%, #e3e9ff 44%, #7d87b8 50%, #c7d2ff 74%, #ffffff 100%);
    filter: drop-shadow(0 4px 0 #000) drop-shadow(0 0 20px rgba(120, 180, 255, 0.6));
  }
  .grade-SS {
    background-image: linear-gradient(180deg, #ffffff, #b9fbff 45%, #2fe6ff 50%, #e0fdff);
    filter: drop-shadow(0 4px 0 #000) drop-shadow(0 0 26px #2fe6ff);
  }
  .grade-S {
    background-image: linear-gradient(180deg, #fffbe0, #ffe27a 45%, #ffb81c 50%, #fff1b8);
    filter: drop-shadow(0 4px 0 #000) drop-shadow(0 0 24px #ffb81c);
  }
  .grade-A {
    background-image: linear-gradient(180deg, #f0fff4, #a6ffc4 45%, #35d35d 50%, #d4ffe0);
  }
  .grade-F {
    background-image: linear-gradient(180deg, #ffe0e5, #ff8a9b 45%, #e0263b 50%, #ffc2cb);
    filter: drop-shadow(0 4px 0 #000) drop-shadow(0 0 20px #e0263b);
  }
  .lamp {
    font: italic 900 18px var(--font-display);
    letter-spacing: 1px;
    text-shadow: 0 2px 0 #000;
  }
  .lamp-mfc {
    color: #7df9ff;
    text-shadow:
      0 0 12px #7df9ff,
      0 2px 0 #000;
  }
  .lamp-pfc {
    color: var(--yellow);
  }
  .lamp-fc {
    color: var(--green);
  }
  .lamp-clear {
    color: #bfe6ff;
  }
  .lamp-failed {
    color: var(--red);
  }
  .new-record {
    padding: 3px 14px;
    font: italic 900 14px var(--font-display);
    color: #3a0019;
    background: var(--yellow);
    border-radius: 3px;
    animation: glow 0.7s ease-in-out infinite alternate;
  }
  @keyframes glow {
    to {
      box-shadow: 0 0 20px var(--yellow);
    }
  }
  .note {
    font-size: 12px;
    color: var(--muted);
  }
  .right {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  .score {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 14px;
    padding: 10px 16px;
  }
  .score .label {
    font: italic 900 12px var(--font-display);
    color: var(--dim);
  }
  .score .value {
    font: italic 900 42px var(--font-mono);
    letter-spacing: 1px;
    text-shadow: 0 0 16px rgba(47, 230, 255, 0.5);
  }
  .delta {
    font: 700 12px var(--font-mono);
    color: var(--muted);
  }
  .delta.up {
    color: var(--green);
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }
  .stat {
    display: flex;
    flex-direction: column;
    padding: 8px 12px;
  }
  .stat span {
    font: italic 900 10px var(--font-display);
    letter-spacing: 1px;
    color: var(--dim);
  }
  .stat b {
    font: italic 900 22px var(--font-mono);
  }
  .stat small {
    font-size: 11px;
    color: var(--muted);
  }
  .breakdown {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 10px 14px;
  }
  .row {
    display: grid;
    grid-template-columns: 110px 1fr 50px;
    align-items: center;
    gap: 10px;
  }
  .j {
    font: italic 900 13px var(--font-display);
    color: var(--jc);
    text-shadow: 0 1px 0 #000;
  }
  .bar {
    height: 10px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.06);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, color-mix(in srgb, var(--jc) 60%, #000), var(--jc));
    animation: grow 0.8s cubic-bezier(0.2, 0.8, 0.3, 1);
    transform-origin: left;
  }
  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
  .row b {
    text-align: right;
    font: 700 15px var(--font-mono);
  }
  .graph {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 140px;
    padding: 8px;
  }
  .graph canvas {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 124px;
  }
  footer {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
  }
  .offset {
    margin-right: auto;
    font-size: 13px;
    color: var(--dim);
  }
  .link {
    margin-left: 6px;
    color: var(--cyan);
    text-decoration: underline;
    font-weight: 700;
  }
  @media (max-width: 860px) {
    .main {
      grid-template-columns: 1fr;
    }
    .stats {
      grid-template-columns: repeat(2, 1fr);
    }
  }
</style>
