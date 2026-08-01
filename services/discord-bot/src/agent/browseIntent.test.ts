import { describe, expect, it } from 'vitest';
import { classifyBrowse } from './browseIntent';

describe('classifyBrowse', () => {
  it('routes the golden browse case to find_items with body slot', () => {
    const intent = classifyBrowse('I want a new body armour. What does the catalog have for me?');
    expect(intent.kind).toBe('find_items');
    if (intent.kind !== 'find_items') return;
    expect(intent.args.slot).toBe('Body');
    expect(intent.args.object_class).toBe('Body Equipment');
  });

  it('does not browse-route a named item attack question', () => {
    expect(classifyBrowse('How much attack does an MSW have?').kind).toBe('none');
  });

  it('routes hunt questions with level and vocation', () => {
    const intent = classifyBrowse('where should a level 80 EK hunt?');
    expect(intent).toEqual({
      kind: 'find_hunting_places',
      args: { level: 80, vocation: 'Knight', limit: 5 }
    });
  });

  it('leaves incomplete hunt questions alone', () => {
    expect(classifyBrowse('where should I hunt?').kind).toBe('none');
  });

  it('routes helmet browse', () => {
    const intent = classifyBrowse('what helmets can I wear at level 40?');
    expect(intent.kind).toBe('find_items');
    if (intent.kind !== 'find_items') return;
    expect(intent.args.slot).toBe('Head');
    expect(intent.args.max_level).toBe(40);
  });

  it('routes rune category', () => {
    const intent = classifyBrowse('show me runes in the catalog');
    expect(intent.kind).toBe('find_items');
    if (intent.kind !== 'find_items') return;
    expect(intent.args.object_class).toBe('Runes');
  });

  it('ignores empty input', () => {
    expect(classifyBrowse('').kind).toBe('none');
  });

  it('ignores pure knowledge questions', () => {
    expect(classifyBrowse('what is a dragon?').kind).toBe('none');
  });
});
