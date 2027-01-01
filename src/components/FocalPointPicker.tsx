import React, { useId, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import '../styles/features/composer.css';

export interface FocalPoint {
  x: number;
  y: number;
}

function clampAndRoundFocus(value: number): number {
  const clamped = Math.min(1, Math.max(-1, value));
  const rounded = Math.round(clamped * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export function pointerToMastodonFocus(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): FocalPoint {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const relX = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  const relY = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
  return {
    x: clampAndRoundFocus(relX * 2 - 1),
    y: clampAndRoundFocus(1 - relY * 2),
  };
}

export function focusToCssPercent(focus: FocalPoint | null): { left: number; top: number } {
  if (!focus) return { left: 50, top: 50 };
  return {
    left: Math.round(((focus.x + 1) / 2) * 100),
    top: Math.round(((1 - focus.y) / 2) * 100),
  };
}

export interface FocalPointPickerProps {
  previewUrl: string;
  focus: FocalPoint | null;
  label: string;
  onChange: (focus: FocalPoint | null) => void;
}

export const FocalPointPicker: React.FC<FocalPointPickerProps> = ({
  previewUrl,
  focus,
  label,
  onChange,
}) => {
  const draggingRef = useRef(false);
  const horizontalId = useId();
  const verticalId = useId();

  const x = focus?.x ?? 0;
  const y = focus?.y ?? 0;
  const pos = focusToCssPercent(focus);

  const updateFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onChange(pointerToMastodonFocus(e.clientX, e.clientY, rect));
  };

  return (
    <div className="focal-picker-panel" role="group" aria-label={label}>
      <div className="focal-picker-header">
        <span>
          Click, drag, or use sliders to set focal point{' '}
          <span style={{ color: 'var(--text-muted)' }}>
            ({x.toFixed(2)}, {y.toFixed(2)})
          </span>
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ padding: '2px 7px', fontSize: '0.75rem' }}
          onClick={() => onChange(null)}
        >
          <RotateCcw size={12} aria-hidden="true" />
          Reset center
        </button>
      </div>

      <div
        className="focal-picker-stage"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          updateFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromPointer(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      >
        <img src={previewUrl} alt="" draggable={false} />
        <span
          className="focal-picker-dot"
          style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
          aria-hidden="true"
        />
      </div>

      <div className="focal-picker-controls">
        <div className="focal-picker-slider-row">
          <label htmlFor={horizontalId} className="focal-picker-slider-label">
            Horizontal focal point
          </label>
          <input
            id={horizontalId}
            type="range"
            className="focal-picker-slider"
            min={-1}
            max={1}
            step={0.05}
            value={x}
            aria-valuetext={`${pos.left}% from left`}
            onChange={(e) => {
              const nextX = clampAndRoundFocus(Number(e.target.value));
              onChange({ x: nextX, y });
            }}
          />
          <span className="focal-picker-slider-value" aria-hidden="true">
            {pos.left}%
          </span>
        </div>

        <div className="focal-picker-slider-row">
          <label htmlFor={verticalId} className="focal-picker-slider-label">
            Vertical focal point
          </label>
          <input
            id={verticalId}
            type="range"
            className="focal-picker-slider"
            min={-1}
            max={1}
            step={0.05}
            value={y}
            aria-valuetext={`${pos.top}% from top`}
            onChange={(e) => {
              const nextY = clampAndRoundFocus(Number(e.target.value));
              onChange({ x, y: nextY });
            }}
          />
          <span className="focal-picker-slider-value" aria-hidden="true">
            {pos.top}%
          </span>
        </div>
      </div>
    </div>
  );
};
