# GroupMe → Spotify 🎵

A hosted web app that collects every Spotify song your GroupMe chat shares and turns each month's songs into a Spotify playlist, automatically.

- **Dashboard**: songs per month, who shared what, likes, and top sharers
- **One-click playlists**: create a month's playlist, or add the songs shared since you last updated it
- **Automatic mode**: a daily job pulls new messages, keeps this month's playlist growing, and finishes last month's
- **Full history import**: reads the whole chat back to the first message
- **Link existing playlists**: adopt playlists you already made (it reads the month from names like `ShedSpread-Nov-2026`), so updates only add the songs they're missing
- **Settings**: playlist name template, public or private, timezone for month boundaries, and which chat to use

## Stack

| Piece | Choice | Why |
|---|---|---|
| App | **Next.js 16** (React + TypeScript), Tailwind CSS | UI and API in one deployable project |
| Hosting | **Vercel** (Hobby tier is free) | Push to GitHub and it deploys. HTTPS URL included. |
| Database | **Postgres** via **Neon** (free tier, one click from Vercel) | Stores songs, track info, playlists, and settings. Tables are created automatically. |
| Scheduler | **Vercel Cron** (`vercel.json`) | Runs `/api/cron` once a day |
| Auth | Sign in with Spotify | The first account to sign in becomes the owner. Nobody else can get in. |

This replaces the original Python/MySQL terminal scripts, which remain in the git history.

## Deploy it

### 1. Create a Spotify app

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app (pick **Web API**).
2. Under **Redirect URIs**, add `https://<your-app>.vercel.app/api/auth/callback`. You'll know the exact URL after step 3, so you can come back and add it then.
3. Under **User Management**, add the Spotify account you'll sign in with.
4. Copy the **Client ID** and **Client Secret**.

> Since February 2026, Spotify requires the owner of a Development Mode app to have **Spotify Premium**, and allows at most 5 users per app. That's fine for a personal app.

### 2. Get a GroupMe token

Sign in at [dev.groupme.com](https://dev.groupme.com/) and click **Access Token** at the top right. You don't need a group ID: you pick the chat in the app.

### 3. Deploy on Vercel

1. On [vercel.com/new](https://vercel.com/new), import this GitHub repo. The defaults are fine.
2. In the project's **Storage** tab, add a **Neon** Postgres database and connect it to the project. This sets `DATABASE_URL` for you.
3. In **Settings → Environment Variables**, add:

   | Variable | Value |
   |---|---|
   | `SPOTIFY_CLIENT_ID` | from step 1 |
   | `SPOTIFY_CLIENT_SECRET` | from step 1 |
   | `GROUPME_TOKEN` | from step 2 |
   | `APP_URL` | `https://<your-app>.vercel.app` (no trailing slash) |
   | `SESSION_SECRET` | output of `openssl rand -hex 32` |
   | `CRON_SECRET` | output of another `openssl rand -hex 32` |
   | `OWNER_SPOTIFY_ID` | *(optional)* your Spotify user ID, to lock the app to you from the start |

4. Redeploy so the variables take effect. Make sure the Spotify redirect URI matches `APP_URL` + `/api/auth/callback`.

### 4. Use it

Open your URL, **Sign in with Spotify**, and pick your GroupMe chat. The app imports the full chat history, which takes a minute or two for big chats. Then:

- Click a month, then **Create playlist**.
- Leave **Automatic playlists** on. Every day at 13:17 UTC the cron job syncs the chat, adds new songs to this month's playlist, and finishes last month's. Turn off "Update this month's playlist daily" in Settings if you only want a playlist once each month is over.

Songs you remove from a playlist in Spotify aren't re-added.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in values; DATABASE_URL can be any Postgres
npm run dev                  # http://127.0.0.1:3000
```

Spotify doesn't accept `localhost` redirect URIs. Use `http://127.0.0.1:3000/api/auth/callback`, and set `APP_URL=http://127.0.0.1:3000`.

To run the daily job by hand:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron
```

## How it works

```
src/
  app/page.tsx               sign-in page or dashboard
  app/api/auth/*             Spotify OAuth (login, callback, logout)
  app/api/sync               pulls GroupMe messages (new ones, then older history)
  app/api/state              dashboard data
  app/api/months/[month]     songs for a month, with track details from Spotify
  app/api/months/[month]/playlist   create or update that month's playlist
  app/api/cron               daily automatic run (secured with CRON_SECRET)
  components/Dashboard.tsx   the UI
  lib/                       GroupMe + Spotify clients, sync, playlist logic, DB schema
```

- Only messages containing Spotify track links are stored: `open.spotify.com/track/…` (including `/intl-xx/` links), `spotify:track:…`, and `spotify.link` short links.
- A track shared more than once in a month appears once in the playlist, in the order it was first shared.
- Months follow the timezone set in Settings (default `America/New_York`).
- Playlists are created with Spotify's current endpoints (`POST /me/playlists`, `POST /playlists/{id}/items`). The older endpoints are used as a fallback.
