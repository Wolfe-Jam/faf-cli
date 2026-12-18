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
    const out = slotsForType(jiraFaf(SIX_WS)) as { project: Record<string, unknown>; stack: Record<string, unknown> };
    expect(out.project.main_language).toBe('slotignored');
    expect(out.project.name).toBe('Acme Checkout');
    for (const p of appTypeSlots('jira')!.slotignored.filter(x => x.startsWith('stack.'))) {
      expect(out.stack[p.slice('stack.'.length)]).toBe('slotignored');
    }
  });

  test('a filled jira .faf scores 100% on 8 active slots', () => {
    const r = scoreFafYaml(stringify(slotsForType(jiraFaf(SIX_WS))));
    expect(r.active).toBe(8);
    expect(r.populated).toBe(8);
    expect(r.score).toBe(100);
  });

  test('missing W\'s count against it: 5 of 8 filled', () => {
    const r = scoreFafYaml(stringify(slotsForType(jiraFaf({ who: SIX_WS.who, what: SIX_WS.what, why: SIX_WS.why }))));
    expect(r.active).toBe(8);
    expect(r.populated).toBe(5);
    expect(r.score).toBe(Math.round((5 / 8) * 100));
  });

  test('a language the file states is kept, and then counts', () => {
    const data = jiraFaf(SIX_WS);
    (data.project as Record<string, unknown>).main_language = 'TypeScript';
    const out = slotsForType(data) as { project: Record<string, unknown> };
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
