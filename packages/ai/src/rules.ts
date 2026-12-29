import type { Classification, NoteKind } from '@rere/core';
import { findDue, fold, keywords, readTask, similarity } from '@rere/core';
import type { ClassifyInput, InputItem } from './input.ts';
import { openItems } from './input.ts';

const QUESTION =
  /\?\s*$|\b(?:bao nhieu|may (?:nguoi|ngay|cai|tuan)|khi nao|bao gio|luc nao|o dau|the nao|ra sao|tai sao|vi sao|sao lai|la gi|lam gi|cai nao|ben nao|ngay nao|ai (?:se|la|lam|duyet|phu trach|chiu|lo|dung))\b|\b(?:khong|ko|k|chua|hong) (?:nhi|vay|ta|a|ha)?\s*$|\bhay (?:khong|ko|chua)\b/;
const PROPOSE = /^(?:ok|oke|okay|okie|vay|the|roi|vay thi)?[\s,]*(?:chot|thong nhat|quyet|duyet)\b/;
const TASK_VERB =
  /^(?:se |phai |can |nho |giup |lo |phu trach )?(?:gui|lam|chuan bi|kiem tra|goi|lien he|hoi|cap nhat|soan|viet|dat|mua|tim|sua|review|check|follow|bao|nop|hoan thanh|len|tong hop|xac nhan|trao doi|hen|gap|test|deploy|book|theo doi|ra soat|bo sung|xin|trinh|doi|xem|lay|chay|thiet ke|tuyen|ky|thue|in|don|mo|dang)\b/;
const ISSUE =
  /\b(?:thieu|cham|tre|loi|vuong|ket|rui ro|khong kip|ko kip|khong du|ko du|chua co|chua xong|het hang|het tien|qua tai|mau thuan|nghi viec|delay|bug|sap|mat hang|bi hong|bi huy|vuot ngan sach|khong on|ko on|lo ngai|kho khan)\b/;

/**
 * Xếp dòng bằng quy tắc, dùng khi máy không chạy được model. Quy tắc cố ý dè dặt:
 * thiếu căn cứ thì trả 'khong_chac' để dòng vào nhóm "Cần xếp", thay vì đoán.
 */
export function classifyByRules(input: ClassifyInput, today: Date): Classification {
  const { facts } = input;
  const kind = facts.kind ?? guessKind(input, today);
  return complete(input, kind, targetOf(input, kind), today);
}

/** Ghép loại và mục liên quan với những gì đọc được chắc chắn từ dòng: người nói, người phụ trách, hạn. */
export function complete(input: ClassifyInput, kind: NoteKind, itemId: Classification['itemId'], today: Date, topicId = input.currentTopicId, speakerId: string | null = null): Classification {
  const { facts } = input;
  const task = kind === 'next_step' ? readTask(facts.text, input.people, today) : null;
  return {
    kind,
    itemId,
    topicId,
    speakerId: kind === 'next_step' ? null : (facts.speakerId ?? speakerId),
    ownerId: task ? (facts.ownerId ?? facts.speakerId ?? task.ownerId ?? speakerId) : null,
    due: task ? (facts.due ?? task.due) : null,
  };
}

/** Loại đọc được từ những dấu hiệu gần như chắc chắn. AI không được đổi loại này, chỉ chọn mục. */
export function clearKind(input: ClassifyInput, today: Date): NoteKind | null {
  const { facts } = input;
  if (facts.kind) return facts.kind;
  const text = fold(facts.text);
  if (QUESTION.test(text)) return 'cau_hoi';
  if (PROPOSE.test(text)) return 'de_nghi_chot';
  const task = readTask(facts.text, input.people, today);
  if ((task.ownerId || facts.ownerId) && TASK_VERB.test(fold(task.text))) return 'next_step';
  return null;
}

function guessKind(input: ClassifyInput, today: Date): NoteKind {
  const clear = clearKind(input, today);
  if (clear) return clear;
  const { facts } = input;
  const text = fold(facts.text);
  const body = fold(readTask(facts.text, input.people, today).text);
  if (!facts.speakerId && TASK_VERB.test(body) && findDue(facts.text, today)) return 'next_step';
  if (ISSUE.test(text) && !(facts.speakerId && bestMatch(input))) return 'van_de';
  if (facts.speakerId) return 'cau_tra_loi';
  if (/^\d/.test(text) && input.focusItemId) return 'cau_tra_loi';
  if (bestMatch(input)) return 'cau_tra_loi';
  return 'ghi_chu';
}

/** Mục mà dòng này nhắm tới, khi chỉ dựa vào mục đang chọn và từ khóa trùng nhau. */
export function targetOf(input: ClassifyInput, kind: NoteKind): Classification['itemId'] {
  const open = openItems(input);
  const focus = open.find((item) => item.id === input.focusItemId)?.id;
  switch (kind) {
    case 'cau_hoi':
    case 'van_de':
      return sameQuestion(input)?.id ?? 'moi';
    case 'next_step':
      return bestMatch(input)?.id ?? focus ?? 'moi';
    case 'cau_tra_loi': {
      if (input.facts.symbol) return focus ?? bestMatch(input)?.id ?? 'khong_chac';
      return bestMatch(input)?.id ?? focus ?? 'khong_chac';
    }
    case 'de_nghi_chot': {
      if (focus) return focus;
      const waiting = open.filter((item) => item.status === 'cho_chot' && item.topicId === input.currentTopicId);
      return bestMatch(input)?.id ?? (waiting.length === 1 ? waiting[0]!.id : 'khong_chac');
    }
    case 'ghi_chu':
      // Dòng không có dấu hiệu nào rõ ràng: để người dùng tự xếp.
      return input.facts.symbol ? 'moi' : 'khong_chac';
  }
}

/** Mục đã có, hỏi đúng điều dòng này hỏi. */
function sameQuestion(input: ClassifyInput): InputItem | null {
  const mine = new Set(keywords(input.facts.text));
  if (mine.size < 2) return null;
  return (
    openItems(input).find((item) => {
      const theirs = new Set(keywords(item.text));
      const shared = [...mine].filter((word) => theirs.has(word)).length;
      return shared / Math.max(mine.size, theirs.size) >= 0.75;
    }) ?? null
  );
}

/** Mục giống nhất, chỉ khi hơn hẳn mục đứng thứ hai. */
function bestMatch(input: ClassifyInput): InputItem | null {
  const scored = openItems(input)
    .map((item) => {
      const shared = keywords(input.facts.text).filter((word) => keywords(`${item.text} ${item.lastAnswer ?? ''}`).includes(word));
      const near = item.topicId === input.currentTopicId ? 0.1 : 0;
      return { item, shared: new Set(shared).size, score: similarity(input.facts.text, item.text) + near };
    })
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (!first || first.score < 0.5 || first.shared < 1) return null;
  if (second && first.score - second.score < 0.15) return null;
  return first.item;
}
