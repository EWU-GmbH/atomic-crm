import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Supabase provides either SUPABASE_SECRET_KEYS (modern) or SUPABASE_SERVICE_ROLE_KEY (default Cloud Edge Runtime).
const getSecretKey = (): string => {
  const rawSecretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (rawSecretKeys) {
    try {
      const secretKeys: Record<string, unknown> = JSON.parse(rawSecretKeys);
      if (typeof secretKeys.default === "string" && secretKeys.default) {
        return secretKeys.default;
      }
    } catch {
      // Fall back to SUPABASE_SERVICE_ROLE_KEY
    }
  }
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (typeof serviceRoleKey === "string" && serviceRoleKey) {
    return serviceRoleKey;
  }
  throw new Error(
    "Neither SUPABASE_SECRET_KEYS.default nor SUPABASE_SERVICE_ROLE_KEY is set",
  );
};

export const supabaseAdmin: SupabaseClient = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  getSecretKey(),
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  },
);
