'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ATTENDANCE_TRACKED_ROLES,
  getIstTodayYmd,
} from '@/lib/clinic-config';
import {
  formatCompactAmPm,
  formatShiftRange12h,
  getHolidayLabel,
  isScheduledWeekOffDate,
} from '@/lib/attendance-engine';
import { type GpsPayload, validateClinicGeofencePunch } from '@/lib/geofence';
import { tr } from '@/lib/i18n';
import type { LanguageCode, PortalState, SessionUser } from '@/lib/types';

interface PunchSectionProps {
  state: PortalState;
  sessionUser: SessionUser;
  lang: LanguageCode;
  onPunch: (action: 'CHECK_IN' | 'CHECK_OUT', gps: GpsPayload) => Promise<void> | void;
}

export function PunchSection({
  state,
  sessionUser,
  lang,
  onPunch,
}: PunchSectionProps) {
  const isTracked = ATTENDANCE_TRACKED_ROLES.includes(sessionUser.role);
  const activeDate = getIstTodayYmd();
  const empLower = sessionUser.id.toLowerCase();
  const todayRec = state.attendance.find(
    (a) => a.empId.toLowerCase() === empLower && a.date === activeDate
  );

  const [acquiring, setAcquiring] = useState(false);
  const [lastGpsInfo, setLastGpsInfo] = useState<string>('');

  const isHoliday = state.geofence.holidays.includes(activeDate);
  const isWo = isScheduledWeekOffDate(
    { weekOffDay: sessionUser.weekOffDay, joinDate: sessionUser.joinDate },
    activeDate
  );

  const acquireGpsAndPunch = async (action: 'CHECK_IN' | 'CHECK_OUT') => {
    if (!isTracked) return;
    const webdriver = typeof navigator !== 'undefined' && Boolean(navigator.webdriver);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLastGpsInfo('Geolocation unavailable — blocked by geofence check.');
      await onPunch(action, {
        lat: 0,
        lng: 0,
        accuracy_m: 0,
        gpsTimestamp: Date.now(),
        webdriver,
      });
      return;
    }

    setAcquiring(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setAcquiring(false);
        const gps: GpsPayload = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy_m: pos.coords.accuracy,
          gpsTimestamp: pos.timestamp || Date.now(),
          webdriver,
        };
        const check = validateClinicGeofencePunch(gps, state.geofence);
        setLastGpsInfo(
          `lat ${gps.lat.toFixed(5)}, lng ${gps.lng.toFixed(5)}, acc ${Math.round(gps.accuracy_m)}m • ${check.distanceMeters}m • zone_verified=${check.zone_verified}`
        );
        await onPunch(action, gps);
      },
      async (err) => {
        setAcquiring(false);
        setLastGpsInfo(`GPS denied/unavailable (${err.message}).`);
        await onPunch(action, {
          lat: 0,
          lng: 0,
          accuracy_m: 0,
          gpsTimestamp: Date.now(),
          webdriver,
        });
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  };

  return (
    <section className="glass-card rounded-3xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--ink)]">{tr(lang, 'punchTitle')}</h2>
          <p className="text-xs text-[var(--ink-3)]">{tr(lang, 'punchSub')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" /> Geofence Active ({state.geofence.allowedRadiusMeters}m)
          </span>
          <span className="rounded-full bg-indigo-500/12 px-3 py-1 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            {sessionUser.empCode}
          </span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                <MapPin className="h-4 w-4 text-pink-500" />
                {state.geofence.officeName}
              </div>
              <p className="mt-0.5 text-xs text-[var(--ink-3)]">{state.geofence.officeAddress}</p>
            </div>
            <div className="text-right text-xs">
              {isTracked ? (
                <>
                  <div className="font-semibold text-[var(--ink-2)]">
                    Shift: {formatShiftRange12h(sessionUser.shiftStart, sessionUser.shiftEnd)}
                  </div>
                  <div className="text-[var(--ink-3)]">
                    Week Off: {sessionUser.weekOffDay} • Date: {activeDate}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-semibold text-indigo-700 dark:text-indigo-300">
                    Exempt (No Punch Required)
                  </div>
                  <div className="text-[var(--ink-3)]">
                    {sessionUser.role} • Date: {activeDate}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            {isHoliday && (
              <span className="rounded-full bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
                NH • {getHolidayLabel(activeDate, state.geofence.holidayLabels)}
              </span>
            )}
            {isTracked && isWo && (
              <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                Scheduled Week Off ({sessionUser.weekOffDay})
              </span>
            )}
            {!isTracked ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" /> Exempt (No Punch Required)
              </span>
            ) : todayRec ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {todayRec.status} • In:{' '}
                {todayRec.checkIn ? formatCompactAmPm(todayRec.checkIn) : '—'} • Out:{' '}
                {todayRec.checkOut ? formatCompactAmPm(todayRec.checkOut) : 'Pending'} •{' '}
                {todayRec.zone_verified ? 'Zone Verified' : 'Unverified'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/15 px-3 py-1 text-xs font-semibold text-[var(--ink-2)]">
                <Clock className="h-3.5 w-3.5" /> Not punched for {activeDate} yet
              </span>
            )}
          </div>

          {isTracked ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                  <LocateFixed className="h-3.5 w-3.5" /> Live Device GPS • {state.geofence.allowedRadiusMeters}m Geofence Active
                </span>
              </div>

              {lastGpsInfo && (
                <div className="flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-1.5 font-mono text-[11px] text-[var(--ink-2)]">
                  {lastGpsInfo.includes('zone_verified=false') ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  )}
                  <span className="truncate">{lastGpsInfo}</span>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={acquiring}
                  onClick={() => acquireGpsAndPunch('CHECK_IN')}
                  className="cursor-pointer rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-60"
                >
                  {acquiring ? 'Acquiring GPS…' : tr(lang, 'checkInBtn')}
                </button>
                <button
                  type="button"
                  disabled={acquiring}
                  onClick={() => acquireGpsAndPunch('CHECK_OUT')}
                  className="cursor-pointer rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)] transition hover:border-indigo-400 disabled:opacity-60"
                >
                  {tr(lang, 'checkOutBtn')}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-indigo-500/10 px-3 py-2 text-xs text-indigo-700 dark:text-indigo-300">
              <Sparkles className="h-4 w-4 shrink-0" />
              Exempt (No Punch Required) — {sessionUser.role} accounts have executive overview access without daily check-in/check-out tracking.
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[var(--ink-2)]">
            Clinic Rules Summary
          </div>
          <ul className="mt-2.5 space-y-1.5 text-xs text-[var(--ink-2)]">
            <li>• Client + Server GPS check ({state.geofence.allowedRadiusMeters}m + polygon)</li>
            <li>• Grace Window: {state.geofence.gracePeriodMinutes}m (max 3/month)</li>
            <li>• Late &gt;15m auto-flags Half Day (HD)</li>
            <li>• Working Hours: P-only days + early-in/late-out</li>
            <li>• Pre-joining (Nil) &amp; dates &gt; {activeDate} stay blank</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
