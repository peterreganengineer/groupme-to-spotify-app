export default function SignIn({ error, missing }: { error?: string; missing?: string[] }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-6 text-center">
      <Logo />
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">GroupMe → Spotify</h1>
      <p className="mt-3 text-balance text-zinc-400">
        Every song your group chat shares, collected into a Spotify playlist each month.
      </p>

      {missing?.length ? (
        <div className="mt-8 w-full rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-left text-sm">
          <p className="font-medium text-amber-300">This deployment isn&apos;t configured yet.</p>
          <p className="mt-1 text-amber-100/80">Add these environment variables, then redeploy:</p>
          <ul className="mt-3 space-y-1 font-mono text-amber-100">
            {missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          {error && (
            <p className="mt-6 w-full rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {error}
            </p>
          )}
          <a
            href="/api/auth/login"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-accent px-7 py-3 font-semibold text-black transition hover:scale-[1.03] hover:bg-[#3be477]"
          >
            Sign in with Spotify
          </a>
          <p className="mt-4 text-xs text-zinc-500">
            The first Spotify account to sign in becomes the owner of this app.
          </p>
        </>
      )}
    </main>
  );
}

export function Logo({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="16" fill="#1ed760" />
      <path
        d="M18 24h20a8 8 0 0 1 8 8v0a8 8 0 0 1-8 8h-8l-8 6v-6h-4a8 8 0 0 1-8-8v0a8 8 0 0 1 8-8z"
        fill="#0b0d0c"
        transform="translate(4 -2)"
      />
      <path d="M30 26v10.5a3 3 0 1 1-2-2.8V28l8-2v8.5a3 3 0 1 1-2-2.8V26.5z" fill="#1ed760" transform="translate(2 0)" />
    </svg>
  );
}
