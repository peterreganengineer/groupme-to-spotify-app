import { randomBytes, timingSafeEqual } from "node:crypto";
import { getSettings, type Settings } from "./db";

/** A new unguessable share token (32 URL-safe characters). */
export function newShareToken() {
  return randomBytes(24).toString("base64url");
}

/** Settings if sharing is on and `token` is the current share token, otherwise null. */
export async function settingsForShareToken(token: string): Promise<Settings | null> {
  const settings = await getSettings();
  if (!settings.share_enabled || !settings.share_token) return null;
  const given = Buffer.from(token);
  const expected = Buffer.from(settings.share_token);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return settings;
}
