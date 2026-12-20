'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  ATTENDANCE_TRACKED_ROLES,
  getIstTodayYmd,
  ROLE_RANK,
} from '@/lib/clinic-config';
import {
  calculateLeaveBalances,
  filterAttendanceRequestsForMonth,
  filterLeavesForMonth,
  hasVisibilityPermission,
} from '@/lib/attendance-engine';
import { tr } from '@/lib/i18n';
import type {
  AttendanceStatus,
  LanguageCode,
  LeaveType,
  PortalState,
  SessionUser,
  UploadedAttachment,
} from '@/lib/types';
import { FileUploadBlock } from './FileUploadBlock';

interface LeavesSectionProps {
  state: PortalState;
  sessionUser: SessionUser;
  cycleMonth: string;
  lang: LanguageCode;
  onApplyLeave: (payload: {
    empId: string;
    type: LeaveType;
    durationMode: 'FULL' | 'HALF';
    startDate: string;
    endDate: string;
    reason: string;
    attachments: UploadedAttachment[];
    autoApprove?: boolean;
  }) => void;
  onReviewLeave: (leaveId: string, status: 'APPROVED' | 'REJECTED') => void;
  onSubmitRegularization: (payload: {
    date: string;
    requestedCheckIn: string;
    requestedCheckOut: string;
    reason: string;
  }) => void;
  onReviewRegularization: (reqId: string, status: 'APPROVED' | 'REJECTED') => void;
  onManualOverride: (payload: {
    empId: string;
    date: string;
    status: AttendanceStatus;
    reason: string;
  }) => void;
}

export function LeavesSection({
  state,
  sessionUser,
  cycleMonth,
  lang,
  onApplyLeave,
  onReviewLeave,
  onSubmitRegularization,
  onReviewRegularization,
  onManualOverride,
}: LeavesSectionProps) {
  const [yStr, mStr] = cycleMonth.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 12;

  const isCoordinatorPlus = ROLE_RANK[sessionUser.role] >= ROLE_RANK.Coordinator;
  const canApprove =
    isCoordinatorPlus &&
    (sessionUser.role === 'Super Admin' ||
      sessionUser.role === 'Owner' ||
      hasVisibilityPermission(state, sessionUser.role, 'canApproveLeaves'));

  const selfEmp = state.employees.find(
    (e) => e.id.toLowerCase() === sessionUser.id.toLowerCase()
  );
  const selfBalances = selfEmp
    ? calculateLeaveBalances(
        selfEmp,
        state.leaves,
        year,
        month,
        state.attendance,
        state.geofence.holidays
      )
    : null;

  const trackedEmployees = state.employees.filter((e) =>
    ATTENDANCE_TRACKED_ROLES.includes(e.role)
  );

  const todayIst = getIstTodayYmd();

  // Leave form state
  const [leaveTargetEmp, setLeaveTargetEmp] = useState(sessionUser.id);
  const [leaveType, setLeaveType] = useState<LeaveType>('EL');
  const [durationMode, setDurationMode] = useState<'FULL' | 'HALF'>('FULL');
  const [startDate, setStartDate] = useState(todayIst);
  const [endDate, setEndDate] = useState(todayIst);
  const [reason, setReason] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);

  // Regularization form state
  const [regDate, setRegDate] = useState(todayIst);
  const [regIn, setRegIn] = useState(sessionUser.shiftStart || '11:00');
  const [regOut, setRegOut] = useState(sessionUser.shiftEnd || '20:00');
  const [regReason, setRegReason] = useState('');

  // Manual override form state
  const [ovEmpId, setOvEmpId] = useState(trackedEmployees[0]?.id || sessionUser.id);
  const [ovDate, setOvDate] = useState(todayIst);
  const [ovStatus, setOvStatus] = useState<AttendanceStatus>('PRESENT');
  const [ovReason, setOvReason] = useState('');

  // Cycle Month auto-filter!
  const monthLeaves = filterLeavesForMonth(state.leaves, cycleMonth).filter((lv) =>
    isCoordinatorPlus ? true : lv.empId.toLowerCase() === sessionUser.id.toLowerCase()
  );
  const monthRegs = filterAttendanceRequestsForMonth(
    state.attendanceRequests,
    cycleMonth
  ).filter((rq) =>
    isCoordinatorPlus ? true : rq.empId.toLowerCase() === sessionUser.id.toLowerCase()
  );

  const pendingLeaves = monthLeaves.filter((l) => l.status === 'PENDING');
  const pendingRegs = monthRegs.filter((r) => r.status === 'PENDING');

  const getEmpLabel = (id: string) => {
    const emp = state.employees.find((e) => e.id.toLowerCase() === id.toLowerCase());
    return emp ? `${emp.name} (${emp.empCode})` : id;
  };

  return (
    <div className="space-y-5">
      {/* Leave Application + Regularization */}
      <section className="glass-card rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">{tr(lang, 'leaveApplyTitle')}</h2>
            <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'leaveApplySub')}</p>
          </div>
          {selfBalances && (
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-indigo-500/12 px-3 py-1 text-indigo-700 dark:text-indigo-300">
                EL: {selfBalances.remainingEL} / {selfBalances.accruedEL}
              </span>
              <span className="rounded-full bg-emerald-500/12 px-3 py-1 text-emerald-700 dark:text-emerald-300">
                SL: {selfBalances.remainingSL} / {selfBalances.slQuota}
              </span>
              <span className="rounded-full bg-amber-500/12 px-3 py-1 text-amber-700 dark:text-amber-300">
                CO: {selfBalances.remainingCompOff}
              </span>
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Apply Leave / Manual Leave + LWP */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onApplyLeave({
                empId: isCoordinatorPlus ? leaveTargetEmp : sessionUser.id,
                type: leaveType,
                durationMode,
                startDate,
                endDate: durationMode === 'HALF' ? startDate : endDate,
                reason: reason.trim() || `${leaveType} request`,
                attachments,
                autoApprove: isCoordinatorPlus && leaveTargetEmp !== sessionUser.id,
              });
              setReason('');
              setAttachments([]);
            }}
            className="space-y-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4"
          >
            <div className="text-sm font-bold text-[var(--ink)]">
              {isCoordinatorPlus ? 'Manual / Staff Leave + LWP Entry' : 'Apply Leave (EL / SL / CO / LWP)'}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {isCoordinatorPlus && (
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-[var(--ink-2)]">Employee</label>
                  <select
                    className="portal-input mt-1"
                    value={leaveTargetEmp}
                    onChange={(e) => setLeaveTargetEmp(e.target.value)}
                  >
                    {trackedEmployees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.empCode}) — {e.department}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Leave Type</label>
                <select
                  className="portal-input mt-1"
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                >
                  <option value="EL">Earned Leave (EL)</option>
                  <option value="SL">Sick Leave (SL)</option>
                  <option value="CO">Comp-Off (CO)</option>
                  <option value="LWP">Leave Without Pay (LWP)</option>
                  <option value="BL">Birthday Leave (BL)</option>
                  <option value="AL">Anniversary Leave (AL)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Duration</label>
                <select
                  className="portal-input mt-1"
                  value={durationMode}
                  onChange={(e) => setDurationMode(e.target.value as 'FULL' | 'HALF')}
                >
                  <option value="FULL">Full Day(s)</option>
                  <option value="HALF">Half Day (0.5d)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Start Date</label>
                <input
                  type="date"
                  className="portal-input mt-1"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (endDate < e.target.value) setEndDate(e.target.value);
                  }}
                  required
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">End Date</label>
                <input
                  type="date"
                  className="portal-input mt-1"
                  value={durationMode === 'HALF' ? startDate : endDate}
                  disabled={durationMode === 'HALF'}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[var(--ink-2)]">Reason</label>
              <input
                type="text"
                className="portal-input mt-1"
                placeholder="Reason for leave or LWP"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>

            <FileUploadBlock
              label="Medical / Leave Proof (Optional)"
              attachments={attachments}
              onChange={setAttachments}
            />

            <button
              type="submit"
              className="w-full cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
            >
              {isCoordinatorPlus && leaveTargetEmp !== sessionUser.id
                ? 'Record Approved Manual Leave / LWP'
                : 'Submit Leave Request'}
            </button>
          </form>

          {/* Regularization + Coordinator Manual Override */}
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSubmitRegularization({
                  date: regDate,
                  requestedCheckIn: regIn,
                  requestedCheckOut: regOut,
                  reason: regReason.trim() || 'Missed punch regularization',
                });
                setRegReason('');
              }}
              className="space-y-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4"
            >
              <div className="text-sm font-bold text-[var(--ink)]">
                Missed Punch / Regularization Request
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[11px] font-semibold text-[var(--ink-2)]">Date</label>
                  <input
                    type="date"
                    className="portal-input mt-1"
                    value={regDate}
                    onChange={(e) => setRegDate(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[var(--ink-2)]">Check In</label>
                  <input
                    type="time"
                    className="portal-input mt-1"
                    value={regIn}
                    onChange={(e) => setRegIn(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[var(--ink-2)]">Check Out</label>
                  <input
                    type="time"
                    className="portal-input mt-1"
                    value={regOut}
                    onChange={(e) => setRegOut(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--ink-2)]">Reason</label>
                <input
                  type="text"
                  className="portal-input mt-1"
                  placeholder="e.g. Missed evening biometric punch"
                  value={regReason}
                  onChange={(e) => setRegReason(e.target.value)}
                  required
                />
              </div>
              <button
                type="submit"
                className="w-full cursor-pointer rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-indigo-400"
              >
                Submit Regularization
              </button>
            </form>

            {canApprove && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onManualOverride({
                    empId: ovEmpId,
                    date: ovDate,
                    status: ovStatus,
                    reason: ovReason.trim() || 'Coordinator+ manual status adjustment',
                  });
                  setOvReason('');
                }}
                className="space-y-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4"
              >
                <div className="text-sm font-bold text-[var(--ink)]">
                  Manual Status Override (Coordinator+)
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <select
                    className="portal-input"
                    value={ovEmpId}
                    onChange={(e) => setOvEmpId(e.target.value)}
                  >
                    {trackedEmployees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.empCode})
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    className="portal-input"
                    value={ovDate}
                    onChange={(e) => setOvDate(e.target.value)}
                    required
                  />
                  <select
                    className="portal-input"
                    value={ovStatus}
                    onChange={(e) => setOvStatus(e.target.value as AttendanceStatus)}
                  >
                    <option value="PRESENT">Present (P)</option>
                    <option value="HALF_DAY">Half Day (HD)</option>
                    <option value="LEAVE_OFF">Leave / LWP (L)</option>
                    <option value="WEEK_OFF">Week Off (WO)</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    className="portal-input"
                    placeholder="Audit note / reason"
                    value={ovReason}
                    onChange={(e) => setOvReason(e.target.value)}
                    required
                  />
                  <button
                    type="submit"
                    className="shrink-0 cursor-pointer rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-indigo-600"
                  >
                    Apply
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Coordinator+ Approval Queue + Cycle-Filtered Leave & Regularization History */}
      <section className="glass-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[var(--ink)]">
              {tr(lang, 'leaveHistoryTitle')} &amp; {tr(lang, 'regHistoryTitle')} ({cycleMonth})
            </h3>
            <p className="text-xs text-[var(--ink-3)]">
              Auto-filtered by active Cycle Month selector ({cycleMonth})
            </p>
          </div>
          {canApprove && (
            <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
              {pendingLeaves.length + pendingRegs.length} Pending Approvals
            </span>
          )}
        </div>

        {monthLeaves.length === 0 && monthRegs.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-4 py-6 text-center text-xs text-[var(--ink-3)]">
            {tr(lang, 'noRecordsMonth')}
          </div>
        ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {monthLeaves.length > 0 && (
          <div className={`overflow-x-auto rounded-2xl border border-[var(--glass-border)] ${monthRegs.length === 0 ? 'lg:col-span-2' : ''}`}>
            <div className="flex items-center justify-between border-b border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-2)]">
                {tr(lang, 'leaveHistoryTitle')}
              </span>
              <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                {monthLeaves.length}
              </span>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-muted)] text-[11px] uppercase text-[var(--ink-3)]">
                <tr>
                  <th className="px-3 py-2.5">Staff</th>
                  <th className="px-3 py-2.5">Type / Dates</th>
                  <th className="px-3 py-2.5">Status</th>
                  {canApprove && <th className="px-3 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--glass-border)]">
                {monthLeaves.map((lv) => (
                  <tr key={lv.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[var(--ink)]">{getEmpLabel(lv.empId)}</div>
                      <div className="text-[11px] text-[var(--ink-3)]">{lv.reason}</div>
                      {lv.attachments && lv.attachments.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {lv.attachments.map((a) => (
                            <span
                              key={a.id}
                              className="rounded-md bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300"
                            >
                              📎 {a.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 font-bold text-indigo-700 dark:text-indigo-300">
                        {lv.type} ({lv.days}d)
                      </span>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--ink-3)]">
                        {lv.startDate}
                        {lv.endDate !== lv.startDate ? ` → ${lv.endDate}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          lv.status === 'APPROVED'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : lv.status === 'REJECTED'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {lv.status}
                      </span>
                    </td>
                    {canApprove && (
                      <td className="px-3 py-2.5 text-right">
                        {lv.status === 'PENDING' ? (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => onReviewLeave(lv.id, 'APPROVED')}
                              aria-label="Approve leave"
                              className="cursor-pointer rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onReviewLeave(lv.id, 'REJECTED')}
                              aria-label="Reject leave"
                              className="cursor-pointer rounded-lg bg-rose-600 p-1.5 text-white hover:bg-rose-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--ink-3)]">
                            {lv.reviewedBy || '—'}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}

          {monthRegs.length > 0 && (
          <div className={`overflow-x-auto rounded-2xl border border-[var(--glass-border)] ${monthLeaves.length === 0 ? 'lg:col-span-2' : ''}`}>
            <div className="flex items-center justify-between border-b border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--ink-2)]">
                {tr(lang, 'regHistoryTitle')}
              </span>
              <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                {monthRegs.length}
              </span>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-muted)] text-[11px] uppercase text-[var(--ink-3)]">
                <tr>
                  <th className="px-3 py-2.5">Staff</th>
                  <th className="px-3 py-2.5">Punch Fix</th>
                  <th className="px-3 py-2.5">Status</th>
                  {canApprove && <th className="px-3 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--glass-border)]">
                {monthRegs.map((rq) => (
                  <tr key={rq.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[var(--ink)]">{getEmpLabel(rq.empId)}</div>
                      <div className="text-[11px] text-[var(--ink-3)]">{rq.reason}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      <div>{rq.date}</div>
                      <div className="text-[var(--ink-3)]">
                        {rq.requestedCheckIn} – {rq.requestedCheckOut}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          rq.status === 'APPROVED'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : rq.status === 'REJECTED'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {rq.status}
                      </span>
                    </td>
                    {canApprove && (
                      <td className="px-3 py-2.5 text-right">
                        {rq.status === 'PENDING' ? (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => onReviewRegularization(rq.id, 'APPROVED')}
                              aria-label="Approve regularization"
                              className="cursor-pointer rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onReviewRegularization(rq.id, 'REJECTED')}
                              aria-label="Reject regularization"
                              className="cursor-pointer rounded-lg bg-rose-600 p-1.5 text-white hover:bg-rose-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--ink-3)]">
                            {rq.reviewedBy || '—'}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </div>
        )}
      </section>
    </div>
  );
}
