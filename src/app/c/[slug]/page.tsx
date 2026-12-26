import Link from 'next/link';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PortalApp } from '@/components/PortalApp';
import { SaasBrandMark } from '@/components/SaasBrandMark';
import { loadTenantWorkspaceState } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export default async function TenantWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { found, supabaseConfigured, state } = await loadTenantWorkspaceState(slug);

  if (supabaseConfigured && !found) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-8">
        <div className="glass-card w-full max-w-md rounded-3xl p-6 text-center">
          <div className="mx-auto mb-3 flex justify-center">
            <SaasBrandMark className="h-11 w-11" />
          </div>
          <h1 className="text-lg font-extrabold text-[var(--ink)]">Workspace Not Found</h1>
          <p className="mt-2 text-xs text-[var(--ink-3)]">
            No workspace exists for slug <span className="font-mono font-bold">/c/{slug}</span>.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link
              href="/setup"
              className="rounded-2xl bg-gradient-to-r from-indigo-600 to-pink-500 px-5 py-2.5 text-xs font-bold text-white shadow-md"
            >
              Create Workspace
            </Link>
            <Link
              href="/"
              className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]"
            >
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <PortalApp initialState={state} appsScriptConfigured={false} />
    </ErrorBoundary>
  );
}
