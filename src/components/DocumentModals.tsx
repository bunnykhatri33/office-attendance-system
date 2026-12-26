'use client';

import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import {
  buildExperienceLetterData,
  buildOfferLetterData,
  calculateMonthlySalaryReport,
  calculateSalarySlipBreakdown,
  canActorViewTargetSalary,
  formatAsciiInr,
  formatOrdinalLongDate,
  formatShplEmpId,
  formatSlipDesignation,
  getRoleSpecificLetterDuties,
  hasVisibilityPermission,
  resolveEffectiveCycleCutoff,
} from '@/lib/attendance-engine';
import {
  LETTER_DESIGNATION_PRESETS,
  ROLE_RANK,
} from '@/lib/clinic-config';
import { getTierEntitlements } from '@/lib/entitlements';
import { resolveTenantBranding } from '@/lib/tenant';
import type { Employee, PortalState, SessionUser, TenantBranding } from '@/lib/types';
import { SaasBrandMark } from './SaasBrandMark';

export type ActiveDocumentModal =
  | { type: 'offer'; emp: Partial<Employee> }
  | { type: 'experience'; emp: Partial<Employee> }
  | { type: 'slip'; emp: Employee }
  | null;

interface DocumentModalsProps {
  modal: ActiveDocumentModal;
  onClose: () => void;
  state: PortalState;
  sessionUser: SessionUser;
  cycleMonth: string;
}

function triggerA4Print() {
  document.body.classList.add('printing-document');
  const cleanup = () => document.body.classList.remove('printing-document');
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  window.setTimeout(cleanup, 1200);
}

export function DocumentModals({
  modal,
  onClose,
  state,
  sessionUser,
  cycleMonth,
}: DocumentModalsProps) {
  if (!modal) return null;

  const rawTenant = resolveTenantBranding(state.tenant);
  const entitlements = getTierEntitlements(rawTenant.planTier);
  const effectiveTenant = entitlements.customPdfBranding
    ? rawTenant
    : { ...rawTenant, logoUrl: '' };

  return (
    <div
      className="print-modal-backdrop fixed inset-0 z-50 flex items-start justify-center overflow-x-hidden overflow-y-auto bg-slate-950/65 p-2 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="print-modal-card glass-surface-strong min-w-0 w-full max-w-5xl overflow-x-hidden rounded-2xl p-3 sm:rounded-3xl sm:p-6">
        {modal.type === 'offer' && (
          <OfferLetterContent emp={modal.emp} tenant={effectiveTenant} onClose={onClose} />
        )}
        {modal.type === 'experience' && (
          <ExperienceLetterContent emp={modal.emp} tenant={effectiveTenant} onClose={onClose} />
        )}
        {modal.type === 'slip' && (
          <SalarySlipContent
            emp={modal.emp}
            state={{ ...state, tenant: effectiveTenant }}
            sessionUser={sessionUser}
            cycleMonth={cycleMonth}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  );
}

function OfferLetterContent({
  emp,
  tenant,
  onClose,
}: {
  emp: Partial<Employee>;
  tenant: TenantBranding;
  onClose: () => void;
}) {
  const initial = buildOfferLetterData(emp, { tenant });
  const [name, setName] = useState(initial.name);
  const [designation, setDesignation] = useState(initial.designation);
  const [reportingTo, setReportingTo] = useState(initial.reportingTo);
  const [joinDate, setJoinDate] = useState(initial.joinDateRaw);
  const [monthlySalary, setMonthlySalary] = useState(String(initial.monthlySalary));
  const [dutiesManual, setDutiesManual] = useState(false);
  const [roleDuties, setRoleDuties] = useState(initial.roleDuties);

  useEffect(() => {
    if (!dutiesManual) {
      setRoleDuties(getRoleSpecificLetterDuties(designation, emp.role, name, 'offer'));
    }
  }, [designation, name, emp.role, dutiesManual]);

  const offer = buildOfferLetterData(emp, {
    name,
    designation,
    reportingTo,
    joinDate,
    monthlySalary: Number(monthlySalary || 0),
    roleDuties,
    tenant,
  });

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] pb-3">
        <div>
          <h3 className="text-base font-bold text-[var(--ink)]">
            Offer Letter (1/1 Single-Page A4) — {offer.name}
          </h3>
          <p className="text-xs text-[var(--ink-3)]">
            Coordinator+ Access • Auto-adapts responsibilities for multi-select roles
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerA4Print}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" /> Print / Save PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" /> Close
          </button>
        </div>
      </div>

      {/* Live Editor */}
      <div className="no-print grid grid-cols-1 gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3 sm:grid-cols-3">
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Candidate Name</label>
          <input className="portal-input mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Designation</label>
          <input
            className="portal-input mt-1"
            list="offer-desig-list"
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
          />
          <datalist id="offer-desig-list">
            {LETTER_DESIGNATION_PRESETS.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Reporting To</label>
          <input
            className="portal-input mt-1"
            value={reportingTo}
            onChange={(e) => setReportingTo(e.target.value)}
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Date of Joining</label>
          <input
            type="date"
            className="portal-input mt-1"
            value={joinDate}
            onChange={(e) => setJoinDate(e.target.value)}
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Monthly Salary (INR)</label>
          <input
            type="number"
            min={0}
            step={100}
            className="portal-input mt-1"
            value={monthlySalary}
            onChange={(e) => setMonthlySalary(e.target.value)}
          />
        </div>
        <div className="sm:col-span-3">
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">
            Role Responsibilities Paragraph
          </label>
          <textarea
            rows={2}
            className="portal-input mt-1"
            value={roleDuties}
            onChange={(e) => {
              setDutiesManual(true);
              setRoleDuties(e.target.value);
            }}
          />
        </div>
      </div>

      {/* 1/1 Single-Page A4 Sheet */}
      <div className="a4-sheet-scroll">
      <div className="a4-doc-sheet shadow-xl">
        <div className="a4-watermark" aria-hidden="true">
          {tenant.logoUrl ? (
            <img src={tenant.logoUrl} alt="" />
          ) : (
            <SaasBrandMark className="h-44 w-44 opacity-15" />
          )}
        </div>
        <div className="a4-content space-y-2.5 text-[10pt]">
          <div className="border-b-2 border-[#132a4a] pb-2 text-center">
            <h2 className="text-base font-bold tracking-wide text-[#132a4a]">
              {offer.clinicHeaderUpper}
            </h2>
            <p className="text-[8.8pt] text-slate-600">{offer.clinicAddress}</p>
          </div>

          <h3 className="pt-1 text-center text-[12.5pt] font-bold uppercase tracking-wider text-[#132a4a] underline underline-offset-4">
            Offer Letter
          </h3>

          <p>Dear {offer.name},</p>

          <p>
            We are pleased to extend to you an offer of employment with{' '}
            <strong>{offer.clinicName}</strong> for the position of{' '}
            <strong>{offer.designation}</strong>. After considering your qualifications,
            experience, and professional demeanor, we are confident that you will be a valuable
            addition to our clinical team.
          </p>

          <p className="font-bold text-[#132a4a]">Position Details:</p>
          <ul className="list-disc space-y-0.5 pl-6">
            <li>
              <strong>Designation:</strong> {offer.designation}
            </li>
            <li>
              <strong>Reporting To:</strong> {offer.reportingTo}
            </li>
            <li>
              <strong>Date of Joining:</strong> {offer.joinDateFormatted}
            </li>
          </ul>

          <p className="font-bold text-[#132a4a]">Compensation:</p>
          <p>
            You will be offered a{' '}
            <strong>
              monthly salary of INR {offer.salaryFormatted} ({offer.salaryWords})
            </strong>
            , along with performance-based incentives as per clinic policy.
          </p>

          <p>{offer.roleDuties}</p>

          <p>
            Please note that all policies related to attendance, leave, code of conduct, human
            resources, and other operational guidelines will be shared with you in detail. You will
            be required to adhere strictly to these policies as part of your employment.
          </p>

          <p className="font-bold text-[#132a4a]">This offer is subject to:</p>
          <ul className="list-disc space-y-0.5 pl-6">
            <li>Verification of your credentials and previous employment details.</li>
            <li>Submission of required documentation.</li>
            <li>Your acceptance of the terms and conditions outlined by the clinic.</li>
          </ul>

          <p>
            Kindly confirm your acceptance of this offer by signing and returning a copy of this
            letter within 7 days of receipt.
          </p>

          <p>
            We look forward to having you as part of our team and wish you a successful and
            fulfilling career with <strong>{offer.clinicName}</strong>.
          </p>

          <div className="pt-2">
            <p className="mb-3">Warm regards,</p>
            <div className="font-bold">{offer.signatoryName}</div>
            <div>{offer.signatoryTitle}</div>
            <div>{offer.clinicName}</div>
          </div>

          <div className="mt-3 border-t border-slate-400 pt-2">
            <p className="font-bold text-[#132a4a]">Employee Acceptance</p>
            <p className="mt-0.5">
              I, {offer.name}, hereby accept the above offer of employment and agree to the terms
              and conditions mentioned in this letter.
            </p>
            <div className="mt-4 flex flex-wrap justify-between gap-4 text-[9.5pt]">
              <span>Employee Signature: _________________________</span>
              <span>Date: _________________________</span>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

function ExperienceLetterContent({
  emp,
  tenant,
  onClose,
}: {
  emp: Partial<Employee>;
  tenant: TenantBranding;
  onClose: () => void;
}) {
  const initial = buildExperienceLetterData(emp, { tenant });
  const [name, setName] = useState(initial.name);
  const [designation, setDesignation] = useState(initial.designation);
  const [empCode, setEmpCode] = useState(initial.shplEmpId);
  const [joinDate, setJoinDate] = useState(initial.joinDateRaw);
  const [lastWorkingDate, setLastWorkingDate] = useState(initial.lastWorkingDateRaw);
  const [issueDate, setIssueDate] = useState(initial.issueDateRaw);
  const [dutiesManual, setDutiesManual] = useState(false);
  const [experienceDuties, setExperienceDuties] = useState(initial.experienceDuties);
  const [conductNote, setConductNote] = useState(initial.conductNote);

  useEffect(() => {
    if (!dutiesManual) {
      setExperienceDuties(getRoleSpecificLetterDuties(designation, emp.role, name, 'experience'));
    }
  }, [designation, name, emp.role, dutiesManual]);

  const exp = buildExperienceLetterData(emp, {
    name,
    designation,
    empCode,
    joinDate,
    lastWorkingDate,
    issueDate,
    experienceDuties,
    conductNote,
    tenant,
  });

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] pb-3">
        <div>
          <h3 className="text-base font-bold text-[var(--ink)]">
            Experience &amp; Relieving Letter (Balanced A4) — {exp.name}
          </h3>
          <p className="text-xs text-[var(--ink-3)]">
            Coordinator+ Access • Official SHPL-EMP format
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerA4Print}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" /> Print / Save PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" /> Close
          </button>
        </div>
      </div>

      {/* Editor */}
      <div className="no-print grid grid-cols-1 gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3 sm:grid-cols-3">
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Employee Name</label>
          <input className="portal-input mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Designation</label>
          <input
            className="portal-input mt-1"
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Employee ID</label>
          <input className="portal-input mt-1" value={empCode} onChange={(e) => setEmpCode(e.target.value)} />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Date of Joining</label>
          <input type="date" className="portal-input mt-1" value={joinDate} onChange={(e) => setJoinDate(e.target.value)} />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Last Working Day</label>
          <input
            type="date"
            className="portal-input mt-1"
            value={lastWorkingDate}
            onChange={(e) => setLastWorkingDate(e.target.value)}
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">Issue Date</label>
          <input type="date" className="portal-input mt-1" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </div>
        <div className="sm:col-span-3">
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">
            Key Roles &amp; Responsibilities
          </label>
          <textarea
            rows={2}
            className="portal-input mt-1"
            value={experienceDuties}
            onChange={(e) => {
              setDutiesManual(true);
              setExperienceDuties(e.target.value);
            }}
          />
        </div>
        <div className="sm:col-span-3">
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">
            Conduct &amp; Relieving Note
          </label>
          <textarea
            rows={2}
            className="portal-input mt-1"
            value={conductNote}
            onChange={(e) => setConductNote(e.target.value)}
          />
        </div>
      </div>

      {/* Balanced Single-Page A4 Experience Sheet */}
      <div className="a4-sheet-scroll">
      <div className="a4-doc-sheet shadow-xl">
        <div className="a4-watermark" aria-hidden="true">
          {tenant.logoUrl ? (
            <img src={tenant.logoUrl} alt="" />
          ) : (
            <SaasBrandMark className="h-44 w-44 opacity-15" />
          )}
        </div>
        <div className="a4-content space-y-3.5 text-[10.3pt]">
          <div className="border-b-2 border-[#132a4a] pb-2.5 text-center">
            <h2 className="text-base font-bold tracking-wide text-[#132a4a]">
              {exp.clinicHeaderUpper}
            </h2>
            <p className="text-[9pt] text-slate-600">{exp.clinicAddress}</p>
          </div>

          <div className="flex justify-between text-[9.5pt] font-semibold text-slate-700">
            <span>Ref / Employee ID: {exp.shplEmpId}</span>
            <span>Date of Issue: {exp.issueDateFormatted}</span>
          </div>

          <h3 className="text-center text-[13pt] font-bold uppercase tracking-wider text-[#132a4a] underline underline-offset-4">
            Experience &amp; Relieving Letter
          </h3>

          <p className="text-center text-[10pt] font-bold tracking-widest text-slate-700">
            TO WHOMSOEVER IT MAY CONCERN
          </p>

          <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] border-collapse border border-[#132a4a] text-[9.5pt] sm:min-w-0">
            <tbody>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold">Employee Name</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{exp.name}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold">Employee ID</td>
                <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{exp.shplEmpId}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold">Designation</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{exp.designation}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold">Date of Joining</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{exp.joinDateFormatted}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold">Last Working Day</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{exp.lastWorkingDateFormatted}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold">Issue Date</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{exp.issueDateFormatted}</td>
              </tr>
            </tbody>
          </table>
          </div>

          <p>
            This is to certify that <strong>{exp.name}</strong> (Employee ID:{' '}
            <strong>{exp.shplEmpId}</strong>) was employed with{' '}
            <strong>{exp.clinicName}</strong> in the position of{' '}
            <strong>{exp.designation}</strong> from <strong>{exp.joinDateFormatted}</strong> to{' '}
            <strong>{exp.lastWorkingDateFormatted}</strong>.
          </p>

          <div>
            <p className="font-bold text-[#132a4a]">Key Roles &amp; Responsibilities:</p>
            <p className="mt-1">{exp.experienceDuties}</p>
          </div>

          <div>
            <p className="font-bold text-[#132a4a]">
              Conduct, Performance &amp; Relieving Confirmation:
            </p>
            <p className="mt-1">{exp.conductNote}</p>
          </div>

          <div className="pt-4">
            <p>Warm regards,</p>
            <p className="mb-7">
              For <strong>{exp.clinicName}</strong>
            </p>
            <div className="font-bold">{exp.signatoryName}</div>
            <div>{exp.signatoryTitle}</div>
            <div>{exp.clinicName}</div>
          </div>

          <div className="mt-6 border-t border-slate-300 pt-2 text-center text-[8.5pt] text-slate-500">
            Official Experience &amp; Relieving Certificate issued by {exp.clinicName} (
            {exp.clinicAddress}).
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

function SalarySlipContent({
  emp,
  state,
  sessionUser,
  cycleMonth,
  onClose,
}: {
  emp: Employee;
  state: PortalState;
  sessionUser: SessionUser;
  cycleMonth: string;
  onClose: () => void;
}) {
  const [yStr, mStr] = cycleMonth.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 12;

  const row = calculateMonthlySalaryReport(emp, state.attendance, state.leaves, year, month, {
    cutoffDate: resolveEffectiveCycleCutoff(cycleMonth),
    gracePeriodMinutes: state.geofence.gracePeriodMinutes,
    holidays: state.geofence.holidays,
  });

  const showSalaryPerm = hasVisibilityPermission(state, sessionUser.role, 'showSalaryColumns');
  const showSlipSalary = canActorViewTargetSalary(sessionUser, emp, showSalaryPerm);
  const canEditPayroll =
    showSlipSalary &&
    ROLE_RANK[sessionUser.role] >= ROLE_RANK.Manager &&
    (sessionUser.role === 'Super Admin' ||
      sessionUser.role === 'Owner' ||
      ROLE_RANK[sessionUser.role] > ROLE_RANK[emp.role]);

  const [paymentMode, setPaymentMode] = useState('Bank Transfer / UPI');
  const [txnRef, setTxnRef] = useState('');
  const [incentive, setIncentive] = useState('0');
  const [advance, setAdvance] = useState('0');
  const [otherDed, setOtherDed] = useState('0');

  const calc = calculateSalarySlipBreakdown(row, {
    performanceIncentive: Number(incentive || 0),
    salaryAdvance: Number(advance || 0),
    otherDeductions: Number(otherDed || 0),
  });

  const shplEmpId = formatShplEmpId(row.empCode);
  const designation = formatSlipDesignation(row.role, row.department);
  const dojFormatted = formatOrdinalLongDate(row.joinDate);
  const tenant = resolveTenantBranding(state.tenant);
  const payPeriodLabel = new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
  const maskText = 'Restricted';

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] pb-3">
        <div>
          <h3 className="text-base font-bold text-[var(--ink)]">
            Employee Salary Slip — {row.name} ({shplEmpId})
          </h3>
          <p className="text-xs text-[var(--ink-3)]">
            Pay Period: {payPeriodLabel} • {canEditPayroll ? 'Editable payroll adjustments enabled' : 'Read-only preview'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerA4Print}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" /> Print / Save PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" /> Close
          </button>
        </div>
      </div>

      {canEditPayroll && (
        <div className="no-print grid grid-cols-1 gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3 sm:grid-cols-2 md:grid-cols-5">
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Payment Mode</label>
            <input className="portal-input mt-1" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)} />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Txn / Ref ID</label>
            <input
              className="portal-input mt-1"
              placeholder="Optional"
              value={txnRef}
              onChange={(e) => setTxnRef(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Incentive (₹)</label>
            <input
              type="number"
              min={0}
              className="portal-input mt-1"
              value={incentive}
              onChange={(e) => setIncentive(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Advance (₹)</label>
            <input
              type="number"
              min={0}
              className="portal-input mt-1"
              value={advance}
              onChange={(e) => setAdvance(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Other Ded. (₹)</label>
            <input
              type="number"
              min={0}
              className="portal-input mt-1"
              value={otherDed}
              onChange={(e) => setOtherDed(e.target.value)}
            />
          </div>
        </div>
      )}

      <div className="a4-sheet-scroll">
      <div className="a4-doc-sheet salary-slip-sheet shadow-xl">
        <div className="a4-watermark" aria-hidden="true">
          {tenant.logoUrl ? (
            <img src={tenant.logoUrl} alt="" />
          ) : (
            <SaasBrandMark className="h-44 w-44 opacity-15" />
          )}
        </div>
        <div className="a4-content space-y-3.5 font-sans text-[10pt]">
          <div className="flex flex-wrap items-center gap-3 border-b-2 border-[#132a4a] pb-3 sm:gap-4">
            {tenant.logoUrl ? (
              <img src={tenant.logoUrl} alt={tenant.companyName} className="h-12 w-12 shrink-0 object-contain sm:h-14 sm:w-14" />
            ) : (
              <SaasBrandMark className="h-12 w-12 shrink-0 sm:h-14 sm:w-14" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold tracking-wide text-[#132a4a] sm:text-base">
                {tenant.companyName.toUpperCase()}
              </h2>
              <div className="text-xs font-semibold text-slate-700">Attendance &amp; Payroll Statement</div>
              <div className="text-[8.5pt] text-slate-500 sm:text-[9pt]">{tenant.address}</div>
            </div>
          </div>

          <div className="bg-[#132a4a] py-1.5 text-center text-xs font-bold tracking-widest text-white">
            SALARY SLIP — {payPeriodLabel.toUpperCase()}
          </div>

          <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse border border-[#132a4a] text-[9.2pt] sm:min-w-0">
            <tbody>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Employee Name</td>
                <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{row.name}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Employee ID</td>
                <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{shplEmpId}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Designation</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{designation}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Pay Period</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{payPeriodLabel}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Date of Joining</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{dojFormatted}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Payment Mode</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{paymentMode}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Working Days</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{calc.totalWorkingDays}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Paid Days</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{calc.paidDays.toFixed(1)}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">LOP / Cut Days</td>
                <td className="border border-slate-300 px-2.5 py-1.5">{calc.lopDays.toFixed(1)}</td>
                <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Txn / Ref ID</td>
                <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{txnRef || '—'}</td>
              </tr>
            </tbody>
          </table>
          </div>

          <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse border border-[#132a4a] text-[9.5pt] sm:min-w-0">
            <thead>
              <tr className="bg-[#132a4a] text-white">
                <th className="px-2.5 py-1.5 text-left">EARNINGS</th>
                <th className="px-2.5 py-1.5 text-right">AMOUNT (₹)</th>
                <th className="px-2.5 py-1.5 text-left">DEDUCTIONS</th>
                <th className="px-2.5 py-1.5 text-right">AMOUNT (₹)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-slate-300 px-2.5 py-1.5">Basic Salary</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.basicSalary, 0) : maskText}
                </td>
                <td className="border border-slate-300 px-2.5 py-1.5">Leave Deduction (LOP)</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.leaveDeductionLop, 0) : maskText}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-300 px-2.5 py-1.5">Per Day Rate</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.perDaySalary, 2) : maskText}
                </td>
                <td className="border border-slate-300 px-2.5 py-1.5">Salary Advance</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.salaryAdvance, 0) : maskText}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-300 px-2.5 py-1.5">Performance Incentive</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.performanceIncentive, 0) : maskText}
                </td>
                <td className="border border-slate-300 px-2.5 py-1.5">Other Deductions</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.otherDeductions, 0) : maskText}
                </td>
              </tr>
              <tr className="bg-slate-100 font-bold">
                <td className="border border-[#132a4a] px-2.5 py-1.5">Gross Earnings (A)</td>
                <td className="border border-[#132a4a] px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.grossEarningsA, 0) : maskText}
                </td>
                <td className="border border-[#132a4a] px-2.5 py-1.5">Total Deductions (B)</td>
                <td className="border border-[#132a4a] px-2.5 py-1.5 text-right font-mono">
                  {showSlipSalary ? formatAsciiInr(calc.totalDeductionsB, 0) : maskText}
                </td>
              </tr>
              <tr className="bg-indigo-50 font-extrabold text-[#132a4a]">
                <td colSpan={3} className="border border-[#132a4a] px-2.5 py-2">
                  NET PAYABLE SALARY (A – B)
                </td>
                <td className="border border-[#132a4a] px-2.5 py-2 text-right font-mono text-sm">
                  {showSlipSalary ? formatAsciiInr(calc.netPayableSalary, 0) : maskText}
                </td>
              </tr>
            </tbody>
          </table>
          </div>

          <div className="pt-2 text-[8.8pt] text-slate-600">
            <div>
              Official payroll statement issued by {tenant.companyName}.
            </div>
            <div>Computer-generated statement; physical signature/stamp not required.</div>
          </div>

          <div className="flex flex-wrap justify-between gap-4 pt-6 text-[9pt] font-semibold sm:pt-8">
            <div className="border-t border-slate-400 pt-1">Employee Signature</div>
            <div className="border-t border-slate-400 pt-1">
              For {tenant.companyName}
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
