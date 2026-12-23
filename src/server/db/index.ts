import { getServerConfigReport } from '../config.ts';
import { LocalFileStore } from './local-store.ts';
import { SupabaseStore } from './supabase-store.ts';
import type { AvinnaStore } from './types.ts';

let storeInstance: AvinnaStore | null = null;
let storeSignature: string | null = null;

export function resetStoreForTesting(): void {
  storeInstance = null;
  storeSignature = null;
}

export function getStore(): AvinnaStore {
  const cfg = getServerConfigReport();
  const dataDir = process.env.AVINNA_DATA_DIR?.trim() || '';
  const signature = `${cfg.supabaseConfigured}:${process.env.SUPABASE_URL?.trim() || ''}:${dataDir}`;

  if (storeInstance && storeSignature === signature) {
    return storeInstance;
  }

  if (cfg.supabaseConfigured) {
    const supabaseUrl = process.env.SUPABASE_URL!.trim();
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY!.trim();
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
    storeInstance = new SupabaseStore(supabaseUrl, supabaseAnonKey, supabaseServiceKey);
  } else {
    storeInstance = new LocalFileStore(dataDir || undefined);
  }

  storeSignature = signature;
  return storeInstance;
}
