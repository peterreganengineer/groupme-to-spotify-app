import { NextResponse, type NextRequest } from "next/server";
import { db, getSettings } from "@/lib/db";
import { createSessionCookie } from "@/lib/session";
import { exchangeCode, getMe, saveTokens } from "@/lib/spotify";

export async function GET(req: NextRequest) {
  const home = new URL("/", process.env.APP_URL ?? req.nextUrl.origin);
  const fail = (reason: string) => {
    home.searchParams.set("error", reason);
    return NextResponse.redirect(home);
  };

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (req.nextUrl.searchParams.get("error")) return fail("Spotify sign-in was cancelled.");
  if (!code || !state || state !== req.cookies.get("g2s_oauth_state")?.value) {
    return fail("Sign-in expired. Try again.");
  }

  try {
    const tokens = await exchangeCode(code, req.nextUrl.origin);
    const me = await getMe(tokens.access_token);
    const settings = await getSettings();
    const allowed = process.env.OWNER_SPOTIFY_ID || settings.owner_spotify_id;
    if (allowed && allowed !== me.id) {
      return fail(`This app belongs to another Spotify account (you signed in as ${me.id}).`);
    }

    const s = await db();
    await s`update settings set owner_spotify_id = ${me.id}, owner_name = ${me.display_name ?? me.id},
      owner_image = ${me.images?.[0]?.url ?? null} where id = 1`;
    await saveTokens(tokens);

    const res = NextResponse.redirect(home);
    res.cookies.set(await createSessionCookie(me.id));
    res.cookies.delete("g2s_oauth_state");
    return res;
  } catch (err) {
    console.error(err);
    const detail = err instanceof Error ? err.message : String(err);
    return fail(`Could not finish signing in with Spotify: ${detail.slice(0, 300)}`);
  }
}
