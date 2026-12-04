/**
 * Supabase connection for GitHub login and realtime rooms. The URL and the
 * anon (publishable) key are public by design; security comes from Supabase.
 * Leave them empty and online play shows a "not set up" message instead.
 */
import type { RealtimeChannel, Session, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CONFIG } from './config';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const SUPABASE_URL: string = env.VITE_SUPABASE_URL || SUPABASE_CONFIG.url;
export const SUPABASE_ANON_KEY: string = env.VITE_SUPABASE_ANON_KEY || SUPABASE_CONFIG.anonKey;

export const onlineConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export interface OnlineUser {
  id: string;
  name: string;
  avatar: string;
}

export type { RealtimeChannel };

let clientPromise: Promise<SupabaseClient> | null = null;

/** Loads the Supabase SDK on first use so offline players don't download it. */
export function getClient(): Promise<SupabaseClient> {
  if (!onlineConfigured) return Promise.reject(new Error('Online play is not configured'));
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      }),
    );
  }
  return clientPromise;
}

function toUser(session: Session | null): OnlineUser | null {
  const u = session?.user;
  if (!u) return null;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const k of keys) if (typeof meta[k] === 'string' && meta[k]) return meta[k] as string;
    return '';
  };
  return {
    id: u.id,
    name: pick('user_name', 'preferred_username', 'name', 'full_name') || (u.email ?? 'Player').split('@')[0],
    avatar: pick('avatar_url', 'picture'),
  };
}

/** Current user (also finishes a GitHub login redirect if one is in the URL). */
export async function currentUser(): Promise<OnlineUser | null> {
  if (!onlineConfigured) return null;
  const client = await getClient();
  const { data } = await client.auth.getSession();
  return toUser(data.session);
}

export async function onUserChange(fn: (user: OnlineUser | null) => void): Promise<() => void> {
  if (!onlineConfigured) return () => {};
  const client = await getClient();
  const { data } = client.auth.onAuthStateChange((_event, session) => fn(toUser(session)));
  return () => data.subscription.unsubscribe();
}

/** Where GitHub sends the player back to: this page, keeping ?room=CODE. */
function returnUrl(): string {
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.delete('code');
  return url.toString();
}

export async function signInWithGitHub(): Promise<void> {
  const client = await getClient();
  const { error } = await client.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: returnUrl() } });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  const client = await getClient();
  await client.auth.signOut();
}
