import { describe, expect, it, vi } from 'vitest';
import { executePriceCommand } from './priceCommand';
import type { CatalogItemRow } from '../repositories/catalogRepository';

const ATTR = 'Content from TibiaWiki (tibia.fandom.com), CC BY-SA 3.0.';

function sampleItem(over: Partial<CatalogItemRow> = {}): CatalogItemRow {
  return {
    id: 1,
    slug: 'magic-plate-armor',
    title: 'Magic Plate Armor',
    game_item_id: null,
    object_class: 'Body Equipment',
    primary_type: null,
    slot: 'Body',
    level_required: null,
    vocation: null,
    weight: '85.00',
    attack: null,
    defense: null,
    armor: 17,
    npc_buy_price: null,
    npc_sell_price: 90000,
    market_value_low: null,
    market_value_high: null,
    marketable: true,
    stackable: false,
    pickupable: true,
    actual_name: null,
    plural: null,
    aliases: ['mpa'],
    attributes: {},
    wiki_url: 'https://tibia.fandom.com/wiki/Magic_Plate_Armor',
    attribution: ATTR,
    source_revision: '1',
    ...over
  };
}

function fakeCatalog(opts: {
  item?: CatalogItemRow | null;
  offers?: { npc_name: string; direction: 'npc_buys' | 'npc_sells'; price: number | null }[];
} = {}) {
  return {
    findItemLoose: vi.fn().mockResolvedValue(opts.item === undefined ? sampleItem() : opts.item),
    findTradeOffersForItem: vi.fn().mockResolvedValue(opts.offers ?? [])
  };
}

describe('executePriceCommand', () => {
  it('gates on access and does not call the catalog when denied', async () => {
    const access = {
      canUseCommand: vi.fn().mockReturnValue({
        allowed: false,
        reason: 'Free includes 500 commands/day. Upgrade for higher limits.'
      })
    };
    const catalog = fakeCatalog();

    const response = await executePriceCommand({
      item: 'gold token',
      tier: 'disabled',
      commandsUsedToday: 0,
      access,
      catalog
    });

    expect(response.ephemeral).toBe(true);
    expect(response.content).toContain('Upgrade');
    expect(catalog.findItemLoose).not.toHaveBeenCalled();
  });

  it('resolves an item from the catalog and includes attribution', async () => {
    const access = { canUseCommand: vi.fn().mockReturnValue({ allowed: true }) };
    const catalog = fakeCatalog({
      offers: [{ npc_name: 'Rashid', direction: 'npc_buys', price: 90000 }]
    });

    const response = await executePriceCommand({
      item: 'magic plate armor',
      tier: 'free',
      commandsUsedToday: 0,
      access,
      catalog
    });

    expect(catalog.findItemLoose).toHaveBeenCalledWith('magic plate armor');
    expect(response.ephemeral).toBe(false);
    expect(response.content).toContain('Magic Plate Armor');
    expect(response.content).toContain('armour 17');
    expect(response.content).toContain('Rashid');
    expect(response.content).toContain('CC BY-SA');
    expect(response.content).toContain('https://tibia.fandom.com/wiki/Magic_Plate_Armor');
  });

  it('surfaces a catalog miss as an ephemeral message without attribution', async () => {
    const access = { canUseCommand: vi.fn().mockReturnValue({ allowed: true }) };
    const catalog = fakeCatalog({ item: null });

    const response = await executePriceCommand({
      item: 'asdf',
      tier: 'free',
      commandsUsedToday: 0,
      access,
      catalog
    });

    expect(response.ephemeral).toBe(true);
    expect(response.content).toContain('not in the item catalog');
    expect(response.content).not.toMatch(/CC BY-SA/);
  });

  it('truncates long catalog output to fit a Discord message', async () => {
    const access = { canUseCommand: vi.fn().mockReturnValue({ allowed: true }) };
    const long = sampleItem({ vocation: 'x'.repeat(5000) });
    const catalog = fakeCatalog({ item: long });

    const response = await executePriceCommand({
      item: 'gold token',
      tier: 'free',
      commandsUsedToday: 0,
      access,
      catalog
    });

    expect(response.content.length).toBeLessThanOrEqual(2000);
    expect(response.content).toContain('Magic Plate Armor');
  });

  it('adds no notice when access was denied', async () => {
    const response = await executePriceCommand({
      item: 'x',
      tier: 'disabled',
      commandsUsedToday: 0,
      access: { canUseCommand: vi.fn().mockReturnValue({ allowed: false, reason: 'Upgrade for more.' }) },
      catalog: fakeCatalog()
    });

    expect(response.content).not.toContain('CC BY-SA');
  });
});
