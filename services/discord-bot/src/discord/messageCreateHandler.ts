import type { Message } from 'discord.js';
import type { AskService } from '../services/askService';
import type { AskTurnRepository } from '../repositories/askTurnRepository';
import { isAskTurnFresh } from '../repositories/askTurnRepository';
import type { RateLimiter } from '../commands/askCommand';

export type MessageCreateHandlerDeps = {
  askService: AskService;
  askTurns: Pick<AskTurnRepository, 'findByBotMessageId'>;
  rateLimiter: RateLimiter;
  ttlHours: number;
};

/**
 * Reply-to-continue: when a user replies to a prior bot /ask answer, run AskService
 * with the prior turn injected into context.
 */
export function createMessageCreateHandler(deps: MessageCreateHandlerDeps) {
  return async (message: Message): Promise<void> => {
    try {
      if (message.author.bot) return;
      const refId = message.reference?.messageId;
      if (!refId) return;
      const content = message.content?.trim();
      if (!content) return;

      const turn = await deps.askTurns.findByBotMessageId(refId);
      if (!turn) return;
      if (turn.discord_user_id !== message.author.id) return;
      if (!isAskTurnFresh(turn.created_at, deps.ttlHours)) return;

      // Typing indicator optional — skip for channel type union safety
      const outcome = await deps.askService.run({
        userId: message.author.id,
        askerName: message.member?.displayName ?? message.author.displayName ?? 'A player',
        question: content,
        inGuild: Boolean(message.guildId),
        rateLimiter: deps.rateLimiter,
        priorTurn: { question: turn.question, answerGist: turn.answer_gist }
      });

      if (outcome.ok === false) {
        if (outcome.ephemeral) {
          await message.reply({ content: outcome.reason }).catch(() => undefined);
        } else {
          await message.reply({ content: outcome.reason }).catch(() => undefined);
        }
        return;
      }

      const replyMsg = await message.reply({ content: outcome.text });
      await deps.askService.rememberTurn({
        botMessageId: replyMsg.id,
        discordUserId: message.author.id,
        channelId: message.channelId,
        guildId: message.guildId,
        question: outcome.question,
        answerText: outcome.text
      });
    } catch (err) {
      console.error('messageCreate ask continue failed', err);
    }
  };
}
