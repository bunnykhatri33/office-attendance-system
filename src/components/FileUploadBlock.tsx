'use client';

import React, { useRef, useState } from 'react';

export interface UploadQueueItem {
  id: string;
  name: string;
  sizeBytes: number;
  progress: number;
  status: 'uploading' | 'done' | 'error';
}

interface FileUploadBlockProps {
  title?: string;
  onFilesChange?: (files: UploadQueueItem[]) => void;
}

export function FileUploadBlock({
  title = 'Document & Proof Upload',
  onFilesChange,
}: FileUploadBlockProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<UploadQueueItem[]>([]);

  const simulateUpload = (id: string, shouldFailOnce = false) => {
    let pct = 0;
    const timer = setInterval(() => {
      pct = Math.min(100, pct + 25);
      setItems((prev) => {
        const next = prev.map((it) => {
          if (it.id !== id) return it;
          if (shouldFailOnce && pct >= 75) {
            clearInterval(timer);
            return { ...it, progress: 70, status: 'error' as const };
          }
          const status = pct >= 100 ? ('done' as const) : ('uploading' as const);
          return { ...it, progress: pct, status };
        });
        onFilesChange?.(next);
        return next;
      });
      if (pct >= 100) clearInterval(timer);
    }, 180);
  };

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: UploadQueueItem[] = Array.from(fileList).map((f, idx) => ({
      id: `${Date.now()}-${idx}-${f.name}`,
      name: f.name,
      sizeBytes: f.size,
      progress: 10,
      status: 'uploading',
    }));
    setItems((prev) => {
      const next = [...added, ...prev];
      onFilesChange?.(next);
      return next;
    });
    added.forEach((item) => simulateUpload(item.id, false));
  };

  const retryItem = (id: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, progress: 15, status: 'uploading' } : it))
    );
    simulateUpload(id, false);
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      onFilesChange?.(next);
      return next;
    });
  };

  return (
    <div className="glass-panel">
      <div className="panel-header">
        <h4>{title}</h4>
        <span className="pill-badge">Progress + Retry</span>
      </div>
      <div
        className="dropzone"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => handleFiles(e.target.files)}
        />
        <p className="dropzone-title">Drop clinic proofs / medical notes here, or click to browse</p>
        <p className="dropzone-sub">PDF, JPG, PNG supported • Instant queue tracking</p>
      </div>

      {items.length > 0 && (
        <ul className="upload-queue">
          {items.map((item) => (
            <li key={item.id} className="upload-item">
              <div className="upload-meta">
                <span className="upload-name">{item.name}</span>
                <span className="upload-pct">
                  {item.status === 'done'
                    ? 'Uploaded'
                    : item.status === 'error'
                      ? 'Failed'
                      : `${item.progress}%`}
                </span>
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${item.status}`}
                  style={{ width: `${item.progress}%` }}
                />
              </div>
              <div className="upload-actions">
                {item.status === 'error' && (
                  <button type="button" className="btn-xs" onClick={() => retryItem(item.id)}>
                    Retry
                  </button>
                )}
                <button type="button" className="btn-xs ghost" onClick={() => removeItem(item.id)}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
