import { normalizePlanTier } from './entitlements';
import type { PlanTier } from './types';

export type BillingCycle = '1m' | '3m' | '6m' | '12m';

export interface SubscriptionPlanSpec {
  id: 'silver' | 'gold' | 'diamond';
  name: 'Silver' | 'Gold' | 'Diamond';
  subtitle: string;
  popular?: boolean;
  features: string[];
  prices: Record<BillingCycle, number>;
}

export const CYCLE_MONTHS: Record<BillingCycle, number> = {
  '1m': 1,
  '3m': 3,
  '6m': 6,
  '12m': 12,
};

export const SETUP_FEE_INR = Math.max(
  0,
  Number(process.env.NEXT_PUBLIC_SETUP_FEE_INR || 299) || 299
);

export const PAYMENT_UPI_ID = String(
  process.env.NEXT_PUBLIC_PAYMENT_UPI_ID || 'jatinkhatri119@pingpay'
).trim();

export const PAYMENT_QR_PATH =
  String(process.env.NEXT_PUBLIC_PAYMENT_QR_PATH || '/upi-qr.png').trim() || '/upi-qr.png';

export const SUPPORT_WHATSAPP =
  String(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '919315140414')
    .replace(/\D/g, '')
    .trim() || '919315140414';

export function buildWhatsAppSupportUrl(message: string): string {
  const digits = SUPPORT_WHATSAPP.replace(/\D/g, '') || '919315140414';
  return `https://api.whatsapp.com/send?phone=${encodeURIComponent(digits)}&text=${encodeURIComponent(message)}`;
}

export const SUBSCRIPTION_PLANS: SubscriptionPlanSpec[] = [
  {
    id: 'silver',
    name: 'Silver',
    subtitle: 'Ad-free • Up to 2 branches • Salary Slips',
    features: [
      '100% Ad-free workspace',
      'Up to 2 branches with GPS geofence',
      'Payroll reports & Salary Slips unlocked',
      'Email & WhatsApp OTP login',
    ],
    prices: {
      '1m': 699,
      '3m': 1899,
      '6m': 3599,
      '12m': 6299,
    },
  },
  {
    id: 'gold',
    name: 'Gold',
    subtitle: 'Up to 4 branches • All HR Letters & Custom PDF',
    popular: true,
    features: [
      'Everything in Silver',
      'Up to 4 branches with polygon geofence',
      'Salary Slip, Offer & Experience Letters unlocked',
      'Custom PDF branding & letterhead',
    ],
    prices: {
      '1m': 1799,
      '3m': 4899,
      '6m': 9199,
      '12m': 16199,
    },
  },
  {
    id: 'diamond',
    name: 'Diamond',
    subtitle: 'Up to 15 branches • Priority SLA & Full Suite',
    features: [
      'Everything in Gold',
      'Up to 15 branches & unlimited staff',
      'Custom PDF branding & JSON backup restore',
      'Priority WhatsApp & onboarding support',
    ],
    prices: {
      '1m': 3999,
      '3m': 10799,
      '6m': 20399,
      '12m': 35999,
    },
  },
];

export function normalizeUtr(raw?: string | null): string {
  return String(raw || '').replace(/\s+/g, '').trim().toUpperCase();
}

export function isValidUtr(raw?: string | null): boolean {
  const utr = normalizeUtr(raw);
  if (/^\d{12}$/.test(utr)) return true;
  if (/^[A-Z0-9]{10,24}$/.test(utr) && (utr.match(/\d/g) || []).length >= 6) {
    return true;
  }
  return false;
}

export function formatInr(amount: number): string {
  return `₹${Math.max(0, Math.round(amount)).toLocaleString('en-IN')}`;
}

export function normalizeCheckoutPlan(raw?: string | null): 'setup' | PlanTier {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'setup') return 'setup';
  if (val === 'silver' || val === 'gold' || val === 'diamond' || val === 'pro') {
    return normalizePlanTier(val);
  }
  return 'free';
}

export function normalizeBillingCycle(raw?: string | null): BillingCycle {
  const val = String(raw || '').trim().toLowerCase();
  if (val === '3m' || val === '6m' || val === '12m') return val;
  return '1m';
}

export function calculatePlanCheckout(
  plan: 'setup' | PlanTier,
  cycle: BillingCycle,
  options?: { isUpgrade?: boolean }
): {
  label: string;
  months: number;
  listTotalInr: number;
  planPriceInr: number;
  percentOff: number;
  savingsInr: number;
  perMonthInr: number;
  basePriceInr: number;
  setupFeeInr: number;
  discountInr: number;
  finalPayableInr: number;
  waiverApplied: boolean;
} {
  if (plan === 'setup') {
    return {
      label: 'One-Time Portal Setup',
      months: 1,
      listTotalInr: SETUP_FEE_INR,
      planPriceInr: SETUP_FEE_INR,
      percentOff: 0,
      savingsInr: 0,
      perMonthInr: SETUP_FEE_INR,
      basePriceInr: SETUP_FEE_INR,
      setupFeeInr: 0,
      discountInr: 0,
      finalPayableInr: SETUP_FEE_INR,
      waiverApplied: false,
    };
  }
  const canonical = normalizePlanTier(plan);
  if (canonical === 'free') {
    const setupFeeInr = options?.isUpgrade ? 0 : SETUP_FEE_INR;
    return {
      label: options?.isUpgrade
        ? 'Free Workspace (Ad-Supported • 1 Branch)'
        : 'Free Workspace + Clinic Portal Setup',
      months: 1,
      listTotalInr: 0,
      planPriceInr: 0,
      percentOff: 0,
      savingsInr: 0,
      perMonthInr: 0,
      basePriceInr: 0,
      setupFeeInr,
      discountInr: 0,
      finalPayableInr: setupFeeInr,
      waiverApplied: false,
    };
  }

  const spec = SUBSCRIPTION_PLANS.find((p) => p.id === canonical) || SUBSCRIPTION_PLANS[0];
  const months = CYCLE_MONTHS[cycle];
  const monthlyRate = spec.prices['1m'];
  const listTotalInr = monthlyRate * months;
  const planPriceInr = spec.prices[cycle];
  const savingsInr = Math.max(0, listTotalInr - planPriceInr);
  const percentOff =
    months > 1 && listTotalInr > 0
      ? Math.round((1 - planPriceInr / listTotalInr) * 100)
      : 0;
  const perMonthInr = Math.round(planPriceInr / months);

  // ₹299 setup fee waiver applies ONLY on 6m and 12m paid plans (not 1m or 3m)
  const waiverApplied = cycle === '6m' || cycle === '12m';
  const setupFeeInr = !waiverApplied && !options?.isUpgrade ? SETUP_FEE_INR : 0;
  const discountInr = waiverApplied ? SETUP_FEE_INR : 0;
  const finalPayableInr = Math.max(0, planPriceInr + setupFeeInr - discountInr);

  const cycleLabel =
    cycle === '1m'
      ? '1 Month'
      : cycle === '3m'
        ? '3 Months'
        : cycle === '6m'
          ? '6 Months'
          : '12 Months';

  return {
    label: `${spec.name} Plan (${cycleLabel})`,
    months,
    listTotalInr,
    planPriceInr,
    percentOff,
    savingsInr,
    perMonthInr,
    basePriceInr: planPriceInr,
    setupFeeInr,
    discountInr,
    finalPayableInr,
    waiverApplied,
  };
}
