'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileBarChart2,
  Fingerprint,
  GripVertical,
  LayoutGrid,
  RotateCcw,
} from 'lucide-react';
import { tr } from '@/lib/i18n';
import type { LanguageCode, NavTabId } from '@/lib/types';

interface ExpandPillNavProps {
  activeTab: NavTabId;
  onChange: (tab: NavTabId) => void;
  lang: LanguageCode;
  checklistBadge?: string;
}

const NAV_POS_KEY = 'derma_portal_v1_nav_pos';
const NAV_EXPANDED_KEY = 'derma_portal_v1_nav_expanded';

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

function clampOffset(
  x: number,
  y: number,
  el: HTMLElement | null
): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const pad = 12;
  const w = el?.offsetWidth || 240;
  const h = el?.offsetHeight || 52;
  const maxX = Math.max(0, (window.innerWidth - w) / 2 - pad);
  const minY = -Math.max(0, window.innerHeight - h - 28);
  return {
    x: Math.round(Math.max(-maxX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(0, y))),
  };
}

export function ExpandPillNav({
  activeTab,
  onChange,
  lang,
  checklistBadge,
}: ExpandPillNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const dragMovedRef = useRef(false);
  const [expanded, setExpanded] = useState(false); // Compact by default
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  // Hydrate persisted position & expanded preference
  useEffect(() => {
    try {
      const savedExp = window.localStorage.getItem(NAV_EXPANDED_KEY);
      if (savedExp === 'true') setExpanded(true);

      const savedPos = window.localStorage.getItem(NAV_POS_KEY);
      if (savedPos) {
        const parsed = JSON.parse(savedPos) as { x?: number; y?: number };
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          setOffset(clampOffset(parsed.x, parsed.y, navRef.current));
        }
      }
    } catch {
      // ignore invalid storage
    }
  }, []);

  // Re-clamp on viewport resize or expand toggle
  useEffect(() => {
    const syncClamp = () => {
      setOffset((prev) => clampOffset(prev.x, prev.y, navRef.current));
    };
    const id = window.requestAnimationFrame(syncClamp);
    window.addEventListener('resize', syncClamp);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener('resize', syncClamp);
    };
  }, [expanded]);

  const toggleExpanded = () => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(NAV_EXPANDED_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const resetPosition = () => {
    setOffset({ x: 0, y: 0 });
    try {
      window.localStorage.removeItem(NAV_POS_KEY);
    } catch {
      // ignore
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = offset.x;
    const originY = offset.y;
    dragMovedRef.current = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragMovedRef.current && Math.hypot(dx, dy) > 5) {
        dragMovedRef.current = true;
        setDragging(true);
      }
      if (dragMovedRef.current) {
        const clamped = clampOffset(originX + dx, originY + dy, navRef.current);
        setOffset(clamped);
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragMovedRef.current) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const finalPos = clampOffset(originX + dx, originY + dy, navRef.current);
        setOffset(finalPos);
        try {
          window.localStorage.setItem(NAV_POS_KEY, JSON.stringify(finalPos));
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          dragMovedRef.current = false;
        }, 60);
      }
      setDragging(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isMoved = offset.x !== 0 || offset.y !== 0;
  const activeItem = TAB_ITEMS.find((t) => t.id === activeTab) || TAB_ITEMS[0];
  const ActiveIcon = activeItem.Icon;

  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3">
      <motion.nav
        ref={navRef}
        aria-label="Primary portal navigation"
        onPointerDown={handlePointerDown}
        animate={{
          x: offset.x,
          y: offset.y,
          scale: dragging ? 1.03 : 1,
        }}
        transition={
          dragging
            ? { type: 'tween', duration: 0 }
            : { type: 'spring', stiffness: 380, damping: 28 }
        }
        style={{ touchAction: 'none' }}
        className={`glass-surface-strong pointer-events-auto flex max-w-[calc(100vw-24px)] select-none items-center gap-1 rounded-full p-1.5 shadow-2xl ${
          dragging ? 'cursor-grabbing ring-2 ring-indigo-500/40' : 'cursor-grab'
        }`}
      >
        {/* Drag Handle */}
        <span
          title="Drag to reposition pill"
          aria-hidden="true"
          className="flex h-8 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)]"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </span>

        {/* Compact Mode: Active Tab Pill Only */}
        {!expanded ? (
          <button
            type="button"
            onClick={() => {
              if (dragMovedRef.current) return;
              toggleExpanded();
            }}
            aria-expanded={false}
            aria-label={`Current tab: ${tr(lang, activeItem.labelKey)}. Expand navigation`}
            className="flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/30"
          >
            <ActiveIcon className="h-4 w-4 shrink-0" />
            <span className="whitespace-nowrap">{tr(lang, activeItem.labelKey)}</span>
            {activeItem.id === 'checklist' && checklistBadge && (
              <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[9px] font-bold uppercase">
                {checklistBadge}
              </span>
            )}
          </button>
        ) : (
          /* Expanded Mode: All 5 Tabs */
          <AnimatePresence initial={false}>
            <motion.div
              key="expanded-tabs"
              initial={{ opacity: 0, width: 0 }}
              animate={{ opacity: 1, width: 'auto' }}
              exit={{ opacity: 0, width: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="flex items-center gap-0.5 overflow-x-auto"
            >
              {TAB_ITEMS.map(({ id, labelKey, Icon }) => {
                const isActive = activeTab === id;
                const label = tr(lang, labelKey);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (dragMovedRef.current) return;
                      onChange(id);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className="relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-2 text-xs font-semibold transition-colors focus:outline-none sm:px-3.5"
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
                      <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                      <span className="whitespace-nowrap">{label}</span>
                      {id === 'checklist' && checklistBadge && (
                        <span
                          className={`hidden rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider sm:inline-block ${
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
            </motion.div>
          </AnimatePresence>
        )}

        {/* Expand / Collapse Toggle */}
        <button
          type="button"
          onClick={() => {
            if (dragMovedRef.current) return;
            toggleExpanded();
          }}
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse navigation tabs' : 'Expand 5 navigation tabs'}
          title={expanded ? 'Compact pill' : 'Expand 5 tabs'}
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2.5 text-[11px] font-semibold text-[var(--ink)] transition hover:bg-indigo-500/15"
        >
          {!expanded && <span className="hidden sm:inline">Tabs</span>}
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>

        {/* Snap-back / Reset Position Button (shown when dragged) */}
        {isMoved && (
          <button
            type="button"
            onClick={() => {
              if (dragMovedRef.current) return;
              resetPosition();
            }}
            aria-label="Snap pill back to default bottom-center position"
            title="Snap back to center"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-amber-500/15 text-amber-700 transition hover:bg-amber-500/25 dark:text-amber-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </motion.nav>
    </div>
  );
}
