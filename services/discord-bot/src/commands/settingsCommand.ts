import type { ChatInputCommandInteraction } from 'discord.js';
import type { UserSettingsRepository } from '../repositories/userSettingsRepository';
import { createTextResponse, type CommandResponse } from './types';

const onOff = (b: boolean): string => (b ? 'on' : 'off');

export async function executeSettingsCommand(input: {
  interaction: Pick<ChatInputCommandInteraction, 'user'> & {
    options: Pick<ChatInputCommandInteraction['options'], 'getSubcommand' | 'getString' | 'getBoolean'>;
  };
  settings: Pick<UserSettingsRepository, 'getForUser' | 'upsert'>;
}): Promise<CommandResponse> {
  const userId = input.interaction.user.id;
  if (input.interaction.options.getSubcommand() === 'show') {
    const s = await input.settings.getForUser(userId);
    return createTextResponse(
      `Your TibiaEdge settings:\n` +
        `• **memory** (remember facts & personalize): ${onOff(s.memoryEnabled)}\n` +
        `• **personalize-in-guilds** (use your profile outside DMs): ${onOff(s.personalizeInGuilds)}\n` +
        `• **insights** (realtime milestone/death DMs, premium): ${onOff(s.insightsDmEnabled)}\n` +
        `• **digest** (weekly summary DM): **${s.digestFrequency}**\n\n` +
        `Change with \`/settings set\`. Enable DMs from server members so I can reach you.`,
      true
    );
  }
  const setting = input.interaction.options.getString('setting', true);
  const enabled = input.interaction.options.getBoolean('enabled', true);

  if (setting === 'memory') {
    await input.settings.upsert(userId, { memoryEnabled: enabled });
  } else if (setting === 'personalize-in-guilds') {
    await input.settings.upsert(userId, { personalizeInGuilds: enabled });
  } else if (setting === 'insights') {
    await input.settings.upsert(userId, { insightsDmEnabled: enabled });
  } else if (setting === 'digest') {
    await input.settings.upsert(userId, { digestFrequency: enabled ? 'weekly' : 'off' });
  } else {
    return createTextResponse(`Unknown setting **${setting}**.`, true);
  }

  const label =
    setting === 'digest' ? (enabled ? 'weekly' : 'off') : onOff(enabled);
  return createTextResponse(`Setting **${setting}** is now **${label}**.`, true);
}
