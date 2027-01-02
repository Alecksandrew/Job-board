import { redirect } from "@/i18n/navigation";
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

export async function redirectIfAuthenticated(locale: string, redirectTo: string): Promise<void> {
  const claims = await getCurrentAuthClaims();
  if (claims) {
    redirect({ href: redirectTo, locale });
  }
}
