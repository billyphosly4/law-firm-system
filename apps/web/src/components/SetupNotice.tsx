import { BrandMark } from './BrandMark';
import { Icon } from './Icon';

export function SetupNotice({ message }: { message: string }) {
  const isSecretWarning = message.toLowerCase().includes('key');

  return (
    <div className="grid-glow min-h-full px-6 py-12">
      <div className="mx-auto w-full max-w-2xl animate-rise">
        <BrandMark />

        <p className="mt-12 text-xs uppercase tracking-[0.24em] text-brass-400">Configuration</p>
        <h1 className="mt-3 font-display text-4xl text-ink-50">Connect your Supabase project.</h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-300">
          LexFlow needs a project URL and a <strong className="text-ink-100">publishable</strong>{' '}
          key before it can authenticate users or read firm data.
        </p>

        <div
          className={`mt-8 rounded-lg border px-4 py-3 text-sm ${
            isSecretWarning
              ? 'border-red-500/40 bg-red-500/10 text-red-200'
              : 'border-brass-400/30 bg-brass-400/10 text-brass-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="leading-relaxed">{message}</p>
          </div>
        </div>

        <div className="mt-8 rounded-xl border border-ink-700 bg-ink-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-ink-400">
            Repo-root <span className="font-mono normal-case tracking-normal">.env</span>
          </p>
          <pre className="mt-3 overflow-x-auto font-mono text-[12px] leading-relaxed text-ink-200">
{`VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...`}
          </pre>
        </div>

        <ol className="mt-8 space-y-3 text-sm text-ink-300">
          <li className="flex gap-3">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-ink-600 text-[11px] text-ink-400">
              1
            </span>
            Run <code className="font-mono text-ink-100">supabase start</code> (or use a hosted
            project) and copy the API URL and publishable key.
          </li>
          <li className="flex gap-3">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-ink-600 text-[11px] text-ink-400">
              2
            </span>
            Create <code className="font-mono text-ink-100">.env</code> at the repo root from{' '}
            <code className="font-mono text-ink-100">.env.example</code>.
          </li>
          <li className="flex gap-3">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-ink-600 text-[11px] text-ink-400">
              3
            </span>
            Restart the dev server. Never add the service-role key or Stripe secrets to a
            client variable.
          </li>
        </ol>

        <p className="mt-10 border-t border-white/5 pt-5 text-[11px] leading-relaxed text-ink-500">
          <span className="text-ink-400">Security note:</span> this build refuses to start if it
          detects a service-role or secret key in client configuration. Server-side secrets belong
          in <code className="font-mono">supabase secrets set</code> and are available only inside
          Edge Functions.
        </p>
      </div>
    </div>
  );
}
