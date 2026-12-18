/**
 * WJTTC — the jira app type, and the type table as a public export (8.18.0)
 *
 * ENGINE: a Jira project with no code scores 8 slots: name, goal and the six
 *         W's. Language, stack and monorepo come from the linked repo's .faf,
 *         so they are slotignored. A tool that writes a .faf without
 *         `faf init` reads the table from faf-cli (appTypeSlots, slotsForType)
 *         instead of keeping a copy.
 * BRAKE:  the other types' project slots are untouched: only a type that
 *         leaves a project slot out (jira) gets `slotignored` there.
 */
import { describe, test, expect } from 'bun:test';
import { stringify } from 'yaml';
import { APP_TYPE_CATEGORIES, SLOTS, appTypeSlots, slotsForType, scoreFafYaml } from '../../src/index.js';
import type { FafData } from '../../src/core/types.js';
import { renderClaudeMd, fafMetaTag } from '../../src/interop/claude.js';
import { renderAgentsMd } from '../../src/interop/agents.js';
import { renderGeminiMd } from '../../src/interop/gemini.js';
import { renderCursorrules } from '../../src/interop/cursorrules.js';

const JIRA_ACTIVE = [
  'project.name',
  'project.goal',
  'human_context.who',
  'human_context.what',
  'human_context.why',
  'human_context.where',
  'human_context.when',
  'human_context.how',
];

/** A Jira project's .faf as a Jira app would write it: no faf init. */
function jiraFaf(human: Record<string, string>): Record<string, unknown> {
  return {
    faf_version: '3.0',
    project: { name: 'Acme Checkout', goal: 'Ship one-page checkout by Q2', type: 'jira' },
    human_context: human,
  };
}
const SIX_WS = {
  who: 'Acme web shoppers',
  what: 'A one-page checkout',
  why: 'Fewer abandoned carts',
  where: 'acme.example web store',
  when: 'Q2 2027',
  how: 'Two-week sprints in the ACME board',
};

describe('ENGINE: the jira type scores 8 slots', () => {
  test('appTypeSlots lists the 8 active slots and the 25 slotignored, in SLOTS order', () => {
    const t = appTypeSlots('jira');
    expect(t?.active).toEqual(JIRA_ACTIVE);
    expect(t?.slotignored).toContain('project.main_language');
    expect(t?.slotignored.length).toBe(SLOTS.length - 8);
    expect(t?.slotignored.every(p => p === 'project.main_language' || p.startsWith('stack.') || p.startsWith('monorepo.'))).toBe(true);
  });

  test('appTypeSlots is null for a type faf does not know', () => {
    expect(appTypeSlots('kanban-board')).toBeNull();
  });

  test('slotsForType marks the language and every stack and monorepo slot slotignored', () => {
    const out = slotsForType(jiraFaf(SIX_WS), { addSections: true }) as Record<string, Record<string, unknown>>;
    expect(out.project.main_language).toBe('slotignored');
    expect(out.project.name).toBe('Acme Checkout');
    const ignored = appTypeSlots('jira')!.slotignored.filter(x => x !== 'project.main_language');
    expect(ignored.some(p => p.startsWith('monorepo.'))).toBe(true);
    for (const p of ignored) {
      const [section, field] = p.split('.');
      expect([p, out[section][field]]).toEqual([p, 'slotignored']);
    }
  });

  test('a filled jira .faf scores 100% on 8 active slots', () => {
    const r = scoreFafYaml(stringify(slotsForType(jiraFaf(SIX_WS), { addSections: true })));
    expect(r.active).toBe(8);
    expect(r.populated).toBe(8);
    expect(r.score).toBe(100);
  });

  test('missing W\'s count against it: 5 of 8 filled', () => {
    const r = scoreFafYaml(stringify(slotsForType(jiraFaf({ who: SIX_WS.who, what: SIX_WS.what, why: SIX_WS.why }), { addSections: true })));
    expect(r.active).toBe(8);
    expect(r.populated).toBe(5);
    expect(r.score).toBe(Math.round((5 / 8) * 100));
  });

  test('a language the file states is kept, and then counts', () => {
    const data = jiraFaf(SIX_WS);
    (data.project as Record<string, unknown>).main_language = 'TypeScript';
    const out = slotsForType(data, { addSections: true }) as { project: Record<string, unknown> };
    expect(out.project.main_language).toBe('TypeScript');
  });
});

describe('BRAKE: other types keep their project slots', () => {
  test('no other type writes slotignored into project.*', () => {
    for (const type of Object.keys(APP_TYPE_CATEGORIES).filter(t => t !== 'jira')) {
      const out = slotsForType({ project: { name: 'x', type } }) as { project: Record<string, unknown> };
      expect([type, out.project.main_language]).toEqual([type, undefined]);
      expect(out.project.goal).toBeUndefined();
    }
  });
});

describe('BRAKE: without addSections, slotsForType writes what it wrote before', () => {
  test('no type adds a stack or monorepo section the file does not have', () => {
    for (const type of Object.keys(APP_TYPE_CATEGORIES)) {
      const out = slotsForType({ project: { name: 'x', type }, stack: { runtime: 'Node' } });
      expect([type, 'monorepo' in out]).toEqual([type, false]);
    }
  });
});

describe('BRAKE: a slotignored language is never printed as the language', () => {
  test('CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules and the meta tag skip it', () => {
    const data = slotsForType(jiraFaf(SIX_WS), { addSections: true }) as unknown as FafData;
    for (const [name, text] of [
      ['meta', fafMetaTag(data)],
      ['claude', renderClaudeMd(data)],
      ['agents', renderAgentsMd(data)],
      ['gemini', renderGeminiMd(data)],
      ['cursor', renderCursorrules(data)],
    ] as const) {
      expect([name, String(text).includes('slotignored')]).toEqual([name, false]);
    }
  });

  test('any other language value prints as before: a list stays', () => {
    const data = { project: { name: 'x', goal: 'g', type: 'cli', main_language: ['TypeScript', 'Rust'] } } as unknown as FafData;
    for (const [name, text] of [
      ['meta', fafMetaTag(data)],
      ['claude', renderClaudeMd(data)],
      ['agents', renderAgentsMd(data)],
      ['gemini', renderGeminiMd(data)],
      ['cursor', renderCursorrules(data)],
    ] as const) {
      expect([name, String(text).includes('TypeScript,Rust')]).toEqual([name, true]);
    }
  });
});
