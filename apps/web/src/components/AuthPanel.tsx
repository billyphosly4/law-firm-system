import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { BrandMark } from './BrandMark';
import { Icon } from './Icon';

export function AuthPanel() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) setError(signInError.message);
    setBusy(false);
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_0.95fr]">
      <aside className="grid-glow hidden flex-col justify-between border-r border-white/5 p-12 lg:flex">
        <BrandMark />

        <div className="max-w-md animate-rise">
          <p className="text-xs uppercase tracking-[0.28em] text-brass-400">Counsel, organized</p>
          <h1 className="mt-5 font-display text-5xl leading-[1.08] text-ink-50">
            Every matter,
            <br />
            every minute,
            <br />
            <span className="text-brass-300">accounted for.</span>
          </h1>
          <p className="mt-6 max-w-sm text-sm leading-relaxed text-ink-300">
            Matter management, time capture and billing in one private desktop workspace.
            Built for small firms that would rather practice law than manage software.
          </p>
        </div>

        <ul className="space-y-3 text-xs text-ink-400">
          <li className="flex items-center gap-2.5">
            <Icon name="shield" className="h-4 w-4 text-sage-400" />
            Sessions encrypted by the OS credential store
          </li>
          <li className="flex items-center gap-2.5">
            <Icon name="shield" className="h-4 w-4 text-sage-400" />
            Sandboxed renderer, strict CSP, typed IPC only
          </li>
          <li className="flex items-center gap-2.5">
            <Icon name="shield" className="h-4 w-4 text-sage-400" />
            Row-level security enforced in Postgres
          </li>
        </ul>
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm animate-rise">
          <div className="mb-10 lg:hidden">
            <BrandMark />
          </div>

          <p className="text-xs uppercase tracking-[0.24em] text-ink-400">Secure sign in</p>
          <h2 className="mt-2 font-display text-3xl text-ink-50">Welcome back.</h2>
          <p className="mt-2 text-sm text-ink-400">
            Use the credentials issued by your firm administrator.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-ink-300">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-lg border border-ink-700 bg-ink-900 px-3.5 py-2.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brass-400 focus:outline-none"
                placeholder="you@firm.com"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-ink-300">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-lg border border-ink-700 bg-ink-900 px-3.5 py-2.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brass-400 focus:outline-none"
                placeholder="••••••••••••"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brass-400 px-4 py-2.5 text-sm font-semibold text-ink-950 transition hover:bg-brass-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? 'Signing in…' : 'Sign in'}
              {!busy && <Icon name="arrow" className="h-4 w-4" />}
            </button>
          </form>

          <p className="mt-8 text-[11px] leading-relaxed text-ink-500">
            Production access is invite-only. Ask an owner or administrator to send an
            invitation from the Supabase Edge Function.
          </p>

          <a
            href="#download"
            className="mt-4 inline-flex items-center gap-2 text-[11px] text-brass-300 transition hover:text-brass-200"
          >
            <Icon name="download" className="h-3.5 w-3.5" />
            Download desktop app
          </a>
        </div>
      </main>
    </div>
  );
}
