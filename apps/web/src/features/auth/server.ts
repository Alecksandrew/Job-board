import { createSupabaseServerClient } from "@/shared/api/supabase/server";

export async function getCurrentAuthClaims() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) {
    return null;
  }

  return data.claims;
}
