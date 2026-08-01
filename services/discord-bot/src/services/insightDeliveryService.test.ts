import { describe, expect, it, vi } from 'vitest';
import { InsightDeliveryService } from './insightDeliveryService';

const baseEvent = {
  id: 1,
  discord_user_id: 'u1',
  insight_type: 'level_milestone' as const,
  dedupe_key: 'k',
  payload_json: { characterName: 'Kadokk', toLevel: 100, fromLevel: 99 },
  status: 'pending' as const,
  error_text: null,
  created_at: '',
  sent_at: null
};

describe('InsightDeliveryService', () => {
  it('sends DM, marks sent, and captures', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const insights = {
      listPending: vi.fn().mockResolvedValue([baseEvent]),
      markSent: vi.fn(),
      markFailed: vi.fn(),
      markSkipped: vi.fn()
    };
    const captures = { append: vi.fn().mockResolvedValue(undefined) };
    const svc = new InsightDeliveryService({
      insights,
      captures,
      tiers: { getTier: vi.fn().mockResolvedValue('pro') },
      settings: {
        getForUser: vi.fn().mockResolvedValue({
          memoryEnabled: true,
          personalizeInGuilds: true,
          insightsDmEnabled: true,
          digestFrequency: 'weekly'
        })
      }
    });
    await svc.deliverPending({ users: { fetch: vi.fn().mockResolvedValue({ send }) } });
    expect(send).toHaveBeenCalled();
    expect(insights.markSent).toHaveBeenCalledWith(1);
    expect(captures.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'insight_sent', discordUserId: 'u1' })
    );
  });

  it('skips realtime when free tier', async () => {
    const insights = {
      listPending: vi.fn().mockResolvedValue([baseEvent]),
      markSent: vi.fn(),
      markFailed: vi.fn(),
      markSkipped: vi.fn()
    };
    const svc = new InsightDeliveryService({
      insights,
      captures: { append: vi.fn() },
      tiers: { getTier: vi.fn().mockResolvedValue('free') },
      settings: {
        getForUser: vi.fn().mockResolvedValue({
          memoryEnabled: true,
          personalizeInGuilds: true,
          insightsDmEnabled: true,
          digestFrequency: 'weekly'
        })
      }
    });
    await svc.deliverPending({ users: { fetch: vi.fn() } });
    expect(insights.markSkipped).toHaveBeenCalledWith(1, 'realtime_not_allowed');
    expect(insights.markSent).not.toHaveBeenCalled();
  });
});
