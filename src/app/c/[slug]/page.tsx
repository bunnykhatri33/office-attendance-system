import { cookies } from 'next/headers';
import Link from 'next/link';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PortalApp } from '@/components/PortalApp';
import { SaasBrandMark } from '@/components/SaasBrandMark';
import { WhatsAppTopicButton } from '@/components/WhatsAppTopicSupport';
import {
  STEALTH_TENANT_COOKIE_NAME,
  verifyStealthTenantToken,
} from '@/lib/super-admin';
import { loadTenantWorkspaceState } from '@/lib/tenant-server';
import type { SessionUser } from '@/lib/types';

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

  if (
    state.tenant?.isActive === false ||
    state.tenant?.paymentStatus === 'pending_verification' ||
    state.tenant?.paymentStatus === 'rejected' ||
    state.tenant?.entitlementsEnabled === false
  ) {
    const isRejected = state.tenant?.paymentStatus === 'rejected';
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-8">
        <div className="glass-card w-full max-w-md rounded-3xl p-6 text-center">
          <div className="mx-auto mb-3 flex justify-center">
            <SaasBrandMark className="h-11 w-11" />
          </div>
          <h1 className="text-lg font-extrabold text-[var(--ink)]">
            {isRejected ? 'Payment Verification Rejected' : 'Pending Payment Verification'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[var(--ink-3)]">
            {isRejected
              ? 'The submitted payment reference could not be verified. Please contact support via WhatsApp with your valid UPI UTR.'
              : 'Your clinic portal request has been received and is awaiting UPI payment verification and activation.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <WhatsAppTopicButton
              label="Send Payment / Support Inquiry"
              defaultTopic="payment_utr"
              context={{
                workspaceSlug: slug,
                companyName: state.tenant?.companyName,
                planLabel: state.tenant?.planTier?.toUpperCase(),
              }}
            />
            <Link
              href="/pricing"
              className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-4 py-2 text-xs font-semibold text-[var(--ink)]"
            >
              View Pricing
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const cookieStore = await cookies();
  const stealthToken = cookieStore.get(STEALTH_TENANT_COOKIE_NAME)?.value;
  let initialStealthSession: SessionUser | null = null;

  if (verifyStealthTenantToken(stealthToken, slug)) {
    const ownerEmp =
      state.employees.find((e) => e.role === 'Owner') ||
      state.employees.find((e) => e.role === 'Senior Manager' || e.role === 'Manager');
    initialStealthSession = ownerEmp
      ? {
          id: ownerEmp.id,
          displayId: ownerEmp.displayId,
          empCode: ownerEmp.empCode,
          name: ownerEmp.name,
          role: ownerEmp.role,
          department: ownerEmp.department || 'Executive Management',
          shiftStart: ownerEmp.shiftStart || '09:30',
          shiftEnd: ownerEmp.shiftEnd || '18:30',
          weekOffDay: ownerEmp.weekOffDay || 'Sunday',
          joinDate: ownerEmp.joinDate || '2026-01-01',
        }
      : {
          id: 'workspace-admin',
          displayId: 'admin',
          empCode: 'EMP001',
          name: 'Workspace Admin',
          role: 'Owner',
          department: 'Executive Management',
          shiftStart: '09:30',
          shiftEnd: '18:30',
          weekOffDay: 'Sunday',
          joinDate: '2026-01-01',
        };
  }

  return (
    <ErrorBoundary>
      <PortalApp
        initialState={state}
        appsScriptConfigured={false}
        initialStealthSession={initialStealthSession}
      />
    </ErrorBoundary>
  );
}
