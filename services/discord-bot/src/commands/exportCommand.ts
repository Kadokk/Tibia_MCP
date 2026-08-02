import { AttachmentBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { VaultExportService } from '../services/vaultExportService';
import type { UserTierRepository } from '../repositories/userTierRepository';
import { getTierLimits, UPGRADE_CTA } from '../services/tiers';

export async function executeExportCommand(input: {
  interaction: ChatInputCommandInteraction;
  tiers: Pick<UserTierRepository, 'getTier'>;
  vault: Pick<VaultExportService, 'buildZip'>;
}): Promise<null> {
  const userId = input.interaction.user.id;
  const sub = input.interaction.options.getSubcommand();
  if (sub !== 'vault') {
    await input.interaction.reply({ content: 'Unknown export type.', ephemeral: true });
    return null;
  }

  const tier = await input.tiers.getTier(userId);
  if (getTierLimits(tier).memoryFacts <= 0) {
    await input.interaction.reply({
      content: `Vault export is a premium feature.\n${UPGRADE_CTA}`,
      ephemeral: true
    });
    return null;
  }

  await input.interaction.deferReply({ ephemeral: true });
  try {
    const { buffer, filename } = await input.vault.buildZip(userId);
    const file = new AttachmentBuilder(buffer, { name: filename });
    await input.interaction.editReply({
      content: 'Your TibiaEdge vault export (Obsidian-friendly markdown zip).',
      files: [file]
    });
  } catch (err) {
    console.error('vault export failed', err);
    await input.interaction.editReply({
      content: 'Could not build your vault export — try again in a minute.'
    });
  }
  return null;
}
