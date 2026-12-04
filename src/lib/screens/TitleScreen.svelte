<script lang="ts">
  import { fly } from 'svelte/transition';
  import { audio } from '../audio';

  let {
    tutorialDone,
    overlayOpen,
    onStart,
    onTutorial,
    onOptions,
    onOnline,
  }: {
    tutorialDone: boolean;
    overlayOpen: boolean;
    onStart: () => void;
    onTutorial: () => void;
    onOptions: () => void;
    onOnline: () => void;
  } = $props();

  const ITEMS = [
    { id: 'start', label: 'GAME START', sub: 'Pick a song and play' },
    { id: 'online', label: 'ONLINE VERSUS', sub: 'Race friends live with a room code' },
    { id: 'tutorial', label: 'TUTORIAL', sub: 'Learn the basics in two minutes' },
    { id: 'options', label: 'OPTIONS', sub: 'Keys, scroll speed, offset & audio' },
  ] as const;

  let awake = $state(audio.ready);
  let index = $state(0);

  async function wake() {
    if (awake) return;
    await audio.unlock();
    audio.playSfx('start', 0.7);
    awake = true;
    index = tutorialDone ? 0 : 2;
  }

  function choose(i: number) {
    index = i;
    const id = ITEMS[i].id;
    audio.playSfx('select', 0.7);
    if (id === 'start') onStart();
    else if (id === 'online') onOnline();
    else if (id === 'tutorial') onTutorial();
    else onOptions();
  }

  function onKey(e: KeyboardEvent) {
    if (overlayOpen) return;
    if (!awake) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void wake();
      }
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = e.key === 'ArrowUp' ? -1 : 1;
      index = (index + d + ITEMS.length) % ITEMS.length;
      audio.playSfx('move', 0.6);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(index);
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="title arcade-bg">
  <div class="sunburst"></div>
  <div class="flare"></div>

  <div class="logo-wrap">
    <div class="eq" aria-hidden="true">
      {#each Array(18) as _, i}
        <span style:animation-delay="{(i * 137) % 900}ms"></span>
      {/each}
    </div>
    <h1 class="logo">
      <span class="beat">BEAT</span><span class="drop">DROP</span>
    </h1>
    <div class="edition skew-chip"><span>★ HYPER NIGHTCORE MIX ★</span></div>
  </div>

  {#if !awake}
    <button class="press blink" onclick={wake}>PRESS ENTER</button>
  {:else}
    <nav class="menu" in:fly={{ y: 24, duration: 260 }}>
      {#each ITEMS as item, i}
        <button
          class="item"
          class:active={i === index}
          onclick={() => choose(i)}
          onmouseenter={() => (index = i)}
        >
          <span class="label">{item.label}</span>
          <span class="sub">{item.sub}</span>
          {#if item.id === 'tutorial' && !tutorialDone}
            <span class="new">NEW PLAYER? START HERE!</span>
          {/if}
        </button>
      {/each}
    </nav>
  {/if}

  <footer>
    <span><b class="kbd">↑↓</b>Select <b class="kbd">ENTER</b>Decide</span>
    <span>PLAY WITH <b class="kbd">D</b><b class="kbd">F</b><b class="kbd">J</b><b class="kbd">K</b> OR <b class="kbd">←</b><b class="kbd">↓</b><b class="kbd">↑</b><b class="kbd">→</b></span>
    <span class="ver">VER. 2.0 · © 2026 BEATDROP</span>
  </footer>
</div>

<style>
  .title {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 40px;
  }
  .sunburst {
    position: absolute;
    left: 50%;
    top: 42%;
    width: 220vmax;
    height: 220vmax;
    margin: -110vmax 0 0 -110vmax;
    background: repeating-conic-gradient(rgba(255, 255, 255, 0.055) 0deg 7deg, transparent 7deg 15deg);
    mask-image: radial-gradient(circle, #000 0%, transparent 45%);
    -webkit-mask-image: radial-gradient(circle, #000 0%, transparent 45%);
    animation: spin 60s linear infinite;
  }
  .flare {
    position: absolute;
    left: 50%;
    top: 38%;
    width: 900px;
    height: 6px;
    margin-left: -450px;
    background: radial-gradient(ellipse, rgba(255, 255, 255, 0.85), rgba(120, 200, 255, 0.35) 30%, transparent 70%);
    filter: blur(2px);
    animation: flare 4s ease-in-out infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes flare {
    0%,
    100% {
      opacity: 0.35;
      transform: scaleX(0.7);
    }
    50% {
      opacity: 0.9;
      transform: scaleX(1);
    }
  }
  .logo-wrap {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }
  .logo {
    margin: 0;
    font: italic 900 clamp(64px, 13vw, 150px) / 1 var(--font-display);
    letter-spacing: -4px;
    transform: skewX(-6deg);
  }
  .logo span {
    display: inline-block;
    background-clip: text;
    -webkit-background-clip: text;
    color: transparent;
    filter: drop-shadow(0 4px 0 #04030c) drop-shadow(0 0 24px rgba(255, 63, 164, 0.5));
  }
  .beat {
    background-image: linear-gradient(180deg, #ffffff 0%, #e8ecff 45%, #8792c4 50%, #d4dcff 75%, #ffffff 100%);
  }
  .drop {
    background-image: linear-gradient(180deg, #fff1fa 0%, #ff8ccc 45%, #c2186b 50%, #ff5fb5 80%, #ffd1ea 100%);
    margin-left: 6px;
  }
  .edition {
    font: italic 900 15px var(--font-display);
    letter-spacing: 2px;
    color: #fff;
  }
  .eq {
    position: absolute;
    bottom: 44%;
    display: flex;
    gap: 6px;
    height: 60px;
    align-items: flex-end;
    opacity: 0.35;
  }
  .eq span {
    width: 10px;
    height: 100%;
    background: linear-gradient(0deg, var(--cyan), var(--pink));
    transform-origin: bottom;
    animation: eq 0.9s ease-in-out infinite alternate;
  }
  @keyframes eq {
    from {
      transform: scaleY(0.15);
    }
    to {
      transform: scaleY(1);
    }
  }
  .press {
    position: relative;
    font: italic 900 28px var(--font-display);
    letter-spacing: 6px;
    color: #fff;
    text-shadow:
      0 0 14px var(--cyan),
      0 2px 0 #000;
  }
  .menu {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(440px, 90vw);
  }
  .item {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 12px 26px;
    text-align: left;
    transform: skewX(-12deg);
    background: linear-gradient(90deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.02));
    border-left: 5px solid rgba(255, 255, 255, 0.25);
    transition:
      transform 0.15s,
      background 0.15s,
      border-color 0.15s;
  }
  .item > span {
    transform: skewX(12deg);
  }
  .item .label {
    font: italic 900 24px var(--font-display);
    letter-spacing: 1px;
  }
  .item .sub {
    font-size: 12px;
    color: var(--dim);
  }
  .item.active {
    transform: skewX(-12deg) translateX(14px);
    background: linear-gradient(90deg, rgba(255, 63, 164, 0.55), rgba(47, 230, 255, 0.12));
    border-left-color: #fff;
    box-shadow: 0 0 24px rgba(255, 63, 164, 0.35);
  }
  .item.active .label {
    text-shadow: 0 0 12px rgba(255, 255, 255, 0.8);
  }
  .new {
    position: absolute;
    right: 14px;
    top: 50%;
    margin-top: -10px;
    padding: 2px 8px;
    font: italic 900 10px var(--font-display);
    color: #200;
    background: var(--yellow);
    border-radius: 3px;
    animation: bob 0.8s ease-in-out infinite alternate;
  }
  @keyframes bob {
    to {
      margin-top: -14px;
    }
  }
  footer {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 22px;
    font-size: 12px;
    color: var(--dim);
    background: linear-gradient(0deg, rgba(0, 0, 0, 0.75), transparent);
  }
  .ver {
    font-family: var(--font-mono);
    color: var(--muted);
  }
  @media (max-width: 640px) {
    footer span:not(:first-child) {
      display: none;
    }
  }
</style>
