'use client';

import { useState } from 'react';
import { ClipboardCheck, Eye, Lock } from 'lucide-react';
import {
  CHECKLIST_TRACK_LABELS,
  CLINIC_CUTOFF_DATE,
  DEFAULT_ROOM_CHECKLIST_TEMPLATES,
} from '@/lib/clinic-config';
import {
  getAllowedChecklistTracksForUser,
  getChecklistAccessMode,
} from '@/lib/attendance-engine';
import { tr } from '@/lib/i18n';
import type {
  ChecklistTrack,
  LanguageCode,
  PortalState,
  RoomChecklistEntry,
  SessionUser,
  UploadedAttachment,
} from '@/lib/types';
import { FileUploadBlock } from './FileUploadBlock';

interface ChecklistSectionProps {
  state: PortalState;
  sessionUser: SessionUser;
  lang: LanguageCode;
  onSubmitChecklist: (entry: Omit<RoomChecklistEntry, 'id' | 'timestamp' | 'status'>) => void;
}

export function ChecklistSection({
  state,
  sessionUser,
  lang,
  onSubmitChecklist,
}: ChecklistSectionProps) {
  const mode = getChecklistAccessMode(sessionUser);
  const allowedTracks = getAllowedChecklistTracksForUser(sessionUser);
  const [selectedTrack, setSelectedTrack] = useState<ChecklistTrack>(
    allowedTracks[0] || 'THERAPIST'
  );
  const [reviewFilter, setReviewFilter] = useState<'ALL' | ChecklistTrack>('ALL');

  const activeTrack = allowedTracks.includes(selectedTrack)
    ? selectedTrack
    : allowedTracks[0] || 'THERAPIST';
  const templates = DEFAULT_ROOM_CHECKLIST_TEMPLATES[activeTrack];

  const isLive = state.mode === 'live';
  const [roomName, setRoomName] = useState(
    activeTrack === 'NURSE'
      ? 'Procedure Suite A'
      : activeTrack === 'HOUSEKEEPING'
      ? 'Reception, Washrooms & Common Area'
      : 'Treatment Room 1'
  );
  const [date, setDate] = useState(CLINIC_CUTOFF_DATE);
  const [notes, setNotes] = useState('');
  const [checkedItems, setCheckedItems] = useState<string[]>([templates[0]]);
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);

  // Restricted notice for roles without Therapist/Nurse/Housekeeping and below Manager
  if (mode === 'none') {
    return (
      <section className="glass-card rounded-3xl p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[var(--ink)]">
                Room Checklist Access Restricted
              </h2>
              {!isLive && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                  DEMO
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--ink-2)]">
              Only <strong>Therapist</strong>, <strong>Nurse</strong>, and{' '}
              <strong>Housekeeping</strong> staff can submit daily room checklists.{' '}
              <strong>Manager+</strong> roles have a dedicated read-only audit review view.
              Your current profile ({sessionUser.role} • {sessionUser.department}) does not
              require checklist submission.
            </p>
          </div>
        </div>
      </section>
    );
  }

  // Manager+ Read-Only Audit View
  if (mode === 'review') {
    const allLogs = state.roomChecklists;
    const tCount = allLogs.filter((c) => c.track === 'THERAPIST').length;
    const nCount = allLogs.filter((c) => c.track === 'NURSE').length;
    const hCount = allLogs.filter((c) => c.track === 'HOUSEKEEPING').length;
    const visible =
      reviewFilter === 'ALL' ? allLogs : allLogs.filter((c) => c.track === reviewFilter);

    return (
      <section className="glass-card rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-[var(--ink)]">
                {tr(lang, 'checklistReviewTitle')}
              </h2>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                {isLive ? 'LIVE • Read-Only Audit' : 'DEMO • Read-Only Audit'}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'checklistReviewSub')}</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/12 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <Eye className="h-3.5 w-3.5" /> Manager+ Oversight
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3">
            <div className="text-[11px] text-[var(--ink-3)]">Total Submitted</div>
            <div className="mt-1 text-2xl font-bold">{allLogs.length}</div>
          </div>
          <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3">
            <div className="text-[11px] text-[var(--ink-3)]">Therapist</div>
            <div className="mt-1 text-2xl font-bold text-indigo-600 dark:text-indigo-300">{tCount}</div>
          </div>
          <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3">
            <div className="text-[11px] text-[var(--ink-3)]">Nurse</div>
            <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-300">{nCount}</div>
          </div>
          <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3">
            <div className="text-[11px] text-[var(--ink-3)]">Housekeeping</div>
            <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-300">{hCount}</div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              { id: 'ALL', label: `All (${allLogs.length})` },
              { id: 'THERAPIST', label: `Therapist (${tCount})` },
              { id: 'NURSE', label: `Nurse (${nCount})` },
              { id: 'HOUSEKEEPING', label: `Housekeeping (${hCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReviewFilter(tab.id)}
              className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                reviewFilter === tab.id
                  ? 'bg-indigo-600 text-white shadow'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--glass-border)]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-muted)] text-[11px] uppercase text-[var(--ink-3)]">
              <tr>
                <th className="px-3 py-2.5">Staff &amp; ID</th>
                <th className="px-3 py-2.5">Track</th>
                <th className="px-3 py-2.5">Date &amp; Time</th>
                <th className="px-3 py-2.5">Room / Area</th>
                <th className="px-3 py-2.5">Checked Items &amp; Notes</th>
                <th className="px-3 py-2.5">Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--glass-border)]">
              {visible.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[var(--ink)]">{entry.empName}</div>
                    <div className="font-mono text-[11px] text-[var(--ink-3)]">{entry.empCode}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="rounded-full bg-indigo-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                      {CHECKLIST_TRACK_LABELS[entry.track]}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    <div>{entry.date}</div>
                    <div className="text-[var(--ink-3)]">{entry.submittedTime}</div>
                  </td>
                  <td className="px-3 py-2.5">{entry.roomName}</td>
                  <td className="px-3 py-2.5">
                    <ul className="space-y-0.5 text-[11px]">
                      {entry.checkedItems.map((it) => (
                        <li key={it}>✓ {it}</li>
                      ))}
                    </ul>
                    {entry.notes && (
                      <div className="mt-1 text-[11px] text-[var(--ink-3)]">
                        <strong>Note:</strong> {entry.notes}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {entry.attachments.length ? (
                      <div className="flex flex-wrap gap-1">
                        {entry.attachments.map((a) => (
                          <span
                            key={a.id}
                            className="rounded-md bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                          >
                            📎 {a.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[var(--ink-3)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  // Submit View (Therapist / Nurse / Housekeeping only)
  const selfLogs = state.roomChecklists.filter(
    (c) => c.empId.toLowerCase() === sessionUser.id.toLowerCase()
  );

  return (
    <section className="glass-card rounded-3xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-[var(--ink)]">
              {CHECKLIST_TRACK_LABELS[activeTrack]} {tr(lang, 'checklistSubmitTitle')}
            </h2>
            {!isLive && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">
                DEMO
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'checklistSubmitSub')}</p>
        </div>

        {allowedTracks.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {allowedTracks.map((tk) => (
              <button
                key={tk}
                type="button"
                onClick={() => {
                  setSelectedTrack(tk);
                  setCheckedItems([DEFAULT_ROOM_CHECKLIST_TEMPLATES[tk][0]]);
                }}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                  activeTrack === tk
                    ? 'bg-indigo-600 text-white'
                    : 'bg-[var(--surface-muted)] text-[var(--ink-2)]'
                }`}
              >
                {CHECKLIST_TRACK_LABELS[tk]}
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!checkedItems.length) return;
          onSubmitChecklist({
            empId: sessionUser.id,
            empName: sessionUser.name,
            empCode: sessionUser.empCode,
            department: sessionUser.department,
            track: activeTrack,
            roomName: roomName.trim() || 'Treatment Room 1',
            date,
            submittedTime: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            }),
            checkedItems,
            notes: notes.trim(),
            attachments,
          });
          setNotes('');
          setAttachments([]);
        }}
        className="mt-4 space-y-4 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Room / Area</label>
            <input
              type="text"
              className="portal-input mt-1"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[var(--ink-2)]">Date</label>
            <input
              type="date"
              className="portal-input mt-1"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-2)]">
            Checklist Items ({CHECKLIST_TRACK_LABELS[activeTrack]})
          </div>
          {templates.map((label) => {
            const checked = checkedItems.includes(label);
            return (
              <label
                key={label}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-2 text-xs font-medium text-[var(--ink)]"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setCheckedItems((prev) =>
                      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
                    )
                  }
                  className="h-4 w-4 accent-indigo-600"
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>

        <div>
          <label className="text-[11px] font-semibold text-[var(--ink-2)]">
            Observation / Notes (Optional)
          </label>
          <input
            type="text"
            className="portal-input mt-1"
            placeholder="e.g. All machines sanitised & consumables refilled"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <FileUploadBlock
          label="Room Photo / Proof (Optional)"
          attachments={attachments}
          onChange={setAttachments}
        />

        <button
          type="submit"
          disabled={!checkedItems.length}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-500 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 disabled:opacity-50"
        >
          <ClipboardCheck className="h-4 w-4" /> Save Checklist Entry
        </button>
      </form>

      {selfLogs.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--glass-border)]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-muted)] text-[11px] uppercase text-[var(--ink-3)]">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Track</th>
                <th className="px-3 py-2">Room</th>
                <th className="px-3 py-2">Items</th>
                <th className="px-3 py-2">Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--glass-border)]">
              {selfLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-3 py-2 font-mono">{log.date}</td>
                  <td className="px-3 py-2">{CHECKLIST_TRACK_LABELS[log.track]}</td>
                  <td className="px-3 py-2">{log.roomName}</td>
                  <td className="px-3 py-2">{log.checkedItems.length} checked</td>
                  <td className="px-3 py-2">
                    {log.attachments.length ? `${log.attachments.length} file(s)` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
