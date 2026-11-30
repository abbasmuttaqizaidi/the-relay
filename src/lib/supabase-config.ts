import { getSupabaseClientConfig } from "@/functions/getSupabaseClientConfig";

let cachedConfigPromise: Promise<{ supabaseUrl: string; supabaseAnonKey: string }> | null = null;

/**
 * Fetches and caches public Supabase client configuration once per browser session.
 */
export function getCachedSupabaseClientConfig(): Promise<{
  supabaseUrl: string;
  supabaseAnonKey: string;
}> {
  if (typeof window === "undefined") {
    return getSupabaseClientConfig();
  }
  if (!cachedConfigPromise) {
    cachedConfigPromise = getSupabaseClientConfig().catch((err) => {
      cachedConfigPromise = null;
      throw err;
    });
  }
  return cachedConfigPromise;
}
