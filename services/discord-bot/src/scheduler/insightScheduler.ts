import type { InsightEvaluator } from '../services/insightEvaluator';
import type { InsightDeliveryService } from '../services/insightDeliveryService';
import type { InsightDiscordClient } from '../services/insightDeliveryService';

export type InsightSchedulerHandle = { stop(): void };

export function startInsightScheduler(
  evaluator: Pick<InsightEvaluator, 'tick'>,
  delivery: Pick<InsightDeliveryService, 'deliverPending'>,
  opts: { tickMs: number; enabled: boolean; client: InsightDiscordClient }
): InsightSchedulerHandle {
  if (!opts.enabled) {
    return { stop() { /* nothing scheduled */ } };
  }

  const run = async () => {
    try {
      await evaluator.tick();
    } catch (err) {
      console.error('insight evaluate tick failed', err);
    }
    try {
      await delivery.deliverPending(opts.client);
    } catch (err) {
      console.error('insight deliver tick failed', err);
    }
  };

  const kick = setTimeout(run, 5_000); // small delay after boot
  const interval = setInterval(run, opts.tickMs);
  return {
    stop() {
      clearTimeout(kick);
      clearInterval(interval);
    }
  };
}
