'use client';

import React, { useMemo, useState } from 'react';

interface PasswordStrengthBlockProps {
  onPasswordSelect?: (password: string) => void;
}

function evaluateStrength(pw: string) {
  const checks = {
    length: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    digit: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const label =
    score <= 1 ? 'Weak' : score <= 3 ? 'Fair' : score === 4 ? 'Strong' : 'Clinic-Grade';
  return { checks, score, label };
}

function generateStrongPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 0; i < 8; i++) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join('');
}

export function PasswordStrengthBlock({ onPasswordSelect }: PasswordStrengthBlockProps) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);

  const { checks, score, label } = useMemo(() => evaluateStrength(password), [password]);
  const pct = Math.round((score / 5) * 100);

  const handleSuggest = () => {
    const suggested = generateStrongPassword();
    setPassword(suggested);
    setVisible(true);
    onPasswordSelect?.(suggested);
  };

  return (
    <div className="glass-panel">
      <div className="panel-header">
        <h4>Password Strength &amp; Key Vault</h4>
        <span className="pill-badge">{password ? label : 'Meter + Suggest'}</span>
      </div>

      <div className="pw-input-row">
        <input
          type={visible ? 'text' : 'password'}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            onPasswordSelect?.(e.target.value);
          }}
          placeholder="Enter or generate staff password"
          className="glass-input"
        />
        <button type="button" className="btn-sm ghost" onClick={() => setVisible((v) => !v)}>
          {visible ? 'Hide' : 'Show'}
        </button>
        <button type="button" className="btn-sm primary" onClick={handleSuggest}>
          Suggest
        </button>
      </div>

      <div className="progress-track" style={{ marginTop: 10 }}>
        <div
          className={`progress-fill ${score >= 4 ? 'done' : score >= 2 ? 'uploading' : 'error'}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="pw-checks">
        <span className={checks.length ? 'ok' : ''}>10+ chars</span>
        <span className={checks.upper ? 'ok' : ''}>Uppercase</span>
        <span className={checks.lower ? 'ok' : ''}>Lowercase</span>
        <span className={checks.digit ? 'ok' : ''}>Number</span>
        <span className={checks.symbol ? 'ok' : ''}>Symbol</span>
      </div>
    </div>
  );
}
