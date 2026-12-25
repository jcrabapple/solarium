import React, { useRef } from 'react';

export interface FileUploadButtonProps {
  onFilesSelected: (files: File[]) => void;
  onBeforeOpen?: () => void;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
  id?: string;
  children: React.ReactNode;
}

export const FileUploadButton: React.FC<FileUploadButtonProps> = ({
  onFilesSelected,
  onBeforeOpen,
  accept,
  multiple = false,
  disabled = false,
  ariaLabel,
  title,
  className = 'btn btn-sm',
  style,
  id,
  children,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClick = () => {
    if (disabled) return;
    onBeforeOpen?.();
    inputRef.current?.click();
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.currentTarget.files ?? []);
    e.currentTarget.value = '';
    if (selected.length > 0) {
      onFilesSelected(selected);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleChange}
      />
      <button
        id={id}
        type="button"
        className={className}
        style={style}
        disabled={disabled}
        aria-label={ariaLabel}
        title={title}
        onClick={handleClick}
      >
        {children}
      </button>
    </>
  );
};
