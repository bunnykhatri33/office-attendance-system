import { NextResponse } from 'next/server';
import { extractBearerToken, supabaseServerRest } from '@/lib/supabase/server';
import { assertTenantActiveById } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tenantId = String(searchParams.get('tenantId') || '').trim();
  if (!tenantId) {
    return NextResponse.json({ ok: false, error: 'tenantId is required.' }, { status: 400 });
  }
  const activeCheck = await assertTenantActiveById(tenantId);
  if (!activeCheck.ok) {
    return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
  }
  const res = await supabaseServerRest<unknown[]>(
    `/leaves?tenant_id=eq.${encodeURIComponent(tenantId)}&order=created_at.desc`,
    { accessToken: extractBearerToken(request) }
  );
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, leaves: res.data || [] });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tenantId = String(body?.tenant_id || body?.tenantId || '').trim();
    const empId = String(body?.emp_id || body?.empId || '').trim();
    const startDate = String(body?.start_date || body?.startDate || '').trim();
    const endDate = String(body?.end_date || body?.endDate || startDate).trim();
    if (!tenantId || !empId || !startDate) {
      return NextResponse.json(
        { ok: false, error: 'tenant_id, emp_id, and start_date are required.' },
        { status: 400 }
      );
    }
    const activeCheck = await assertTenantActiveById(tenantId);
    if (!activeCheck.ok) {
      return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
    }

    const res = await supabaseServerRest<unknown[]>('/leaves', {
      method: 'POST',
      accessToken: extractBearerToken(request),
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        tenant_id: tenantId,
        staff_id: body.staff_id ?? null,
        emp_id: empId,
        type: String(body.type || 'EL'),
        days: Number(body.days || 1),
        duration_mode: body.duration_mode ?? body.durationMode ?? 'FULL',
        request_kind: body.request_kind ?? body.requestKind ?? 'REGULAR',
        start_date: startDate,
        end_date: endDate,
        year: Number(body.year || startDate.slice(0, 4)),
        month: Number(body.month || startDate.slice(5, 7)),
        reason: String(body.reason || ''),
        status: String(body.status || 'PENDING'),
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
      }),
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, leave: res.data?.[0] || null });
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
    const res = await supabaseServerRest<unknown[]>(
      `/leaves?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
      {
        method: 'PATCH',
        accessToken: extractBearerToken(request),
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          status: body.status,
          reviewed_by: body.reviewed_by ?? body.reviewedBy ?? null,
        }),
      }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, leave: res.data?.[0] || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' },
      { status: 400 }
    );
  }
}
