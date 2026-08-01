import { describe, expect, it } from 'vitest';
import { isLevelMilestone, isoWeekKey, renderInsight } from './insightTemplates';

describe('insightTemplates', () => {
  it('renders each type under Discord length', () => {
    for (const type of ['level_milestone', 'death_review', 'quest_unlocked', 'weekly_digest'] as const) {
      const text = renderInsight(type, {
        characterName: 'Kadokk',
        toLevel: 100,
        fromLevel: 99,
        newDeaths: 1,
        questTitle: 'The Postman Missions',
        lines: ['Level 99 → 100 on Kadokk']
      });
      expect(text.length).toBeGreaterThan(10);
      expect(text.length).toBeLessThanOrEqual(1900);
      expect(text).toContain('/settings');
    }
  });

  it('detects level milestones on 50-boundaries and big jumps', () => {
    expect(isLevelMilestone(99, 100)).toBe(true);
    expect(isLevelMilestone(100, 101)).toBe(false);
    expect(isLevelMilestone(40, 55)).toBe(true); // +15 jump
    expect(isLevelMilestone(10, 12)).toBe(false);
  });

  it('formats an iso week key', () => {
    expect(isoWeekKey(new Date('2026-08-01T12:00:00Z'))).toMatch(/^\d{4}-W\d{2}$/);
  });
});
