import { describe, expect, it, vi } from 'vitest';
import { InsightRepository } from './insightRepository';
import type { DbClient } from '../db/client';

const fakeDb = (rows: unknown[] = []) => ({ query: vi.fn().mockResolvedValue(rows) });

describe('InsightRepository', () => {
  it('insertIgnore scopes to user and uses ON CONFLICT DO NOTHING', async () => {
    const db = fakeDb([{ id: 1 }]);
    const ok = await new InsightRepository(db as unknown as DbClient).insertIgnore({
      discordUserId: 'u1',
      insightType: 'level_milestone',
      dedupeKey: 'level_milestone:1:100',
      payload: { to: 100 }
    });
    expect(ok).toBe(true);
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('ON CONFLICT (discord_user_id, dedupe_key) DO NOTHING');
    expect(params[0]).toBe('u1');
  });

  it('insertIgnore returns false on conflict (empty returning)', async () => {
    const db = fakeDb([]);
    await expect(
      new InsightRepository(db as unknown as DbClient).insertIgnore({
        discordUserId: 'u1',
        insightType: 'weekly_digest',
        dedupeKey: 'weekly_digest:u1:2026-W01',
        payload: {}
      })
    ).resolves.toBe(false);
  });

  it('listPending only pending ordered by created_at', async () => {
    const db = fakeDb([]);
    await new InsightRepository(db as unknown as DbClient).listPending(10);
    const sql = db.query.mock.calls[0][0] as string;
    expect(sql).toContain("status = 'pending'");
    expect(sql).toContain('ORDER BY created_at ASC');
  });

  it('deleteAllForUser wipes events and cursors for one user', async () => {
    const db = fakeDb();
    await new InsightRepository(db as unknown as DbClient).deleteAllForUser('u1');
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('DELETE FROM insight_events');
    expect(sql).toContain('DELETE FROM insight_cursors');
    expect(params).toEqual(['u1']);
  });

  it('getCursor returns zeros when missing', async () => {
    const db = fakeDb([]);
    const c = await new InsightRepository(db as unknown as DbClient).getCursor('u1');
    expect(c).toEqual({ discord_user_id: 'u1', last_snapshot_id: 0, last_digest_week: null });
  });
});
