# BEATDROP ★ Hyper Nightcore Mix

A DDR/StepMania-style 4-lane rhythm game for the browser, built with Svelte 5 + TypeScript + Vite.
All music is original and synthesized live in your browser, and every chart is generated from that music, so the arrows land on sounds you can actually hear.

```bash
npm install
npm run dev     # play at http://localhost:5173
npm run build   # production build in dist/
npm run check   # svelte-check + tsc
```

## Features

- **8 songs**: five new nightcore-style tracks (168–190 BPM: happy hardcore, kawaii, J-core, eurobeat and speedcore) plus remakes of the original three (synthwave, chiptune, darksynth).
- **4 difficulties per song** (Easy / Normal / Hard / Expert) with levels 1–15 and a DDR-style **groove radar** (stream, voltage, air, freeze, chaos).
- **Old-school skin**: chunky arrows coloured by rhythm (red quarters, blue eighths, yellow sixteenths …), grey step-zone receptors that flash on the beat, striped green freeze arrows, chrome judgement text and a segmented life gauge.
- **Judgements**: MARVELOUS (±18 ms), PERFECT (±40 ms), GREAT (±75 ms), GOOD (±120 ms), MISS, plus freeze OK/NG.
- **Combo multiplier**: ×2 at 10 combo, ×3 at 25 and ×4 at 50.
- **Unstable-rate bar**: osu!-style hit-error meter with live UR and average offset, FAST/SLOW indicators, and a timing graph on the results screen. If you're consistently early or late, the results screen offers a one-click offset fix.
- **Mods**: EZ, NF, HT, HR, SD, PF, DT, **NC** (sped up *and* pitched up, real nightcore), HD, SU (Sudden), FL (Flashlight), MR (Mirror), RD (Random), RV (Reverse/upscroll), AT (Autoplay).
- **Music wheel song select** with jacket art, live song previews, personal bests and clear lamps (CLEAR / FC / PFC / MFC).
- **Interactive tutorial**: five short lessons (tapping, timing & UR, jumps, freeze arrows, combo multiplier).
- **Options**: scroll speed, key rebinding, audio offset, volumes, hit sounds, arrow colour mode, background dim.
- Keyboard (D F J K or the arrow keys), and touch on phones/tablets.

## Controls

| Where       | Keys |
|-------------|------|
| Gameplay    | `D` `F` `J` `K` or `←` `↓` `↑` `→` · `Esc` pause |
| Song select | `↑↓` song · `←→` difficulty · `Tab` mods · `R` random · `O` options · `T` tutorial · `Enter` start |
| Results     | `Enter` continue · `R` retry |

## How it works

```
src/lib/music/    songs.ts       song definitions: chord loops, melodies, arrangement
                  composer.ts    sections + layers → note events
                  synth.ts       offline DSP synth (supersaws, FM piano, drums, sidechain, reverb, delay)
                  render.worker  renders songs in a Web Worker
src/lib/game/     chartGenerator generates charts from the music events
                  engine.ts      judgements, freeze arrows, combo multiplier, life, mods, UR
                  renderer.ts    canvas playfield + HUD (sprites, effects, UR bar)
                  session.ts     audio-clock sync, input, pause, end of stage
src/lib/screens/  Svelte screens: title, song select, mods, options, gameplay, results, tutorial
```

Timing follows the audio clock (`AudioContext.getOutputTimestamp`) and uses the key event's own timestamp, so judgements don't depend on frame rate. Settings and scores are stored in `localStorage`.
