'use client';

import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  formatUploadSize,
  validateUploadAttachmentFile,
} from '@/lib/attendance-engine';
import type { UploadedAttachment } from '@/lib/types';

interface QueueItem {
  id: string;
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  ext: string;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
  dataUrl?: string;
}

interface FileUploadBlockProps {
  label?: string;
  hint?: string;
  attachments: UploadedAttachment[];
  onChange: (next: UploadedAttachment[]) => void;
}

export function FileUploadBlock({
  label = 'Attach Proof / Document',
  hint = 'PNG, JPG, WEBP or PDF • max 5 MB • Progress & Retry supported',
  attachments,
  onChange,
}: FileUploadBlockProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [simulateFailNext, setSimulateFailNext] = useState(false);

  const syncDoneAttachments = (items: QueueItem[]) => {
    const done = items
      .filter((i) => i.status === 'done')
      .map((i) => ({
        id: i.id,
        name: i.name,
        sizeBytes: i.sizeBytes,
        sizeLabel: i.sizeLabel,
        ext: i.ext,
        dataUrl: i.dataUrl,
      }));
    onChange(done);
  };

  const runUploadSimulation = (item: QueueItem, shouldFail: boolean) => {
    let progress = 12;
    const timer = window.setInterval(() => {
      progress = Math.min(100, progress + (shouldFail ? 18 : 26));
      setQueue((prev) => {
        const next = prev.map((q) => {
          if (q.id !== item.id) return q;
          if (shouldFail && progress >= 55) {
            window.clearInterval(timer);
            return {
              ...q,
              progress: 55,
              status: 'error' as const,
              error: 'Upload interrupted — tap Retry to resume.',
            };
          }
          if (progress >= 100) {
            window.clearInterval(timer);
            return { ...q, progress: 100, status: 'done' as const, error: undefined };
          }
          return { ...q, progress, status: 'uploading' as const };
        });
        syncDoneAttachments(next);
        return next;
      });
    }, 110);
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || !files.length) return;
    const failFirst = simulateFailNext;
    if (simulateFailNext) setSimulateFailNext(false);

    Array.from(files).forEach((file, idx) => {
      const check = validateUploadAttachmentFile(file);
      const id = `UP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (!check.ok) {
        setQueue((prev) => [
          ...prev,
          {
            id,
            name: file.name,
            sizeBytes: file.size,
            sizeLabel: formatUploadSize(file.size),
            ext: '',
            progress: 0,
            status: 'error',
            error: check.error,
          },
        ]);
        return;
      }

      const item: QueueItem = {
        id,
        name: file.name,
        sizeBytes: file.size,
        sizeLabel: check.sizeLabel,
        ext: check.ext,
        progress: 8,
        status: 'uploading',
      };

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : undefined;
        setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, dataUrl } : q)));
      };
      if (file.type.startsWith('image/')) reader.readAsDataURL(file);

      setQueue((prev) => [...prev, item]);
      runUploadSimulation(item, failFirst && idx === 0);
    });
  };

  const retryItem = (id: string) => {
    const target = queue.find((q) => q.id === id);
    if (!target) return;
    // Only retry valid file types/sizes
    const valid = validateUploadAttachmentFile({ name: target.name, size: target.sizeBytes });
    if (!valid.ok) return;
    setQueue((prev) =>
      prev.map((q) =>
        q.id === id ? { ...q, status: 'uploading', progress: 15, error: undefined } : q
      )
    );
    runUploadSimulation({ ...target, status: 'uploading', progress: 15 }, false);
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const next = prev.filter((q) => q.id !== id);
      syncDoneAttachments(next);
      return next;
    });
  };

  // Sync external reset (e.g. after form submit clears attachments)
  const showExternalCleared = attachments.length === 0 && queue.every((q) => q.status === 'done');

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-2)]">
          {label}
        </span>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink-3)]">
          <input
            type="checkbox"
            checked={simulateFailNext}
            onChange={(e) => setSimulateFailNext(e.target.checked)}
            className="h-3.5 w-3.5 accent-indigo-600"
          />
          Simulate drop hiccup (test Retry)
        </label>
      </div>

      <motion.div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        animate={{
          scale: dragOver ? 1.01 : 1,
          borderColor: dragOver ? 'var(--accent)' : 'var(--glass-border)',
        }}
        className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-[var(--surface-muted)] px-4 py-5 text-center transition hover:border-indigo-400"
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,.pdf"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <motion.div
          animate={{ y: dragOver ? -3 : 0 }}
          className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/20 to-pink-500/20 text-indigo-600 dark:text-indigo-300"
        >
          <CloudUpload className="h-5 w-5" />
        </motion.div>
        <div className="text-sm font-semibold text-[var(--ink)]">
          Drop proof or click to browse
        </div>
        <div className="mt-0.5 text-xs text-[var(--ink-3)]">{hint}</div>
      </motion.div>

      {!showExternalCleared && queue.length > 0 && (
        <div className="space-y-2">
          <AnimatePresence initial={false}>
            {queue.map((item) => {
              const isImg = ['png', 'jpg', 'jpeg', 'webp'].includes(item.ext);
              const isValidRetry = validateUploadAttachmentFile({
                name: item.name,
                size: item.sizeBytes,
              }).ok;
              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                        {isImg ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--ink)]">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-[var(--ink-3)]">
                          {item.sizeLabel} •{' '}
                          {item.status === 'done'
                            ? 'Uploaded'
                            : item.status === 'error'
                            ? item.error
                            : `${item.progress}%`}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.status === 'done' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Ready
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                          <AlertTriangle className="h-3 w-3" /> Failed
                        </span>
                      )}
                      {item.status === 'error' && isValidRetry && (
                        <button
                          type="button"
                          onClick={() => retryItem(item.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="cursor-pointer rounded-lg p-1 text-[var(--ink-3)] hover:bg-rose-500/10 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {item.status !== 'done' && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${item.progress}%` }}
                        transition={{ duration: 0.2 }}
                        className={`h-full rounded-full ${
                          item.status === 'error'
                            ? 'bg-rose-500'
                            : 'bg-gradient-to-r from-indigo-500 to-pink-500'
                        }`}
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
