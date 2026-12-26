'use client';

import { AlertTriangle, Download, FileSpreadsheet, FileText, Info, Lock, ReceiptIndianRupee } from 'lucide-react';
import {
  ATTENDANCE_TRACKED_ROLES,
  ROLE_RANK,
} from '@/lib/clinic-config';
import { getTierEntitlements } from '@/lib/entitlements';
import { buildPayrollSanityNotes } from '@/lib/backup';
import {
  buildMonthlyGraceMap,
  calculateMonthlySalaryReport,
  canActorIssueLetter,
  canActorViewTargetSalary,
  formatAsciiInr,
  formatCompactAmPm,
  getDaysInMonth,
  hasVisibilityPermission,
  isScheduledWeekOffDate,
  normalizeDateToYmd,
  parseHolidayDates,
  resolveDayAttendanceCell,
  resolveEffectiveCycleCutoff,
} from '@/lib/attendance-engine';
import { tr } from '@/lib/i18n';
import type { Employee, LanguageCode, PlanTier, PortalState, SessionUser } from '@/lib/types';

interface ReportsSectionProps {
  state: PortalState;
  sessionUser: SessionUser;
  cycleMonth: string;
  lang: LanguageCode;
  planTier?: PlanTier;
  onOpenOffer: (emp: Employee) => void;
  onOpenExperience: (emp: Employee) => void;
  onOpenSlip: (emp: Employee) => void;
}

const CODE_BADGE_CLASS: Record<string, string> = {
  PRESENT: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  HALF_DAY: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  WEEK_OFF: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  NH: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  CO: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  BL: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
  AL: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
  EL: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  SL: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  LEAVE_OFF: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

const CODE_SHORT: Record<string, string> = {
  PRESENT: 'P',
  HALF_DAY: 'HD',
  WEEK_OFF: 'WO',
  NH: 'NH',
  CO: 'CO',
  BL: 'BL',
  AL: 'AL',
  EL: 'EL',
  SL: 'SL',
  LEAVE_OFF: 'L',
};

export function ReportsSection({
  state,
  sessionUser,
  cycleMonth,
  lang,
  planTier,
  onOpenOffer,
  onOpenExperience,
  onOpenSlip,
}: ReportsSectionProps) {
  const entitlements = getTierEntitlements(planTier ?? state.tenant?.planTier);
  const [yStr, mStr] = cycleMonth.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 12;
  const daysInMonth = getDaysInMonth(year, month);
  const effectiveCutoff = resolveEffectiveCycleCutoff(cycleMonth);
  const holidays = parseHolidayDates(state.geofence.holidays);
  const graceMinutes = state.geofence.gracePeriodMinutes;

  const isCoordPlus = ROLE_RANK[sessionUser.role] >= ROLE_RANK.Coordinator;
  const isManagerPlus = ROLE_RANK[sessionUser.role] >= ROLE_RANK.Manager;
  const payrollNotes = isManagerPlus ? buildPayrollSanityNotes(state, cycleMonth) : [];
  const canIssueLetters = canActorIssueLetter(sessionUser.role);
  const showSalaryCols = hasVisibilityPermission(state, sessionUser.role, 'showSalaryColumns');
  const canExport =
    sessionUser.role === 'Super Admin' ||
    hasVisibilityPermission(state, sessionUser.role, 'showSalaryCutExport');

  const trackedEmployees = state.employees.filter((e) =>
    ATTENDANCE_TRACKED_ROLES.includes(e.role)
  );
  const subjects = isCoordPlus
    ? trackedEmployees
    : trackedEmployees.filter((e) => e.id.toLowerCase() === sessionUser.id.toLowerCase());

  const dayNumbers = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const weekdayShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  const matrixRows = subjects.map((emp) => {
    const empLower = emp.id.toLowerCase();
    const empAttMap = new Map(
      state.attendance
        .filter(
          (a) =>
            a.empId.toLowerCase() === empLower &&
            normalizeDateToYmd(a.date).startsWith(cycleMonth)
        )
        .map((a) => [normalizeDateToYmd(a.date), a])
    );
    const empLeaves = state.leaves.filter(
      (l) => l.empId.toLowerCase() === empLower && l.status === 'APPROVED'
    );
    const graceMap = buildMonthlyGraceMap(emp, Array.from(empAttMap.values()), graceMinutes);

    let countP = 0;
    let countWO = 0;
    let countL = 0;
    let countPaid = 0;

    const cells = dayNumbers.map((d) => {
      const dateStr = `${cycleMonth}-${String(d).padStart(2, '0')}`;
      const rec = empAttMap.get(dateStr);
      const approvedLeave = empLeaves.find(
        (l) => l.startDate <= dateStr && (l.endDate || l.startDate) >= dateStr
      );
      const cell = resolveDayAttendanceCell(emp, dateStr, rec, approvedLeave, {
        cutoffDate: effectiveCutoff,
        holidays,
        holidayLabels: state.geofence.holidayLabels,
        graceMinutes,
        graceEntry: graceMap.byDate.get(dateStr) || null,
      });
      if (!cell.empty) {
        if (cell.category === 'PRESENT') countP += 1;
        else if (cell.category === 'HALF_DAY') countP += 0.5;
        else if (cell.category === 'WEEK_OFF' || cell.category === 'NH') countWO += 1;
        else if (cell.category === 'LEAVE_OFF') countL += 1;
        else countPaid += 1;
      }
      return cell;
    });

    const report = calculateMonthlySalaryReport(
      emp,
      state.attendance,
      state.leaves,
      year,
      month,
      {
        cutoffDate: effectiveCutoff,
        gracePeriodMinutes: graceMinutes,
        holidays,
      }
    );

    return { emp, cells, countP, countWO, countL, countPaid, report };
  });

  const exportCsv = () => {
    const headers = [
      'EmpCode', 'Name', 'Role', 'Department', 'Shift', 'Present(P)',
      'ExpectedHrs(P)', 'ActualWorkedHrs', 'DiffHrs', 'TotalOffs',
      'EL', 'SL', 'CO', 'LWP', 'SalaryCutDays', 'NetPayable',
    ];
    const rows = matrixRows.map(({ emp, report }) => {
      const showSal = canActorViewTargetSalary(sessionUser, emp, showSalaryCols);
      return [
        report.empCode,
        report.name,
        report.role,
        report.department,
        `${report.shiftStart}-${report.shiftEnd}`,
        report.presentDays,
        report.presentExpectedHours,
        report.actualWorkedHours,
        report.diffHours,
        report.totalOffs,
        report.approvedEL,
        report.approvedSL,
        report.approvedCO,
        report.approvedLWP,
        report.salaryCutDays,
        showSal ? report.netPayable : 'Restricted',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const tenantSlug = state.tenant?.slug || 'workspace';
    a.download = `${tenantSlug}-report-${cycleMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-w-0 space-y-5">
      {/* Attendance Calendar Matrix */}
      <section className="glass-card min-w-0 rounded-3xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">
              {tr(lang, 'attendanceMatrixTitle')} ({cycleMonth})
            </h2>
            <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'attendanceMatrixSub')}</p>
          </div>
          <span className="rounded-full bg-indigo-500/12 px-3 py-1 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            Cutoff: {effectiveCutoff} • {daysInMonth} days
          </span>
        </div>

        <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--glass-border)]">
          <table className="w-full min-w-[540px] border-collapse text-left text-[11px]">
            <thead className="bg-[var(--surface-muted)] text-[10px] uppercase text-[var(--ink-3)]">
              <tr>
                <th className="sticky left-0 z-[2] min-w-[148px] bg-[var(--glass-bg-strong)] px-3 py-2 shadow-[2px_0_8px_-2px_rgba(15,23,42,0.12)]">
                  Staff / Shift
                </th>
                {dayNumbers.map((d) => {
                  const dow = new Date(year, month - 1, d).getDay();
                  return (
                    <th key={d} className="min-w-[46px] px-1 py-2 text-center">
                      <div>{d}</div>
                      <div className="text-[9px] opacity-70">{weekdayShort[dow]}</div>
                    </th>
                  );
                })}
                <th className="px-2 py-2 text-center">P</th>
                <th className="px-2 py-2 text-center">WO</th>
                <th className="px-2 py-2 text-center">L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--glass-border)]">
              {matrixRows.map(({ emp, cells, countP, countWO, countL }) => (
                <tr key={emp.id}>
                  <td className="sticky left-0 z-[2] bg-[var(--glass-bg-strong)] px-3 py-2 shadow-[2px_0_8px_-2px_rgba(15,23,42,0.12)]">
                    <div className="font-semibold text-[var(--ink)]">{emp.name}</div>
                    <div className="font-mono text-[10px] text-[var(--ink-3)] whitespace-nowrap">
                      {emp.empCode} • {emp.shiftStart}–{emp.shiftEnd}
                    </div>
                  </td>
                  {cells.map((cell) => {
                    if (cell.empty) {
                      return (
                        <td
                          key={cell.dateStr}
                          title={cell.beforeJoin ? 'Pre-joining (Nil)' : 'Future date blank'}
                          className="px-1 py-1.5 text-center text-[var(--ink-3)] opacity-45"
                        >
                          -
                        </td>
                      );
                    }
                    const cat = cell.category || 'LEAVE_OFF';
                    return (
                      <td key={cell.dateStr} title={cell.titleText} className="px-1 py-1.5 text-center">
                        <span
                          className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            CODE_BADGE_CLASS[cat] || CODE_BADGE_CLASS.LEAVE_OFF
                          }`}
                        >
                          {CODE_SHORT[cat] || 'L'}
                        </span>
                        {(cell.inTime || cell.outTime) && (
                          <div className="mt-0.5 font-mono text-[8.5px] leading-tight text-[var(--ink-3)]">
                            {formatCompactAmPm(cell.inTime)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-2 py-1.5 text-center font-mono font-bold text-emerald-600 dark:text-emerald-300">
                    {countP}
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono text-[var(--ink-2)]">{countWO}</td>
                  <td className="px-2 py-1.5 text-center font-mono font-bold text-rose-600 dark:text-rose-300">
                    {countL}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Monthly Payroll, Working Hours & Letters Table */}
      <section className="glass-card min-w-0 rounded-3xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">
              {tr(lang, 'monthlySummaryTitle')} ({cycleMonth})
            </h2>
            <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'monthlySummarySub')}</p>
          </div>
          {canExport && (
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          )}
        </div>

        {payrollNotes.length > 0 && (
          <div className="mt-3 space-y-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs">
            <div className="font-bold text-amber-800 dark:text-amber-200">
              Payroll Sanity Check ({cycleMonth})
            </div>
            {payrollNotes.map((note) => (
              <div
                key={note.empCode}
                className="flex items-start gap-2 text-[11.5px] text-[var(--ink-2)]"
              >
                {note.severity === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
                ) : (
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-300" />
                )}
                <span>{note.message}</span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--glass-border)]">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-[var(--surface-muted)] text-[10px] uppercase tracking-wide text-[var(--ink-3)]">
              <tr>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Employee</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Shift</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">P</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">EXP / WORKED</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">OFFS / PAID</th>
                <th className="px-2 py-2.5 whitespace-nowrap">CUT</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">NET PAY</th>
                <th className="px-2.5 py-2.5 text-right whitespace-nowrap">SLIP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--glass-border)]">
              {matrixRows.map(({ emp, report }) => {
                const canViewSal = canActorViewTargetSalary(sessionUser, emp, showSalaryCols);
                const diffPositive = report.diffHours > 0;
                const diffNegative = report.diffHours < 0;
                const canIssueTarget =
                  canIssueLetters &&
                  (sessionUser.role === 'Super Admin' ||
                    sessionUser.role === 'Owner' ||
                    ROLE_RANK[sessionUser.role] > ROLE_RANK[emp.role]);

                return (
                  <tr key={emp.id}>
                    <td className="px-2.5 py-2.5">
                      <div className="font-semibold text-[var(--ink)] whitespace-nowrap">
                        {report.name}{' '}
                        <span className="font-mono text-[11px] text-[var(--ink-3)]">
                          ({report.empCode})
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-3)]">
                        {report.role} • {report.department}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 font-mono text-[11px] whitespace-nowrap">
                      <div>
                        {report.shiftStart}–{report.shiftEnd}
                      </div>
                      <div className="text-[var(--ink-3)]">WO: {report.weekOffDay}</div>
                    </td>
                    <td className="px-2 py-2.5 text-center font-mono font-bold text-emerald-600 dark:text-emerald-300 whitespace-nowrap">
                      {report.presentDays}
                    </td>
                    <td className="px-2.5 py-2.5 font-mono text-[11px] whitespace-nowrap">
                      <div>
                        {report.actualWorkedHours}h / {report.presentExpectedHours}h
                      </div>
                      <div
                        className={`text-[10.5px] font-semibold ${
                          diffPositive
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : diffNegative
                            ? 'text-rose-600 dark:text-rose-300'
                            : 'text-[var(--ink-3)]'
                        }`}
                      >
                        {diffPositive ? `+${report.diffHours}h Extra` : `${report.diffHours}h`}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 font-mono text-[11px] whitespace-nowrap">
                      <div>Offs: {report.totalOffs}</div>
                      <div className="text-[var(--ink-3)]">
                        EL:{report.approvedEL} SL:{report.approvedSL} CO:{report.approvedCO} LWP:{report.approvedLWP}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 font-mono font-bold text-rose-600 dark:text-rose-300 whitespace-nowrap">
                      {report.salaryCutDays}d
                    </td>
                    <td className="px-2.5 py-2.5 font-mono whitespace-nowrap">
                      {canViewSal ? (
                        <div>
                          <div className="font-bold text-[var(--ink)] whitespace-nowrap">
                            {formatAsciiInr(report.netPayable)}
                          </div>
                          {report.deductionAmount > 0 && (
                            <div className="text-[10.5px] text-rose-600 dark:text-rose-300 whitespace-nowrap">
                              -{formatAsciiInr(report.deductionAmount)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[var(--ink-3)]">Restricted</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex shrink-0 flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenSlip(emp)}
                          title={
                            entitlements.hrDocuments.salarySlip
                              ? tr(lang, 'salarySlipBtn')
                              : 'Requires Silver, Gold, or Diamond plan'
                          }
                          className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold ${
                            entitlements.hrDocuments.salarySlip
                              ? 'bg-indigo-500/12 text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300'
                              : 'bg-slate-500/12 text-[var(--ink-3)]'
                          }`}
                        >
                          {entitlements.hrDocuments.salarySlip ? (
                            <ReceiptIndianRupee className="h-3 w-3 shrink-0" />
                          ) : (
                            <Lock className="h-3 w-3 shrink-0" />
                          )}{' '}
                          {tr(lang, 'salarySlipBtn')}
                        </button>
                        {canIssueTarget && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenOffer(emp)}
                              title={
                                entitlements.hrDocuments.offerLetter
                                  ? tr(lang, 'offerLetterBtn')
                                  : 'Requires Gold or Diamond plan'
                              }
                              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                entitlements.hrDocuments.offerLetter
                                  ? 'bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                                  : 'bg-slate-500/12 text-[var(--ink-3)]'
                              }`}
                            >
                              {entitlements.hrDocuments.offerLetter ? (
                                <FileText className="h-3 w-3 shrink-0" />
                              ) : (
                                <Lock className="h-3 w-3 shrink-0" />
                              )}{' '}
                              {tr(lang, 'offerLetterBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenExperience(emp)}
                              title={
                                entitlements.hrDocuments.experienceLetter
                                  ? tr(lang, 'expLetterBtn')
                                  : 'Requires Gold or Diamond plan'
                              }
                              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                entitlements.hrDocuments.experienceLetter
                                  ? 'bg-pink-500/12 text-pink-700 hover:bg-pink-500/20 dark:text-pink-300'
                                  : 'bg-slate-500/12 text-[var(--ink-3)]'
                              }`}
                            >
                              {entitlements.hrDocuments.experienceLetter ? (
                                <FileSpreadsheet className="h-3 w-3 shrink-0" />
                              ) : (
                                <Lock className="h-3 w-3 shrink-0" />
                              )}{' '}
                              {tr(lang, 'expLetterBtn')}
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
    </div>
  );
}
