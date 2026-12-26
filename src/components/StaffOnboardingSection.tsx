'use client';

import { useState } from 'react';
import { FileSpreadsheet, FileText, Lock, Shield, Unlock, UserPlus } from 'lucide-react';
import {
  getIstTodayYmd,
  LETTER_DESIGNATION_PRESETS,
  ROLE_RANK,
} from '@/lib/clinic-config';
import {
  canActorIssueLetter,
  generateNextEmpCode,
  getAllowedCreatableRolesForActor,
  getStaffCounts,
  hashPasswordSync,
  normalizeEmail,
  normalizeIndianPhone,
} from '@/lib/attendance-engine';
import { getTierEntitlements } from '@/lib/entitlements';
import { tr } from '@/lib/i18n';
import type {
  Employee,
  LanguageCode,
  PlanTier,
  PortalState,
  Role,
  RoleVisibilityFlags,
  SessionUser,
  VisibilityRoleKey,
} from '@/lib/types';
import { PasswordStrengthBlock } from './PasswordStrengthBlock';
import { StaffOnboardingCard } from './StaffOnboardingCard';

interface StaffOnboardingSectionProps {
  state: PortalState;
  sessionUser: SessionUser;
  lang: LanguageCode;
  planTier?: PlanTier;
  onSaveEmployee: (emp: Employee, isEdit: boolean) => void;
  onOpenOfferDraft: (draft: Partial<Employee>) => void;
  onOpenExperience: (emp: Employee) => void;
  onUpdateVisibility: (
    roleKey: VisibilityRoleKey,
    flagKey: keyof RoleVisibilityFlags,
    value: boolean,
    toggleLock?: boolean
  ) => void;
}

const VIS_ROLE_LABELS: Array<{ key: VisibilityRoleKey; label: string }> = [
  { key: 'staff', label: 'Staff' },
  { key: 'coordinator', label: 'Coordinator' },
  { key: 'manager', label: 'Manager' },
  { key: 'seniorManager', label: 'Senior Manager' },
  { key: 'owner', label: 'Owner' },
];

export function StaffOnboardingSection({
  state,
  sessionUser,
  lang,
  planTier,
  onSaveEmployee,
  onOpenOfferDraft,
  onOpenExperience,
  onUpdateVisibility,
}: StaffOnboardingSectionProps) {
  const entitlements = getTierEntitlements(planTier ?? state.tenant?.planTier);
  const isCoordPlus = ROLE_RANK[sessionUser.role] >= ROLE_RANK.Coordinator;
  const isAdminOrOwner = sessionUser.role === 'Super Admin' || sessionUser.role === 'Owner';
  const creatableRoles = getAllowedCreatableRolesForActor(sessionUser.role);
  const canEditSalary = ROLE_RANK[sessionUser.role] >= ROLE_RANK.Manager;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [displayId, setDisplayId] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>(creatableRoles[0] || 'Staff');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['Skin Therapist']);
  const [customDept, setCustomDept] = useState('');
  const [shiftStart, setShiftStart] = useState('11:00');
  const [shiftEnd, setShiftEnd] = useState('20:00');
  const [weekOffDay, setWeekOffDay] = useState('Wednesday');
  const [joinDate, setJoinDate] = useState(getIstTodayYmd);
  const [monthlySalary, setMonthlySalary] = useState('25000');
  const [password, setPassword] = useState('');

  if (!isCoordPlus) return null;

  const staffCounts = getStaffCounts(state.employees);

  const combinedDepartment = [...selectedRoles, customDept.trim()]
    .filter(Boolean)
    .join(', ') || 'Clinic Operations';

  const nextEmpCode = editingId
    ? state.employees.find((e) => e.id === editingId)?.empCode || 'EMP016'
    : generateNextEmpCode(state.employees);

  const togglePreset = (preset: string) => {
    setSelectedRoles((prev) =>
      prev.includes(preset) ? prev.filter((p) => p !== preset) : [...prev, preset]
    );
  };

  const resetForm = () => {
    setEditingId(null);
    setDisplayId('');
    setEmail('');
    setPhone('');
    setName('');
    setRole(creatableRoles[0] || 'Staff');
    setSelectedRoles(['Skin Therapist']);
    setCustomDept('');
    setShiftStart('11:00');
    setShiftEnd('20:00');
    setWeekOffDay('Wednesday');
    setJoinDate(getIstTodayYmd());
    setMonthlySalary('25000');
    setPassword('');
  };

  const loadForEdit = (emp: Employee) => {
    setEditingId(emp.id);
    setDisplayId(emp.displayId);
    setEmail(emp.email || '');
    setPhone(emp.phone || '');
    setName(emp.name);
    setRole(emp.role);
    const tokens = emp.department.split(/[,;/|+&]+/).map((s) => s.trim()).filter(Boolean);
    const matched = LETTER_DESIGNATION_PRESETS.filter((p) =>
      tokens.some((t) => t.toLowerCase() === p.toLowerCase())
    );
    const extra = tokens.filter(
      (t) => !LETTER_DESIGNATION_PRESETS.some((p) => p.toLowerCase() === t.toLowerCase())
    );
    setSelectedRoles(matched);
    setCustomDept(extra.join(', '));
    setShiftStart(emp.shiftStart);
    setShiftEnd(emp.shiftEnd);
    setWeekOffDay(emp.weekOffDay);
    setJoinDate(emp.joinDate);
    setMonthlySalary(String(emp.monthlySalary));
    setPassword('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const existing = editingId ? state.employees.find((x) => x.id === editingId) : null;
    const tenantSlug = state.tenant?.slug || 'workspace';
    const cleanDisplayId = displayId.trim() || `${name.trim().toLowerCase().replace(/\s+/g, '.')}@${tenantSlug}.com`;
    const id = existing ? existing.id : cleanDisplayId.toLowerCase();
    const salt = existing?.salt || `${nextEmpCode}_SALT`;
    const passwordHash = password.trim()
      ? hashPasswordSync(password.trim(), salt)
      : existing?.passwordHash || hashPasswordSync('Staff@123', salt);

    const newEmp: Employee = {
      id,
      displayId: cleanDisplayId,
      empCode: nextEmpCode,
      name: name.trim() || 'New Staff',
      email: normalizeEmail(email),
      phone: normalizeIndianPhone(phone),
      role,
      department: combinedDepartment,
      monthlySalary: canEditSalary ? Number(monthlySalary || 0) : existing?.monthlySalary || 0,
      shiftStart,
      shiftEnd,
      weekOffDay,
      joinDate,
      salt,
      passwordHash,
    };

    onSaveEmployee(newEmp, Boolean(existing));
    resetForm();
  };

  return (
    <div className="space-y-5">
      <section className="glass-card rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">{tr(lang, 'staffMgmtTitle')}</h2>
            <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'staffMgmtSub')}</p>
          </div>
          <span className="rounded-full bg-indigo-500/12 px-3 py-1 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            {staffCounts.totalActive} Active Staff ({staffCounts.trackedCount} tracked)
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 xl:grid-cols-5">
          {/* Left 3 cols: Onboarding Form with 13-role Multi-Select & Password Strength */}
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4 xl:col-span-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Full Name</label>
                <input
                  type="text"
                  className="portal-input mt-1"
                  placeholder="e.g. Riya Sharma"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Login ID</label>
                <input
                  type="text"
                  className="portal-input mt-1"
                  placeholder="riya@company.com"
                  value={displayId}
                  onChange={(e) => setDisplayId(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">
                  Contact / WhatsApp (Optional)
                </label>
                <input
                  type="tel"
                  className="portal-input mt-1"
                  placeholder="e.g. 9876543210 or +91..."
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">
                  Email (Optional, for Email OTP)
                </label>
                <input
                  type="email"
                  className="portal-input mt-1"
                  placeholder="e.g. riya@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Access Role</label>
                <select
                  className="portal-input mt-1"
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                >
                  {creatableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 13-Role Multi-Select */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-2)]">
                  Clinic Roles / Designations (13-Role Multi-Select)
                </span>
                <span className="text-[11px] text-[var(--ink-3)]">
                  {selectedRoles.length} selected
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {LETTER_DESIGNATION_PRESETS.map((preset) => {
                  const active = selectedRoles.includes(preset);
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => togglePreset(preset)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                          : 'border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--ink-2)] hover:border-indigo-400'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                className="portal-input"
                placeholder="Optional extra designation / custom note"
                value={customDept}
                onChange={(e) => setCustomDept(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Shift Start</label>
                <input
                  type="time"
                  className="portal-input mt-1"
                  value={shiftStart}
                  onChange={(e) => setShiftStart(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Shift End</label>
                <input
                  type="time"
                  className="portal-input mt-1"
                  value={shiftEnd}
                  onChange={(e) => setShiftEnd(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Week Off</label>
                <select
                  className="portal-input mt-1"
                  value={weekOffDay}
                  onChange={(e) => setWeekOffDay(e.target.value)}
                >
                  {['None', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
                    (d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">DOJ</label>
                <input
                  type="date"
                  className="portal-input mt-1"
                  value={joinDate}
                  onChange={(e) => setJoinDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {canEditSalary && (
                <div>
                  <label className="text-[11px] font-semibold text-[var(--ink-2)]">
                    Monthly Salary (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    className="portal-input mt-1"
                    value={monthlySalary}
                    onChange={(e) => setMonthlySalary(e.target.value)}
                    required
                  />
                </div>
              )}
              <div className={canEditSalary ? '' : 'sm:col-span-2'}>
                <PasswordStrengthBlock
                  value={password}
                  onChange={setPassword}
                  label={editingId ? 'Reset Password (Optional)' : 'Staff Password'}
                  required={!editingId}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-500 px-4 py-2.5 text-xs font-semibold text-white shadow-md"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {editingId ? 'Save Staff Updates' : `Add Staff (${nextEmpCode})`}
              </button>
              {canActorIssueLetter(sessionUser.role) && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenOfferDraft({
                      name: name || 'Candidate',
                      role,
                      department: combinedDepartment,
                      joinDate,
                      monthlySalary: Number(monthlySalary || 25000),
                    })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--ink)] hover:border-indigo-400"
                >
                  <FileText className="h-3.5 w-3.5" /> Preview Offer Letter
                </button>
              )}
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-[var(--ink-3)] hover:text-[var(--ink)]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>

          {/* Right 2 cols: Live Staff Onboarding Card Preview */}
          <div className="xl:col-span-2">
            <StaffOnboardingCard
              draft={{
                empCode: nextEmpCode,
                displayId,
                email,
                phone,
                name,
                role,
                department: combinedDepartment,
                shiftStart,
                shiftEnd,
                weekOffDay,
                joinDate,
              }}
              allEmployees={state.employees}
              modeLabel={state.mode.toUpperCase()}
            />
          </div>
        </div>

        {/* Staff Directory Table */}
        <div className="mt-5 overflow-x-auto rounded-2xl border border-[var(--glass-border)]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-muted)] text-[10.5px] uppercase text-[var(--ink-3)]">
              <tr>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Name &amp; ID</th>
                <th className="px-3 py-2.5">Role / Designations</th>
                <th className="px-3 py-2.5">Shift &amp; WO</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--glass-border)]">
              {state.employees.map((emp) => {
                const canTouch =
                  sessionUser.role === 'Super Admin' ||
                  sessionUser.role === 'Owner' ||
                  ROLE_RANK[sessionUser.role] > ROLE_RANK[emp.role];
                return (
                  <tr key={emp.id}>
                    <td className="px-3 py-2 font-mono font-bold text-indigo-600 dark:text-indigo-300">
                      {emp.empCode}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[var(--ink)]">{emp.name}</div>
                      <div className="font-mono text-[10.5px] text-[var(--ink-3)]">{emp.displayId}</div>
                      {emp.phone && (
                        <div className="font-mono text-[10.5px] text-emerald-600 dark:text-emerald-400">
                          WA: +{emp.phone}
                        </div>
                      )}
                      {emp.email && (
                        <div className="font-mono text-[10.5px] text-indigo-600 dark:text-indigo-400">
                          {emp.email}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                        {emp.role}
                      </span>{' '}
                      <span className="text-[11px] text-[var(--ink-2)]">{emp.department}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      {emp.shiftStart}–{emp.shiftEnd} • WO: {emp.weekOffDay}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        {canTouch && (
                          <>
                            <button
                              type="button"
                              onClick={() => loadForEdit(emp)}
                              className="cursor-pointer rounded-lg border border-[var(--glass-border)] px-2 py-1 text-[11px] font-semibold text-[var(--ink)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenOfferDraft(emp)}
                              title={
                                entitlements.hrDocuments.offerLetter
                                  ? 'Offer Letter'
                                  : 'Requires Gold or Diamond plan'
                              }
                              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                entitlements.hrDocuments.offerLetter
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-500/12 text-[var(--ink-3)]'
                              }`}
                            >
                              {!entitlements.hrDocuments.offerLetter && <Lock className="h-3 w-3" />}
                              Offer
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenExperience(emp)}
                              title={
                                entitlements.hrDocuments.experienceLetter
                                  ? 'Experience Letter'
                                  : 'Requires Gold or Diamond plan'
                              }
                              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                entitlements.hrDocuments.experienceLetter
                                  ? 'bg-pink-500/12 text-pink-700 dark:text-pink-300'
                                  : 'bg-slate-500/12 text-[var(--ink-3)]'
                              }`}
                            >
                              {entitlements.hrDocuments.experienceLetter ? (
                                <FileSpreadsheet className="h-3 w-3" />
                              ) : (
                                <Lock className="h-3 w-3" />
                              )}{' '}
                              Exp
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Role Visibility Governance (Owner / Super Admin) */}
      {isAdminOrOwner && (
        <section className="glass-card rounded-3xl p-5">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-indigo-500" />
            <div>
              <h3 className="text-base font-bold text-[var(--ink)]">
                {tr(lang, 'visibilityTitle')}
              </h3>
              <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'visibilitySub')}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {VIS_ROLE_LABELS.map(({ key, label }) => {
              const flags = state.visibility[key];
              const locks = state.visibilityLocks[key];
              return (
                <div
                  key={key}
                  className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3.5"
                >
                  <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--ink)]">
                    {label}
                  </div>
                  <div className="space-y-2">
                    {(Object.keys(flags) as Array<keyof RoleVisibilityFlags>).map((flagKey) => {
                      const val = Boolean(flags[flagKey]);
                      const locked = Boolean(locks[flagKey]);
                      const canToggle = sessionUser.role === 'Super Admin' || !locked;
                      return (
                        <div
                          key={flagKey}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-[var(--ink-2)]">{flagKey}</span>
                          <div className="flex items-center gap-1.5">
                            {sessionUser.role === 'Super Admin' && (
                              <button
                                type="button"
                                onClick={() => onUpdateVisibility(key, flagKey, val, true)}
                                title={locked ? 'Unlock' : 'Lock'}
                                className="cursor-pointer rounded p-1 text-[var(--ink-3)] hover:bg-slate-500/15"
                              >
                                {locked ? (
                                  <Lock className="h-3 w-3 text-amber-500" />
                                ) : (
                                  <Unlock className="h-3 w-3" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={!canToggle}
                              onClick={() => onUpdateVisibility(key, flagKey, !val, false)}
                              className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[10.5px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                val
                                  ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-500/15 text-[var(--ink-3)]'
                              }`}
                            >
                              {val ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
