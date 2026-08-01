import type { InsightType } from '../repositories/insightRepository';

const FOOTER = '\n— Manage: `/insights` · `/settings`';

export function renderInsight(type: InsightType, payload: Record<string, unknown>): string {
  switch (type) {
    case 'level_milestone': {
      const name = String(payload.characterName ?? 'Your character');
      const to = payload.toLevel ?? payload.to ?? '?';
      const from = payload.fromLevel ?? payload.from;
      const body =
        from !== undefined
          ? `**Level up — ${name}**\n${from} → **${to}**. Nice progress.`
          : `**Level milestone — ${name}**\nYou reached level **${to}**.`;
      return (body + FOOTER).slice(0, 1900);
    }
    case 'death_review': {
      const name = String(payload.characterName ?? 'Your character');
      const n = Number(payload.newDeaths ?? 1);
      const reason = payload.latestReason ? String(payload.latestReason) : null;
      const body =
        `**Death noted — ${name}**\n` +
        `${n} new death${n === 1 ? '' : 's'} on the public record` +
        (reason ? ` (latest: ${reason})` : '') +
        `. Want a hunt rethink? Try \`/ask\`.`;
      return (body + FOOTER).slice(0, 1900);
    }
    case 'quest_unlocked': {
      const name = String(payload.characterName ?? 'Your character');
      const quest = String(payload.questTitle ?? payload.questSlug ?? 'a quest');
      const body = `**Quest unlocked — ${name}**\n**${quest}** may now be in reach. Track it with \`/quest track\`.`;
      return (body + FOOTER).slice(0, 1900);
    }
    case 'weekly_digest': {
      const lines = Array.isArray(payload.lines) ? (payload.lines as string[]) : [];
      const body =
        `**Your weekly TibiaEdge digest**\n` +
        (lines.length ? lines.map((l) => `• ${l}`).join('\n') : '• Quiet week — no big public profile changes I saw.') +
        `\n\nAsk me anything with \`/ask\`.`;
      return (body + FOOTER).slice(0, 1900);
    }
    default:
      return ('TibiaEdge insight.' + FOOTER).slice(0, 1900);
  }
}

/** ISO week key YYYY-Www (UTC). */
export function isoWeekKey(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // Thursday in current week decides the year
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Milestone: cross a multiple of 50, or jump by >= 10 levels. */
export function isLevelMilestone(from: number, to: number): boolean {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return false;
  if (to - from >= 10) return true;
  const prevBucket = Math.floor(from / 50);
  const nextBucket = Math.floor(to / 50);
  return nextBucket > prevBucket && to >= 50;
}
