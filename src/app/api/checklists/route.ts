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
    `/checklist_logs?tenant_id=eq.${encodeURIComponent(tenantId)}&order=created_at.desc`,
    { accessToken: extractBearerToken(request) }
  );
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, checklists: res.data || [] });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tenantId = String(body?.tenant_id || body?.tenantId || '').trim();
    const empId = String(body?.emp_id || body?.empId || '').trim();
    const empName = String(body?.emp_name || body?.empName || '').trim();
    const roomName = String(body?.room_name || body?.roomName || '').trim();
    const date = String(body?.date || '').trim();
    if (!tenantId || !empId || !roomName || !date) {
      return NextResponse.json(
        { ok: false, error: 'tenant_id, emp_id, room_name, and date are required.' },
        { status: 400 }
      );
    }
    const activeCheck = await assertTenantActiveById(tenantId);
    if (!activeCheck.ok) {
      return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
    }

    const res = await supabaseServerRest<unknown[]>('/checklist_logs', {
      method: 'POST',
      accessToken: extractBearerToken(request),
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        tenant_id: tenantId,
        staff_id: body.staff_id ?? null,
        emp_id: empId,
        emp_name: empName || empId,
        emp_code: body.emp_code ?? body.empCode ?? '',
        department: body.department ?? '',
        track: String(body.track || 'THERAPIST'),
        room_name: roomName,
        date,
        submitted_time: body.submitted_time ?? body.submittedTime ?? '',
        checked_items: Array.isArray(body.checked_items ?? body.checkedItems)
          ? (body.checked_items ?? body.checkedItems)
          : [],
        notes: String(body.notes || ''),
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
        status: String(body.status || 'RECORDED'),
      }),
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, checklist: res.data?.[0] || null });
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
      `/checklist_logs?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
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
    return NextResponse.json({ ok: true, checklist: res.data?.[0] || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' },
      { status: 400 }
    );
  }
}
