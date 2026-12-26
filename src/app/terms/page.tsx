import Link from 'next/link';
import { SaasBrandMark } from '@/components/SaasBrandMark';
import { WhatsAppTopicButton } from '@/components/WhatsAppTopicSupport';

export default function TermsOfServicePage() {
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
          <h1 className="text-2xl font-extrabold text-[var(--ink)]">Terms of Service</h1>
          <p className="text-[11px] text-[var(--ink-3)]">Last updated: December 2026</p>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">1. Service & Workspaces</h2>
            <p>
              Clinic-Ops Attendance SaaS provides cloud attendance, geofencing, leave management,
              checklists, and HR document generation for registered businesses.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">2. Tiers, Setup Fee &amp; Subscriptions</h2>
            <p>
              Workspaces are available on Free (1 branch), Silver (2 branches, Salary Slips), Gold
              (4 branches, all HR Letters &amp; Custom PDF Branding), and Diamond (15 branches, full
              suite). Dedicated workspace setup carries a one-time ₹299 fee on 1-month new setups;
              choosing a 6-month or 12-month Silver, Gold, or Diamond subscription automatically
              waives the setup fee and applies a ₹299 credit.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">3. UPI Payments &amp; WhatsApp Support</h2>
            <p>
              Subscription upgrades paid via UPI are activated upon UTR verification. Use the
              in-app WhatsApp Topic Selector to share your UTR / Transaction Reference or request
              custom branch add-ons and support.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">4. Acceptable Use</h2>
            <p>
              Workspaces are responsible for the accuracy of employee payroll, statutory rules, and
              employment documents generated within their portal.
            </p>
          </section>
        </article>

        <footer className="flex flex-wrap justify-center gap-4 text-xs text-[var(--ink-3)]">
          <Link href="/" className="hover:underline">Home</Link>
          <Link href="/pricing" className="hover:underline">Pricing</Link>
          <Link href="/privacy" className="hover:underline">Privacy Policy</Link>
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
