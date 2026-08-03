import { loadJSZip } from './jszipLoader';
import type { MemoryRepository } from '../repositories/memoryRepository';
import type { LinkedCharacterRepository } from '../repositories/linkedCharacterRepository';
import type { CharacterSnapshotRepository } from '../repositories/characterSnapshotRepository';
import type { QuestRepository } from '../repositories/questRepository';
import type { EntityRepository } from '../repositories/entityRepository';
import type { InsightRepository } from '../repositories/insightRepository';

export type VaultExportDeps = {
  memory: Pick<MemoryRepository, 'listActiveFacts' | 'listGoals'>;
  links: Pick<LinkedCharacterRepository, 'listForUser'>;
  snapshots: Pick<CharacterSnapshotRepository, 'latestForUser'>;
  quests: Pick<QuestRepository, 'listProgressForUser'>;
  entities: Pick<EntityRepository, 'listForUser' | 'listRelationsForUser'>;
  insights: Pick<InsightRepository, 'listRecentForUser'>;
};

function esc(s: string): string {
  return s.replace(/\r\n/g, '\n').trim();
}

export class VaultExportService {
  constructor(private readonly deps: VaultExportDeps) {}

  async buildZip(discordUserId: string): Promise<{ buffer: Buffer; filename: string }> {
    const exportedAt = new Date().toISOString();
    const [facts, goals, links, snaps, quests, entities, relations, insights] = await Promise.all([
      this.deps.memory.listActiveFacts(discordUserId),
      this.deps.memory.listGoals(discordUserId, 100),
      this.deps.links.listForUser(discordUserId),
      this.deps.snapshots.latestForUser(discordUserId),
      this.deps.quests.listProgressForUser(discordUserId, ['tracked', 'in_progress', 'done'], 200),
      this.deps.entities.listForUser(discordUserId, 500),
      this.deps.entities.listRelationsForUser(discordUserId, 500),
      this.deps.insights.listRecentForUser(discordUserId, 20)
    ]);

    const JSZip = loadJSZip() as {
      new (): {
        folder(name: string): {
          file(name: string, content: string): void;
          folder(name: string): { file(name: string, content: string): void };
        };
        generateAsync(opts: { type: string; compression: string }): Promise<Uint8Array>;
      };
      loadAsync(data: Buffer): Promise<{ files: Record<string, unknown>; file(re: RegExp): Array<{ async(t: string): Promise<string> }> }>;
    };
    const zip = new JSZip();
    const root = zip.folder('TibiaEdge-vault')!;

    root.file(
      'README.md',
      [
        '---',
        'title: TibiaEdge vault export',
        `exported_at: ${exportedAt}`,
        'source: tibiaedge',
        '---',
        '',
        '# TibiaEdge vault',
        '',
        'Open this folder as an Obsidian vault (or any markdown editor).',
        '',
        'Entity links use `[[Name]]` wiki syntax where a graph edge exists.',
        '',
        'This is **your** data. Delete anytime with `/memory forget-all` in Discord.',
        '',
        'Attribution: public game data may include TibiaWiki CC BY-SA material originally imported into TibiaEdge.'
      ].join('\n')
    );

    const profileLines = [
      '---',
      'title: Profile',
      `exported_at: ${exportedAt}`,
      '---',
      '',
      '# Profile',
      '',
      '## Linked characters',
      ...(links.length
        ? links.map((l) => {
            const snap = snaps.find((s) => s.linked_character_id === l.id);
            return `- **${l.character_name}** (${l.world})${l.is_main ? ' · main' : ''}${l.verified ? ' · verified' : ' · unverified'}${
              snap ? ` — L${snap.level ?? '?'} ${snap.vocation ?? ''}` : ''
            }`;
          })
        : ['- _(none)_'])
    ];
    root.file('profile.md', profileLines.join('\n'));

    const mem = root.folder('memory')!;
    mem.file(
      'facts.md',
      [
        '---',
        'title: Memory facts',
        `exported_at: ${exportedAt}`,
        '---',
        '',
        '# Facts',
        '',
        ...(facts.length ? facts.slice(0, 500).map((f) => `- (${f.para_type}/${f.category}) ${esc(f.fact)}`) : ['- _(none)_'])
      ].join('\n')
    );
    mem.file(
      'goals.md',
      [
        '---',
        'title: Goals',
        `exported_at: ${exportedAt}`,
        '---',
        '',
        '# Goals',
        '',
        ...(goals.length ? goals.map((g) => `- ${esc(g.fact)}`) : ['- _(none)_'])
      ].join('\n')
    );

    const qdir = root.folder('quests')!;
    qdir.file(
      'tracked.md',
      [
        '---',
        'title: Quests',
        `exported_at: ${exportedAt}`,
        '---',
        '',
        '# Quest progress',
        '',
        ...(quests.length
          ? quests.map((q) => `- **${q.title}** — ${q.status}${q.min_level ? ` (min ${q.min_level})` : ''}`)
          : ['- _(none)_'])
      ].join('\n')
    );

    const graph = root.folder('graph')!;
    graph.file(
      'entities.md',
      [
        '---',
        'title: Entities',
        `exported_at: ${exportedAt}`,
        '---',
        '',
        '# Entities',
        '',
        ...(entities.length
          ? entities.map((e) => `- [[${e.name}]] \`${e.entity_type}\``)
          : ['- _(none)_'])
      ].join('\n')
    );
    graph.file(
      'relations.md',
      [
        '---',
        'title: Relations',
        `exported_at: ${exportedAt}`,
        '---',
        '',
        '# Relations',
        '',
        ...(relations.length
          ? relations.map((r) => `- [[${r.from_name}]] *${r.relation}* [[${r.to_name}]]`)
          : ['- _(none)_'])
      ].join('\n')
    );

    const idir = root.folder('insights')!;
    idir.file(
      'recent.md',
      [
        '---',
        'title: Recent insights',
        `exported_at: ${exportedAt}`,
        '---',
        '',
        '# Recent insights',
        '',
        ...(insights.length
          ? insights.map((i) => `- \`${i.status}\` **${i.insight_type}** — ${i.dedupe_key}`)
          : ['- _(none)_'])
      ].join('\n')
    );

    const buffer = Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
    const day = exportedAt.slice(0, 10);
    return { buffer, filename: `tibiaedge-vault-${day}.zip` };
  }
}
