<script lang="ts">
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import type { GrooveRadar } from '../game/types';

  let { radar, color = '#2fe6ff' }: { radar: GrooveRadar; color?: string } = $props();

  const LABELS = ['STREAM', 'VOLTAGE', 'AIR', 'FREEZE', 'CHAOS'];
  const CX = 110;
  const CY = 104;
  const R = 70;

  const values = new Tween([0, 0, 0, 0, 0], { duration: 260, easing: cubicOut });

  $effect(() => {
    values.target = [radar.stream, radar.voltage, radar.air, radar.freeze, radar.chaos];
  });

  function point(i: number, v: number): [number, number] {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [CX + Math.cos(a) * R * v, CY + Math.sin(a) * R * v];
  }

  function polygon(vals: number[]): string {
    return vals
      .map((v, i) => point(i, Math.max(0.04, v)))
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
  }

  const rings = [0.25, 0.5, 0.75, 1].map((r) => polygon([r, r, r, r, r]));
  const spokes = [0, 1, 2, 3, 4].map((i) => point(i, 1));
  const labels = LABELS.map((text, i) => {
    const [x, y] = point(i, 1.24);
    return { text, x, y };
  });
  const shape = $derived(polygon(values.current));
</script>

<svg class="radar" viewBox="0 0 220 200" role="img" aria-label="Groove radar">
  {#each rings as ring}
    <polygon class="ring" points={ring} />
  {/each}
  {#each spokes as [x, y]}
    <line class="spoke" x1={CX} y1={CY} x2={x} y2={y} />
  {/each}
  <polygon class="shape" points={shape} style:--rc={color} />
  {#each labels as l}
    <text x={l.x} y={l.y + 4} text-anchor="middle">{l.text}</text>
  {/each}
</svg>

<style>
  .radar {
    width: 100%;
    height: auto;
    overflow: visible;
  }
  .ring {
    fill: rgba(255, 255, 255, 0.025);
    stroke: rgba(255, 255, 255, 0.16);
    stroke-width: 1;
  }
  .spoke {
    stroke: rgba(255, 255, 255, 0.12);
  }
  .shape {
    fill: var(--rc);
    fill-opacity: 0.38;
    stroke: var(--rc);
    stroke-width: 2.5;
    stroke-linejoin: round;
    filter: drop-shadow(0 0 6px var(--rc));
  }
  text {
    font: italic 900 9px var(--font-display);
    fill: rgba(255, 255, 255, 0.7);
    letter-spacing: 0.5px;
  }
</style>
