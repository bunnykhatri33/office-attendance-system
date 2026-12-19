'use client';

import { motion } from 'motion/react';
import {
  CalendarCheck2,
  ClipboardCheck,
  FileBarChart2,
  Fingerprint,
  LayoutGrid,
} from 'lucide-react';
import type { LanguageCode, NavTabId } from '@/lib/types';
import { tr } from '@/lib/i18n';

interface ExpandPillNavProps {
  activeTab: NavTabId;
  onChange: (tab: NavTabId) => void;
  lang: LanguageCode;
  checklistBadge?: string;
}

const TAB_ITEMS: Array<{
  id: NavTabId;
  labelKey: string;
  Icon: typeof LayoutGrid;
}> = [
  { id: 'all', labelKey: 'navAll', Icon: LayoutGrid },
  { id: 'punch', labelKey: 'navPunch', Icon: Fingerprint },
  { id: 'leaves', labelKey: 'navLeaves', Icon: CalendarCheck2 },
  { id: 'checklist', labelKey: 'navChecklist', Icon: ClipboardCheck },
  { id: 'reports', labelKey: 'navReports', Icon: FileBarChart2 },
];

export function ExpandPillNav({
  activeTab,
  onChange,
  lang,
  checklistBadge,
}: ExpandPillNavProps) {
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3">
      <nav
        aria-label="Primary portal navigation"
        className="glass-surface-strong pointer-events-auto flex items-center gap-1 rounded-full p-1.5 shadow-2xl"
      >
        {TAB_ITEMS.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          const label = tr(lang, labelKey);
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-current={isActive ? 'page' : undefined}
              className="relative flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors focus:outline-none sm:text-sm"
              style={{
                color: isActive ? '#ffffff' : 'var(--ink-2)',
              }}
            >
              {isActive && (
                <motion.span
                  layoutId="expand-pill-active"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 shadow-lg shadow-indigo-500/30"
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Icon className="h-4 w-4 shrink-0" />
                <motion.span
                  initial={false}
                  animate={{
                    maxWidth: isActive ? 140 : 72,
                    opacity: 1,
                  }}
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="overflow-hidden whitespace-nowrap"
                >
                  {label}
                </motion.span>
                {id === 'checklist' && checklistBadge && (
                  <span
                    className={`relative z-10 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                      isActive
                        ? 'bg-white/25 text-white'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    }`}
                  >
                    {checklistBadge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
