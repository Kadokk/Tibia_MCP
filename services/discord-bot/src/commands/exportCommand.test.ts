import { describe, expect, it, vi } from 'vitest';
import { executeExportCommand } from './exportCommand';

describe('executeExportCommand', () => {
  it('rejects free tier ephemerally', async () => {
    const interaction = {
      user: { id: 'u1' },
      options: { getSubcommand: () => 'vault' },
      reply: vi.fn(),
      deferReply: vi.fn(),
      editReply: vi.fn()
    };
    await executeExportCommand({
      interaction: interaction as never,
      tiers: { getTier: vi.fn().mockResolvedValue('free') },
      vault: { buildZip: vi.fn() }
    });
    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ ephemeral: true }));
    expect(interaction.deferReply).not.toHaveBeenCalled();
  });

  it('defers and attaches zip for premium', async () => {
    const interaction = {
      user: { id: 'u1' },
      options: { getSubcommand: () => 'vault' },
      reply: vi.fn(),
      deferReply: vi.fn(),
      editReply: vi.fn()
    };
    const buildZip = vi.fn().mockResolvedValue({ buffer: Buffer.from('PK'), filename: 'tibiaedge-vault-2026-08-01.zip' });
    await executeExportCommand({
      interaction: interaction as never,
      tiers: { getTier: vi.fn().mockResolvedValue('pro') },
      vault: { buildZip }
    });
    expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
    expect(buildZip).toHaveBeenCalledWith('u1');
    expect(interaction.editReply).toHaveBeenCalledWith(
      expect.objectContaining({ files: expect.any(Array) })
    );
  });
});
