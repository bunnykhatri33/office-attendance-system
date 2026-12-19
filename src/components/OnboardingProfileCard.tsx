'use client';

import React, { useState } from 'react';
import { DESIGNATION_PRESETS, canActorIssueLetters } from '@/lib/rules';
import type { UserRole } from '@/db/schema';

interface OnboardingProfileCardProps {
  actorRole: UserRole;
  onOpenOfferLetter?: (draft: OnboardingDraft) => void;
  onOpenExperienceLetter?: (draft: OnboardingDraft) => void;
}

export interface OnboardingDraft {
  name: string;
  empCode: string;
  role: UserRole;
  designations: string[];
  joinDate: string;
  shiftStart: string;
  shiftEnd: string;
  monthlySalary: number;
}

export function OnboardingProfileCard({
  actorRole,
  onOpenOfferLetter,
  onOpenExperienceLetter,
}: OnboardingProfileCardProps) {
  const canPreview = canActorIssueLetters(actorRole);
  const [draft, setDraft] = useState<OnboardingDraft>({
    name: 'Dr. Sampoorna Clinic Staff',
    empCode: 'EMP-016',
    role: 'Staff',
    designations: ['Skin Therapist'],
    joinDate: '2026-12-01',
    shiftStart: '10:30',
    shiftEnd: '19:30',
    monthlySalary: 22000,
  });

  const toggleDesignation = (preset: string) => {
    setDraft((prev) => {
      const exists = prev.designations.includes(preset);
      const next = exists
        ? prev.designations.filter((d) => d !== preset)
        : [...prev.designations, preset];
      return { ...prev, designations: next.length ? next : [preset] };
    });
  };

  if (!canPreview) {
    return (
      <div className="glass-panel">
        <div className="panel-header">
          <h4>Staff Onboarding Profile Card</h4>
          <span className="pill-badge">Coordinator+ Only</span>
        </div>
        <p className="muted-text">
          Switch active preview role to Coordinator or higher to edit onboarding designations &amp;
          issue 1/1 A4 Offer / Experience Letters.
        </p>
      </div>
    );
  }

  return (
    <div className="glass-panel">
      <div className="panel-header">
        <h4>Staff Onboarding Profile Card</h4>
        <span className="pill-badge">Coordinator+ Live Preview</span>
      </div>

      <div className="onboarding-grid">
        <div className="onboarding-form">
          <label className="field-label">
            Employee Name
            <input
              className="glass-input"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="row-2">
            <label className="field-label">
              DOJ
              <input
                type="date"
                className="glass-input"
                value={draft.joinDate}
                onChange={(e) => setDraft({ ...draft, joinDate: e.target.value })}
              />
            </label>
            <label className="field-label">
              Monthly Salary (INR)
              <input
                type="number"
                className="glass-input"
                value={draft.monthlySalary}
                onChange={(e) => setDraft({ ...draft, monthlySalary: Number(e.target.value || 0) })}
              />
            </label>
          </div>
          <div className="field-label">
            13-Role / Designation Multi-Select
            <div className="chip-grid">
              {DESIGNATION_PRESETS.map((preset) => {
                const active = draft.designations.includes(preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    className={`role-chip ${active ? 'active' : ''}`}
                    onClick={() => toggleDesignation(preset)}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="profile-live-card">
          <div className="profile-avatar">{draft.name.slice(0, 2).toUpperCase()}</div>
          <h5>{draft.name || 'Unnamed Staff'}</h5>
          <p className="muted-text">
            {draft.empCode} • {draft.designations.join(' / ')}
          </p>
          <p className="muted-text">
            Shift: {draft.shiftStart} – {draft.shiftEnd} • DOJ: {draft.joinDate}
          </p>
          <p className="salary-highlight">INR {draft.monthlySalary.toLocaleString('en-IN')} / mo</p>
          <div className="row-2" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn-sm primary"
              onClick={() => onOpenOfferLetter?.(draft)}
            >
              1/1 A4 Offer
            </button>
            <button
              type="button"
              className="btn-sm ghost"
              onClick={() => onOpenExperienceLetter?.(draft)}
            >
              Experience Letter
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
