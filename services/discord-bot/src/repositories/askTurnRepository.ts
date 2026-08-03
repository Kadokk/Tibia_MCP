import type { DbClient } from '../db/client';

export type AskTurnRow = {
  bot_message_id: string;
  discord_user_id: string;
  channel_id: string;
  guild_id: string | null;
  question: string;
  answer_gist: string;
  created_at: string;
};

export class AskTurnRepository {
  constructor(private readonly db: DbClient) {}

  async insert(input: {
    botMessageId: string;
    discordUserId: string;
    channelId: string;
    guildId: string | null;
    question: string;
    answerGist: string;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO ask_turns (bot_message_id, discord_user_id, channel_id, guild_id, question, answer_gist)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (bot_message_id) DO UPDATE SET
         question = EXCLUDED.question,
         answer_gist = EXCLUDED.answer_gist,
         created_at = now()`,
      [
        input.botMessageId,
        input.discordUserId,
        input.channelId,
        input.guildId,
        input.question.slice(0, 2000),
        input.answerGist.slice(0, 500)
      ]
    );
  }

  async findByBotMessageId(botMessageId: string): Promise<AskTurnRow | null> {
    const rows = await this.db.query<AskTurnRow>(
      `SELECT bot_message_id, discord_user_id, channel_id, guild_id, question, answer_gist, created_at
       FROM ask_turns WHERE bot_message_id = $1`,
      [botMessageId]
    );
    return rows[0] ?? null;
  }

  async deleteForUser(discordUserId: string): Promise<void> {
    await this.db.query(`DELETE FROM ask_turns WHERE discord_user_id = $1`, [discordUserId]);
  }

  async deleteOlderThanHours(hours: number): Promise<number> {
    const rows = await this.db.query<{ bot_message_id: string }>(
      `DELETE FROM ask_turns
       WHERE created_at < now() - make_interval(hours => $1)
       RETURNING bot_message_id`,
      [hours]
    );
    return rows.length;
  }
}

/** True when the turn is still valid for continuation. */
export function isAskTurnFresh(createdAt: string | Date, ttlHours: number, now = Date.now()): boolean {
  const t = typeof createdAt === 'string' ? Date.parse(createdAt) : createdAt.getTime();
  if (!Number.isFinite(t)) return false;
  return now - t <= ttlHours * 3_600_000;
}
