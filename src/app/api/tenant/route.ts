import { NextResponse } from 'next/server';
import { extractBearerToken, supabaseServerRest } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const slug = String(searchParams.get('slug') || '').trim().toLowerCase();
  const tenantId = String(searchParams.get('tenantId') || '').trim();
  const accessToken = extractBearerToken(request);

  if (!slug && !tenantId) {
    return NextResponse.json(
      { ok: false, error: 'Provide either slug or tenantId query parameter.' },
      { status: 400 }
    );
  }

  const filter = tenantId
    ? `id=eq.${encodeURIComponent(tenantId)}`
    : `slug=eq.${encodeURIComponent(slug)}`;
  const res = await supabaseServerRest<unknown[]>(
    `/tenants?${filter}&select=id,slug,company_name,logo_url,address,signatory_name,plan_tier,created_at&limit=1`,
    { accessToken }
  );

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  const tenant = res.data?.[0] || null;
  if (!tenant) {
    return NextResponse.json({ ok: false, error: 'Tenant not found.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, tenant });
}

export async function PATCH(request: Request) {
  try {
    const accessToken = extractBearerToken(request);
    const body = (await request.json()) as {
      tenantId?: string;
      company_name?: string;
      logo_url?: string;
      address?: string;
      signatory_name?: string;
      plan_tier?: string;
    };
    const tenantId = String(body?.tenantId || '').trim();
    if (!tenantId) {
      return NextResponse.json({ ok: false, error: 'tenantId is required.' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (body.company_name !== undefined) patch.company_name = String(body.company_name).trim();
    if (body.logo_url !== undefined) patch.logo_url = String(body.logo_url).trim();
    if (body.address !== undefined) patch.address = String(body.address).trim();
    if (body.signatory_name !== undefined) patch.signatory_name = String(body.signatory_name).trim();
    if (body.plan_tier !== undefined) patch.plan_tier = String(body.plan_tier).trim().toLowerCase();

    const res = await supabaseServerRest<unknown[]>(
      `/tenants?id=eq.${encodeURIComponent(tenantId)}`,
      {
        method: 'PATCH',
        accessToken,
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, tenant: res.data?.[0] || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' },
      { status: 400 }
    );
  }
}
