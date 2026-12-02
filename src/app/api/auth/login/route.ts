import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl } from "@/lib/spotify";

export async function GET(req: NextRequest) {
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(authorizeUrl(req.nextUrl.origin, state));
  res.cookies.set("g2s_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}
