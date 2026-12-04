<script lang="ts">
  import { fade, scale } from 'svelte/transition';
  import { audio } from '../audio';
  import { MODS, scoreMultiplier, toggleMod } from '../game/mods';
  import type { ModCategory } from '../game/mods';
  import type { ModId } from '../game/types';

  let { mods, onChange, onClose }: { mods: ModId[]; onChange: (m: ModId[]) => void; onClose: () => void } = $props();

  const GROUPS: { id: ModCategory; label: string }[] = [
    { id: 'reduction', label: 'DIFFICULTY REDUCTION' },
    { id: 'increase', label: 'DIFFICULTY INCREASE' },
    { id: 'fun', label: 'SPECIAL' },
  ];
  const ORDERED = GROUPS.flatMap((g) => MODS.filter((m) => m.category === g.id));

  let focus = $state(0);
  const multiplier = $derived(scoreMultiplier(mods));

  function toggle(id: ModId) {
    onChange(toggleMod(mods, id));
    audio.playSfx('toggle', 0.7);
  }

  function close() {
    audio.playSfx('back', 0.6);
    onClose();
  }

  function onKey(e: KeyboardEvent) {
    switch (e.key) {
      case 'Escape':
      case 'Tab':
        e.preventDefault();
        close();
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        e.preventDefault();
        focus = (focus + 1) % ORDERED.length;
        audio.playSfx('move', 0.5);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        e.preventDefault();
        focus = (focus - 1 + ORDERED.length) % ORDERED.length;
        audio.playSfx('move', 0.5);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        toggle(ORDERED[focus].id);
        break;
      case 'Backspace':
        e.preventDefault();
        onChange([]);
        audio.playSfx('back', 0.5);
        break;
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="overlay" transition:fade={{ duration: 120 }}>
  <button class="backdrop" aria-label="Close mods" onclick={close}></button>
  <div class="mod-panel panel" role="dialog" aria-modal="true" aria-label="Mods" transition:scale={{ start: 0.94, duration: 160 }}>
    <header>
      <div class="skew-chip"><span>MODS</span></div>
      <span class="mult" class:up={multiplier > 1} class:down={multiplier < 1}>SCORE ×{multiplier.toFixed(2)}</span>
    </header>

    {#each GROUPS as g}
      <section>
        <h3>{g.label}</h3>
        <div class="grid">
          {#each ORDERED.filter((m) => m.category === g.id) as m (m.id)}
            <button
              class="card"
              class:on={mods.includes(m.id)}
              class:focus={ORDERED[focus].id === m.id}
              style:--mc={m.color}
              onclick={() => toggle(m.id)}
              onmouseenter={() => (focus = ORDERED.indexOf(m))}
            >
              <span class="badge">{m.id}</span>
              <span class="text">
                <b>{m.name}</b>
                <small>{m.description}</small>
              </span>
              <span class="x">×{m.multiplier.toFixed(2)}</span>
            </button>
          {/each}
        </div>
      </section>
    {/each}

    <footer>
      <span class="hint"><b class="kbd">←→</b>Move <b class="kbd">ENTER</b>Toggle <b class="kbd">⌫</b>Clear <b class="kbd">TAB</b>Close</span>
      <button class="btn" onclick={() => onChange([])}>RESET</button>
      <button class="btn primary" onclick={close}>DONE</button>
    </footer>
  </div>
</div>

<style>
  .mod-panel {
    position: relative;
    width: min(980px, 96vw);
    max-height: 92vh;
    overflow-y: auto;
    padding: 18px 22px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
  }
  header .skew-chip {
    font: italic 900 22px var(--font-display);
    letter-spacing: 3px;
  }
  .mult {
    font: italic 900 18px var(--font-display);
    color: var(--dim);
  }
  .mult.up {
    color: var(--yellow);
    text-shadow: 0 0 10px rgba(255, 210, 63, 0.6);
  }
  .mult.down {
    color: #8fa3c7;
  }
  h3 {
    margin: 14px 0 8px;
    font: italic 900 12px var(--font-display);
    letter-spacing: 2px;
    color: var(--dim);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 8px;
  }
  .card {
    display: grid;
    grid-template-columns: 52px 1fr auto;
    align-items: center;
    gap: 12px;
    padding: 8px 12px 8px 8px;
    text-align: left;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.1);
    transition:
      background 0.12s,
      border-color 0.12s,
      transform 0.12s;
  }
  .card.focus {
    border-color: rgba(255, 255, 255, 0.55);
    transform: translateY(-1px);
  }
  .card.on {
    background: linear-gradient(90deg, color-mix(in srgb, var(--mc) 38%, transparent), rgba(255, 255, 255, 0.03));
    border-color: var(--mc);
    box-shadow: 0 0 16px color-mix(in srgb, var(--mc) 40%, transparent);
  }
  .badge {
    display: grid;
    place-items: center;
    width: 46px;
    height: 46px;
    font: italic 900 17px var(--font-display);
    color: #fff;
    clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.18), rgba(255, 255, 255, 0.04));
    text-shadow: 0 1px 0 #000;
    transition: transform 0.15s;
  }
  .card.on .badge {
    color: #0a0a12;
    text-shadow: none;
    background: linear-gradient(180deg, #fff, var(--mc));
    transform: rotate(-8deg) scale(1.06);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .text b {
    font: italic 900 14px var(--font-display);
  }
  .text small {
    font-size: 12px;
    color: var(--dim);
    line-height: 1.3;
  }
  .x {
    font: 700 12px var(--font-mono);
    color: var(--muted);
  }
  .card.on .x {
    color: #fff;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 16px;
  }
  .hint {
    margin-right: auto;
    font-size: 12px;
    color: var(--dim);
  }
  @media (max-width: 640px) {
    .hint {
      display: none;
    }
  }
</style>
