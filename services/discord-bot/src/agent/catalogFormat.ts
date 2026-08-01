import type {
  CatalogItemRow,
  CatalogTradeOfferRow
} from '../repositories/catalogRepository';

const TRADE_NAME_CAP = 6;

const joinLines = (lines: Array<string | false | null | undefined>): string => lines.filter(Boolean).join('\n');

/**
 * "Rashid (400 gp), H.L. (110 gp)". A NULL override means the NPC trades at the
 * item's own price — fallback is the item column, not zero.
 */
function renderOfferNames(offers: CatalogTradeOfferRow[], fallbackPrice: number | null): string {
  const shown = offers.slice(0, TRADE_NAME_CAP).map((o) => {
    const price = o.price ?? fallbackPrice;
    return price === null ? o.npc_name : `${o.npc_name} (${price} gp)`;
  });
  const rest = offers.length - shown.length;
  return shown.join(', ') + (rest > 0 ? `, +${rest} more` : '');
}

/** Shared markdown for /price and get_item_info. */
export function formatCatalogItem(i: CatalogItemRow, offers: CatalogTradeOfferRow[] = []): string {
  const combat = [
    i.attack !== null && `attack ${i.attack}`,
    i.defense !== null && `defence ${i.defense}`,
    i.armor !== null && `armour ${i.armor}`
  ]
    .filter(Boolean)
    .join(', ');
  const prices = [
    i.npc_buy_price !== null && `NPCs sell it for ${i.npc_buy_price} gp`,
    i.npc_sell_price !== null && `NPCs buy it for ${i.npc_sell_price} gp`,
    i.market_value_low !== null &&
      `market value ${i.market_value_low}${i.market_value_high !== null && i.market_value_high !== i.market_value_low ? `-${i.market_value_high}` : ''} gp`
  ]
    .filter(Boolean)
    .join('; ');

  const sells = offers.filter((o) => o.direction === 'npc_sells');
  const buys = offers.filter((o) => o.direction === 'npc_buys');

  return joinLines([
    `**${i.title}**${i.object_class ? ` — ${i.object_class}` : ''}${i.slot ? ` (${i.slot} slot)` : ''}`,
    combat && `Combat: ${combat}`,
    i.weight !== null && `Weight: ${i.weight} oz`,
    ((i.level_required !== null && i.level_required > 0) || i.vocation) &&
      `Requires: ${[i.level_required !== null && i.level_required > 0 && `level ${i.level_required}`, i.vocation].filter(Boolean).join(', ')}`,
    prices && `Prices: ${prices}`,
    sells.length > 0 && `Buy from: ${renderOfferNames(sells, i.npc_buy_price)}`,
    buys.length > 0 && `Sell to: ${renderOfferNames(buys, i.npc_sell_price)}`,
    i.stackable !== null && `Stackable: ${i.stackable ? 'yes' : 'no'}`,
    `Source: ${i.wiki_url}`,
    i.attribution
  ]);
}
