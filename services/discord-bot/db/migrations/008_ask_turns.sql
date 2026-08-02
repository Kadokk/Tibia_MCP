-- M4: map bot /ask reply message ids to short turns for reply-to-continue.
CREATE TABLE IF NOT EXISTS ask_turns (
  bot_message_id TEXT PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  guild_id TEXT,
  question TEXT NOT NULL,
  answer_gist TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ask_turns_user_created_idx
  ON ask_turns (discord_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ask_turns_created_idx
  ON ask_turns (created_at);
