import type { ChatInputCommandInteraction } from 'discord.js';
import type { AskResult } from '../agent/agentLoop';
import type { AccessLimitsService } from '../services/accessLimits';
import type { UsageRepository } from '../repositories/usageRepository';
import type { UserTierRepository } from '../repositories/userTierRepository';
import type { PlayerContextService } from '../services/playerContextService';
import type { CaptureRepository } from '../repositories/captureRepository';
import type { AskTurnRepository } from '../repositories/askTurnRepository';
import type { Tier } from '../services/tiers';
import { UPGRADE_CTA } from '../services/tiers';
import { AskService } from '../services/askService';

export type RateLimiter = { check(userId: string, now?: number): boolean };

/**
 * In-memory sliding-window rate limiter. Not distributed — one instance per bot
 * process is enough for the per-user abuse cap it guards.
 */
export function createRateLimiter(maxPerWindow = 3, windowMs = 60_000): RateLimiter {
  const hitsByUser = new Map<string, number[]>();
  return {
    check(userId: string, now: number = Date.now()): boolean {
      const cutoff = now - windowMs;
      const recent = (hitsByUser.get(userId) ?? []).filter((t) => t > cutoff);
      if (recent.length >= maxPerWindow) {
        hitsByUser.set(userId, recent);
        return false;
      }
      recent.push(now);
      hitsByUser.set(userId, recent);
      return true;
    }
  };
}

export type AskCommandDeps = {
  access: Pick<AccessLimitsService, 'canAskAi'>;
  usage: Pick<UsageRepository, 'aiQuestionsToday' | 'recordAiQuestion' | 'globalSpendTodayUsdMicros'>;
  tiers: Pick<UserTierRepository, 'getTier'>;
  context: Pick<PlayerContextService, 'buildUserContext'>;
  captures: Pick<CaptureRepository, 'append'>;
  askTurns?: Pick<AskTurnRepository, 'insert'>;
  ask: (question: string, askerName: string, userContext: string | null, userId: string, tier: Tier) => Promise<AskResult>;
  dailySpendCapUsdMicros: number;
};

function messageIdFromEditReply(msg: unknown): string | null {
  if (msg && typeof msg === 'object' && 'id' in msg && typeof (msg as { id: unknown }).id === 'string') {
    return (msg as { id: string }).id;
  }
  return null;
}

export async function executeAskCommand(
  input: AskCommandDeps & {
    interaction: ChatInputCommandInteraction;
    rateLimiter: RateLimiter;
  }
): Promise<null> {
  const { interaction } = input;
  const userId = interaction.user.id;
  const service = new AskService({
    access: input.access,
    usage: input.usage,
    tiers: input.tiers,
    context: input.context,
    captures: input.captures,
    askTurns: input.askTurns,
    ask: input.ask,
    dailySpendCapUsdMicros: input.dailySpendCapUsdMicros
  });

  if (!input.rateLimiter.check(userId)) {
    await interaction.reply({ content: 'You are asking a bit too fast — give it a minute and try again.', ephemeral: true });
    return null;
  }

  const tier = await input.tiers.getTier(userId);
  const used = await input.usage.aiQuestionsToday(userId);
  const decision = input.access.canAskAi({ tier, aiQuestionsUsedToday: used });
  if (decision.allowed === false) {
    await interaction.reply({ content: decision.reason, ephemeral: true });
    return null;
  }
  const spend = await input.usage.globalSpendTodayUsdMicros();
  if (spend >= input.dailySpendCapUsdMicros && tier === 'free') {
    await interaction.reply({
      content: `Today's free AI capacity is used up — try again tomorrow, or upgrade to premium.\n${UPGRADE_CTA}`,
      ephemeral: true
    });
    return null;
  }

  await interaction.deferReply();
  const question = interaction.options.getString('question', true);
  // Rate already checked; use passthrough so AskService does not double-count.
  const passthrough: RateLimiter = { check: () => true };
  const outcome = await service.run({
    userId,
    askerName: interaction.user.displayName ?? 'A player',
    question,
    inGuild: interaction.inGuild(),
    rateLimiter: passthrough
  });

  if (outcome.ok === false) {
    await interaction.editReply({ content: outcome.reason });
    return null;
  }

  const msg = await interaction.editReply({ content: outcome.text });
  const botMessageId = messageIdFromEditReply(msg);
  if (botMessageId) {
    await service
      .rememberTurn({
        botMessageId,
        discordUserId: userId,
        channelId: interaction.channelId,
        guildId: interaction.guildId,
        question: outcome.question,
        answerText: outcome.text
      })
      .catch((err) => console.error('ask turn remember failed', err));
  }
  return null;
}
