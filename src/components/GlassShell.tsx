'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type {
  ChecklistLogRecord,
  ChecklistTrack,
  DatabaseState,
  LanguageCode,
  UserRecord,
} from '@/db/schema';
import {
  JATIN_SHIFT,
  filterByCycleMonth,
  getAllowedChecklistTracks,
  getChecklistAccessMode,
  getDefaultLanguageForUser,
  normalizeAttendanceRecord,
} from '@/lib/rules';
import { FileUploadBlock } from './FileUploadBlock';
import { PasswordStrengthBlock } from './PasswordStrengthBlock';
import { OnboardingProfileCard, type OnboardingDraft } from './OnboardingProfileCard';

type NavTab = 'overview' | 'attendance' | 'checklist' | 'onboarding' | 'letters';
type ModalKind = 'offer' | 'experience' | 'payslip' | null;

const UI_COPY = {
  en: {
    brand: 'Derma Redefined • Glass OS',
    sub: 'Sheets-Free Standalone Cutover',
    cycleMonth: 'Cycle Month',
    theme: 'Theme',
    overview: 'Overview',
    attendance: 'Attendance',
    checklist: 'Checklist',
    onboarding: 'Onboarding',
    letters: 'Letters & Slip',
    checklistSubmitTitle: 'Room & Station Checklist (Submit)',
    checklistReviewTitle: 'Checklist Submissions Review (Manager+)',
  },
  hinglish: {
    brand: 'Derma Redefined • Glass OS',
    sub: 'Sheets-Free Standalone Cutover',
    cycleMonth: 'Cycle Month',
    theme: 'Theme',
    overview: 'Overview',
    attendance: 'Attendance',
    checklist: 'Checklist',
    onboarding: 'Onboarding',
    letters: 'Letters & Slip',
    checklistSubmitTitle: 'Room & Station Checklist (Bharna)',
    checklistReviewTitle: 'Checklist Submissions Review (Manager+)',
  },
} as const;

export function GlassShell({ initialState }: { initialState: DatabaseState }) {
  const [state, setState] = useState<DatabaseState>(initialState);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [cycleMonth, setCycleMonth] = useState('2026-12');
  const [selectedUserId, setSelectedUserId] = useState(
    initialState.users[0]?.id || 'jatinkhatri119@gmail.com'
  );
  const [lang, setLang] = useState<LanguageCode>('en');
  const [modal, setModal] = useState<ModalKind>(null);
  const [letterDraft, setLetterDraft] = useState<OnboardingDraft | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'ALL' | ChecklistTrack>('ALL');
  const [roomName, setRoomName] = useState('Laser Room 1');
  const [checklistNotes, setChecklistNotes] = useState('');
  const [checklistItems, setChecklistItems] = useState<Record<string, boolean>>({
    'Sanitization & Surface Wipe': true,
    'Consumables Restocked': true,
    'Equipment Power & Safety Check': false,
  });

  const activeUser: UserRecord | undefined = useMemo(
    () => state.users.find((u) => u.id === selectedUserId) || state.users[0],
    [state.users, selectedUserId]
  );

  useEffect(() => {
    setLang(getDefaultLanguageForUser(activeUser));
  }, [activeUser]);

  const t = UI_COPY[lang];
  const checklistMode = getChecklistAccessMode(activeUser);
  const allowedTracks = getAllowedChecklistTracks(activeUser);

  const userMap = useMemo(
    () => new Map(state.users.map((u) => [u.id, u])),
    [state.users]
  );

  const monthAttendance = useMemo(() => {
    return filterByCycleMonth(state.attendance, cycleMonth).map((rec) =>
      normalizeAttendanceRecord(rec, userMap.get(rec.empId) || null)
    );
  }, [state.attendance, cycleMonth, userMap]);

  const presentCount = useMemo(
    () => monthAttendance.filter((r) => r.status === 'P').length,
    [monthAttendance]
  );

  const jatinUser = useMemo(
    () => state.users.find((u) => u.id === JATIN_SHIFT.empId),
    [state.users]
  );

  const filteredChecklistLogs = useMemo(() => {
    if (reviewFilter === 'ALL') return state.checklistLogs;
    return state.checklistLogs.filter((l) => l.track === reviewFilter);
  }, [state.checklistLogs, reviewFilter]);

  const handleSubmitChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUser || checklistMode !== 'submit') return;
    const track: ChecklistTrack = allowedTracks[0] || 'THERAPIST';
    const newLog: ChecklistLogRecord = {
      id: `chk-${Date.now()}`,
      empId: activeUser.id,
      empName: activeUser.name,
      department: activeUser.department,
      role: activeUser.role,
      track,
      date: '2026-12-11',
      roomName,
      items: checklistItems,
      notes: checklistNotes,
      submittedAt: Date.now(),
      status: 'SUBMITTED',
    };
    const res = await fetch('/api/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submitChecklist', log: newLog }),
    });
    const data = (await res.json()) as { ok?: boolean; checklistLogs?: ChecklistLogRecord[] };
    if (data.ok && data.checklistLogs) {
      setState((prev) => ({ ...prev, checklistLogs: data.checklistLogs! }));
      setChecklistNotes('');
    }
  };

  return (
    <div className={`glass-app ${theme}`}>
      <div className="ambient-orbs" aria-hidden="true" />

      <div className="shell-layout">
        <aside className="glass-sidebar">
          <div className="brand-block">
            <div className="brand-dot" />
            <div>
              <h1>{t.brand}</h1>
              <p>{t.sub}</p>
            </div>
          </div>

          <nav className="side-nav">
            {(
              [
                ['overview', t.overview],
                ['attendance', t.attendance],
                ...(checklistMode !== 'none' ? [['checklist', t.checklist] as const] : []),
                ['onboarding', t.onboarding],
                ['letters', t.letters],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`nav-btn ${activeTab === id ? 'active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="sidebar-footer">
            <label className="field-label">
              Preview Actor
              <select
                className="glass-input"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
              >
                {state.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role} • {u.department})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </aside>

        <main className="main-stage">
          <header className="glass-topbar">
            <div className="topbar-controls">
              <label className="inline-control">
                <span>{t.cycleMonth}</span>
                <input
                  type="month"
                  className="glass-input compact"
                  value={cycleMonth}
                  onChange={(e) => setCycleMonth(e.target.value)}
                />
              </label>
              <label className="inline-control">
                <span>Lang</span>
                <select
                  className="glass-input compact"
                  value={lang}
                  onChange={(e) => setLang(e.target.value as LanguageCode)}
                >
                  <option value="en">English</option>
                  <option value="hinglish">Hinglish</option>
                </select>
              </label>
              <button
                type="button"
                className="btn-sm ghost"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              >
                {theme === 'dark' ? '☀ Light' : '☾ Dark'}
              </button>
            </div>
          </header>

          {activeTab === 'overview' && (
            <section className="stage-section">
              <div className="kpi-grid">
                <div className="glass-kpi">
                  <span className="kpi-label">Active Staff (4 Removed Excluded)</span>
                  <strong className="kpi-value">{state.users.length}</strong>
                </div>
                <div className="glass-kpi">
                  <span className="kpi-label">Present (P) Punches • {cycleMonth}</span>
                  <strong className="kpi-value">{presentCount}</strong>
                </div>
                <div className="glass-kpi">
                  <span className="kpi-label">Jatin Khatri Shift</span>
                  <strong className="kpi-value">
                    {jatinUser
                      ? `${jatinUser.shiftStart}–${jatinUser.shiftEnd}`
                      : '11:00–20:00'}
                  </strong>
                  <span className="kpi-sub">11:00 AM – 8:00 PM • WO: Wednesday</span>
                </div>
                <div className="glass-kpi">
                  <span className="kpi-label">Checklist Logs</span>
                  <strong className="kpi-value">{state.checklistLogs.length}</strong>
                </div>
              </div>

              <div className="two-col-grid">
                <FileUploadBlock title="Leave / Checklist Proof Upload" />
                <PasswordStrengthBlock />
              </div>
            </section>
          )}

          {activeTab === 'attendance' && (
            <section className="stage-section">
              <div className="glass-panel">
                <div className="panel-header">
                  <h4>Attendance Log • {cycleMonth} (P-Only Hours • Nil Pre-Joining • 2026-12-12+ Blank)</h4>
                  <span className="pill-badge">{monthAttendance.length} rows</span>
                </div>
                <div className="table-wrap">
                  <table className="glass-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Date</th>
                        <th>Check-In</th>
                        <th>Check-Out</th>
                        <th>Status</th>
                        <th>Working Hours (P-only)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthAttendance.slice(0, 60).map((row) => (
                        <tr key={row.id}>
                          <td>{userMap.get(row.empId)?.name || row.empId}</td>
                          <td>{row.date}</td>
                          <td>{row.checkIn || '—'}</td>
                          <td>{row.checkOut || '—'}</td>
                          <td>
                            <span className={`status-pill ${row.status.toLowerCase()}`}>
                              {row.status || '—'}
                            </span>
                          </td>
                          <td>{row.workingHours || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {activeTab === 'checklist' && checklistMode !== 'none' && (
            <section className="stage-section">
              {checklistMode === 'submit' ? (
                <form className="glass-panel" onSubmit={handleSubmitChecklist}>
                  <div className="panel-header">
                    <h4>{t.checklistSubmitTitle}</h4>
                    <span className="pill-badge">{allowedTracks.join(' / ')}</span>
                  </div>
                  <div className="row-2" style={{ marginBottom: 12 }}>
                    <label className="field-label">
                      Room / Station
                      <input
                        className="glass-input"
                        value={roomName}
                        onChange={(e) => setRoomName(e.target.value)}
                      />
                    </label>
                    <label className="field-label">
                      Notes
                      <input
                        className="glass-input"
                        value={checklistNotes}
                        onChange={(e) => setChecklistNotes(e.target.value)}
                        placeholder="Optional handover notes"
                      />
                    </label>
                  </div>
                  <div className="checklist-items">
                    {Object.entries(checklistItems).map(([label, checked]) => (
                      <label key={label} className="check-row">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setChecklistItems((prev) => ({ ...prev, [label]: e.target.checked }))
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <button type="submit" className="btn-sm primary" style={{ marginTop: 12 }}>
                    Submit Checklist
                  </button>
                </form>
              ) : (
                <div className="glass-panel">
                  <div className="panel-header">
                    <h4>{t.checklistReviewTitle}</h4>
                    <div className="filter-row">
                      {(['ALL', 'THERAPIST', 'NURSE', 'HOUSEKEEPING'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          className={`role-chip ${reviewFilter === f ? 'active' : ''}`}
                          onClick={() => setReviewFilter(f)}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                  {filteredChecklistLogs.length === 0 ? (
                    <p className="muted-text">
                      No checklist submissions yet. Switch Preview Actor to a Therapist, Nurse, or
                      Housekeeping staff member to submit one.
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table className="glass-table">
                        <thead>
                          <tr>
                            <th>Staff</th>
                            <th>Track</th>
                            <th>Room</th>
                            <th>Date</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredChecklistLogs.map((log) => (
                            <tr key={log.id}>
                              <td>{log.empName}</td>
                              <td>{log.track}</td>
                              <td>{log.roomName}</td>
                              <td>{log.date}</td>
                              <td>{log.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {activeTab === 'onboarding' && (
            <section className="stage-section">
              <OnboardingProfileCard
                actorRole={activeUser?.role || 'Staff'}
                onOpenOfferLetter={(d) => {
                  setLetterDraft(d);
                  setModal('offer');
                }}
                onOpenExperienceLetter={(d) => {
                  setLetterDraft(d);
                  setModal('experience');
                }}
              />
            </section>
          )}

          {activeTab === 'letters' && (
            <section className="stage-section">
              <div className="glass-panel">
                <div className="panel-header">
                  <h4>HR Letters &amp; Corporate Payslip</h4>
                  <span className="pill-badge">A4 Print-Ready</span>
                </div>
                <div className="filter-row">
                  <button type="button" className="btn-sm primary" onClick={() => setModal('offer')}>
                    Preview 1/1 A4 Offer Letter
                  </button>
                  <button
                    type="button"
                    className="btn-sm ghost"
                    onClick={() => setModal('experience')}
                  >
                    Preview Balanced Experience Letter
                  </button>
                  <button
                    type="button"
                    className="btn-sm ghost"
                    onClick={() => setModal('payslip')}
                  >
                    Preview Samkull Healthcare Salary Slip
                  </button>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>

      <nav className="mobile-bottom-tabs">
        {(
          [
            ['overview', t.overview],
            ['attendance', t.attendance],
            ...(checklistMode !== 'none' ? [['checklist', t.checklist] as const] : []),
            ['onboarding', t.onboarding],
            ['letters', t.letters],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`mobile-tab ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="a4-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="a4-header">
              <div>
                <strong>SAMKULL HEALTHCARE PVT. LTD.</strong>
                <div>Unit: Derma Redefined By Dr. Sampoorna • Ghaziabad (UP)</div>
              </div>
              <button type="button" className="btn-sm ghost" onClick={() => setModal(null)}>
                Close
              </button>
            </div>
            {modal === 'offer' && (
              <div className="a4-body">
                <h3>OFFER LETTER (1/1 A4)</h3>
                <p>
                  Dear <strong>{letterDraft?.name || activeUser?.name}</strong>, we are pleased to
                  offer you the position of{' '}
                  <strong>{letterDraft?.designations.join(' / ') || activeUser?.department}</strong>{' '}
                  effective <strong>{letterDraft?.joinDate || activeUser?.joinDate}</strong> at a
                  monthly salary of{' '}
                  <strong>
                    INR {(letterDraft?.monthlySalary || activeUser?.monthlySalary || 20000).toLocaleString('en-IN')}
                  </strong>
                  .
                </p>
              </div>
            )}
            {modal === 'experience' && (
              <div className="a4-body">
                <h3>EXPERIENCE CERTIFICATE</h3>
                <p>
                  This certifies that <strong>{letterDraft?.name || activeUser?.name}</strong>{' '}
                  served as{' '}
                  <strong>{letterDraft?.designations.join(' / ') || activeUser?.department}</strong>{' '}
                  with sincere conduct, punctuality, and clinical professionalism.
                </p>
              </div>
            )}
            {modal === 'payslip' && (
              <div className="a4-body">
                <h3>SALARY SLIP • {cycleMonth}</h3>
                <p>
                  Employee: <strong>{activeUser?.name}</strong> ({activeUser?.empCode || 'EMP'}) •
                  Department: <strong>{activeUser?.department}</strong>
                </p>
                <p>
                  Gross Salary: INR {(activeUser?.monthlySalary || 20000).toLocaleString('en-IN')} •
                  System-generated statement, no signature required.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
