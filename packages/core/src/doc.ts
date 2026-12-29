import type { Clock, Stamp } from './clock.ts';
import type { EntityName, Meeting, Tables } from './model.ts';
import { ENTITY_NAMES } from './model.ts';

/**
 * Một thay đổi: đặt lại vài ô của một dòng dữ liệu tại một mốc giờ.
 * Dữ liệu cuộc họp là kết quả của việc gộp mọi thay đổi, ô nào cũng lấy mốc mới nhất,
 * nên hai máy nhận cùng một tập thay đổi theo thứ tự bất kỳ vẫn ra cùng một cuộc họp.
 */
export interface Change {
  id: string;
  meetingId: string;
  entity: EntityName;
  entityId: string;
  set: Record<string, unknown>;
  at: Stamp;
}

export interface Row<T> {
  value: T;
  clocks: Record<string, Stamp>;
}

export type MeetingDoc = {
  id: string;
  tables: { [K in EntityName]: Record<string, Row<Tables[K]>> };
};

export function emptyDoc(id: string): MeetingDoc {
  return {
    id,
    tables: Object.fromEntries(ENTITY_NAMES.map((name) => [name, {}])) as MeetingDoc['tables'],
  };
}

export function applyChange(doc: MeetingDoc, change: Change): MeetingDoc {
  const table = doc.tables[change.entity] as unknown as Record<string, Row<Record<string, unknown>>>;
  const row = table[change.entityId];
  const value: Record<string, unknown> = row ? { ...row.value } : { id: change.entityId };
  const clocks: Record<string, Stamp> = row ? { ...row.clocks } : {};
  let touched = !row;
  for (const [field, next] of Object.entries(change.set)) {
    const seen = clocks[field];
    if (seen !== undefined && seen >= change.at) continue;
    value[field] = next;
    clocks[field] = change.at;
    touched = true;
  }
  if (!touched) return doc;
  return {
    ...doc,
    tables: { ...doc.tables, [change.entity]: { ...table, [change.entityId]: { value, clocks } } },
  };
}

export function applyChanges(doc: MeetingDoc, changes: readonly Change[]): MeetingDoc {
  return changes.reduce(applyChange, doc);
}

export function get<K extends EntityName>(doc: MeetingDoc, entity: K, id: string | null | undefined): Tables[K] | null {
  if (!id) return null;
  const row = doc.tables[entity][id] as Row<Tables[K]> | undefined;
  return row && !row.value.deleted ? row.value : null;
}

export function list<K extends EntityName>(doc: MeetingDoc, entity: K): Tables[K][] {
  const rows = Object.values(doc.tables[entity]) as Row<Tables[K]>[];
  return rows.map((row) => row.value).filter((value) => !value.deleted);
}

export function meetingOf(doc: MeetingDoc): Meeting {
  const row = doc.tables.meeting[doc.id];
  if (!row) throw new Error(`Không có cuộc họp ${doc.id}`);
  return row.value;
}

export function byOrder<T extends { order: number; id: string }>(a: T, b: T): number {
  return a.order - b.order || (a.id < b.id ? -1 : 1);
}

export function byAt<T extends { at: Stamp }>(a: T, b: T): number {
  return a.at < b.at ? -1 : a.at > b.at ? 1 : 0;
}

/** Nơi duy nhất tạo ra thay đổi. Mỗi thao tác trong actions.ts nhận một Editor. */
export class Editor {
  readonly changes: Change[] = [];

  constructor(
    public doc: MeetingDoc,
    readonly clock: Clock,
    readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  set<K extends EntityName>(entity: K, id: string, fields: Partial<Omit<Tables[K], 'id'>>): void {
    const change: Change = {
      id: this.newId(),
      meetingId: this.doc.id,
      entity,
      entityId: id,
      set: fields as Record<string, unknown>,
      at: this.clock.now(),
    };
    this.doc = applyChange(this.doc, change);
    this.changes.push(change);
  }

  create<K extends EntityName>(entity: K, fields: Omit<Tables[K], 'id' | 'deleted'>, id = this.newId()): string {
    this.set(entity, id, fields as unknown as Partial<Omit<Tables[K], 'id'>>);
    return id;
  }

  remove(entity: EntityName, id: string): void {
    this.set(entity, id, { deleted: true } as never);
  }
}
