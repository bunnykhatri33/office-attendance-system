import { NextResponse } from 'next/server';
import { extractEmployeePhone, normalizeEmail } from '@/lib/attendance-engine';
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
  const activeCheck = await assertTenantActiveById(tenantId);
  if (!activeCheck.ok) {
    return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
  }
  const res = await supabaseServerRest<unknown[]>(
    `/staff?tenant_id=eq.${encodeURIComponent(tenantId)}&is_active=eq.true&order=emp_code.asc`,
    { accessToken: extractBearerToken(request) }
  );
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, staff: res.data || [] });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tenantId = String(body?.tenant_id || body?.tenantId || '').trim();
    const loginId = String(body?.login_id || body?.displayId || body?.id || '')
      .trim()
      .toLowerCase();
    const name = String(body?.name || '').trim();
    if (!tenantId || !loginId || !name) {
      return NextResponse.json(
        { ok: false, error: 'tenant_id, login_id, and name are required.' },
        { status: 400 }
      );
    }

    const activeCheck = await assertTenantActiveById(tenantId);
    if (!activeCheck.ok) {
      return NextResponse.json({ ok: false, error: activeCheck.error }, { status: activeCheck.status });
    }

    const phone = extractEmployeePhone(body);
    const email = normalizeEmail(String(body?.email || ''));

    const token = extractBearerToken(request);
    const adminCfg = getSupabaseAdminConfig();
    const runner = !token && adminCfg.configured ? supabaseAdminRest : supabaseServerRest;

    const res = await runner<unknown[]>('/staff?on_conflict=tenant_id,login_id', {
      method: 'POST',
      ...(token ? { accessToken: token } : {}),
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        tenant_id: tenantId,
        branch_id: body.branch_id ?? null,
        login_id: loginId,
        display_id: String(body.display_id || body.displayId || loginId).trim(),
        emp_code: String(body.emp_code || body.empCode || 'EMP001').trim().toUpperCase(),
        name,
        email: email || null,
        phone: phone || null,
        role: String(body.role || 'Staff').trim(),
        department: String(body.department || 'Operations').trim(),
        monthly_salary: Number(body.monthly_salary ?? body.monthlySalary ?? 0),
        shift_start: String(body.shift_start || body.shiftStart || '09:30'),
        shift_end: String(body.shift_end || body.shiftEnd || '18:30'),
        week_off_day: String(body.week_off_day || body.weekOffDay || 'Sunday'),
        join_date: body.join_date || body.joinDate || new Date().toISOString().slice(0, 10),
        password_hash: body.password_hash || body.passwordHash || null,
        salt: body.salt || null,
      }),
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, staff: res.data?.[0] || null });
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

    const patch: Record<string, unknown> = { ...body };
    delete patch.id;
    delete patch.tenant_id;
    delete patch.tenantId;
    if (body.phone !== undefined || body.whatsapp !== undefined || body.mobile !== undefined) {
      patch.phone = extractEmployeePhone(body) || null;
    }
    if (body.email !== undefined) {
      patch.email = normalizeEmail(String(body.email || '')) || null;
    }

    const token = extractBearerToken(request);
    const adminCfg = getSupabaseAdminConfig();
    const runner = !token && adminCfg.configured ? supabaseAdminRest : supabaseServerRest;

    const res = await runner<unknown[]>(
      `/staff?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
      {
        method: 'PATCH',
        ...(token ? { accessToken: token } : {}),
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true, staff: res.data?.[0] || null });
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
    `/staff?id=eq.${encodeURIComponent(id)}&tenant_id=eq.${encodeURIComponent(tenantId)}`,
    {
      method: 'PATCH',
      accessToken: extractBearerToken(request),
      body: JSON.stringify({ is_active: false }),
    }
  );
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true });
}
