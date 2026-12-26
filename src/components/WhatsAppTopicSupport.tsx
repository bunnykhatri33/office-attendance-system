'use client';

import { useEffect, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { buildWhatsAppSupportUrl, formatInr, SETUP_FEE_INR } from '@/lib/pricing';

export type SupportTopicId =
  | 'payment_utr'
  | 'new_setup'
  | 'upgrade_renewal'
  | 'sponsor_ads'
  | 'general_support';

export interface SupportTopicContext {
  workspaceSlug?: string;
  companyName?: string;
  planLabel?: string;
  amountInr?: number;
  utr?: string;
  waiverApplied?: boolean;
}

export const SUPPORT_TOPICS: Array<{ id: SupportTopicId; label: string }> = [
  { id: 'payment_utr', label: 'Payment & UTR Confirmation' },
  { id: 'new_setup', label: `New Workspace Setup (${formatInr(SETUP_FEE_INR)})` },
  { id: 'upgrade_renewal', label: 'Plan Upgrade / Renewal' },
  { id: 'sponsor_ads', label: 'Sponsor / Ad Partnership' },
  { id: 'general_support', label: 'General Support / Bug Report' },
];

export function buildTopicDraftMessage(
  topic: SupportTopicId,
  ctx: SupportTopicContext = {}
): string {
  const slug = ctx.workspaceSlug || 'workspace';
  const company = ctx.companyName ? ` (${ctx.companyName})` : '';
  const plan = ctx.planLabel || 'Silver / Gold / Diamond';
  const amount =
    typeof ctx.amountInr === 'number' && ctx.amountInr > 0
      ? formatInr(ctx.amountInr)
      : formatInr(SETUP_FEE_INR);
  const utr = ctx.utr?.trim() || '<Enter UTR / Ref>';

  switch (topic) {
    case 'payment_utr':
      return `Hi Team, I have completed the UPI payment of ${amount} for ${plan} on workspace /c/${slug}${company}. UTR / Transaction ID: ${utr}. Please verify and activate.`;
    case 'new_setup':
      return `Hi Team, I want to set up a new dedicated workspace (/c/${slug}${company}) with the One-Time Portal Setup (${formatInr(SETUP_FEE_INR)}). Please share onboarding assistance.`;
    case 'upgrade_renewal':
      return `Hi Team, I want to upgrade/renew workspace /c/${slug}${company} to ${plan}${ctx.waiverApplied ? ` (with ${formatInr(SETUP_FEE_INR)} setup fee waiver applied)` : ''}.`;
    case 'sponsor_ads':
      return `Hi Team, I am interested in a Sponsor / Affiliate Ad partnership on Clinic-Ops Free-tier workspaces. Please share placement slots and rates.`;
    case 'general_support':
    default:
      return `Hi Team, I need support regarding workspace /c/${slug}${company}. Issue / Question: `;
  }
}

interface WhatsAppTopicModalProps {
  open: boolean;
  onClose: () => void;
  defaultTopic?: SupportTopicId;
  context?: SupportTopicContext;
}

export function WhatsAppTopicModal({
  open,
  onClose,
  defaultTopic = 'general_support',
  context = {},
}: WhatsAppTopicModalProps) {
  const [topic, setTopic] = useState<SupportTopicId>(defaultTopic);
  const [message, setMessage] = useState(() => buildTopicDraftMessage(defaultTopic, context));

  useEffect(() => {
    if (!open) return;
    setTopic(defaultTopic);
    setMessage(buildTopicDraftMessage(defaultTopic, context));
  }, [
    open,
    defaultTopic,
    context.workspaceSlug,
    context.companyName,
    context.planLabel,
    context.amountInr,
    context.utr,
    context.waiverApplied,
  ]);

  if (!open) return null;

  const handleSelectTopic = (nextTopic: SupportTopicId) => {
    setTopic(nextTopic);
    setMessage(buildTopicDraftMessage(nextTopic, context));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="glass-card w-full max-w-lg rounded-3xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-emerald-500" />
            <div>
              <h3 className="text-base font-extrabold text-[var(--ink)]">
                WhatsApp Support &amp; Confirmation
              </h3>
              <p className="text-[11px] text-[var(--ink-3)]">
                Choose a topic, review or edit your message, and open WhatsApp in 1 click.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-xl border border-[var(--glass-border)] p-1.5 text-[var(--ink-2)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4">
          <div className="text-xs font-semibold text-[var(--ink-2)]">Select Topic</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {SUPPORT_TOPICS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTopic(t.id)}
                className={`cursor-pointer rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                  topic === t.id
                    ? 'border-emerald-500 bg-emerald-600 text-white'
                    : 'border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <label className="text-xs font-semibold text-[var(--ink-2)]">
            Editable Message Preview
          </label>
          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="portal-input mt-1 w-full text-xs"
          />
        </div>

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-xl border border-[var(--glass-border)] px-4 py-2 text-xs font-semibold text-[var(--ink-2)]"
          >
            Cancel
          </button>
          <a
            href={buildWhatsAppSupportUrl(message)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <Send className="h-3.5 w-3.5" /> Open WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}

interface WhatsAppTopicButtonProps {
  label?: string;
  defaultTopic?: SupportTopicId;
  context?: SupportTopicContext;
  className?: string;
}

export function WhatsAppTopicButton({
  label = 'WhatsApp Support',
  defaultTopic = 'general_support',
  context,
  className,
}: WhatsAppTopicButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ||
          'inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700'
        }
      >
        <MessageCircle className="h-3.5 w-3.5" />
        {label}
      </button>
      <WhatsAppTopicModal
        open={open}
        onClose={() => setOpen(false)}
        defaultTopic={defaultTopic}
        context={context}
      />
    </>
  );
}
