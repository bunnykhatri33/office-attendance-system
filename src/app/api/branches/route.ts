import { NextResponse } from 'next/server';
import { getTierEntitlements } from '@/lib/entitlements';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';
import { extractBearerToken, supabaseServerRest } from '@/lib/supabase/server';
import { assertTenantActiveById } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tenantId = String(searchParams.get('tenantId') || '').trim();
  if (!tenantId) {
    return NextResponse.json({ ok: false, error: 'tenantId is required.' }, { status: 400 });
  }
  const res = await supabaseServerRest<unknown[]>(
    `/branches?tenant_id=eq.${encodeURIComponent(tenantId)}&order=created_at.asc`,
    { accessToken: extractBearerToken(request) }
  );
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, branches: res.data || [] });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tenantId = String(body?.tenant_id || body?.tenantId || '').trim();
    const name = String(body?.name || '').trim();
    if (!tenantId || !name) {
      return NextResponse.json({ ok: false, error: 'tenant_id and name are required.' }, { status: 400 });
    }

    const activeCheck = await assertTenantActiveById(tenantId);
    if (!activeCheck.ok) {
      return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
    }

    const accessToken = extractBearerToken(request);
    const adminCfg = getSupabaseAdminConfig();
    if (adminCfg.configured) {
      const [tenantRes, branchesRes] = await Promise.all([
        supabaseAdminRest<Array<{ plan_tier?: string }>>(
          `/tenants?id=eq.${encodeURIComponent(tenantId)}&select=plan_tier&limit=1`
        ),
        supabaseAdminRest<Array<{ id: string }>>(
          `/branches?tenant_id=eq.${encodeURIComponent(tenantId)}&select=id`
        ),
      ]);
      const planTier = tenantRes.ok ? tenantRes.data?.[0]?.plan_tier : 'free';
      const entitlements = getTierEntitlements(planTier);
      const currentCount = branchesRes.ok && Array.isArray(branchesRes.data)
        ? branchesRes.data.length
        : 0;
      if (currentCount >= entitlements.branchLimit) {
        return NextResponse.json(
          {
            ok: false,
            code: 'BRANCH_LIMIT_REACHED',
            limit: entitlements.branchLimit,
            planTier: entitlements.tier,
            error: `${entitlements.displayName} plan supports up to ${entitlements.branchLimit} branch${entitlements.branchLimit === 1 ? '' : 'es'}. Upgrade or Contact Admin for additional branches.`,
          },
          { status: 403 }
        );
      }
    }

    const res = await supabaseServerRest<unknown[]>('/branches', {
      method: 'POST',
      accessToken,
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        tenant_id: tenantId,
        name,
        address: body.address ?? '',
        lat: body.lat ?? null,
        lng: body.lng ?? null,
        allowed_radius_meters: Number(body.allowed_radius_meters || 150),
        polygon_points: Array.isArray(body.polygon_points) ? body.polygon_points : [],
      }),
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, branch: res.data?.[0] || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const id = String(body?.id || '').trim();
    const tenantId = String(body?.tenant_id || body?.tenantId || '').trim();
    if (!id || !tenantId) {
      return NextResponse.json({ ok: false, error: 'id and tenant_id are required.' }, { status: 400 });
    }
    const patch = { ...body };
    delete patch.id;
    delete patch.tenant_id;
    delete patch.tenantId;

    const res = await supabaseServerRest<unknown[]>(
      `/branches?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
      {
        method: 'PATCH',
        accessToken: extractBearerToken(request),
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, branch: res.data?.[0] || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = String(searchParams.get('id') || '').trim();
  const tenantId = String(searchParams.get('tenantId') || '').trim();
  if (!id || !tenantId) {
    return NextResponse.json({ ok: false, error: 'id and tenantId are required.' }, { status: 400 });
  }
  const res = await supabaseServerRest(
    `/branches?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
    { method: 'DELETE', accessToken: extractBearerToken(request) }
  );
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true });
}
