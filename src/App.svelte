<script lang="ts">
  import { fade } from 'svelte/transition';
  import { audio } from './lib/audio';
  import type { MusicHandle } from './lib/audio';
  import type { Difficulty, ModId, PlayResult } from './lib/game/types';
  import { SONGS } from './lib/library';
  import { loadAppState, resetRecords, saveAppState, saveResult } from './lib/records';
  import type { SaveOutcome } from './lib/records';
  import Gameplay from './lib/screens/Gameplay.svelte';
  import OptionsPanel from './lib/screens/OptionsPanel.svelte';
  import Results from './lib/screens/Results.svelte';
  import SongSelect from './lib/screens/SongSelect.svelte';
  import TitleScreen from './lib/screens/TitleScreen.svelte';
  import Tutorial from './lib/screens/Tutorial.svelte';
  import OnlineRoom from './lib/screens/OnlineRoom.svelte';
  import type { Room } from './lib/online/room';
  import type { RoomSettings } from './lib/online/roomLogic';
  import { normalizeRoomCode } from './lib/online/roomLogic';
  import { onlineConfigured } from './lib/online/supabase';
  import { loadSettings, saveSettings } from './lib/settings';
  import type { Settings } from './lib/settings';

  type Screen = 'title' | 'select' | 'play' | 'results' | 'tutorial' | 'online' | 'pick';

  const initial = loadAppState(SONGS[0].id);
  const params = new URLSearchParams(location.search);
  const inviteCode = normalizeRoomCode(params.get('room') ?? '');
  // Coming back from GitHub login (or opening an invite link) lands in the online screen.
  const returningOnline = onlineConfigured && (!!inviteCode || params.has('code'));

  let screen = $state<Screen>(returningOnline ? 'online' : 'title');
  let settings = $state<Settings>(loadSettings());
  let songId = $state(SONGS.some((s) => s.id === initial.songId) ? initial.songId : SONGS[0].id);
  let difficulty = $state<Difficulty>(initial.difficulty);
  let mods = $state<ModId[]>(initial.mods);
  let tutorialDone = $state(initial.tutorialDone);
  let optionsOpen = $state(false);
  let result = $state<PlayResult | null>(null);
  let outcome = $state<SaveOutcome | null>(null);
  let resultMusic = $state.raw<MusicHandle | null>(null);
  let playKey = $state(0);

  // Online versus
  let room = $state.raw<Room | null>(null);
  let onlinePlay = $state.raw<{ round: number; settings: RoomSettings } | null>(null);
  let pick = $state<RoomSettings>({ songId: SONGS[0].id, difficulty: 'Normal', mods: [] });

  $effect(() => {
    const r = room;
    if (!r) return;
    return r.onEvent((e) => {
      if (e.type !== 'start') return;
      optionsOpen = false;
      onlinePlay = { round: e.round, settings: e.settings };
      playKey++;
      screen = 'play';
    });
  });

  function setRoom(r: Room | null) {
    room = r;
    if (!r) onlinePlay = null;
  }

  function backToRoom() {
    void room?.backToLobby();
    onlinePlay = null;
    screen = room ? 'online' : 'title';
  }

  function openPicker() {
    const s = room?.snapshot().settings;
    pick = s ? { songId: s.songId, difficulty: s.difficulty, mods: [...s.mods] } : { songId, difficulty, mods: [...mods] };
    screen = 'pick';
  }

  function confirmPick() {
    void room?.setSettings($state.snapshot(pick) as RoomSettings);
    screen = 'online';
  }

  $effect(() => {
    saveAppState({ songId, difficulty, mods: [...mods], tutorialDone });
  });

  $effect(() => {
    audio.setVolumes(settings.musicVolume, settings.sfxVolume);
  });

  function updateSettings(s: Settings) {
    settings = s;
    saveSettings($state.snapshot(settings) as Settings);
  }

  function play() {
    playKey++;
    screen = 'play';
  }

  function finishPlay(r: PlayResult, music: MusicHandle | null) {
    result = r;
    outcome = saveResult(r);
    resultMusic = music;
    screen = 'results';
  }

  function applyOffset(delta: number) {
    const next = Math.max(-200, Math.min(200, settings.offsetMs + delta));
    updateSettings({ ...settings, offsetMs: next });
  }

  function exitTutorial(completed: boolean) {
    if (completed) tutorialDone = true;
    screen = completed ? 'select' : 'title';
  }

  /** Stops a focused button from also reacting to Enter/Space after a mouse click. */
  function blurAfterPointer() {
    const el = document.activeElement;
    if (el instanceof HTMLButtonElement) el.blur();
  }
</script>

<svelte:window onpointerup={blurAfterPointer} />

<main>
  {#key screen === 'play' ? `play-${playKey}` : screen}
    <div class="screen" in:fade={{ duration: 180 }}>
      {#if screen === 'title'}
        <TitleScreen
          {tutorialDone}
          overlayOpen={optionsOpen}
          onStart={() => (screen = 'select')}
          onOnline={() => (screen = 'online')}
          onTutorial={() => (screen = 'tutorial')}
          onOptions={() => (optionsOpen = true)}
        />
      {:else if screen === 'select'}
        <SongSelect
          {songId}
          {difficulty}
          {mods}
          {settings}
          overlayOpen={optionsOpen}
          onSong={(id) => (songId = id)}
          onDifficulty={(d) => (difficulty = d)}
          onMods={(m) => (mods = m)}
          onPlay={play}
          onBack={() => (screen = 'title')}
          onOptions={() => (optionsOpen = true)}
          onTutorial={() => (screen = 'tutorial')}
        />
      {:else if screen === 'play' && onlinePlay && room}
        <Gameplay
          songId={onlinePlay.settings.songId}
          difficulty={onlinePlay.settings.difficulty}
          mods={onlinePlay.settings.mods}
          {settings}
          online={{ room, round: onlinePlay.round }}
          onFinish={finishPlay}
          onRetry={backToRoom}
          onQuit={backToRoom}
        />
      {:else if screen === 'play'}
        <Gameplay
          {songId}
          {difficulty}
          {mods}
          {settings}
          onFinish={finishPlay}
          onRetry={play}
          onQuit={() => (screen = 'select')}
        />
      {:else if screen === 'results' && result}
        <Results
          {result}
          {outcome}
          music={resultMusic}
          offsetMs={settings.offsetMs}
          online={!!onlinePlay}
          onRetry={onlinePlay ? backToRoom : play}
          onContinue={() => (onlinePlay ? backToRoom() : (screen = 'select'))}
          onApplyOffset={applyOffset}
        />
      {:else if screen === 'online'}
        <OnlineRoom
          {room}
          defaults={{ songId, difficulty, mods: [...mods] }}
          {inviteCode}
          onRoom={setRoom}
          onPickSong={openPicker}
          onBack={() => (screen = 'title')}
        />
      {:else if screen === 'pick'}
        <SongSelect
          songId={pick.songId}
          difficulty={pick.difficulty}
          mods={pick.mods}
          {settings}
          pickMode
          overlayOpen={optionsOpen}
          onSong={(id) => (pick.songId = id)}
          onDifficulty={(d) => (pick.difficulty = d)}
          onMods={(m) => (pick.mods = m.filter((x) => x !== 'AT'))}
          onPlay={confirmPick}
          onBack={() => (screen = 'online')}
          onOptions={() => (optionsOpen = true)}
          onTutorial={() => (screen = 'tutorial')}
        />
      {:else if screen === 'tutorial'}
        <Tutorial {settings} onExit={exitTutorial} />
      {/if}
    </div>
  {/key}

  {#if optionsOpen}
    <OptionsPanel
      {settings}
      onChange={updateSettings}
      onClose={() => (optionsOpen = false)}
      onResetRecords={resetRecords}
    />
  {/if}
</main>

<style>
  .screen {
    position: absolute;
    inset: 0;
  }
</style>
