import { NextResponse } from 'next/server';
import { normalizeIndianPhone } from '@/lib/attendance-engine';
import {
  generatePartnerRefCode,
  normalizeReferralCode,
} from '@/lib/commissions';
import {
  supabaseAdminRest,
  validateSupabaseAdminConfig,
} from '@/lib/supabase/admin';
import { isSuperAdminRequestAuthenticated } from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

interface PartnerRow {
  id: string;
  name: string;
  phone: string;
  upi_id: string;
  ref_code: string;
  is_active: boolean;
  created_at: string;
}

interface CommissionRow {
  id: string;
  partner_id: string;
  commission_amount_inr: number;
  status: 'pending' | 'paid';
}

export async function GET() {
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

  const [partnersRes, commRes] = await Promise.all([
    supabaseAdminRest<PartnerRow[]>('/partners?select=*&order=created_at.desc'),
    supabaseAdminRest<CommissionRow[]>(
      '/partner_commissions?select=id,partner_id,commission_amount_inr,status&limit=10000'
    ),
  ]);

  if (!partnersRes.ok) {
    const isAuthErr = partnersRes.status === 401 || partnersRes.status === 403;
    return NextResponse.json(
      {
        ok: false,
        error:
          partnersRes.error ||
          'Failed to load partners. Ensure migration 008_partner_referrals.sql has been applied.',
      },
      { status: isAuthErr ? 503 : partnersRes.status || 500 }
    );
  }

  const statsMap = new Map<
    string,
    { totalDeals: number; pendingInr: number; paidInr: number }
  >();

  if (commRes.ok && Array.isArray(commRes.data)) {
    for (const c of commRes.data) {
      const cur = statsMap.get(c.partner_id) || {
        totalDeals: 0,
        pendingInr: 0,
        paidInr: 0,
      };
      cur.totalDeals += 1;
      const amt = Number(c.commission_amount_inr) || 0;
      if (c.status === 'paid') cur.paidInr += amt;
      else cur.pendingInr += amt;
      statsMap.set(c.partner_id, cur);
    }
  }

  const partners = (partnersRes.data || []).map((p) => {
    const s = statsMap.get(p.id) || { totalDeals: 0, pendingInr: 0, paidInr: 0 };
    return {
      id: p.id,
      name: p.name,
      phone: p.phone,
      upiId: p.upi_id,
      refCode: p.ref_code,
      isActive: p.is_active !== false,
      totalDeals: s.totalDeals,
      pendingInr: s.pendingInr,
      paidInr: s.paidInr,
      createdAt: p.created_at,
    };
  });

  return NextResponse.json({ ok: true, partners });
}

export async function POST(request: Request) {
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
      name?: string;
      phone?: string;
      upiId?: string;
      refCode?: string;
    } | null;

    const name = String(body?.name || '').trim();
    const phone = normalizeIndianPhone(body?.phone);
    const upiId = String(body?.upiId || '').trim();
    const refCode =
      normalizeReferralCode(body?.refCode) || generatePartnerRefCode(name);

    if (!name || !phone || !upiId) {
      return NextResponse.json(
        { ok: false, error: 'Partner Name, Phone, and UPI ID are required.' },
        { status: 400 }
      );
    }

    const res = await supabaseAdminRest<PartnerRow[]>('/partners', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        name,
        phone,
        upi_id: upiId,
        ref_code: refCode,
        is_active: true,
      }),
    });

    if (!res.ok || !res.data?.[0]) {
      return NextResponse.json(
        { ok: false, error: res.error || 'Could not create partner.' },
        { status: res.status || 500 }
      );
    }

    return NextResponse.json({ ok: true, partner: res.data[0] });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Failed to create partner.' },
      { status: 500 }
    );
  }
}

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
      action?: 'mark_paid' | 'toggle_active';
      partnerId?: string;
      isActive?: boolean;
    } | null;

    const partnerId = String(body?.partnerId || '').trim();
    if (!partnerId) {
      return NextResponse.json(
        { ok: false, error: 'partnerId is required.' },
        { status: 400 }
      );
    }

    if (body?.action === 'mark_paid') {
      const res = await supabaseAdminRest(
        `/partner_commissions?partner_id=eq.${encodeURIComponent(partnerId)}&status=eq.pending`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'paid',
            paid_at: new Date().toISOString(),
          }),
        }
      );
      if (!res.ok) {
        return NextResponse.json(
          { ok: false, error: res.error || 'Failed to mark commissions as paid.' },
          { status: res.status || 500 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (body?.action === 'toggle_active') {
      const res = await supabaseAdminRest(
        `/partners?id=eq.${encodeURIComponent(partnerId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ is_active: Boolean(body.isActive) }),
        }
      );
      if (!res.ok) {
        return NextResponse.json(
          { ok: false, error: res.error || 'Failed to update partner.' },
          { status: res.status || 500 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: 'Unsupported action.' }, { status: 400 });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Failed to update partner.' },
      { status: 500 }
    );
  }
}
