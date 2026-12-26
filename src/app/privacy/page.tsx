import Link from 'next/link';
import { SaasBrandMark } from '@/components/SaasBrandMark';
import { WhatsAppTopicButton } from '@/components/WhatsAppTopicSupport';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <SaasBrandMark className="h-9 w-9" />
            <span className="text-sm font-extrabold text-[var(--ink)]">
              Clinic-Ops Attendance SaaS
            </span>
          </Link>
          <Link
            href="/pricing"
            className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
          >
            Pricing
          </Link>
        </header>

        <article className="glass-card space-y-4 rounded-3xl p-6 text-xs leading-relaxed text-[var(--ink-2)] sm:p-8">
          <h1 className="text-2xl font-extrabold text-[var(--ink)]">Privacy Policy</h1>
          <p className="text-[11px] text-[var(--ink-3)]">Last updated: December 2026</p>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">1. Workspace Data Isolation</h2>
            <p>
              Each organization provisioned on this platform receives an isolated workspace
              (<span className="font-mono">/c/&lt;slug&gt;</span>). Staff profiles, attendance logs,
              leave requests, and checklist records are scoped strictly to that workspace.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">2. Information We Collect</h2>
            <p>
              During workspace setup, we collect your company name, contact/WhatsApp number,
              address, optional logo, and owner email to provision your portal, send OTP
              verifications, and deliver plan expiry reminders.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">3. Location & OTP Verification</h2>
            <p>
              GPS coordinates are captured only when staff explicitly tap Check-In or Check-Out
              to verify branch geofence compliance. Phone numbers and emails used for OTP login are
              never shared with third-party advertisers.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">4. Free-Tier Advertising &amp; Support</h2>
            <p>
              Free workspaces may display sponsor, affiliate, or house upgrade banners. Paid plans
              (Silver, Gold, and Diamond) are 100% ad-free and do not load external ad scripts.
              Support inquiries submitted via the WhatsApp Topic Selector only transmit the topic
              and message you explicitly choose to send.
            </p>
          </section>
        </article>

        <footer className="flex flex-wrap justify-center gap-4 text-xs text-[var(--ink-3)]">
          <Link href="/" className="hover:underline">Home</Link>
          <Link href="/pricing" className="hover:underline">Pricing</Link>
          <Link href="/terms" className="hover:underline">Terms of Service</Link>
          <WhatsAppTopicButton
            label="Support"
            defaultTopic="general_support"
            className="inline-flex cursor-pointer items-center gap-1 hover:underline"
          />
        </footer>
      </div>
    </div>
  );
}
