'use client';

interface SaasBrandMarkProps {
  className?: string;
}

export function SaasBrandMark({ className = 'h-10 w-10' }: SaasBrandMarkProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="saasBrandGrad" x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="55%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="url(#saasBrandGrad)" />
      <rect x="10" y="12" width="12" height="12" rx="3.5" fill="white" fillOpacity="0.92" />
      <rect x="26" y="12" width="12" height="12" rx="3.5" fill="white" fillOpacity="0.45" />
      <rect x="10" y="27" width="12" height="10" rx="3.5" fill="white" fillOpacity="0.45" />
      <path
        d="M27.5 32L30.5 35L36.5 28.5"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
