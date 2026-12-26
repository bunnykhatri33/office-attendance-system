import { NextResponse } from 'next/server';
import { normalizeIndianPhone } from '@/lib/attendance-engine';
import {
  calculatePartnerCommission,
  normalizeReferralCode,
} from '@/lib/commissions';
import { normalizePlanTier } from '@/lib/entitlements';
import {
  supabaseAdminRest,
  validateSupabaseAdminConfig,
} from '@/lib/supabase/admin';
import { isSuperAdminRequestAuthenticated } from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request) {
  if (!(await isSuperAdminRequestAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const cfgCheck = validateSupabaseAdminConfig();
  if (!cfgCheck.ok) {
    return NextResponse.json(
      { ok: false, error: cfgCheck.error },
      { status: cfgCheck.status }
    );
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      action?: 'approve' | 'reject';
      tenantId?: string;
      slug?: string;
      planTier?: string;
      planExpiresAt?: string | null;
      isActive?: boolean;
      adMaxSlots?: number;
      adCpmInr?: number;
      adCpcInr?: number;
      contactPhone?: string;
    } | null;

    const tenantId = String(body?.tenantId || '').trim();
    const slug = String(body?.slug || '').trim().toLowerCase();
    if (!tenantId && !slug) {
      return NextResponse.json(
        { ok: false, error: 'tenantId or slug is required.' },
        { status: 400 }
      );
    }

    const patch: Record<string, unknown> = {};
    if (body?.action === 'approve') {
      patch.payment_status = 'verified';
      patch.is_active = true;
      patch.entitlements_enabled = true;
    } else if (body?.action === 'reject') {
      patch.payment_status = 'rejected';
      patch.is_active = false;
      patch.entitlements_enabled = false;
    }
    if (body?.planTier !== undefined) {
      const tier = String(body.planTier).trim().toLowerCase();
      if (!['free', 'silver', 'gold', 'diamond', 'pro'].includes(tier)) {
        return NextResponse.json({ ok: false, error: 'Invalid plan tier.' }, { status: 400 });
      }
      patch.plan_tier = tier;
    }
    if (body?.planExpiresAt !== undefined) {
      patch.plan_expires_at = body.planExpiresAt ? String(body.planExpiresAt).trim() : null;
    }
    if (body?.isActive !== undefined) {
      patch.is_active = Boolean(body.isActive);
    }
    if (body?.adMaxSlots !== undefined) {
      const slots = Math.max(1, Math.min(3, Math.floor(Number(body.adMaxSlots) || 1)));
      patch.ad_max_slots = slots;
    }
    if (body?.adCpmInr !== undefined) {
      patch.ad_cpm_inr = Math.max(0, Number(body.adCpmInr) || 0);
    }
    if (body?.adCpcInr !== undefined) {
      patch.ad_cpc_inr = Math.max(0, Number(body.adCpcInr) || 0);
    }
    if (body?.contactPhone !== undefined) {
      patch.contact_phone = normalizeIndianPhone(body.contactPhone);
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ ok: false, error: 'No fields to update.' }, { status: 400 });
    }

    const filter = tenantId
      ? `id=eq.${encodeURIComponent(tenantId)}`
      : `slug=eq.${encodeURIComponent(slug)}`;

    const res = await supabaseAdminRest<Array<Record<string, unknown>>>(
      `/tenants?${filter}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );

    if (!res.ok) {
      const isAuthErr = res.status === 401 || res.status === 403;
      return NextResponse.json(
        {
          ok: false,
          error:
            res.error ||
            'Failed to update tenant. Ensure migration 004_saas_super_admin_plans.sql has been applied.',
        },
        { status: isAuthErr ? 503 : res.status || 500 }
      );
    }

    const updatedTenant = res.data?.[0] as
      | {
          id?: string;
          plan_tier?: string;
          referral_code?: string | null;
          payment_utr?: string | null;
          payment_cycle?: string | null;
          payment_amount_inr?: number | null;
        }
      | undefined;

    // Auto-credit Partner Commission when approving a tenant with a valid referral_code
    let creditedCommissionInr = 0;
    if (body?.action === 'approve' && updatedTenant?.id && updatedTenant.referral_code) {
      const refCode = normalizeReferralCode(updatedTenant.referral_code);
      if (refCode) {
        const partnerRes = await supabaseAdminRest<Array<{ id: string }>>(
          `/partners?ref_code=eq.${encodeURIComponent(refCode)}&is_active=eq.true&select=id&limit=1`
        );
        const partner = partnerRes.ok ? partnerRes.data?.[0] : null;
        if (partner?.id) {
          const existingCommRes = await supabaseAdminRest<
            Array<{ id: string; payment_utr?: string | null; commission_type?: string }>
          >(
            `/partner_commissions?tenant_id=eq.${encodeURIComponent(updatedTenant.id)}&select=id,payment_utr,commission_type`
          );
          const existingRows =
            existingCommRes.ok && Array.isArray(existingCommRes.data)
              ? existingCommRes.data
              : [];
          const utr = String(updatedTenant.payment_utr || '').trim();
          const duplicateByUtr =
            utr && existingRows.some((r) => String(r.payment_utr || '').trim() === utr);
          const tier = normalizePlanTier(updatedTenant.plan_tier);
          const commissionType = existingRows.length === 0 ? 'first' : 'recurring';
          const duplicateFreeFirst =
            tier === 'free' &&
            existingRows.some((r) => r.commission_type === 'first');

          if (!duplicateByUtr && !duplicateFreeFirst) {
            const amount = calculatePartnerCommission({
              planTier: tier,
              saleAmountInr: Number(updatedTenant.payment_amount_inr) || 0,
              commissionType,
            });
            if (amount > 0) {
              const insRes = await supabaseAdminRest('/partner_commissions', {
                method: 'POST',
                body: JSON.stringify({
                  partner_id: partner.id,
                  tenant_id: updatedTenant.id,
                  plan_tier: tier,
                  billing_cycle: String(updatedTenant.payment_cycle || '1m'),
                  sale_amount_inr: Number(updatedTenant.payment_amount_inr) || 0,
                  commission_amount_inr: amount,
                  commission_type: commissionType,
                  status: 'pending',
                  payment_utr: utr || null,
                }),
              });
              if (insRes.ok) {
                creditedCommissionInr = amount;
              }
            }
          }
        }
      }
    }

    return NextResponse.json({
      ok: true,
      tenant: updatedTenant || null,
      creditedCommissionInr,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Failed to update tenant.' },
      { status: 500 }
    );
  }
}
