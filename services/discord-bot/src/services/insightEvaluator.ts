import type { Tier } from './tiers';
import type { InsightRepository } from '../repositories/insightRepository';
import type { CharacterSnapshotRepository } from '../repositories/characterSnapshotRepository';
import type { LinkedCharacterRepository } from '../repositories/linkedCharacterRepository';
import type { QuestRepository } from '../repositories/questRepository';
import type { UserTierRepository } from '../repositories/userTierRepository';
import { isLevelMilestone, isoWeekKey } from './insightTemplates';

export type InsightUserSettings = {
  memoryEnabled: boolean;
  personalizeInGuilds: boolean;
  insightsDmEnabled: boolean;
  digestFrequency: 'off' | 'daily' | 'weekly';
};

function isPremium(tier: Tier): boolean {
  return tier === 'pro' || tier === 'admin' || tier === 'guild_pro';
}

/**
 * Enqueues insight_events from profile snapshot diffs + weekly digest schedule.
 * Does not send Discord messages (delivery is a separate step).
 */
export class InsightEvaluator {
  constructor(
    private readonly deps: {
      insights: Pick<
        InsightRepository,
        'insertIgnore' | 'getCursor' | 'setCursor' | 'listCandidateUserIds'
      >;
      snapshots: Pick<CharacterSnapshotRepository, 'listWithDiffAfter'>;
      links: Pick<LinkedCharacterRepository, 'listForUser'>;
      settings: {
        getForUser(userId: string): Promise<InsightUserSettings>;
      };
      tiers: Pick<UserTierRepository, 'getTier'>;
      quests: Pick<QuestRepository, 'listProgressForUser'>;
    }
  ) {}

  async tick(): Promise<void> {
    const users = await this.deps.insights.listCandidateUserIds();
    for (const userId of users) {
      try {
        await this.evaluateUser(userId);
      } catch (err) {
        console.error(`insight evaluate failed for ${userId}`, err);
      }
    }
  }

  async evaluateUser(discordUserId: string): Promise<void> {
    const settings = await this.deps.settings.getForUser(discordUserId);
    const tier = await this.deps.tiers.getTier(discordUserId);
    const premium = isPremium(tier);
    const cursor = await this.deps.insights.getCursor(discordUserId);

    const snaps = await this.deps.snapshots.listWithDiffAfter(discordUserId, cursor.last_snapshot_id);
    let maxSnapId = cursor.last_snapshot_id;
    const digestLines: string[] = [];

    for (const snap of snaps) {
      if (snap.id > maxSnapId) maxSnapId = snap.id;
      const diff = (snap.diff_json ?? {}) as Record<string, unknown>;
      const charName = snap.character_name;

      const level = diff.level as { from?: number; to?: number } | undefined;
      if (level && typeof level.from === 'number' && typeof level.to === 'number') {
        digestLines.push(`${charName}: level ${level.from} → ${level.to}`);
        if (premium && settings.insightsDmEnabled && isLevelMilestone(level.from, level.to)) {
          await this.deps.insights.insertIgnore({
            discordUserId,
            insightType: 'level_milestone',
            dedupeKey: `level_milestone:${snap.linked_character_id}:${level.to}`,
            payload: {
              characterName: charName,
              fromLevel: level.from,
              toLevel: level.to,
              linkId: snap.linked_character_id
            }
          });
        }
      }

      const newDeaths = diff.newDeaths;
      if (typeof newDeaths === 'number' && newDeaths > 0) {
        digestLines.push(`${charName}: ${newDeaths} new death(s)`);
        if (premium && settings.insightsDmEnabled) {
          await this.deps.insights.insertIgnore({
            discordUserId,
            insightType: 'death_review',
            dedupeKey: `death_review:${snap.linked_character_id}:${snap.id}`,
            payload: {
              characterName: charName,
              newDeaths,
              linkId: snap.linked_character_id,
              snapshotId: snap.id
            }
          });
        }
      }
    }

    // Weekly digest (free + premium) when opted in.
    let digestWeek: string | null | undefined = undefined;
    if (settings.digestFrequency === 'weekly') {
      const week = isoWeekKey();
      if (cursor.last_digest_week !== week) {
        const inserted = await this.deps.insights.insertIgnore({
          discordUserId,
          insightType: 'weekly_digest',
          dedupeKey: `weekly_digest:${discordUserId}:${week}`,
          payload: { lines: digestLines.slice(0, 12), week }
        });
        if (inserted || cursor.last_digest_week !== week) {
          digestWeek = week;
        }
      }
    }

    if (maxSnapId > cursor.last_snapshot_id || digestWeek) {
      await this.deps.insights.setCursor({
        discordUserId,
        lastSnapshotId: maxSnapId,
        lastDigestWeek: digestWeek
      });
    }
  }
}
