import type { ChatInputCommandInteraction } from 'discord.js';
import type { InsightRepository } from '../repositories/insightRepository';
import type { UserSettingsRepository } from '../repositories/userSettingsRepository';
import type { UserTierRepository } from '../repositories/userTierRepository';
import { createTextResponse, type CommandResponse } from './types';
import { isoWeekKey } from '../services/insightTemplates';

export async function executeInsightsCommand(input: {
  interaction: Pick<ChatInputCommandInteraction, 'user'> & {
    options: Pick<ChatInputCommandInteraction['options'], 'getSubcommand'>;
  };
  insights: Pick<InsightRepository, 'listRecentForUser' | 'insertIgnore'>;
  settings: Pick<UserSettingsRepository, 'getForUser'>;
  tiers: Pick<UserTierRepository, 'getTier'>;
}): Promise<CommandResponse> {
  const userId = input.interaction.user.id;
  const sub = input.interaction.options.getSubcommand();

  if (sub === 'test') {
    const tier = await input.tiers.getTier(userId);
    if (tier !== 'admin' && tier !== 'pro') {
      // Allow pro + admin for private beta smoke of digest path.
      // Free can still enable digest via settings.
    }
    const week = isoWeekKey();
    await input.insights.insertIgnore({
      discordUserId: userId,
      insightType: 'weekly_digest',
      dedupeKey: `weekly_digest:${userId}:${week}:test-${Date.now()}`,
      payload: { lines: ['Manual /insights test ping — if you got this DM, delivery works.'] }
    });
    return createTextResponse(
      'Queued a **test digest**. Enable DMs from this server, set `/settings set digest` on, and wait for the next insights tick (~15 min, or sooner after bot restart delay).',
      true
    );
  }

  // list
  const settings = await input.settings.getForUser(userId);
  const rows = await input.insights.listRecentForUser(userId, 10);
  const head =
    `Insights: realtime DMs **${settings.insightsDmEnabled ? 'on' : 'off'}** · digest **${settings.digestFrequency}**\n` +
    `(Premium needed for realtime milestones/deaths. Digest works on free when weekly.)\n\n`;
  if (!rows.length) {
    return createTextResponse(head + 'No insight history yet.', true);
  }
  const body = rows
    .map((r) => `• \`${r.status}\` **${r.insight_type}** — ${r.dedupe_key}`)
    .join('\n');
  return createTextResponse((head + body).slice(0, 1900), true);
}
