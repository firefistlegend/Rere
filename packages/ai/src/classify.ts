import type { Classification, Sorter } from '@rere/core';
import { NOTE_KINDS, words } from '@rere/core';
import type { ClassifyInput } from './input.ts';
import type { Prompted } from './prompt.ts';
import { promptFor } from './prompt.ts';
import { classifyByRules, clearKind, complete, targetOf } from './rules.ts';

/**
 * Model chạy trên máy. Trả về JSON thô theo khuôn, hoặc ném lỗi.
 * Đồng hồ `timeoutMs` chỉ chạy khi tới lượt câu hỏi này, vì gõ nhanh thì các dòng phải xếp hàng.
 */
export interface Engine {
  ask(prompt: Pick<Prompted, 'user' | 'schema'>, timeoutMs: number): Promise<unknown>;
}

export class EngineTimeout extends Error {
  override name = 'EngineTimeout';
}

export interface Sorted {
  result: Classification;
  by: Sorter;
  /** Vì sao AI không cho kết quả, để hiện trong phần cài đặt. */
  failure?: 'qua_gio' | 'sai_khuon' | 'loi';
}

export const AI_TIMEOUT_MS = 10_000;

/**
 * Xếp một dòng: ký hiệu tắt trước, rồi tới AI, cuối cùng là quy tắc khi máy không có AI.
 * AI trả sai khuôn hoặc quá 10 giây thì dòng vào nhóm "Cần xếp".
 */
export async function classify(input: ClassifyInput, engine: Engine | null, today: Date, timeoutMs = AI_TIMEOUT_MS): Promise<Sorted> {
  const { facts } = input;
  if (facts.kind) {
    const itemId = targetOf(input, facts.kind);
    if (itemId !== 'khong_chac' || !engine) return { result: complete(input, facts.kind, itemId, today), by: 'shorthand' };
  }
  if (!engine) return { result: classifyByRules(input, today), by: 'rule' };

  const known = clearKind(input, today);
  // Câu hỏi rõ ràng thì chỉ cần xem đã có mục nào hỏi điều đó chưa, không phải chờ AI.
  if (known === 'cau_hoi') return { result: complete(input, known, targetOf(input, known), today), by: 'rule' };

  const prompt = promptFor(input, known);
  const unsure = (failure: Sorted['failure']): Sorted => ({
    result: complete(input, known ?? 'ghi_chu', 'khong_chac', today),
    by: 'ai',
    failure,
  });
  let raw: unknown;
  try {
    raw = await engine.ask(prompt, timeoutMs);
  } catch (error) {
    return unsure(error instanceof Error && error.name === 'EngineTimeout' ? 'qua_gio' : 'loi');
  }
  const answer = prompt.read(raw);
  if (!answer || !NOTE_KINDS.includes(answer.kind)) return unsure('sai_khuon');
  const { kind, topicId, personId } = answer;
  // Ghi chú thường không cần mục. Câu trả lời mà AI nói "mục mới" thì chưa rõ trả lời cho mục nào.
  let itemId = answer.itemId;
  if (kind === 'ghi_chu') itemId = 'moi';
  else if (itemId === 'moi' && (kind === 'cau_tra_loi' || kind === 'de_nghi_chot')) itemId = 'khong_chac';
  // Model nhỏ hay gán bừa người nói: chỉ nhận khi tên người đó có thật trong dòng.
  const person = input.people.find((entry) => entry.id === personId);
  const named = !!person && words(input.line).includes(words(person.name).at(-1) ?? '');
  return { result: complete(input, kind, itemId, today, topicId, named ? personId : null), by: facts.kind ? 'shorthand' : 'ai' };
}
