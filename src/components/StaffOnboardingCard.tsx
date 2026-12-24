'use client';

import { AnimatePresence, motion } from 'motion/react';
import { BadgeCheck, Calendar, Clock, Mail, Phone, Sparkles, UserCheck } from 'lucide-react';
import { buildStaffProfileCardSummary } from '@/lib/attendance-engine';
import type { Employee, Role } from '@/lib/types';

interface StaffOnboardingCardProps {
  draft: {
    empCode?: string;
    displayId?: string;
    email?: string;
    phone?: string;
    name?: string;
    role?: Role;
    department?: string;
    shiftStart?: string;
    shiftEnd?: string;
    weekOffDay?: string;
    joinDate?: string;
  };
  allEmployees: Employee[];
  modeLabel?: string;
}

export function StaffOnboardingCard({
  draft,
  allEmployees,
  modeLabel = 'DEMO',
}: StaffOnboardingCardProps) {
  const card = buildStaffProfileCardSummary(draft, allEmployees);

  return (
    <div className="glass-card relative overflow-hidden rounded-3xl p-0">
      {/* Cover banner inspired by signup-flow-web ProfileCard */}
      <div className="relative h-20 bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 px-4 pt-3">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)',
            backgroundSize: '14px 14px',
          }}
        />
        <div className="relative flex items-center justify-between">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
            <Sparkles className="h-3 w-3" /> Live Staff Card Preview
          </span>
          <span className="rounded-full bg-black/25 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
            {card.empCode}
          </span>
        </div>
      </div>

      {/* Avatar */}
      <div className="px-5 pb-5">
        <div className="-mt-9 flex items-end justify-between gap-3">
          <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-white bg-gradient-to-br from-indigo-500 to-pink-500 text-lg font-bold text-white shadow-lg dark:border-slate-900">
            <AnimatePresence mode="popLayout" initial={false}>
              {card.initials ? (
                <motion.span
                  key={card.initials}
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.7, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                >
                  {card.initials}
                </motion.span>
              ) : (
                <UserCheck className="h-6 w-6 opacity-80" />
              )}
            </AnimatePresence>
            {card.hasName && (
              <span className="absolute -right-1.5 -bottom-1.5 rounded-full bg-white p-0.5 shadow dark:bg-slate-900">
                <BadgeCheck className="h-4 w-4 text-emerald-500" />
              </span>
            )}
          </div>
          <span className="rounded-full bg-indigo-500/12 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            {card.role}
          </span>
        </div>

        {/* Name & Login ID */}
        <div className="mt-3">
          <div className="text-lg font-bold tracking-tight text-[var(--ink)]">
            {card.name}
          </div>
          <div className="font-mono text-xs text-[var(--ink-3)]">
            {card.displayId} • {card.shplEmpId}
          </div>
          {card.phone && (
            <div className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs text-emerald-600 dark:text-emerald-400">
              <Phone className="h-3 w-3" /> +{card.phone}
            </div>
          )}
          {card.email && (
            <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-indigo-600 dark:text-indigo-400">
              <Mail className="h-3 w-3" /> {card.email}
            </div>
          )}
        </div>

        {/* Multi-selected roles / departments */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {card.departments.map((dept) => (
            <span
              key={dept}
              className="rounded-full border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-2)]"
            >
              {dept}
            </span>
          ))}
        </div>

        {/* Meta grid */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[var(--glass-border)] pt-3 text-xs">
          <div className="flex items-center gap-2 text-[var(--ink-2)]">
            <Clock className="h-3.5 w-3.5 text-indigo-500" />
            <div>
              <div className="text-[10px] uppercase text-[var(--ink-3)]">Shift</div>
              <div className="font-mono font-semibold">{card.shiftLabel}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[var(--ink-2)]">
            <Calendar className="h-3.5 w-3.5 text-pink-500" />
            <div>
              <div className="text-[10px] uppercase text-[var(--ink-3)]">Week Off</div>
              <div className="font-semibold">{card.weekOffDay}</div>
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[var(--ink-3)]">Date of Joining</div>
            <div className="font-semibold text-[var(--ink-2)]">{card.joinDateFormatted}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[var(--ink-3)]">Portal Mode</div>
            <div className="font-semibold text-[var(--ink-2)]">{modeLabel}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
