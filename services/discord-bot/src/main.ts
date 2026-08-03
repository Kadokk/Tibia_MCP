import 'dotenv/config';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';
import { registerCommands } from './commands/registerCommands';
import { buildRegistry } from './commands/registry';
import { parseEnv } from './config/env';
import { createDbClient } from './db/client';
import { loadMigrations, runMigrations } from './db/migrationRunner';
import { runAsk, toAiTools } from './agent/agentLoop';
import { createAiClient } from './ai/client';
import { buildLoopToolDefs, createToolRouter } from './agent/localTools';
import { connectMcp } from './mcp/mcpClient';
import { startRefreshScheduler } from './scheduler/refreshScheduler';
import { startProfileSyncScheduler } from './scheduler/profileSyncScheduler';
import { startDistillScheduler } from './scheduler/distillScheduler';
import { startQuestImportScheduler } from './scheduler/questImportScheduler';
import { startCatalogImportScheduler } from './scheduler/catalogImportScheduler';
import { startTierSyncScheduler } from './scheduler/tierSyncScheduler';
import { startInsightScheduler } from './scheduler/insightScheduler';
import { EntitlementRepository } from './repositories/entitlementRepository';
import { TierSyncService, type StripeApi } from './services/tierSyncService';
import { createTibiaDataClient } from './sources/tibiaDataClient';
import { AccessLimitsService } from './services/accessLimits';
import { UsageRepository } from './repositories/usageRepository';
import { UserTierRepository } from './repositories/userTierRepository';
import { LinkedCharacterRepository } from './repositories/linkedCharacterRepository';
import { CharacterSnapshotRepository } from './repositories/characterSnapshotRepository';
import { CaptureRepository } from './repositories/captureRepository';
import { UserSettingsRepository } from './repositories/userSettingsRepository';
import { MemoryRepository } from './repositories/memoryRepository';
import { EntityRepository } from './repositories/entityRepository';
import { QuestRepository } from './repositories/questRepository';
import { WikiImportRunRepository } from './repositories/wikiImportRunRepository';
import { PlayerContextService } from './services/playerContextService';
import { DistillService } from './services/distillService';
import { LinkService } from './services/linkService';
import { ProfileSyncService } from './services/profileSyncService';
import { QuestEligibilityService } from './services/questEligibilityService';
import { QuestSeedService } from './services/questSeedService';
import { QUEST_LINE_LABEL_MAP } from './services/questLineLabelMap';
import { WikiQuestImporter, WIKI_USER_AGENT } from './importers/wikiQuestImporter';
import { WikiApiClient } from './importers/wikiApiClient';
import { WikiCatalogImporter } from './importers/wikiCatalogImporter';
import { CatalogRepository } from './repositories/catalogRepository';
import { InsightRepository } from './repositories/insightRepository';
import { InsightEvaluator } from './services/insightEvaluator';
import { InsightDeliveryService } from './services/insightDeliveryService';
import { AskTurnRepository } from './repositories/askTurnRepository';
import { VaultExportService } from './services/vaultExportService';
import { AskService } from './services/askService';
import { createMessageCreateHandler } from './discord/messageCreateHandler';
import { createRateLimiter } from './commands/askCommand';
import type { Tier } from './services/tiers';
import { createDiscordClient, startDiscordBot } from './discord/createClient';
import { createInteractionDispatcher } from './discord/interactionDispatcher';

const env = parseEnv(process.env);
const db = createDbClient(env.databaseUrl);
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

const applied = await runMigrations(db, loadMigrations(join(here, '../db/migrations')));
if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);

// StdioClientTransport's child_process.spawn resolves a *relative* command against
// the child's cwd, not ours — so resolve to an absolute path (absolute env values
// pass through unchanged; relative ones anchor to the repo root).
const mcpCommand = resolve(repoRoot, env.mcpServerCommand);
const mcpCwd = resolve(repoRoot, env.mcpServerCwd ?? '.');
const mcp = await connectMcp(mcpCommand, mcpCwd);

// Keep the bazaar-history cache warm: refresh once on start, then hourly.
// A failed scrape is logged and swallowed, never crashing the bot.
startRefreshScheduler(mcp, { intervalMs: 3_600_000 });

// One OpenRouter client for every AI path: the /ask loop, distillation, and the quest
// importer. createAiClient bounds requests at 60s with 2 retries — the SDK default of a
// 10-min timeout retried twice (~30 min) would blow past Discord's 15-min editReply
// window. A timed-out completions.create rejects and ends the agent loop (retries can't
// stack across rounds, so worst case stays well inside the window); the rejection
// surfaces via runAsk to askCommand's friendly catch.
const aiClient = createAiClient(env.openrouterApiKey);
const tibiaData = createTibiaDataClient({ baseUrl: env.tibiaDataBaseUrl });
const access = new AccessLimitsService();
const usage = new UsageRepository(db);
const tiers = new UserTierRepository(db);

const linkedChars = new LinkedCharacterRepository(db);
const snapshots = new CharacterSnapshotRepository(db);
const captures = new CaptureRepository(db);
const settings = new UserSettingsRepository(db);
const memory = new MemoryRepository(db);
const entities = new EntityRepository(db);

// Quest companion: repos, services, and the weekly TibiaWiki importer. Constructed
// here (before context/router/registry below) because those consumers take `quests`
// and `questEligibility`. The importer scheduler no-ops unless QUEST_IMPORT_ENABLED.
const quests = new QuestRepository(db);
const importRuns = new WikiImportRunRepository(db);
const questEligibility = new QuestEligibilityService({ snapshots, quests });
const questSeed = new QuestSeedService({ mcp, quests, links: linkedChars, captures, labelMap: QUEST_LINE_LABEL_MAP });
const questImporter = new WikiQuestImporter({
  http: {
    getJson: (url) =>
      fetch(url, { headers: { 'user-agent': WIKI_USER_AGENT } }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))
      )
  },
  ai: aiClient,
  quests,
  runs: importRuns,
  usage,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  model: env.aiModel,
  spendCapUsdMicros: Math.round(env.aiDailySpendCapUsd * 1_000_000)
});
startQuestImportScheduler(questImporter, { tickMs: env.questImportTickMs, enabled: env.questImportEnabled });

// Catalog corpus: zero model calls, so no ai/usage deps. Its scheduler waits out a
// fixed delay before the first sweep rather than kicking at boot.
const catalog = new CatalogRepository(db);
const insights = new InsightRepository(db);
const askTurns = new AskTurnRepository(db);
const vaultExport = new VaultExportService({
  memory,
  links: linkedChars,
  snapshots,
  quests,
  entities,
  insights
});
const catalogImporter = new WikiCatalogImporter({
  wiki: new WikiApiClient({
    http: {
      getJson: (url) =>
        fetch(url, { headers: { 'user-agent': WIKI_USER_AGENT } }).then((r) =>
          r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))
        )
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  }),
  catalog,
  runs: importRuns
});
startCatalogImportScheduler(catalogImporter, { tickMs: env.catalogImportTickMs, enabled: env.catalogImportEnabled });

// --- payments: Stripe Payment Link + outbound polling (Task 16 decision (b)) ---
//
// Polling, not webhooks: the VPS accepts no inbound connections (Design invariant
// 8), so there is nothing to receive an event on. Two stages run per tick — see
// TierSyncService for why session polling alone can grant but never revoke.
//
// OPS HANDOFF: payments default OFF and need no .env change to stay that way. To
// enable, add PAYMENTS_ENABLED=true and STRIPE_SECRET_KEY=<key> to the VPS .env.
// TIER_SYNC_TICK_MS (60s) and STRIPE_SESSION_LOOKBACK_MS (24h) have safe defaults;
// the lookback is how far back a restart re-scans for missed signups, so widen it
// if the bot is ever down longer than that.
const entitlements = new EntitlementRepository(db);
const stripeKey = env.stripeSecretKey;

// Minimal REST client rather than the Stripe SDK: two GETs do not justify a new
// dependency, and this matches how the wiki client's transport is built here too.
const stripeApi: StripeApi = {
  async listRecentCompletedSessions({ createdGte }) {
    const url = `https://api.stripe.com/v1/checkout/sessions?status=complete&limit=100&created[gte]=${createdGte}`;
    const res = await fetch(url, { headers: { authorization: `Bearer ${stripeKey ?? ''}` } });
    if (!res.ok) throw new Error(`Stripe HTTP ${res.status}`);
    const body = (await res.json()) as { data?: Array<{ id: string; client_reference_id: string | null; subscription: string | null }> };
    return body.data ?? [];
  },
  async getSubscription(subscriptionId) {
    const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      headers: { authorization: `Bearer ${stripeKey ?? ''}` }
    });
    // A deleted subscription 404s; that is "no longer paying", not an error.
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Stripe HTTP ${res.status}`);
    return (await res.json()) as { id: string; status: string };
  }
};

const tierSync = new TierSyncService({
  stripe: stripeApi,
  entitlements,
  tiers,
  lookbackMs: env.stripeSessionLookbackMs
});
// Enabled only with both the switch and a key: a half-configured install polls
// Stripe with an empty bearer token and fails every tick otherwise.
startTierSyncScheduler(tierSync, {
  tickMs: env.tierSyncTickMs,
  enabled: env.paymentsEnabled && Boolean(stripeKey)
});
if (env.paymentsEnabled && !stripeKey) {
  console.warn('PAYMENTS_ENABLED is true but STRIPE_SECRET_KEY is unset — tier sync stays off.');
}

const context = new PlayerContextService({ snapshots, settings, tiers, memory, captures, quests });
const linkService = new LinkService({ tibiaData, links: linkedChars, tiers });

const profileSync = new ProfileSyncService({ links: linkedChars, snapshots, captures, tibiaData });
startProfileSyncScheduler(profileSync, { tickMs: env.profileSyncTickMs });

// The tool router binds the Discord user id (and tier) at dispatch time — the id
// is never a model-visible parameter — and satisfies runAsk's mcp.callTool dep.
const router = createToolRouter({ mcp, memory, captures, quests, questEligibility, catalog });

// ONE merged tool list: MCP defs then local defs, fetched once at startup so every
// request advertises the same tools across users, tiers, and questions.
const tools = toAiTools(buildLoopToolDefs(await mcp.listTools()));

const distill = new DistillService({
  ai: aiClient, captures, memory, entities, links: linkedChars, tiers, usage,
  model: env.aiModel,
  spendCapUsdMicros: Math.round(env.aiDailySpendCapUsd * 1_000_000)
});
startDistillScheduler(distill, { tickMs: env.distillTickMs });

const ask = (question: string, askerName: string, userContext: string | null, userId: string, tier: Tier) =>
  runAsk({ ai: aiClient, mcp: router.bind(userId, tier), tools, model: env.aiModel, maxOutputTokens: env.aiMaxOutputTokens, question, askerName, userContext });

const commands = buildRegistry({
  access, usage, tiers, ask, context, captures, settings,
  dailySpendCapUsdMicros: Math.round(env.aiDailySpendCapUsd * 1_000_000),
  mcp, tibiaData, linkService, memory, links: linkedChars, snapshots,
  quests, questEligibility, questSeed,
  paymentLinkUrl: env.stripePaymentLinkUrl,
  catalog,
  insights,
  vault: vaultExport,
  askTurns
});

const askService = new AskService({
  access,
  usage,
  tiers,
  context,
  captures,
  askTurns,
  ask,
  dailySpendCapUsdMicros: Math.round(env.aiDailySpendCapUsd * 1_000_000)
});
const messageCreateHandler = createMessageCreateHandler({
  askService,
  askTurns,
  rateLimiter: createRateLimiter(),
  ttlHours: 6
});

const client = createDiscordClient({ messageContentIntent: env.messageContentIntent });
if (!env.messageContentIntent) {
  console.warn(
    'MESSAGE_CONTENT_INTENT is false — reply-to-continue is disabled. Enable Message Content Intent in the Discord Developer Portal, set MESSAGE_CONTENT_INTENT=true, and restart.'
  );
}
const onMessageCreate = env.messageContentIntent ? messageCreateHandler : undefined;

const insightEvaluator = new InsightEvaluator({
  insights,
  snapshots,
  links: linkedChars,
  settings,
  tiers,
  quests
});
const insightDelivery = new InsightDeliveryService({
  insights,
  captures,
  tiers,
  settings
});
startInsightScheduler(insightEvaluator, insightDelivery, {
  tickMs: env.insightsTickMs,
  enabled: env.insightsEnabled,
  client
});

await registerCommands({ token: env.discordToken, clientId: env.discordClientId, guildId: env.discordGuildId });
await startDiscordBot({
  client,
  token: env.discordToken,
  dispatcher: createInteractionDispatcher(commands),
  onMessageCreate
});
