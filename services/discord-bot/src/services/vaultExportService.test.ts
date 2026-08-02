import { describe, expect, it, vi } from 'vitest';
import { VaultExportService } from './vaultExportService';
import { loadJSZip } from './jszipLoader';

const JSZip = loadJSZip() as {
  loadAsync(data: Buffer): Promise<{
    files: Record<string, unknown>;
    file(re: RegExp): Array<{ async(t: string): Promise<string> }>;
  }>;
};

describe('VaultExportService', () => {
  it('builds a zip with profile, facts, and entity wikilinks', async () => {
    const svc = new VaultExportService({
      memory: {
        listActiveFacts: vi.fn().mockResolvedValue([
          { para_type: 'area', category: 'playstyle', fact: 'Prefers solo hunts' }
        ]),
        listGoals: vi.fn().mockResolvedValue([{ fact: 'Finish Kilmaresh' }])
      },
      links: {
        listForUser: vi.fn().mockResolvedValue([
          { id: 1, character_name: 'Kadokk', world: 'Montera', is_main: true, verified: true }
        ])
      },
      snapshots: {
        latestForUser: vi.fn().mockResolvedValue([
          { linked_character_id: 1, level: 100, vocation: 'Elite Knight' }
        ])
      },
      quests: {
        listProgressForUser: vi.fn().mockResolvedValue([
          { title: 'The Postman Missions', status: 'tracked', min_level: 25 }
        ])
      },
      entities: {
        listForUser: vi.fn().mockResolvedValue([
          { id: 1, name: 'Kadokk', entity_type: 'character' },
          { id: 2, name: 'Kilmaresh Quest', entity_type: 'quest' }
        ]),
        listRelationsForUser: vi.fn().mockResolvedValue([
          { from_name: 'Kadokk', relation: 'wants', to_name: 'Kilmaresh Quest' }
        ])
      },
      insights: {
        listRecentForUser: vi.fn().mockResolvedValue([
          { status: 'sent', insight_type: 'weekly_digest', dedupe_key: 'weekly_digest:u1:2026-W31' }
        ])
      }
    });

    const { buffer, filename } = await svc.buildZip('u1');
    expect(filename).toMatch(/^tibiaedge-vault-\d{4}-\d{2}-\d{2}\.zip$/);
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files);
    expect(names.some((n) => n.endsWith('README.md'))).toBe(true);
    expect(names.some((n) => n.includes('memory/facts.md'))).toBe(true);
    const entities = await zip.file(/entities\.md$/)[0]!.async('string');
    expect(entities).toContain('[[Kadokk]]');
    const relations = await zip.file(/relations\.md$/)[0]!.async('string');
    expect(relations).toContain('[[Kilmaresh Quest]]');
    const facts = await zip.file(/facts\.md$/)[0]!.async('string');
    expect(facts).toContain('Prefers solo hunts');
  });
});
