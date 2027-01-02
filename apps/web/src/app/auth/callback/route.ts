import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/features/auth";
import { createSupabaseServerClient } from "@/shared/api/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const nextPath = sanitizeRedirectPath(searchParams.get("next"));
  const failureRedirectUrl = `${origin}/login?error=oauthFailed`;

  if (!code) {
    return NextResponse.redirect(failureRedirectUrl);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(failureRedirectUrl);
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(failureRedirectUrl);
  }

  return NextResponse.redirect(`${origin}${nextPath}`);
}
