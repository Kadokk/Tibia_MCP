import { describe, expect, it, vi } from 'vitest';
import { AskTurnRepository, isAskTurnFresh } from './askTurnRepository';
import type { DbClient } from '../db/client';

const fakeDb = (rows: unknown[] = []) => ({ query: vi.fn().mockResolvedValue(rows) });

describe('AskTurnRepository', () => {
  it('inserts a turn scoped fields', async () => {
    const db = fakeDb();
    await new AskTurnRepository(db as unknown as DbClient).insert({
      botMessageId: 'm1',
      discordUserId: 'u1',
      channelId: 'c1',
      guildId: 'g1',
      question: 'hi',
      answerGist: 'yo'
    });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('INSERT INTO ask_turns');
    expect(params).toEqual(['m1', 'u1', 'c1', 'g1', 'hi', 'yo']);
  });

  it('findByBotMessageId returns null when missing', async () => {
    const db = fakeDb([]);
    await expect(
      new AskTurnRepository(db as unknown as DbClient).findByBotMessageId('x')
    ).resolves.toBeNull();
  });

  it('deleteForUser scopes to user', async () => {
    const db = fakeDb();
    await new AskTurnRepository(db as unknown as DbClient).deleteForUser('u1');
    expect(db.query.mock.calls[0][1]).toEqual(['u1']);
  });
});

describe('isAskTurnFresh', () => {
  it('accepts turns within TTL', () => {
    const now = Date.parse('2026-08-01T12:00:00Z');
    expect(isAskTurnFresh('2026-08-01T10:00:00Z', 6, now)).toBe(true);
    expect(isAskTurnFresh('2026-07-31T12:00:00Z', 6, now)).toBe(false);
  });
});
