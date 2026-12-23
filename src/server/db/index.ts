import { LocalFileStore } from './local-store.ts';
import { SupabaseStore } from './supabase-store.ts';
import type { AvinnaStore } from './types.ts';

let storeInstance: AvinnaStore | null = null;

export function getStore(): AvinnaStore {
  if (storeInstance) return storeInstance;

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim();
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (supabaseUrl && supabaseAnonKey && supabaseServiceKey) {
    storeInstance = new SupabaseStore(supabaseUrl, supabaseAnonKey, supabaseServiceKey);
  } else {
    storeInstance = new LocalFileStore();
  }

  return storeInstance;
}
