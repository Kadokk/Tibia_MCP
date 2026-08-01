/**
 * Deterministic catalog browse routing (M2).
 *
 * Prompt-only mandates failed to force find_items on browse questions (~1/5 ask-first).
 * This classifier is high-precision: when kind !== 'none', the agent loop prefetches
 * the matching catalog tool before the first model round.
 */

export type FindItemsArgs = {
  search?: string;
  object_class?: string;
  slot?: string;
  max_level?: number;
  limit?: number;
};

export type FindHuntingPlacesArgs = {
  level: number;
  vocation: string;
  limit?: number;
};

export type BrowseIntent =
  | { kind: 'none' }
  | { kind: 'find_items'; args: FindItemsArgs }
  | { kind: 'find_hunting_places'; args: FindHuntingPlacesArgs };

const VOCATION_RE =
  /\b(elite\s+knight|royal\s+paladin|master\s+sorcerer|elder\s+druid|exalted\s+monk|knight|paladin|sorcerer|druid|monk|ek|rp|ms|ed)\b/i;

/** Slot / class hints — order matters (first match wins for slot). */
const SLOT_PATTERNS: Array<{ re: RegExp; slot?: string; object_class?: string }> = [
  { re: /\b(body\s+armou?r|chest\s+armou?r|body\s+equipment)\b/i, slot: 'Body', object_class: 'Body Equipment' },
  { re: /\b(helmets?|head\s+slot)\b/i, slot: 'Head' },
  { re: /\b(legs?|leg\s+armou?r)\b/i, slot: 'Legs' },
  { re: /\b(boots?|footwear)\b/i, slot: 'Feet' },
  { re: /\b(shields?)\b/i, slot: 'Shield' },
  { re: /\b(amulets?|necklaces?)\b/i, slot: 'Necklace' },
  { re: /\b(rings?)\b/i, slot: 'Ring' },
  { re: /\b(armou?rs?|armou?r)\b/i, slot: 'Body', object_class: 'Body Equipment' },
  { re: /\b(weapons?|swords?|axes?|clubs?|wands?|rods?|bows?|crossbows?)\b/i, object_class: 'Weapons' },
  { re: /\b(runes?)\b/i, object_class: 'Runes' }
];

const BROWSE_CUES =
  /\b(catalog|what\s+(does|do)\s+(the\s+)?catalog|what\s+(should|can)\s+i\s+(wear|buy|use|equip)|show\s+me|list\s+(me\s+)?|options\s+for|looking\s+for\s+(a\s+)?new|i\s+want\s+a\s+new|what\s+.*\s+have\s+for\s+me)\b/i;

const HUNT_CUES =
  /\b(where\s+should\s+.+\s+hunt|where\s+should\s+i\s+hunt|hunting\s+(place|spot|ground)s?|where\s+to\s+hunt|best\s+hunt)\b/i;

/** Single named-item lookups should NOT browse-route. */
const NAMED_ITEM_CUE =
  /\b(how\s+much|what\s+is\s+the\s+(attack|defence|defense|armou?r|price|value)|does\s+an?\s+\w+\s+have|msw|gfb|sd\b|uh\b)\b/i;

function extractLevel(q: string): number | undefined {
  const m = /\blevel\s*(\d{1,4})\b/i.exec(q) ?? /\b(?:lvl|lv)\s*(\d{1,4})\b/i.exec(q);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 && n <= 3000 ? n : undefined;
}

function normalizeVocation(raw: string): string {
  const s = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (s === 'ek' || s.includes('knight')) return 'Knight';
  if (s === 'rp' || s.includes('paladin')) return 'Paladin';
  if (s === 'ms' || s.includes('sorcerer')) return 'Sorcerer';
  if (s === 'ed' || s.includes('druid')) return 'Druid';
  if (s.includes('monk')) return 'Monk';
  return raw;
}

function extractVocation(q: string): string | undefined {
  const m = VOCATION_RE.exec(q);
  return m ? normalizeVocation(m[1]) : undefined;
}

function extractMaxLevel(q: string): number | undefined {
  // "level 40", "under level 50", "max level 80"
  const m =
    /\b(?:max(?:imum)?\s+level|under\s+level|up\s+to\s+level|level\s*<=?\s*|level)\s*(\d{1,4})\b/i.exec(q);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 && n <= 3000 ? n : undefined;
}

/**
 * Classify a player question for deterministic catalog tool prefetch.
 * Returns kind 'none' when the model should pick tools itself.
 */
export function classifyBrowse(question: string): BrowseIntent {
  const q = question.trim();
  if (!q) return { kind: 'none' };

  // Hunt planner-shaped questions first (more specific).
  if (HUNT_CUES.test(q)) {
    const level = extractLevel(q);
    const vocation = extractVocation(q);
    if (level !== undefined && vocation) {
      return { kind: 'find_hunting_places', args: { level, vocation, limit: 5 } };
    }
    // Incomplete hunt query: still none — model may ask for level/voc (allowed).
    return { kind: 'none' };
  }

  // Named single-item fact questions stay on get_item_info path.
  if (NAMED_ITEM_CUE.test(q) && !BROWSE_CUES.test(q)) {
    return { kind: 'none' };
  }

  let slot: string | undefined;
  let object_class: string | undefined;
  for (const p of SLOT_PATTERNS) {
    if (p.re.test(q)) {
      slot = p.slot ?? slot;
      object_class = p.object_class ?? object_class;
      break;
    }
  }

  const browseShaped = BROWSE_CUES.test(q) || slot !== undefined || object_class !== undefined;
  if (!browseShaped) return { kind: 'none' };

  const args: FindItemsArgs = { limit: 10 };
  if (slot) args.slot = slot;
  if (object_class) args.object_class = object_class;
  const maxLevel = extractMaxLevel(q);
  if (maxLevel !== undefined) args.max_level = maxLevel;

  // Need at least one filter for find_items.
  if (!args.slot && !args.object_class && args.max_level === undefined && !args.search) {
    // Generic "what does the catalog have" without a category — still force a broad
    // body equipment list as a useful default rather than asking first.
    if (BROWSE_CUES.test(q)) {
      args.object_class = 'Body Equipment';
      args.slot = 'Body';
    } else {
      return { kind: 'none' };
    }
  }

  return { kind: 'find_items', args };
}
