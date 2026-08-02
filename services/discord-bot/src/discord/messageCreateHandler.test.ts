import { describe, expect, it, vi } from 'vitest';
import { createMessageCreateHandler } from './messageCreateHandler';

function msg(over: Record<string, unknown> = {}) {
  return {
    author: { bot: false, id: 'u1', displayName: 'Kad' },
    member: { displayName: 'Kad' },
    reference: { messageId: 'bot1' },
    content: 'what about level 100?',
    guildId: 'g1',
    channelId: 'c1',
    channel: { sendTyping: vi.fn().mockResolvedValue(undefined) },
    reply: vi.fn().mockResolvedValue({ id: 'bot2' }),
    ...over
  };
}

describe('createMessageCreateHandler', () => {
  it('ignores bots and non-replies', async () => {
    const askService = { run: vi.fn(), rememberTurn: vi.fn() };
    const handler = createMessageCreateHandler({
      askService: askService as never,
      askTurns: { findByBotMessageId: vi.fn() },
      rateLimiter: { check: () => true },
      ttlHours: 6
    });
    await handler(msg({ author: { bot: true, id: 'b' } }) as never);
    await handler(msg({ reference: undefined }) as never);
    expect(askService.run).not.toHaveBeenCalled();
  });

  it('runs ask with prior turn on valid reply', async () => {
    const askService = {
      run: vi.fn().mockResolvedValue({ ok: true, text: 'continued', question: 'what about level 100?' }),
      rememberTurn: vi.fn().mockResolvedValue(undefined)
    };
    const find = vi.fn().mockResolvedValue({
      bot_message_id: 'bot1',
      discord_user_id: 'u1',
      channel_id: 'c1',
      guild_id: 'g1',
      question: 'best armour?',
      answer_gist: 'magic plate',
      created_at: new Date().toISOString()
    });
    const m = msg();
    const handler = createMessageCreateHandler({
      askService: askService as never,
      askTurns: { findByBotMessageId: find },
      rateLimiter: { check: () => true },
      ttlHours: 6
    });
    await handler(m as never);
    expect(askService.run).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        priorTurn: { question: 'best armour?', answerGist: 'magic plate' }
      })
    );
    expect(m.reply).toHaveBeenCalledWith({ content: 'continued' });
    expect(askService.rememberTurn).toHaveBeenCalledWith(
      expect.objectContaining({ botMessageId: 'bot2' })
    );
  });

  it('ignores other users replying to someone else turn', async () => {
    const askService = { run: vi.fn(), rememberTurn: vi.fn() };
    const handler = createMessageCreateHandler({
      askService: askService as never,
      askTurns: {
        findByBotMessageId: vi.fn().mockResolvedValue({
          bot_message_id: 'bot1',
          discord_user_id: 'other',
          question: 'q',
          answer_gist: 'a',
          created_at: new Date().toISOString()
        })
      },
      rateLimiter: { check: () => true },
      ttlHours: 6
    });
    await handler(msg() as never);
    expect(askService.run).not.toHaveBeenCalled();
  });
});
