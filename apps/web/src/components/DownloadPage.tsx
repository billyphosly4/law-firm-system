import { BrandMark } from './BrandMark';
import { Icon } from './Icon';

type Download = {
  name: string;
  platform: string;
  file: string;
  note: string;
  icon: 'download';
};

const DOWNLOADS: Download[] = [
  {
    name: 'Windows',
    platform: 'Windows 10/11 (x64)',
    file: 'LexFlow-0.1.0-win-x64.exe',
    note: 'Installer (.exe). Windows may show SmartScreen for unsigned builds.',
    icon: 'download',
  },
  {
    name: 'Linux (AppImage)',
    platform: 'Linux x64',
    file: 'LexFlow-0.1.0-linux-x86_64.AppImage',
    note: 'Make executable, then run. No install required.',
    icon: 'download',
  },
  {
    name: 'Linux (deb)',
    platform: 'Ubuntu / Debian x64',
    file: 'LexFlow-0.1.0-linux-amd64.deb',
    note: 'Install with: sudo apt install ./<file>',
    icon: 'download',
  },
  {
    name: 'macOS',
    platform: 'macOS (Apple Silicon / Intel)',
    file: 'LexFlow-0.1.0-mac.dmg',
    note: 'DMG installer. Unsigned builds may require right-click → Open.',
    icon: 'download',
  },
];

// Set this to your GitHub Releases page or a folder URL hosting the files.
// Example: https://github.com/your-org/lexflow/releases/latest/download
const RELEASE_BASE_URL: string = '';

function hrefFor(file: string): string {
  if (!RELEASE_BASE_URL) return '#';
  return `${RELEASE_BASE_URL.replace(/\/$/, '')}/${file}`;
}

export function DownloadPage() {
  const hasLinks = Boolean(RELEASE_BASE_URL);

  return (
    <div className="min-h-full bg-ink-950 text-ink-100">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col px-6 py-10">
        <header className="flex items-center justify-between gap-4 border-b border-white/5 pb-6">
          <BrandMark />
          <a
            href="#/"
            className="rounded-md border border-ink-700 px-3 py-2 text-xs text-ink-300 transition hover:border-ink-500 hover:text-ink-100"
          >
            Sign in
          </a>
        </header>

        <main className="flex-1 py-10">
          <p className="text-xs uppercase tracking-[0.24em] text-brass-400">Desktop app</p>
          <h1 className="mt-3 font-display text-4xl text-ink-50">Download LexFlow</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-300">
            Install the LexFlow desktop app for secure, native access to your firm workspace.
            The app connects to your LexFlow/Supabase backend over the internet — your data stays
            in your workspace, not just on one computer.
          </p>

          {!hasLinks && (
            <div className="mt-6 rounded-lg border border-brass-400/30 bg-brass-400/10 px-4 py-3 text-xs text-brass-200">
              Download links are not configured yet. Set <span className="font-mono">RELEASE_BASE_URL</span> in{' '}
              <span className="font-mono">apps/web/src/components/DownloadPage.tsx</span> to your
              GitHub Releases (or hosted file) URL.
            </div>
          )}

          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {DOWNLOADS.map((item) => (
              <div
                key={item.file}
                className="rounded-xl border border-ink-700 bg-ink-900/70 p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl text-ink-50">{item.name}</h2>
                    <p className="mt-1 text-[11px] text-ink-400">{item.platform}</p>
                  </div>
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-brass-400/10 text-brass-300">
                    <Icon name="download" className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-4 font-mono text-[11px] text-ink-300">{item.file}</p>
                <p className="mt-2 text-xs leading-relaxed text-ink-400">{item.note}</p>
                <a
                  href={hrefFor(item.file)}
                  aria-disabled={!hasLinks}
                  className={`mt-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    hasLinks
                      ? 'bg-brass-400 text-ink-950 hover:bg-brass-300'
                      : 'cursor-not-allowed border border-ink-700 text-ink-500'
                  }`}
                  onClick={(e) => {
                    if (!hasLinks) e.preventDefault();
                  }}
                >
                  <Icon name="download" className="h-3.5 w-3.5" />
                  Download
                </a>
              </div>
            ))}
          </div>

          <div className="mt-10 rounded-xl border border-white/5 bg-ink-900/40 p-5">
            <h3 className="text-sm font-medium text-ink-100">After installing</h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-ink-400">
              <li>Open LexFlow and sign in with your firm credentials.</li>
              <li>If you don’t have a firm yet, use “Create your firm” after signing in.</li>
              <li>The desktop app needs internet access to reach your Supabase workspace.</li>
            </ul>
          </div>
        </main>

        <footer className="border-t border-white/5 pt-5 text-[11px] text-ink-500">
          LexFlow desktop downloads.
        </footer>
      </div>
    </div>
  );
}
