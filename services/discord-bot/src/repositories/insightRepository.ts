import type { DbClient } from '../db/client';

export type InsightType = 'level_milestone' | 'death_review' | 'quest_unlocked' | 'weekly_digest';
export type InsightStatus = 'pending' | 'sent' | 'failed' | 'skipped';

export type InsightEventRow = {
  id: number;
  discord_user_id: string;
  insight_type: InsightType;
  dedupe_key: string;
  payload_json: Record<string, unknown>;
  status: InsightStatus;
  error_text: string | null;
  created_at: string;
  sent_at: string | null;
};

export type InsightCursor = {
  discord_user_id: string;
  last_snapshot_id: number;
  last_digest_week: string | null;
};

export class InsightRepository {
  constructor(private readonly db: DbClient) {}

  /** Insert if new; ON CONFLICT DO NOTHING. Returns true when a row was inserted. */
  async insertIgnore(input: {
    discordUserId: string;
    insightType: InsightType;
    dedupeKey: string;
    payload: Record<string, unknown>;
  }): Promise<boolean> {
    const rows = await this.db.query<{ id: number }>(
      `INSERT INTO insight_events (discord_user_id, insight_type, dedupe_key, payload_json)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (discord_user_id, dedupe_key) DO NOTHING
       RETURNING id`,
      [input.discordUserId, input.insightType, input.dedupeKey, JSON.stringify(input.payload)]
    );
    return rows.length > 0;
  }

  async listPending(limit: number): Promise<InsightEventRow[]> {
    return this.db.query(
      `SELECT id, discord_user_id, insight_type, dedupe_key, payload_json, status, error_text, created_at, sent_at
       FROM insight_events WHERE status = 'pending'
       ORDER BY created_at ASC LIMIT $1`,
      [limit]
    );
  }

  async markSent(id: number): Promise<void> {
    await this.db.query(
      `UPDATE insight_events SET status = 'sent', sent_at = now(), error_text = NULL WHERE id = $1`,
      [id]
    );
  }

  async markFailed(id: number, errorText: string): Promise<void> {
    await this.db.query(
      `UPDATE insight_events SET status = 'failed', error_text = $2 WHERE id = $1`,
      [id, errorText.slice(0, 500)]
    );
  }

  async markSkipped(id: number, reason: string): Promise<void> {
    await this.db.query(
      `UPDATE insight_events SET status = 'skipped', error_text = $2 WHERE id = $1`,
      [id, reason.slice(0, 500)]
    );
  }

  async listRecentForUser(discordUserId: string, limit: number): Promise<InsightEventRow[]> {
    return this.db.query(
      `SELECT id, discord_user_id, insight_type, dedupe_key, payload_json, status, error_text, created_at, sent_at
       FROM insight_events WHERE discord_user_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [discordUserId, limit]
    );
  }

  async getCursor(discordUserId: string): Promise<InsightCursor> {
    const rows = await this.db.query<InsightCursor>(
      `SELECT discord_user_id, last_snapshot_id, last_digest_week FROM insight_cursors WHERE discord_user_id = $1`,
      [discordUserId]
    );
    return (
      rows[0] ?? {
        discord_user_id: discordUserId,
        last_snapshot_id: 0,
        last_digest_week: null
      }
    );
  }

  async setCursor(input: {
    discordUserId: string;
    lastSnapshotId: number;
    lastDigestWeek?: string | null;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO insight_cursors (discord_user_id, last_snapshot_id, last_digest_week, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (discord_user_id) DO UPDATE SET
         last_snapshot_id = GREATEST(insight_cursors.last_snapshot_id, EXCLUDED.last_snapshot_id),
         last_digest_week = COALESCE(EXCLUDED.last_digest_week, insight_cursors.last_digest_week),
         updated_at = now()`,
      [input.discordUserId, input.lastSnapshotId, input.lastDigestWeek ?? null]
    );
  }

  async deleteAllForUser(discordUserId: string): Promise<void> {
    await this.db.query(
      `WITH del_events AS (DELETE FROM insight_events WHERE discord_user_id = $1)
       DELETE FROM insight_cursors WHERE discord_user_id = $1`,
      [discordUserId]
    );
  }

  /** Users with verified links (candidates for evaluation). */
  async listCandidateUserIds(): Promise<string[]> {
    const rows = await this.db.query<{ discord_user_id: string }>(
      `SELECT DISTINCT discord_user_id FROM linked_characters WHERE verified
       UNION
       SELECT discord_user_id FROM user_settings
         WHERE digest_frequency <> 'off' OR insights_dm_enabled`
    );
    return rows.map((r) => r.discord_user_id);
  }
}
