import { describe, expect, it, vi } from 'vitest';
import { startInsightScheduler } from './insightScheduler';

describe('startInsightScheduler', () => {
  it('schedules nothing when disabled', () => {
    const tick = vi.fn();
    const deliverPending = vi.fn();
    const h = startInsightScheduler(
      { tick },
      { deliverPending },
      { tickMs: 1000, enabled: false, client: { users: { fetch: vi.fn() } } }
    );
    h.stop();
    expect(tick).not.toHaveBeenCalled();
    expect(deliverPending).not.toHaveBeenCalled();
  });

  it('swallows evaluator failures', async () => {
    vi.useFakeTimers();
    const tick = vi.fn().mockRejectedValue(new Error('boom'));
    const deliverPending = vi.fn().mockResolvedValue(undefined);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = startInsightScheduler(
      { tick },
      { deliverPending },
      { tickMs: 60_000, enabled: true, client: { users: { fetch: vi.fn() } } }
    );
    await vi.advanceTimersByTimeAsync(5_000);
    expect(tick).toHaveBeenCalled();
    expect(deliverPending).toHaveBeenCalled();
    h.stop();
    err.mockRestore();
    vi.useRealTimers();
  });
});
