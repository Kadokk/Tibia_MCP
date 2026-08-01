import type { AccessLimitsService } from '../services/accessLimits';
import type { CatalogItemRow, CatalogTradeOfferRow } from '../repositories/catalogRepository';
import type { Tier } from '../services/tiers';
import { createTextResponse, type CommandResponse } from './types';
import { formatCatalogItem } from '../agent/catalogFormat';

const DISCORD_MAX = 1990;

export async function executePriceCommand(input: {
  item: string;
  tier: Tier;
  commandsUsedToday: number;
  access: Pick<AccessLimitsService, 'canUseCommand'>;
  catalog: {
    findItemLoose(name: string): Promise<CatalogItemRow | null>;
    findTradeOffersForItem(itemId: number): Promise<CatalogTradeOfferRow[]>;
  };
}): Promise<CommandResponse> {
  const allowed = input.access.canUseCommand({ tier: input.tier, commandsUsedToday: input.commandsUsedToday });
  if (!allowed.allowed) return createTextResponse(allowed.reason, true);

  const row = await input.catalog.findItemLoose(input.item);
  if (!row) {
    return createTextResponse(
      `"${input.item}" is not in the item catalog. Check the spelling, or try the exact TibiaWiki page name.`,
      true
    );
  }

  let offers: CatalogTradeOfferRow[] = [];
  try {
    offers = await input.catalog.findTradeOffersForItem(row.id);
  } catch {
    offers = [];
  }

  const body = formatCatalogItem(row, offers);
  return createTextResponse(body.slice(0, DISCORD_MAX), false);
}
