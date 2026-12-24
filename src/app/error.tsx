'use client';

export default function GlobalPortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const safeMsg = String(error?.message || 'Unexpected error occurred.')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-white/10 p-6 text-center backdrop-blur-xl">
        <h2 className="text-lg font-bold">Something went wrong</h2>
        <p className="mt-2 text-xs text-slate-300">{safeMsg || 'Please reload and try again.'}</p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-5 cursor-pointer rounded-2xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
