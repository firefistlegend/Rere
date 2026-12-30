import type { CSSProperties } from 'react';
import { Icon } from './ui.tsx';

/**
 * Bình nước: chốt được bao nhiêu mục thì nước dâng bấy nhiêu, chốt hết thì đầy. Chỉ để liếc, con số luôn nằm ngay cạnh.
 */
export function Level({ done, total, large = false }: { done: number; total: number; large?: boolean }) {
  const full = total > 0 && done === total;
  // Đã chốt một mục thì phải thấy nước, còn một mục mở thì chưa được trông như đầy.
  const part = done === 0 ? 0 : full ? 1 : Math.min(0.82, Math.max(0.2, done / total));
  const state = total === 0 ? 'rong' : full ? 'day' : 'con';
  return (
    <span className={`binh ${state}${large ? ' lon' : ''}`} style={{ '--nuoc': part } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 96 40" preserveAspectRatio="none">
        <path d="M0 4q6-4 12 0t12 0 12 0 12 0 12 0 12 0 12 0 12 0V40H0z" />
      </svg>
      {full && <Icon name="check" />}
    </span>
  );
}

/** Mặt nước rung theo tiếng micro vừa thu: phẳng lặng là không nghe thấy gì. */
export function SoundWave({ level }: { level: number }) {
  const loud = Math.min(1, Math.sqrt(level) * 1.2);
  return (
    <span className="song" role="meter" aria-label="Độ to của tiếng vừa thu" aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(loud.toFixed(2))}>
      <svg viewBox="0 0 48 20" aria-hidden="true">
        <path style={{ transform: `scaleY(${Math.max(0.04, loud)})` }} d="M0 10c2-5 4-5 6 0s4 7 6 0 4-10 6 0 4 9 6 0 4-9 6 0 4 10 6 0 4-7 6 0 4 5 6 0" />
      </svg>
    </span>
  );
}
