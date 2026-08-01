import type { InsightRepository, InsightEventRow } from '../repositories/insightRepository';
import type { CaptureRepository } from '../repositories/captureRepository';
import type { UserTierRepository } from '../repositories/userTierRepository';
import type { InsightUserSettings } from './insightEvaluator';
import { renderInsight } from './insightTemplates';
import type { Tier } from './tiers';

export type DmUser = { send(payload: { content: string }): Promise<unknown> };

export type InsightDiscordClient = {
  users: { fetch(id: string): Promise<DmUser> };
};

function isPremium(tier: Tier): boolean {
  return tier === 'pro' || tier === 'admin' || tier === 'guild_pro';
}

export class InsightDeliveryService {
  constructor(
    private readonly deps: {
      insights: Pick<InsightRepository, 'listPending' | 'markSent' | 'markFailed' | 'markSkipped'>;
      captures: Pick<CaptureRepository, 'append'>;
      tiers: Pick<UserTierRepository, 'getTier'>;
      settings: { getForUser(userId: string): Promise<InsightUserSettings> };
    }
  ) {}

  async deliverPending(client: InsightDiscordClient, limit = 20): Promise<void> {
    const pending = await this.deps.insights.listPending(limit);
    for (const event of pending) {
      try {
        await this.deliverOne(client, event);
      } catch (err) {
        console.error(`insight deliver failed id=${event.id}`, err);
        await this.deps.insights.markFailed(event.id, String(err));
      }
    }
  }

  private async deliverOne(client: InsightDiscordClient, event: InsightEventRow): Promise<void> {
    const settings = await this.deps.settings.getForUser(event.discord_user_id);
    const tier = await this.deps.tiers.getTier(event.discord_user_id);

    if (event.insight_type === 'weekly_digest') {
      if (settings.digestFrequency === 'off') {
        await this.deps.insights.markSkipped(event.id, 'digest_off');
        return;
      }
    } else {
      if (!settings.insightsDmEnabled || !isPremium(tier)) {
        await this.deps.insights.markSkipped(event.id, 'realtime_not_allowed');
        return;
      }
    }

    const content = renderInsight(event.insight_type, event.payload_json ?? {});
    try {
      const user = await client.users.fetch(event.discord_user_id);
      await user.send({ content });
    } catch (err) {
      const msg = String(err);
      // DiscordAPIError codes often appear in the message; cannot DM is common.
      if (/50007|Cannot send messages to this user/i.test(msg)) {
        await this.deps.insights.markSkipped(event.id, 'cannot_dm');
        return;
      }
      throw err;
    }

    await this.deps.insights.markSent(event.id);
    await this.deps.captures
      .append({
        discordUserId: event.discord_user_id,
        kind: 'insight_sent',
        content: `${event.insight_type}: ${content.slice(0, 200)}`
      })
      .catch((e) => console.error('insight capture failed', e));
  }
}
