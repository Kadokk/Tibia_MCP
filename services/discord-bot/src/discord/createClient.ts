import {
  Client,
  GatewayIntentBits,
  Partials,
  type Interaction,
  type Message
} from 'discord.js';
import { createInteractionDispatcher, type InteractionDispatcher } from './interactionDispatcher';

type MinimalClient = {
  once(event: string, handler: (...args: unknown[]) => void): unknown;
  on(event: string, handler: (...args: unknown[]) => void): unknown;
  login(token: string): Promise<string>;
};

export function createDiscordClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.MessageContent // privileged — enable in Discord Developer Portal
    ],
    partials: [Partials.Channel] // required to receive DMs
  });
}

export async function startDiscordBot(input: {
  client: MinimalClient;
  token: string;
  dispatcher?: InteractionDispatcher;
  onMessageCreate?: (message: Message) => Promise<void>;
}): Promise<void> {
  const dispatcher = input.dispatcher ?? createInteractionDispatcher();

  input.client.once('ready', () => {
    console.log('TibiaEdge Discord bot ready');
  });
  input.client.on('interactionCreate', (interaction) => {
    void dispatcher(interaction as Interaction).catch((error: unknown) => {
      console.error('Failed to dispatch Discord interaction', error);
    });
  });
  if (input.onMessageCreate) {
    input.client.on('messageCreate', (message) => {
      void input.onMessageCreate!(message as Message).catch((error: unknown) => {
        console.error('Failed to handle messageCreate', error);
      });
    });
  }
  await input.client.login(input.token);
}
