import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { ComposerUploadItem } from '../state/useComposerMediaUpload';
import '../styles/features/composer.css';

export interface ComposerUploadItemRowProps {
  item: ComposerUploadItem;
  compact?: boolean;
  onCancel: (tempId: string) => void;
  onRetry: (tempId: string) => void;
  onRemove: (tempId: string) => void;
}

export const ComposerUploadItemRow: React.FC<ComposerUploadItemRowProps> = ({
  item,
  compact = false,
  onCancel,
  onRetry,
  onRemove,
}) => {
  const isFailed = item.status === 'failed';
  const isUploading = item.status === 'uploading';

  if (isFailed) {
    const detail = item.error || 'Media upload failed';
    return (
      <div
        role="alert"
        aria-label={`Upload failed for ${item.filename}: ${detail}`}
        data-upload-status="failed"
        className={`composer-upload-card is-failed${compact ? ' is-compact' : ''}`}
      >
        <div className="composer-upload-card-main">
          <div className="composer-upload-thumb is-failed" aria-hidden="true">
            <AlertTriangle size={compact ? 15 : 18} />
          </div>
          <div className="composer-upload-meta">
            <div className="composer-upload-filename">{item.filename}</div>
            <div className="composer-upload-status is-error">Upload failed: {detail}</div>
          </div>
        </div>
        <div className="composer-upload-actions">
          <button
            type="button"
            className="btn btn-sm composer-upload-retry-btn"
            aria-label={`Retry upload ${item.filename}`}
            onClick={() => onRetry(item.tempId)}
          >
            Retry
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm composer-upload-remove-btn"
            aria-label={`Remove failed upload ${item.filename}`}
            onClick={() => onRemove(item.tempId)}
          >
            Remove
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={`${isUploading ? 'Uploading' : 'Queued'} ${item.filename}`}
      data-upload-status={item.status}
      className={`composer-upload-card is-pending${compact ? ' is-compact' : ''}`}
    >
      <div className="composer-upload-card-main">
        <div className="composer-upload-thumb is-pending" aria-hidden="true">
          <Loader2
            size={compact ? 15 : 18}
            className={isUploading ? 'spin-icon' : undefined}
            style={!isUploading ? { opacity: 0.55 } : undefined}
          />
        </div>
        <div className="composer-upload-meta">
          <div className="composer-upload-filename">{item.filename}</div>
          <div className="composer-upload-status">
            {isUploading ? 'Uploading…' : 'Queued for upload…'}
          </div>
        </div>
      </div>
      <div className="composer-upload-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm composer-upload-cancel-btn"
          aria-label={`Cancel upload ${item.filename}`}
          onClick={() => onCancel(item.tempId)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};
