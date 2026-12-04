<script lang="ts">
  import { onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { audio } from '../audio';
  import { buildPlayConfig } from '../game/mods';
  import { GameSession } from '../game/session';
  import { LESSONS, OUTRO_LINES, TUTORIAL_BPM } from '../game/tutorial';
  import type { Lesson } from '../game/tutorial';
  import type { Chart, PlayResult } from '../game/types';
  import { TUTORIAL_SONG, loadSongAudio } from '../library';
  import type { Settings } from '../settings';

  let { settings, onExit }: { settings: Settings; onExit: (completed: boolean) => void } = $props();

  type Phase = 'loading' | 'intro' | 'playing' | 'review' | 'outro';
  let phase = $state<Phase>('loading');
  let lessonIndex = $state(0);
  let last = $state<PlayResult | null>(null);
  let passed = $state(false);
  let canvas: HTMLCanvasElement;
  let session: GameSession | null = null;
  let buffer: AudioBuffer | null = null;
  let destroyed = false;

  const lesson = $derived(LESSONS[lessonIndex]);
  const BAR_SEC = (60 / TUTORIAL_BPM) * 4;

  function lessonChart(l: Lesson): Chart {
    const end = Math.max(...l.notes.map((n) => n.timeMs + n.holdMs));
    return {
      songId: TUTORIAL_SONG.id,
      difficulty: 'Easy',
      bpm: TUTORIAL_BPM,
      notes: l.notes,
      level: 1,
      radar: { stream: 0, voltage: 0, air: 0, freeze: 0, chaos: 0 },
      songLengthMs: end + 2000,
    };
  }

  async function load() {
    await audio.unlock();
    buffer = await loadSongAudio(TUTORIAL_SONG.id, 1);
    if (!destroyed) phase = 'intro';
  }

  function startLesson() {
    if (!buffer) return;
    session?.destroy();
    phase = 'playing';
    audio.playSfx('select', 0.6);
    const l = lesson;
    session = new GameSession({
      canvas,
      chart: lessonChart(l),
      song: {
        id: TUTORIAL_SONG.id,
        title: l.title,
        artist: 'Tutorial',
        bpm: TUTORIAL_BPM,
        colors: TUTORIAL_SONG.theme.colors,
        pattern: TUTORIAL_SONG.theme.pattern,
      },
      difficulty: 'Easy',
      buffer,
      play: buildPlayConfig(['NF']),
      settings: { ...($state.snapshot(settings) as Settings), showUrBar: true },
      loop: { start: BAR_SEC, end: BAR_SEC * 9 },
      leadInMs: 800,
      minimal: true,
      onComplete: finish,
      onPauseRequest: abortLesson,
    });
    session.start();
  }

  function finish(r: PlayResult) {
    session?.destroy();
    session = null;
    last = r;
    passed = lesson.passed(r);
    phase = 'review';
    audio.playSfx(passed ? 'clear' : 'back', 0.6);
  }

  function abortLesson() {
    session?.destroy();
    session = null;
    phase = 'intro';
  }

  function next() {
    audio.playSfx('select', 0.6);
    if (lessonIndex + 1 >= LESSONS.length) phase = 'outro';
    else {
      lessonIndex++;
      phase = 'intro';
    }
  }

  function onKey(e: KeyboardEvent) {
    if (phase === 'playing' || phase === 'loading') {
      if (phase === 'loading' && e.key === 'Escape') onExit(false);
      return;
    }
    if (phase === 'intro') {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        startLesson();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        audio.playSfx('back', 0.6);
        onExit(false);
      }
    } else if (phase === 'review') {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (passed) next();
        else startLesson();
      } else if (e.code === 'KeyR') {
        startLesson();
      } else if (e.key === 'Escape' || e.code === 'KeyS') {
        e.preventDefault();
        next();
      }
    } else if (phase === 'outro' && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
      e.preventDefault();
      audio.playSfx('start', 0.6);
      onExit(true);
    }
  }

  onMount(() => {
    void load();
    return () => {
      destroyed = true;
      session?.destroy();
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="tutorial">
  <canvas bind:this={canvas} class:hidden={phase !== 'playing'}></canvas>

  {#if phase === 'playing'}
    <div class="lesson-hud" in:fly={{ y: -20, duration: 250 }}>
      <span class="step">LESSON {lessonIndex + 1}/{LESSONS.length}</span>
      <b>{lesson.title}</b>
      <span class="goal">GOAL: {lesson.goalText}</span>
      <span class="esc"><b class="kbd">ESC</b>stop</span>
    </div>
    {#if lesson.focusTiming}
      <div class="callout" in:fade={{ delay: 400 }}>◀ EARLY · · · watch the ticks · · · LATE ▶</div>
    {/if}
  {:else}
    <div class="card-wrap arcade-bg">
      {#if phase === 'loading'}
        <div class="card panel" in:fade>
          <h2 class="chrome">TUTORIAL</h2>
          <p>Warming up the beat…</p>
        </div>
      {:else if phase === 'intro'}
        {#key lessonIndex}
          <div class="card panel" in:fly={{ x: 40, duration: 250 }}>
            <div class="skew-chip"><span>LESSON {lessonIndex + 1}/{LESSONS.length}</span></div>
            <h2 class="chrome">{lesson.title}</h2>
            <ul>
              {#each lesson.lines as line}
                <li>{line}</li>
              {/each}
            </ul>
            <div class="goal-box">GOAL: {lesson.goalText}</div>
            <div class="actions">
              <button class="btn" onclick={() => onExit(false)}>SKIP TUTORIAL</button>
              <button class="btn go" onclick={startLesson}>START ▶</button>
            </div>
            <small class="hint"><b class="kbd">ENTER</b>start <b class="kbd">ESC</b>leave</small>
          </div>
        {/key}
      {:else if phase === 'review' && last}
        <div class="card panel" in:fly={{ y: 20, duration: 250 }}>
          <h2 class="chrome" class:fail={!passed}>{passed ? 'LESSON CLEAR!' : 'ALMOST!'}</h2>
          <div class="review-stats">
            <span><small>HITS</small><b>{last.counts.marvelous + last.counts.perfect + last.counts.great + last.counts.good}/{last.totalNotes}</b></span>
            <span><small>ACCURACY</small><b>{last.accuracy.toFixed(1)}%</b></span>
            <span><small>MAX COMBO</small><b>{last.maxCombo}</b></span>
            <span><small>UR</small><b>{last.unstableRate.toFixed(1)}</b></span>
          </div>
          <p class="verdict">{passed ? 'Nice work. On to the next one!' : `Goal: ${lesson.goalText}. Give it another go!`}</p>
          <div class="actions">
            <button class="btn" onclick={startLesson}><b class="kbd">R</b>RETRY</button>
            <button class="btn go" onclick={next}>{passed ? 'NEXT ▶' : 'SKIP ▶'}</button>
          </div>
        </div>
      {:else if phase === 'outro'}
        <div class="card panel" in:fly={{ y: 20, duration: 250 }}>
          <h2 class="chrome">YOU'RE READY!</h2>
          <ul>
            {#each OUTRO_LINES as line}
              <li>{line}</li>
            {/each}
          </ul>
          <div class="actions">
            <button class="btn primary" onclick={() => onExit(true)}>LET'S PLAY! ▶</button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .tutorial {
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
  canvas.hidden {
    visibility: hidden;
  }
  .lesson-hud {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 8px 18px;
    border-radius: 30px;
    background: rgba(5, 4, 14, 0.85);
    border: 1px solid var(--line);
    white-space: nowrap;
  }
  .lesson-hud b {
    font: italic 900 16px var(--font-display);
  }
  .step {
    font: italic 900 11px var(--font-display);
    color: var(--cyan);
  }
  .goal {
    font-size: 13px;
    color: var(--yellow);
  }
  .esc {
    font-size: 12px;
    color: var(--muted);
  }
  .callout {
    position: absolute;
    left: 50%;
    bottom: 60px;
    transform: translateX(-50%);
    font: italic 900 13px var(--font-display);
    color: #fff;
    text-shadow: 0 0 10px var(--cyan);
    white-space: nowrap;
  }
  .card-wrap {
    display: grid;
    place-items: center;
    padding: 20px;
  }
  .card {
    position: relative;
    width: min(620px, 94vw);
    padding: 30px 30px 20px;
  }
  .card .skew-chip {
    position: absolute;
    top: -16px;
    left: 24px;
    font: italic 900 14px var(--font-display);
    letter-spacing: 2px;
  }
  h2 {
    margin: 0 0 12px;
    font-size: 36px;
    line-height: 1.1;
  }
  h2.fail {
    filter: drop-shadow(0 2px 0 #050510) drop-shadow(0 0 10px rgba(255, 80, 110, 0.6));
  }
  ul {
    margin: 0;
    padding-left: 20px;
    color: var(--text);
    line-height: 1.6;
  }
  .goal-box {
    margin-top: 16px;
    padding: 8px 12px;
    font: italic 900 14px var(--font-display);
    color: #2a1a00;
    background: linear-gradient(180deg, #fff3a0, var(--yellow));
    border-radius: 6px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 22px;
  }
  .hint {
    display: block;
    margin-top: 10px;
    text-align: right;
    color: var(--muted);
  }
  .review-stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }
  .review-stats span {
    display: flex;
    flex-direction: column;
    padding: 8px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.35);
  }
  .review-stats small {
    font: italic 900 10px var(--font-display);
    color: var(--dim);
  }
  .review-stats b {
    font: italic 900 22px var(--font-mono);
  }
  .verdict {
    color: var(--dim);
  }
  @media (max-width: 560px) {
    .review-stats {
      grid-template-columns: repeat(2, 1fr);
    }
    .lesson-hud .goal,
    .lesson-hud .esc {
      display: none;
    }
  }
</style>
