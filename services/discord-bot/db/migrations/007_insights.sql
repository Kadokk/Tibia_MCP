-- M3: personal insight outbox (separate from guild-oriented alert_rules).
CREATE TABLE IF NOT EXISTS insight_events (
  id BIGSERIAL PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  insight_type TEXT NOT NULL CHECK (insight_type IN (
    'level_milestone',
    'death_review',
    'quest_unlocked',
    'weekly_digest'
  )),
  dedupe_key TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  error_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  UNIQUE (discord_user_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS insight_events_pending_idx
  ON insight_events (status, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS insight_events_user_idx
  ON insight_events (discord_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS insight_cursors (
  discord_user_id TEXT PRIMARY KEY,
  last_snapshot_id BIGINT NOT NULL DEFAULT 0,
  last_digest_week TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
