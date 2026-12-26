import { NextResponse } from 'next/server';
import {
  estimatePasswordStrength,
  hashPasswordSync,
  normalizeEmail,
  normalizeIndianPhone,
} from '@/lib/attendance-engine';
import { getIstTodayYmd } from '@/lib/clinic-config';
import { normalizeReferralCode } from '@/lib/commissions';
import { normalizePlanTier } from '@/lib/entitlements';
import {
  calculatePlanCheckout,
  isValidUtr,
  normalizeBillingCycle,
  normalizeUtr,
} from '@/lib/pricing';
import {
  getSupabaseAdminConfig,
  supabaseAdminCreateAuthUser,
  supabaseAdminRest,
} from '@/lib/supabase/admin';
import type { PlanTier } from '@/lib/types';

export const dynamic = 'force-dynamic';

function validateContactPhone(raw?: string | null): string | null {
  const normalized = normalizeIndianPhone(raw);
  const digits = normalized.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

function sanitizeSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export async function POST(request: Request) {
  try {
    const cfg = getSupabaseAdminConfig();
    if (!cfg.configured) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Supabase is not configured yet. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.',
        },
        { status: 503 }
      );
    }

    const body = (await request.json()) as {
      upgrade?: boolean;
      company_name?: string;
      slug?: string;
      logo_url?: string;
      address?: string;
      signatory_name?: string;
      contact_phone?: string;
      contactPhone?: string;
      plan_tier?: PlanTier;
      billing_cycle?: string;
      referral_code?: string;
      utr_number?: string;
      payment_confirmed?: boolean;
      owner_name?: string;
      owner_email?: string;
      owner_password?: string;
    };

    const planTier: PlanTier = normalizePlanTier(body?.plan_tier);
    const billingCycle = normalizeBillingCycle(body?.billing_cycle);
    const referralCode = normalizeReferralCode(body?.referral_code);
    const utrNumber = normalizeUtr(body?.utr_number);
    const paymentConfirmed = body?.payment_confirmed === true;

    if (!isValidUtr(utrNumber)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'A valid UPI UTR / transaction reference (12-digit numeric or 10–24 char UPI ref) is required.',
        },
        { status: 400 }
      );
    }

    if (!paymentConfirmed) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Please check the payment confirmation box confirming UPI payment has been completed.',
        },
        { status: 400 }
      );
    }

    const checkout = calculatePlanCheckout(planTier, billingCycle, {
      isUpgrade: Boolean(body?.upgrade),
    });

    if (body?.upgrade) {
      const targetSlug = sanitizeSlug(body?.slug || '');
      if (!targetSlug) {
        return NextResponse.json(
          { ok: false, error: 'Workspace slug is required to upgrade plan.' },
          { status: 400 }
        );
      }
      const upgradePatch: Record<string, unknown> = {
        plan_tier: planTier,
        payment_status: 'pending_verification',
        payment_utr: utrNumber,
        payment_cycle: billingCycle,
        payment_amount_inr: checkout.finalPayableInr,
        payment_confirmed: true,
        ...(referralCode ? { referral_code: referralCode } : {}),
      };
      let upgradeRes = await supabaseAdminRest<
        Array<{ id: string; slug: string; plan_tier: PlanTier }>
      >(`/tenants?slug=eq.${encodeURIComponent(targetSlug)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(upgradePatch),
      });
      if (!upgradeRes.ok && /payment_/i.test(upgradeRes.error || '')) {
        upgradeRes = await supabaseAdminRest<
          Array<{ id: string; slug: string; plan_tier: PlanTier }>
        >(`/tenants?slug=eq.${encodeURIComponent(targetSlug)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ plan_tier: planTier }),
        });
      }
      const updated = upgradeRes.data?.[0];
      if (!upgradeRes.ok || !updated) {
        return NextResponse.json(
          { ok: false, error: upgradeRes.error || `Workspace "${targetSlug}" not found.` },
          { status: upgradeRes.status === 200 ? 404 : upgradeRes.status }
        );
      }
      return NextResponse.json({
        ok: true,
        pendingVerification: true,
        utr: utrNumber,
        redirectUrl: `/c/${updated.slug}`,
        planTier: updated.plan_tier,
      });
    }

    const companyName = String(body?.company_name || '').trim();
    const slug = sanitizeSlug(body?.slug || companyName);
    const logoUrl = String(body?.logo_url || '').trim();
    const address = String(body?.address || '').trim() || 'Workspace Headquarters';
    const signatoryName = String(body?.signatory_name || '').trim() || 'Authorized Signatory';
    const contactPhone = validateContactPhone(body?.contact_phone ?? body?.contactPhone);
    const ownerName = String(body?.owner_name || '').trim();
    const ownerEmail = normalizeEmail(body?.owner_email);
    const ownerPassword = String(body?.owner_password || '');

    if (!companyName || !slug) {
      return NextResponse.json(
        { ok: false, error: 'Company Name and valid workspace slug are required.' },
        { status: 400 }
      );
    }
    if (!contactPhone) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Valid Contact / WhatsApp Number (10-digit Indian mobile or E.164) is required.',
        },
        { status: 400 }
      );
    }
    if (!ownerName || !ownerEmail) {
      return NextResponse.json(
        { ok: false, error: 'Owner Name and valid Owner Email are required.' },
        { status: 400 }
      );
    }
    const strength = estimatePasswordStrength(ownerPassword);
    if (ownerPassword.length < 8 || strength.level < 2) {
      return NextResponse.json(
        { ok: false, error: 'Owner password must be at least 8 characters with letters and numbers/symbols.' },
        { status: 400 }
      );
    }

    // 1. Check slug availability
    const existingRes = await supabaseAdminRest<Array<{ id: string }>>(
      `/tenants?slug=eq.${encodeURIComponent(slug)}&select=id&limit=1`
    );
    if (existingRes.ok && existingRes.data && existingRes.data.length > 0) {
      return NextResponse.json(
        { ok: false, error: `Workspace slug "${slug}" is already taken. Please choose another.` },
        { status: 409 }
      );
    }

    // 2. Create Supabase Auth user
    const authRes = await supabaseAdminCreateAuthUser({
      email: ownerEmail,
      password: ownerPassword,
      name: ownerName,
    });
    if (!authRes.ok || !authRes.userId) {
      return NextResponse.json(
        { ok: false, error: authRes.error || 'Failed to create owner auth account.' },
        { status: authRes.status || 400 }
      );
    }

    // 3. Insert tenant (strictly locked as pending_verification + inactive until Super-Admin approval)
    const tenantPayload: Record<string, unknown> = {
      slug,
      company_name: companyName,
      logo_url: logoUrl,
      address,
      signatory_name: signatoryName,
      contact_phone: contactPhone,
      plan_tier: planTier,
      is_active: false,
      payment_status: 'pending_verification',
      entitlements_enabled: false,
      payment_utr: utrNumber,
      payment_cycle: billingCycle,
      payment_amount_inr: checkout.finalPayableInr,
      payment_confirmed: true,
      ...(referralCode ? { referral_code: referralCode } : {}),
    };

    let tenantInsert = await supabaseAdminRest<
      Array<{
        id: string;
        slug: string;
        company_name: string;
        logo_url: string;
        address: string;
        signatory_name: string;
        contact_phone?: string;
        plan_tier: PlanTier;
      }>
    >('/tenants', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(tenantPayload),
    });

    if (!tenantInsert.ok && /(payment_|entitlements_enabled|referral_code)/i.test(tenantInsert.error || '')) {
      delete tenantPayload.payment_status;
      delete tenantPayload.entitlements_enabled;
      delete tenantPayload.payment_utr;
      delete tenantPayload.payment_cycle;
      delete tenantPayload.payment_amount_inr;
      delete tenantPayload.payment_confirmed;
      delete tenantPayload.referral_code;
      tenantInsert = await supabaseAdminRest<
        Array<{
          id: string;
          slug: string;
          company_name: string;
          logo_url: string;
          address: string;
          signatory_name: string;
          contact_phone?: string;
          plan_tier: PlanTier;
        }>
      >('/tenants', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(tenantPayload),
      });
    }

    if (!tenantInsert.ok && /contact_phone/i.test(tenantInsert.error || '')) {
      delete tenantPayload.contact_phone;
      tenantInsert = await supabaseAdminRest<
        Array<{
          id: string;
          slug: string;
          company_name: string;
          logo_url: string;
          address: string;
          signatory_name: string;
          plan_tier: PlanTier;
        }>
      >('/tenants', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(tenantPayload),
      });
    }

    const tenant = tenantInsert.data?.[0];
    if (!tenantInsert.ok || !tenant) {
      return NextResponse.json(
        { ok: false, error: tenantInsert.error || 'Failed to create tenant workspace.' },
        { status: tenantInsert.status || 500 }
      );
    }

    // 4. Insert tenant_members (role = 'owner')
    const memberInsert = await supabaseAdminRest('/tenant_members', {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenant.id,
        user_id: authRes.userId,
        role: 'owner',
      }),
    });
    if (!memberInsert.ok) {
      return NextResponse.json(
        { ok: false, error: memberInsert.error || 'Failed to link owner membership.' },
        { status: memberInsert.status || 500 }
      );
    }

    // 5. Create default branch & initial Owner staff profile
    await supabaseAdminRest('/branches', {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenant.id,
        name: `${companyName} HQ`,
        address,
        allowed_radius_meters: 150,
      }),
    });

    const salt = `OWN_${Date.now()}`;
    await supabaseAdminRest('/staff', {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenant.id,
        login_id: ownerEmail,
        display_id: ownerEmail,
        emp_code: 'EMP001',
        name: ownerName,
        email: ownerEmail,
        phone: contactPhone,
        role: 'Owner',
        department: 'Executive Management',
        monthly_salary: 0,
        shift_start: '09:30',
        shift_end: '18:30',
        week_off_day: 'Sunday',
        join_date: getIstTodayYmd(),
        salt,
        password_hash: hashPasswordSync(ownerPassword, salt),
      }),
    });

    return NextResponse.json({
      ok: true,
      pendingVerification: true,
      utr: utrNumber,
      redirectUrl: `/c/${tenant.slug}`,
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        companyName: tenant.company_name,
        logoUrl: tenant.logo_url,
        address: tenant.address,
        signatoryName: tenant.signatory_name,
        contactPhone: contactPhone,
        planTier: tenant.plan_tier,
        paymentStatus: 'pending_verification',
        isActive: false,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Workspace setup failed.' },
      { status: 500 }
    );
  }
}
