import type { DbClient } from '../db/client';

export type UserSettings = {
  memoryEnabled: boolean;
  personalizeInGuilds: boolean;
  insightsDmEnabled: boolean;
  digestFrequency: 'off' | 'daily' | 'weekly';
};

export class UserSettingsRepository {
  constructor(private readonly db: DbClient) {}

  async getForUser(discordUserId: string): Promise<UserSettings> {
    const rows = await this.db.query<{
      memory_enabled: boolean;
      personalize_in_guilds: boolean;
      insights_dm_enabled: boolean;
      digest_frequency: 'off' | 'daily' | 'weekly';
    }>(
      `SELECT memory_enabled, personalize_in_guilds, insights_dm_enabled, digest_frequency
       FROM user_settings WHERE discord_user_id = $1`,
      [discordUserId]
    );
    const row = rows[0];
    return {
      memoryEnabled: row?.memory_enabled ?? true,
      personalizeInGuilds: row?.personalize_in_guilds ?? true,
      insightsDmEnabled: row?.insights_dm_enabled ?? false,
      digestFrequency: row?.digest_frequency ?? 'off'
    };
  }

  async upsert(
    discordUserId: string,
    patch: {
      memoryEnabled?: boolean;
      personalizeInGuilds?: boolean;
      insightsDmEnabled?: boolean;
      digestFrequency?: 'off' | 'daily' | 'weekly';
    }
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO user_settings (
         discord_user_id, memory_enabled, personalize_in_guilds,
         insights_dm_enabled, digest_frequency, updated_at
       )
       VALUES (
         $1,
         COALESCE($2, TRUE),
         COALESCE($3, TRUE),
         COALESCE($4, FALSE),
         COALESCE($5, 'off'),
         now()
       )
       ON CONFLICT (discord_user_id) DO UPDATE SET
         memory_enabled = COALESCE($2, user_settings.memory_enabled),
         personalize_in_guilds = COALESCE($3, user_settings.personalize_in_guilds),
         insights_dm_enabled = COALESCE($4, user_settings.insights_dm_enabled),
         digest_frequency = COALESCE($5, user_settings.digest_frequency),
         updated_at = now()`,
      [
        discordUserId,
        patch.memoryEnabled ?? null,
        patch.personalizeInGuilds ?? null,
        patch.insightsDmEnabled ?? null,
        patch.digestFrequency ?? null
      ]
    );
  }
}
