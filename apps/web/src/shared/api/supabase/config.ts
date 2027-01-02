import { publicEnv } from "@/shared/config/env";

export const SUPABASE_NOT_CONFIGURED_ERROR = "SUPABASE_NOT_CONFIGURED";

export function isSupabaseConfigured(): boolean {
  return Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);
}
