import { NextResponse } from 'next/server';
import { extractBearerToken, supabaseServerRest } from '@/lib/supabase/server';
import { assertTenantActiveById } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tenantId = String(searchParams.get('tenantId') || '').trim();
  const month = String(searchParams.get('month') || '').trim();
  if (!tenantId) {
    return NextResponse.json({ ok: false, error: 'tenantId is required.' }, { status: 400 });
  }
  const activeCheck = await assertTenantActiveById(tenantId);
  if (!activeCheck.ok) {
    return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
  }

  let query = `/attendance_logs?tenant_id=eq.${encodeURIComponent(tenantId)}&order=date.desc`;
  if (/^\d{4}-\d{2}$/.test(month)) {
    const start = `${month}-01`;
    query += `&date=gte.${start}`;
  }

  const res = await supabaseServerRest<unknown[]>(query, {
    accessToken: extractBearerToken(request),
  });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, attendance: res.data || [] });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tenantId = String(body?.tenant_id || body?.tenantId || '').trim();
    const empId = String(body?.emp_id || body?.empId || '').trim();
    const date = String(body?.date || '').trim();
    const status = String(body?.status || 'PRESENT').trim();
    if (!tenantId || !empId || !date) {
      return NextResponse.json(
        { ok: false, error: 'tenant_id, emp_id, and date are required.' },
        { status: 400 }
      );
    }
    const activeCheck = await assertTenantActiveById(tenantId);
    if (!activeCheck.ok) {
      return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
    }

    const res = await supabaseServerRest<unknown[]>('/attendance_logs', {
      method: 'POST',
      accessToken: extractBearerToken(request),
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        tenant_id: tenantId,
        staff_id: body.staff_id ?? null,
        emp_id: empId,
        date,
        check_in: body.check_in ?? body.checkIn ?? '',
        check_out: body.check_out ?? body.checkOut ?? '',
        status,
        off_units: Number(body.off_units ?? body.offUnits ?? 0),
        lat: body.lat ?? null,
        lng: body.lng ?? null,
        accuracy_m: body.accuracy_m ?? null,
        distance_meters: body.distance_meters ?? body.distanceMeters ?? null,
        inside_polygon: body.inside_polygon ?? body.insidePolygon ?? null,
        zone_verified: Boolean(body.zone_verified),
        anti_spoof_status: body.anti_spoof_status ?? body.antiSpoofStatus ?? 'VERIFIED',
        anti_spoof_notes: body.anti_spoof_notes ?? body.antiSpoofNotes ?? '',
      }),
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, record: res.data?.[0] || null });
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
      `/attendance_logs?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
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
    return NextResponse.json({ ok: true, record: res.data?.[0] || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' },
      { status: 400 }
    );
  }
}
