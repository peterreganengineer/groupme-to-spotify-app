import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSettings } from "./db";

const COOKIE = "g2s_session";
const MAX_AGE = 60 * 60 * 24 * 30;

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 16) throw new Error("SESSION_SECRET must be set (16+ characters)");
  return new TextEncoder().encode(value);
}

export async function createSessionCookie(spotifyId: string) {
  const token = await new SignJWT({ sub: spotifyId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  return {
    name: COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: MAX_AGE,
  };
}

export const clearedSessionCookie = { name: COOKIE, value: "", path: "/", maxAge: 0 };

/** The signed-in owner's Spotify ID, or null if not signed in as the owner. */
export async function currentOwner(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  let sub: string | undefined;
  try {
    sub = (await jwtVerify(token, secret())).payload.sub;
  } catch {
    return null;
  }
  const settings = await getSettings();
  return sub && sub === settings.owner_spotify_id ? sub : null;
}

/** Run a route handler only for the signed-in owner; errors become JSON. */
export function ownerOnly<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    if (!(await currentOwner())) {
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    }
    try {
      return await handler(...args);
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : String(err);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  };
}
