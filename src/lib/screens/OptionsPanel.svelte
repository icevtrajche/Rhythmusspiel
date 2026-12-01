<script lang="ts">
  import { fade, scale } from 'svelte/transition';
  import { audio } from '../audio';
  import { DEFAULT_SETTINGS, RESERVED_CODES, keyLabel } from '../settings';
  import type { NoteColorMode, Settings } from '../settings';

  let {
    settings,
    onChange,
    onClose,
    onResetRecords,
  }: {
    settings: Settings;
    onChange: (s: Settings) => void;
    onClose: () => void;
    onResetRecords: () => void;
  } = $props();

  let rebinding = $state<number | null>(null);
  let confirmReset = $state(false);
  let resetDone = $state(false);

  const ARROWS = ['◀', '▼', '▲', '▶'];

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    onChange({ ...settings, [key]: value });
  }

  function nudge(key: 'scrollSpeed' | 'offsetMs', delta: number, min: number, max: number) {
    const v = Math.round((settings[key] + delta) * 100) / 100;
    set(key, Math.max(min, Math.min(max, v)));
    audio.playSfx('move', 0.5);
  }

  function setColors(mode: NoteColorMode) {
    set('noteColors', mode);
    audio.playSfx('toggle', 0.6);
  }

  function flip(key: 'hitSounds' | 'showUrBar' | 'showFastSlow') {
    set(key, !settings[key]);
    audio.playSfx('toggle', 0.6);
  }

  function resetKeys() {
    set('keys', structuredClone(DEFAULT_SETTINGS.keys));
    audio.playSfx('back', 0.6);
  }

  function resetScores() {
    if (!confirmReset) {
      confirmReset = true;
      return;
    }
    onResetRecords();
    confirmReset = false;
    resetDone = true;
  }

  function close() {
    audio.playSfx('back', 0.6);
    onClose();
  }

  function onKey(e: KeyboardEvent) {
    if (rebinding !== null) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') {
        rebinding = null;
        return;
      }
      if (RESERVED_CODES.has(e.code) || e.repeat) return;
      const keys = settings.keys.map((k) => ({ ...k })) as Settings['keys'];
      const other = keys.findIndex((k) => k.code === e.code);
      if (other >= 0 && other !== rebinding) keys[other] = { ...keys[rebinding] };
      keys[rebinding] = { code: e.code, label: keyLabel(e.code, e.key) };
      set('keys', keys);
      audio.playSfx('select', 0.6);
      rebinding = null;
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="overlay" transition:fade={{ duration: 120 }}>
  <button class="backdrop" aria-label="Close options" onclick={close}></button>
  <div class="options panel" role="dialog" aria-modal="true" aria-label="Options" transition:scale={{ start: 0.94, duration: 160 }}>
    <header>
      <div class="skew-chip"><span>OPTIONS</span></div>
      <button class="btn primary" onclick={close}>DONE</button>
    </header>

    <div class="cols">
      <section>
        <h3>GAMEPLAY</h3>
        <div class="row">
          <span class="name">Scroll speed<small>How fast arrows travel (1 = slow, 8 = very fast)</small></span>
          <span class="stepper">
            <button onclick={() => nudge('scrollSpeed', -0.25, 1, 8)} aria-label="Slower">−</button>
            <b>×{settings.scrollSpeed.toFixed(2)}</b>
            <button onclick={() => nudge('scrollSpeed', 0.25, 1, 8)} aria-label="Faster">+</button>
          </span>
        </div>
        <input
          type="range"
          min="1"
          max="8"
          step="0.25"
          value={settings.scrollSpeed}
          oninput={(e) => set('scrollSpeed', Number(e.currentTarget.value))}
          aria-label="Scroll speed"
        />

        <div class="row">
          <span class="name">Arrow colours<small>Rhythm = DDR “NOTE” colours, Lane = one colour per lane</small></span>
          <span class="seg">
            <button class:on={settings.noteColors === 'rhythm'} onclick={() => setColors('rhythm')}>RHYTHM</button>
            <button class:on={settings.noteColors === 'lane'} onclick={() => setColors('lane')}>LANE</button>
          </span>
        </div>

        <div class="row">
          <span class="name">Background dim<small>{Math.round(settings.bgDim * 100)}%</small></span>
        </div>
        <input
          type="range"
          min="0"
          max="0.9"
          step="0.05"
          value={settings.bgDim}
          oninput={(e) => set('bgDim', Number(e.currentTarget.value))}
          aria-label="Background dim"
        />

        <div class="row">
          <span class="name">Unstable rate bar<small>Hit-error meter under the playfield</small></span>
          <button class="toggle" class:on={settings.showUrBar} onclick={() => flip('showUrBar')}>{settings.showUrBar ? 'ON' : 'OFF'}</button>
        </div>
        <div class="row">
          <span class="name">FAST / SLOW<small>Shows whether a hit was early or late</small></span>
          <button class="toggle" class:on={settings.showFastSlow} onclick={() => flip('showFastSlow')}>{settings.showFastSlow ? 'ON' : 'OFF'}</button>
        </div>
      </section>

      <section>
        <h3>TIMING</h3>
        <div class="row">
          <span class="name">Audio offset<small>Hitting late on average? Raise it. Early? Lower it.</small></span>
          <span class="stepper">
            <button onclick={() => nudge('offsetMs', -5, -200, 200)} aria-label="Offset −5ms">−5</button>
            <button onclick={() => nudge('offsetMs', -1, -200, 200)} aria-label="Offset −1ms">−1</button>
            <b>{settings.offsetMs > 0 ? '+' : ''}{settings.offsetMs}ms</b>
            <button onclick={() => nudge('offsetMs', 1, -200, 200)} aria-label="Offset +1ms">+1</button>
            <button onclick={() => nudge('offsetMs', 5, -200, 200)} aria-label="Offset +5ms">+5</button>
          </span>
        </div>

        <h3>AUDIO</h3>
        <div class="row">
          <span class="name">Music volume<small>{Math.round(settings.musicVolume * 100)}%</small></span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={settings.musicVolume}
          oninput={(e) => set('musicVolume', Number(e.currentTarget.value))}
          aria-label="Music volume"
        />
        <div class="row">
          <span class="name">Effects volume<small>{Math.round(settings.sfxVolume * 100)}%</small></span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={settings.sfxVolume}
          oninput={(e) => set('sfxVolume', Number(e.currentTarget.value))}
          aria-label="Effects volume"
        />
        <div class="row">
          <span class="name">Hit sounds<small>A click on every key press</small></span>
          <button class="toggle" class:on={settings.hitSounds} onclick={() => flip('hitSounds')}>{settings.hitSounds ? 'ON' : 'OFF'}</button>
        </div>

        <h3>CONTROLS</h3>
        <div class="keys">
          {#each settings.keys as k, i}
            <button class="key" class:listening={rebinding === i} onclick={() => (rebinding = i)}>
              <span class="arrow">{ARROWS[i]}</span>
              <b>{rebinding === i ? '…' : k.label}</b>
            </button>
          {/each}
        </div>
        <p class="note">
          {#if rebinding !== null}
            Press a key for lane {ARROWS[rebinding]} (Esc cancels).
          {:else}
            Click a lane to rebind it. The arrow keys always work too.
          {/if}
        </p>
        <button class="link" onclick={resetKeys}>Reset to D F J K</button>

        <h3>DATA</h3>
        <button class="btn danger" onclick={resetScores}>
          {resetDone ? 'SCORES CLEARED' : confirmReset ? 'REALLY? CLICK AGAIN' : 'RESET ALL SCORES'}
        </button>
      </section>
    </div>
  </div>
</div>

<style>
  .options {
    position: relative;
    width: min(900px, 96vw);
    max-height: 92vh;
    overflow-y: auto;
    padding: 18px 24px 22px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  header .skew-chip {
    font: italic 900 22px var(--font-display);
    letter-spacing: 3px;
  }
  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 28px;
  }
  h3 {
    margin: 18px 0 8px;
    font: italic 900 12px var(--font-display);
    letter-spacing: 2px;
    color: var(--cyan);
    border-bottom: 1px solid var(--line);
    padding-bottom: 4px;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 8px 0 4px;
  }
  .name {
    display: flex;
    flex-direction: column;
    font-weight: 700;
  }
  .name small {
    font-weight: 400;
    font-size: 12px;
    color: var(--dim);
  }
  .stepper {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .stepper b {
    min-width: 66px;
    text-align: center;
    font: 700 15px var(--font-mono);
  }
  .stepper button,
  .seg button,
  .toggle {
    padding: 4px 10px;
    font: italic 900 12px var(--font-display);
    border-radius: 5px;
    border: 1px solid var(--line);
    background: rgba(255, 255, 255, 0.07);
  }
  .stepper button:hover,
  .seg button:hover,
  .toggle:hover {
    background: rgba(255, 255, 255, 0.16);
  }
  .seg {
    display: flex;
  }
  .seg button:first-child {
    border-radius: 5px 0 0 5px;
  }
  .seg button:last-child {
    border-radius: 0 5px 5px 0;
  }
  .seg button.on,
  .toggle.on {
    color: #0a0a12;
    background: linear-gradient(180deg, #b6fbff, var(--cyan));
    border-color: #fff;
  }
  .toggle {
    min-width: 58px;
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--pink);
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
  }
  .key {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 0;
    border-radius: 8px;
    background: linear-gradient(180deg, #ffffff, #c9cfe6);
    color: #0c0c18;
    box-shadow: 0 4px 0 #6b7294;
  }
  .key b {
    font: 900 18px var(--font-mono);
  }
  .key .arrow {
    font-size: 12px;
    color: #555c7a;
  }
  .key.listening {
    background: linear-gradient(180deg, #fff3a0, var(--yellow));
    animation: pulse 0.6s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      transform: translateY(-2px);
    }
  }
  .note {
    margin: 8px 0 4px;
    font-size: 12px;
    color: var(--dim);
  }
  .link {
    font-size: 12px;
    color: var(--cyan);
    text-decoration: underline;
  }
  .btn.danger {
    background: linear-gradient(180deg, #ff8a9b 0%, #e0263b 50%, #b3142a 51%, #ef3a50 100%);
  }
  @media (max-width: 720px) {
    .cols {
      grid-template-columns: 1fr;
      gap: 0;
    }
  }
</style>
