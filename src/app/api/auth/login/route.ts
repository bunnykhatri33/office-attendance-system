import { NextResponse } from 'next/server';
import { verifyPassword } from '@/lib/attendance-engine';
import { loadTenantWorkspaceState } from '@/lib/tenant-server';
import type { SessionUser } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      identifier?: string;
      password?: string;
      loginStage?: 'staff' | 'admin';
      tenantSlug?: string;
    };

    const cleanId = String(body?.identifier || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const loginStage = body?.loginStage === 'admin' ? 'admin' : 'staff';
    const tenantSlug = String(body?.tenantSlug || 'workspace').trim().toLowerCase();

    if (!cleanId || !password) {
      return NextResponse.json(
        { ok: false, error: 'User ID and password are required.' },
        { status: 400 }
      );
    }

    const { found, supabaseConfigured, state } = await loadTenantWorkspaceState(tenantSlug);
    if (supabaseConfigured && !found) {
      return NextResponse.json({ ok: false, error: 'Workspace not found.' }, { status: 404 });
    }

    if (loginStage === 'admin') {
      const adm = state.superAdminAuth;
      const adminEmp = state.employees.find(
        (e) =>
          (e.role === 'Super Admin' || e.role === 'Owner') &&
          (e.id.toLowerCase() === cleanId ||
            e.displayId.toLowerCase() === cleanId ||
            e.empCode.toLowerCase() === cleanId ||
            (e.email && e.email.toLowerCase() === cleanId))
      );

      if (adminEmp) {
        if (!verifyPassword(password, adminEmp.salt, adminEmp.passwordHash)) {
          return NextResponse.json({ ok: false, error: 'Incorrect Admin password.' }, { status: 401 });
        }
        const sessionUser: SessionUser = {
          id: adminEmp.id,
          displayId: adminEmp.displayId,
          empCode: adminEmp.empCode || 'ADMIN',
          name: adminEmp.name,
          role: 'Super Admin',
          department: adminEmp.department || 'Workspace Super Admin • Exempt (No Punch Required)',
          shiftStart: adminEmp.shiftStart || '',
          shiftEnd: adminEmp.shiftEnd || '',
          weekOffDay: adminEmp.weekOffDay || 'Sunday',
          joinDate: adminEmp.joinDate || '2024-01-01',
        };
        return NextResponse.json({ ok: true, sessionUser });
      }

      if (
        cleanId !== adm.id.toLowerCase() &&
        cleanId !== adm.displayId.toLowerCase()
      ) {
        return NextResponse.json({ ok: false, error: 'Invalid Admin ID.' }, { status: 401 });
      }
      if (!verifyPassword(password, adm.salt, adm.passwordHash)) {
        return NextResponse.json({ ok: false, error: 'Incorrect Admin password.' }, { status: 401 });
      }
      const sessionUser: SessionUser = {
        id: adm.id,
        displayId: adm.displayId,
        empCode: 'ADMIN',
        name: adm.name || 'Workspace Admin',
        role: 'Super Admin',
        department: 'Workspace Super Admin • Exempt (No Punch Required)',
        shiftStart: '',
        shiftEnd: '',
        weekOffDay: 'Sunday',
        joinDate: '2024-01-01',
      };
      return NextResponse.json({ ok: true, sessionUser });
    }

    const emp = state.employees.find(
      (x) =>
        x.id.toLowerCase() === cleanId ||
        x.displayId.toLowerCase() === cleanId ||
        x.empCode.toLowerCase() === cleanId ||
        (x.email && x.email.toLowerCase() === cleanId)
    );
    if (!emp) {
      return NextResponse.json({ ok: false, error: 'Employee ID not found.' }, { status: 401 });
    }
    if (!verifyPassword(password, emp.salt, emp.passwordHash)) {
      return NextResponse.json({ ok: false, error: 'Incorrect password.' }, { status: 401 });
    }

    const sessionUser: SessionUser = {
      id: emp.id,
      displayId: emp.displayId,
      empCode: emp.empCode,
      name: emp.name,
      role: emp.role,
      department: emp.department,
      shiftStart: emp.shiftStart,
      shiftEnd: emp.shiftEnd,
      weekOffDay: emp.weekOffDay,
      joinDate: emp.joinDate,
    };
    return NextResponse.json({ ok: true, sessionUser });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Login failed.' },
      { status: 500 }
    );
  }
}
