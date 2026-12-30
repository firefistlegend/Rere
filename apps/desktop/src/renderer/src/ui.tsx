import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { useGlass } from './glass.tsx';
import { dropToast, useDraft, useToasts } from './state.ts';

const PATHS = {
  plus: 'M8 3v10M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  up: 'M8 12V4M4.5 7.5L8 4l3.5 3.5',
  down: 'M8 4v8M4.5 8.5L8 12l3.5-3.5',
  back: 'M10 3L5 8l5 5',
  link: 'M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.500 9l1-1',
  file: 'M4 2.500h5l3 3v8H4zM9 2.500v3h3',
  gear: 'M8 5.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM8 1.500v2M8 12.500v2M1.500 8h2M12.500 8h2M3.400 3.400l1.400 1.400M11.200 11.200l1.400 1.400M3.400 12.600l1.400-1.400M11.200 4.800l1.400-1.400',
  check: 'M3.500 8.500l3 3 6-7',
  pin: 'M3 13V3h10v7H7l-4 3z',
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'chinh' | 'chot' | 'vien' | 'nhe' | 'nguy'; small?: boolean };

export function Button({ look = 'vien', small, className = '', ...rest }: ButtonProps) {
  return <button type="button" className={`nut ${look}${small ? ' nho' : ''} ${className}`} {...rest} />;
}

export function IconButton({ name, label, ...rest }: { name: keyof typeof PATHS; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="nut-icon" aria-label={label} title={label} {...rest}>
      <Icon name={name} />
    </button>
  );
}

interface FieldProps {
  value: string;
  onSave: (value: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  id?: string;
  onEnter?: () => void;
  autoFocus?: boolean;
}

export function TextField({ value, onSave, label, className = '', onEnter, ...rest }: FieldProps) {
  const draft = useDraft(value, onSave);
  return (
    <input
      type="text"
      className={`o ${className}`}
      aria-label={label}
      {...draft}
      {...rest}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.currentTarget.blur();
        onEnter?.();
      }}
    />
  );
}

/** Ô nhiều dòng, tự cao theo nội dung. */
export function TextBox({ value, onSave, label, className = '', ...rest }: FieldProps) {
  const draft = useDraft(value, onSave);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + 2}px`;
  }, [draft.value]);
  const { onEnter: _, ...attributes } = rest;
  return <textarea ref={ref} rows={1} className={`o ${className}`} aria-label={label} {...draft} {...attributes} />;
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useGlass(ref);
  return (
    <dialog
      ref={ref}
      className={`kinh hop${wide ? ' rong' : ''}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <IconButton name="close" label="Đóng" onClick={onClose} />
      </header>
      {children}
    </dialog>
  );
}

export function Toasts() {
  const rows = useToasts();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Mở lại mỗi khi có thông báo mới, để thông báo luôn nằm trên cả hộp thoại đang mở.
    if (box.current?.matches(':popover-open')) box.current.hidePopover();
    if (rows.length > 0) box.current?.showPopover();
  }, [rows]);
  return (
    <div ref={box} className="bao" popover="manual" role="status" aria-live="polite">
      {rows.map((row) => (
        <div key={row.id} className={`bao-dong ${row.tone}`}>
          <span>{row.text}</span>
          {row.action && (
            <button
              type="button"
              onClick={() => {
                row.action?.run();
                dropToast(row.id);
              }}
            >
              {row.action.label}
            </button>
          )}
          <IconButton name="close" label="Đóng thông báo" onClick={() => dropToast(row.id)} />
        </div>
      ))}
    </div>
  );
}
