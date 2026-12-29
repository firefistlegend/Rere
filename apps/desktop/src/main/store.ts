import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import type { Change, EntityName, MeetingDoc } from '@rere/core';
import { applyChange, boardOf, emptyDoc, ENTITY_NAMES, meetingOf } from '@rere/core';
import type { MeetingSummary } from '../shared/api.ts';

type ChangeRow = { id: string; meeting_id: string; entity: EntityName; entity_id: string; fields: string; at: string };

/**
 * Kho dữ liệu: chỉ ghi thêm thay đổi, không sửa thay đổi cũ. Cuộc họp được dựng lại bằng cách gộp các thay đổi,
 * nên lịch sử luôn còn, và việc nhận dữ liệu từ máy khác chỉ là ghi thêm những thay đổi chưa có.
 */
export class Store {
  private readonly db: Database.Database;
  private readonly cache = new Map<string, MeetingDoc>();

  constructor(path: string, key: string | null) {
    if (!existsSync(dirname(path))) mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    if (key) {
      this.db.pragma(`cipher='sqlcipher'`);
      this.db.pragma(`key="x'${key}'"`);
    }
    this.db.pragma('journal_mode = WAL');
    // Dòng vừa gõ phải còn nguyên kể cả khi máy tắt đột ngột.
    this.db.pragma('synchronous = FULL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS changes (
        id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, fields TEXT NOT NULL, at TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS changes_by_meeting ON changes (meeting_id, at);
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    `);
  }

  load(id: string): MeetingDoc | null {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const rows = this.db.prepare('SELECT * FROM changes WHERE meeting_id = ? ORDER BY at').all(id) as ChangeRow[];
    if (rows.length === 0) return null;
    const doc = rows.map(toChange).reduce(applyChange, emptyDoc(id));
    this.cache.set(id, doc);
    return doc;
  }

  /** Ghi các thay đổi chưa có. Trả về đúng những thay đổi vừa ghi. */
  append(changes: readonly Change[]): Change[] {
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO changes (id, meeting_id, entity, entity_id, fields, at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const fresh: Change[] = [];
    this.db.transaction(() => {
      for (const change of changes) {
        const clean = this.guard(check(change));
        const { changes: written } = insert.run(
          clean.id, clean.meetingId, clean.entity, clean.entityId, JSON.stringify(clean.set), clean.at,
        );
        if (written) fresh.push(clean);
      }
    })();
    for (const change of fresh) {
      const doc = this.cache.get(change.meetingId);
      if (doc) this.cache.set(change.meetingId, applyChange(doc, change));
    }
    return fresh;
  }

  /** Ghi chú gốc không bao giờ bị sửa chữ. */
  private guard(change: Change): Change {
    if (change.entity !== 'note' || !('text' in change.set)) return change;
    const known = this.load(change.meetingId)?.tables.note[change.entityId]?.value.text;
    if (known === undefined || known === change.set.text) return change;
    const { text: _, ...rest } = change.set;
    return { ...change, set: rest };
  }

  summaries(): MeetingSummary[] {
    const ids = this.db.prepare('SELECT DISTINCT meeting_id AS id FROM changes').all() as { id: string }[];
    return ids.flatMap(({ id }) => {
      const doc = this.load(id);
      if (!doc?.tables.meeting[id] || doc.tables.meeting[id].value.deleted) return [];
      const meeting = meetingOf(doc);
      const board = boardOf(doc);
      return [
        {
          id,
          kind: meeting.kind,
          title: meeting.title,
          outcome: meeting.outcome,
          scheduledFor: meeting.scheduledFor,
          createdAt: meeting.createdAt,
          startedAt: meeting.startedAt,
          endedAt: meeting.endedAt,
          open: board.open.length,
          closed: board.all.filter((view) => view.status === 'da_chot').length,
        },
      ];
    });
  }

  /** Xóa hẳn mọi nội dung của cuộc họp, chỉ giữ một dấu "đã xóa" để máy khác cũng xóa theo khi đồng bộ. */
  erase(id: string, tombstone: Change): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM changes WHERE meeting_id = ?').run(id);
      this.cache.delete(id);
      this.append([tombstone]);
    })();
    this.db.pragma('wal_checkpoint(TRUNCATE)');
    this.db.exec('VACUUM');
  }

  allChanges(): Change[] {
    return (this.db.prepare('SELECT * FROM changes ORDER BY at').all() as ChangeRow[]).map(toChange);
  }

  latestStamp(): string | null {
    return (this.db.prepare('SELECT MAX(at) AS at FROM changes').get() as { at: string | null }).at;
  }

  setting(name: string): string | null {
    return (this.db.prepare('SELECT value FROM settings WHERE name = ?').get(name) as { value: string } | undefined)?.value ?? null;
  }

  setSetting(name: string, value: string): void {
    this.db.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, value);
  }

  close(): void {
    this.db.close();
  }
}

function toChange(row: ChangeRow): Change {
  return { id: row.id, meetingId: row.meeting_id, entity: row.entity, entityId: row.entity_id, set: JSON.parse(row.fields) as Change['set'], at: row.at };
}

const STAMP = /^\d{13}-\d{5}-.{1,80}$/;

/** Dữ liệu tới từ màn hình hoặc từ bản sao lưu, nên kiểm hình dạng trước khi ghi. */
export function check(change: Change): Change {
  const text = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 100;
  const ok =
    typeof change === 'object' && change !== null && text(change.id) && text(change.meetingId) && text(change.entityId) &&
    ENTITY_NAMES.includes(change.entity) && STAMP.test(change.at) &&
    typeof change.set === 'object' && change.set !== null && !Array.isArray(change.set);
  if (!ok) throw new Error('Thay đổi không đúng khuôn');
  return { id: change.id, meetingId: change.meetingId, entity: change.entity, entityId: change.entityId, set: change.set, at: change.at };
}
