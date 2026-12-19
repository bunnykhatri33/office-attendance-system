'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Eye, EyeOff, Sparkles } from 'lucide-react';
import {
  estimatePasswordStrength,
  suggestStrongPassword,
} from '@/lib/attendance-engine';

interface PasswordStrengthBlockProps {
  value: string;
  onChange: (next: string) => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
}

const LEVEL_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#3b82f6',
  '#10b981',
] as const;

const RULE_ITEMS: Array<{ key: 'length' | 'case' | 'number' | 'symbol'; label: string }> = [
  { key: 'length', label: '8+ chars' },
  { key: 'case', label: 'Aa' },
  { key: 'number', label: '0–9' },
  { key: 'symbol', label: '#$@' },
];

export function PasswordStrengthBlock({
  value,
  onChange,
  label = 'Password',
  placeholder = 'Create a strong password',
  required = false,
}: PasswordStrengthBlockProps) {
  const [visible, setVisible] = useState(false);
  const strength = estimatePasswordStrength(value);
  const barColor = LEVEL_COLORS[strength.level];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-2)]">
          {label}
        </label>
        <button
          type="button"
          onClick={() => {
            onChange(suggestStrongPassword());
            setVisible(true);
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-indigo-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-500/20 dark:text-indigo-300"
        >
          <Sparkles className="h-3 w-3" /> Suggest strong
        </button>
      </div>

      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          className="portal-input pr-10 font-mono text-sm"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-2 flex cursor-pointer items-center px-1.5 text-[var(--ink-3)] hover:text-[var(--ink)]"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-2.5">
        <div className="flex items-center justify-between text-xs font-semibold">
          <span style={{ color: value ? barColor : 'var(--ink-3)' }}>
            {value ? strength.label : 'Enter password to check strength'}
          </span>
          <span className="text-[11px] font-normal text-[var(--ink-3)]">
            {value
              ? strength.common
                ? 'Common weak pattern'
                : `Crack time: ${strength.crack}`
              : 'Meter ready'}
          </span>
        </div>

        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <motion.div
            initial={false}
            animate={{
              width: `${Math.round(strength.fill * 100)}%`,
              backgroundColor: barColor,
            }}
            transition={{ type: 'spring', stiffness: 280, damping: 26 }}
            className="h-full rounded-full"
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {RULE_ITEMS.map(({ key, label: ruleLabel }) => {
            const met = strength.rules[key];
            return (
              <span
                key={key}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                  met
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-500/10 text-[var(--ink-3)]'
                }`}
              >
                <Check className={`h-3 w-3 ${met ? 'opacity-100' : 'opacity-30'}`} />
                {ruleLabel}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
