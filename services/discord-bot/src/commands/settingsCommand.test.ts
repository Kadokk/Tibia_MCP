import { describe, expect, it, vi } from 'vitest';
import { executeSettingsCommand } from './settingsCommand';

const fullSettings = {
  memoryEnabled: true,
  personalizeInGuilds: false,
  insightsDmEnabled: false,
  digestFrequency: 'off' as const
};

describe('executeSettingsCommand', () => {
  it('show: renders flags ephemerally', async () => {
    const settings = { getForUser: vi.fn().mockResolvedValue(fullSettings), upsert: vi.fn() };
    const interaction = { user: { id: 'u1' }, options: { getSubcommand: () => 'show', getString: vi.fn(), getBoolean: vi.fn() } };
    const r = await executeSettingsCommand({ interaction: interaction as never, settings: settings as never });
    expect(r?.ephemeral).toBe(true);
    expect(r?.content).toContain('memory');
    expect(r?.content).toContain('insights');
    expect(r?.content).toContain('digest');
  });

  it('set: patches exactly the chosen flag', async () => {
    const settings = { getForUser: vi.fn(), upsert: vi.fn().mockResolvedValue(undefined) };
    const interaction = { user: { id: 'u1' }, options: { getSubcommand: () => 'set', getString: vi.fn().mockReturnValue('memory'), getBoolean: vi.fn().mockReturnValue(false) } };
    const r = await executeSettingsCommand({ interaction: interaction as never, settings: settings as never });
    expect(settings.upsert).toHaveBeenCalledWith('u1', { memoryEnabled: false });
    expect(r?.content.toLowerCase()).toContain('memory');
  });

  it('set digest true maps to weekly', async () => {
    const settings = { getForUser: vi.fn(), upsert: vi.fn().mockResolvedValue(undefined) };
    const interaction = {
      user: { id: 'u1' },
      options: {
        getSubcommand: () => 'set',
        getString: vi.fn().mockReturnValue('digest'),
        getBoolean: vi.fn().mockReturnValue(true)
      }
    };
    await executeSettingsCommand({ interaction: interaction as never, settings: settings as never });
    expect(settings.upsert).toHaveBeenCalledWith('u1', { digestFrequency: 'weekly' });
  });
});
