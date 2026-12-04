/**
 * An online versus room on a Supabase Realtime channel.
 *
 * Presence says who is in the room (and, for the host, which song is picked).
 * Broadcast messages drive a round: the host sends `start`, everyone loads the
 * song and reports it through presence, the host sends `go` with a start time,
 * then players stream `live` scores and finally a `final` result.
 */
import type { PlayResult } from '../game/types';
import { getClient } from './supabase';
import type { OnlineUser, RealtimeChannel } from './supabase';
import {
  dedupeMembers,
  everyoneLoaded,
  hostOf,
  standings,
} from './roomLogic';
import type { FinalStat, LiveStat, MemberMeta, MemberStatus, RoomSettings, Standing } from './roomLogic';

export type RoomMessage =
  | { kind: 'start'; round: number; settings: RoomSettings }
  | { kind: 'go'; round: number; delayMs: number }
  | { kind: 'live'; round: number; stat: LiveStat }
  | { kind: 'final'; round: number; stat: FinalStat };

export type RoomPhase = 'lobby' | 'loading' | 'playing' | 'results';

export interface RoomSnapshot {
  code: string;
  me: OnlineUser;
  connected: boolean;
  members: MemberMeta[];
  hostId: string | null;
  isHost: boolean;
  settings: RoomSettings | null;
  /** The host's round (what late joiners see). */
  hostRound: number;
  hostStatus: MemberStatus | null;
  /** This client's round and phase. */
  round: number;
  phase: RoomPhase;
  startAt: number;
  standings: Standing[];
}

export type RoomEvent =
  | { type: 'start'; round: number; settings: RoomSettings }
  | { type: 'go'; round: number; startAt: number; settings: RoomSettings };

/** Milliseconds between "go" and the first beat on everyone's device. */
const GO_DELAY_MS = 3500;
/** Start anyway if someone is still loading after this long. */
const LOAD_TIMEOUT_MS = 25_000;

export class Room {
  readonly code: string;
  readonly me: OnlineUser;
  private channel: RealtimeChannel | null = null;
  private meta: MemberMeta;
  private members: MemberMeta[] = [];
  private connected = false;
  private round = 0;
  private phase: RoomPhase = 'lobby';
  private startAt = 0;
  private settings: RoomSettings | null = null;
  private live = new Map<string, LiveStat>();
  private finals = new Map<string, FinalStat>();
  private known = new Map<string, { name: string; avatar: string }>();
  private snapshotListeners = new Set<(s: RoomSnapshot) => void>();
  private eventListeners = new Set<(e: RoomEvent) => void>();
  private goSentFor = 0;
  /** Who was in the room when the current round started. */
  private roster = new Set<string>();
  private startedRound = 0;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;

  private constructor(code: string, me: OnlineUser, settings: RoomSettings) {
    this.code = code;
    this.me = me;
    this.settings = settings;
    this.meta = {
      id: me.id,
      name: me.name,
      avatar: me.avatar,
      joinedAt: Date.now(),
      ready: false,
      status: 'lobby',
      loadedRound: 0,
      settings,
      round: 0,
    };
  }

  /** Joins (or creates, if empty) the room with this code. */
  static async join(code: string, me: OnlineUser, defaults: RoomSettings): Promise<Room> {
    const room = new Room(code, me, { ...defaults, mods: defaults.mods.filter((m) => m !== 'AT') });
    await room.connect();
    return room;
  }

  private async connect(): Promise<void> {
    const client = await getClient();
    const ch = client.channel(`beatdrop-room-${this.code}`, {
      config: { broadcast: { self: true }, presence: { key: this.me.id } },
    });
    this.channel = ch;
    ch.on('presence', { event: 'sync' }, () => this.onPresence());
    ch.on('broadcast', { event: 'msg' }, (msg) => this.onMessage(msg.payload as RoomMessage));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not reach the multiplayer server')), 12_000);
      ch.subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          this.connected = true;
          void ch.track({ ...this.meta }).then(() => resolve(), reject);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          clearTimeout(timer);
          this.connected = false;
          this.emitSnapshot();
          reject(new Error('Lost connection to the room'));
        } else if (status === 'CLOSED') {
          this.connected = false;
          this.emitSnapshot();
        }
      });
    });
  }

  // ------------------------------------------------------------ listeners --

  subscribe(fn: (s: RoomSnapshot) => void): () => void {
    this.snapshotListeners.add(fn);
    fn(this.snapshot());
    return () => this.snapshotListeners.delete(fn);
  }

  onEvent(fn: (e: RoomEvent) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  snapshot(): RoomSnapshot {
    const host = hostOf(this.members);
    const isHost = !!host && host.id === this.me.id;
    return {
      code: this.code,
      me: this.me,
      connected: this.connected,
      members: this.members,
      hostId: host?.id ?? null,
      isHost,
      settings: isHost ? this.meta.settings ?? null : host?.settings ?? this.settings,
      hostRound: host?.round ?? 0,
      hostStatus: host?.status ?? null,
      round: this.round,
      phase: this.phase,
      startAt: this.startAt,
      standings: standings(this.members, this.live, this.finals, this.known),
    };
  }

  private emitSnapshot(): void {
    const s = this.snapshot();
    for (const fn of this.snapshotListeners) fn(s);
  }

  // --------------------------------------------------------------- inbound --

  private onPresence(): void {
    if (!this.channel) return;
    const state = this.channel.presenceState() as unknown as Record<string, MemberMeta[]>;
    this.members = dedupeMembers(Object.values(state).flat());
    for (const m of this.members) this.known.set(m.id, { name: m.name, avatar: m.avatar });
    const host = hostOf(this.members);
    // Adopt the host's round number so new rounds never collide.
    if (host && host.id !== this.me.id && (host.round ?? 0) > this.round && this.phase === 'lobby') {
      this.round = host.round ?? 0;
    }
    this.maybeSendGo();
    this.emitSnapshot();
  }

  private onMessage(msg: RoomMessage): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.kind) {
      case 'start': {
        if (msg.round <= this.startedRound) return;
        this.startedRound = msg.round;
        const host = hostOf(this.members);
        const hostId = host?.id ?? this.me.id;
        // Players who pressed READY (and the host) take part; others watch.
        this.roster = new Set(this.members.filter((m) => m.ready || m.id === hostId).map((m) => m.id));
        this.round = msg.round;
        this.settings = msg.settings;
        this.live.clear();
        this.finals.clear();
        if (!this.roster.has(this.me.id) && !this.meta.ready && hostId !== this.me.id) {
          this.phase = 'lobby';
          break;
        }
        this.phase = 'loading';
        void this.updateMeta({ status: 'loading', ready: false });
        for (const fn of this.eventListeners) fn({ type: 'start', round: msg.round, settings: msg.settings });
        this.scheduleLoadTimeout();
        break;
      }
      case 'go':
        if (msg.round !== this.round || this.phase !== 'loading') return;
        this.phase = 'playing';
        // Device clocks disagree, so each player counts the delay from when
        // the message arrived rather than trusting the host's timestamp.
        this.startAt = Date.now() + Math.max(0, Math.min(GO_DELAY_MS, msg.delayMs));
        void this.updateMeta({ status: 'playing' });
        if (this.settings) {
          for (const fn of this.eventListeners) {
            fn({ type: 'go', round: msg.round, startAt: this.startAt, settings: this.settings });
          }
        }
        break;
      case 'live':
        if (msg.round !== this.round || this.finals.has(msg.stat.id)) return;
        this.live.set(msg.stat.id, msg.stat);
        break;
      case 'final':
        if (msg.round !== this.round) return;
        this.finals.set(msg.stat.id, msg.stat);
        this.live.set(msg.stat.id, msg.stat);
        break;
    }
    this.emitSnapshot();
  }

  // -------------------------------------------------------------- outbound --

  private async updateMeta(patch: Partial<MemberMeta>): Promise<void> {
    this.meta = { ...this.meta, ...patch };
    if (this.channel && this.connected) await this.channel.track({ ...this.meta });
    this.emitSnapshot();
  }

  private async send(msg: RoomMessage): Promise<void> {
    if (!this.channel) return;
    await this.channel.send({ type: 'broadcast', event: 'msg', payload: msg });
  }

  setReady(ready: boolean): Promise<void> {
    return this.updateMeta({ ready });
  }

  /** Host only: choose song, difficulty and mods for the next round. */
  setSettings(settings: RoomSettings): Promise<void> {
    settings = { ...settings, mods: settings.mods.filter((m) => m !== 'AT') };
    this.settings = settings;
    return this.updateMeta({ settings });
  }

  /** Host only: begin a round with the current settings. */
  async start(): Promise<void> {
    const s = this.snapshot();
    if (!s.isHost || !this.meta.settings) return;
    const round = Math.max(this.round, s.hostRound) + 1;
    await this.updateMeta({ round });
    await this.send({ kind: 'start', round, settings: this.meta.settings });
  }

  /** Called once this device has rendered the round's song. */
  reportLoaded(round: number): Promise<void> {
    return this.updateMeta({ loadedRound: Math.max(this.meta.loadedRound, round) });
  }

  private maybeSendGo(force = false): void {
    const s = this.snapshot();
    if (!s.isHost || this.phase !== 'loading' || this.goSentFor === this.round) return;
    if (!force && !everyoneLoaded(this.members, this.roster, this.round)) return;
    this.goSentFor = this.round;
    if (this.loadTimer) clearTimeout(this.loadTimer);
    void this.send({ kind: 'go', round: this.round, delayMs: GO_DELAY_MS });
  }

  private scheduleLoadTimeout(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = setTimeout(() => this.maybeSendGo(true), LOAD_TIMEOUT_MS);
  }

  sendLive(stat: Omit<LiveStat, 'id'>): void {
    if (this.phase !== 'playing') return;
    void this.send({ kind: 'live', round: this.round, stat: { ...stat, id: this.me.id } });
  }

  sendFinal(r: PlayResult): void {
    if (this.phase !== 'playing') return;
    this.phase = 'results';
    const stat: FinalStat = {
      id: this.me.id,
      score: r.score,
      combo: r.maxCombo,
      accuracy: r.accuracy,
      life: r.failed ? 0 : 1,
      failed: r.failed,
      progress: 1,
      maxCombo: r.maxCombo,
      grade: r.grade,
      lamp: r.lamp,
      unstableRate: r.unstableRate,
    };
    void this.send({ kind: 'final', round: this.round, stat });
    void this.updateMeta({ status: 'results' });
  }

  /** Gives up the current round (quit or left mid-song). */
  forfeit(stat?: Omit<LiveStat, 'id'>): void {
    if (this.phase !== 'loading' && this.phase !== 'playing') return;
    const s = stat ?? { score: 0, combo: 0, accuracy: 0, life: 0, failed: true, progress: 0 };
    const final: FinalStat = {
      ...s,
      id: this.me.id,
      failed: true,
      life: 0,
      maxCombo: s.combo,
      grade: 'F',
      lamp: 'failed',
      unstableRate: 0,
    };
    this.phase = 'results';
    void this.send({ kind: 'final', round: this.round, stat: final });
    void this.updateMeta({ status: 'results' });
  }

  /** Back to the room screen after a round (or after quitting one). */
  backToLobby(): Promise<void> {
    this.phase = 'lobby';
    return this.updateMeta({ status: 'lobby', ready: false });
  }

  async leave(): Promise<void> {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.snapshotListeners.clear();
    this.eventListeners.clear();
    const ch = this.channel;
    this.channel = null;
    if (ch) {
      try {
        await ch.untrack();
        const client = await getClient();
        await client.removeChannel(ch);
      } catch {
        /* already gone */
      }
    }
  }
}

/** Same random seed on every device, so Random (RD) shuffles lanes identically. */
export function roundSeed(code: string, round: number): number {
  let h = 2166136261;
  for (const c of `${code}:${round}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
