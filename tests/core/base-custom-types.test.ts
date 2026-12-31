/**
 * WJTTC: the `base`, `custom` and `complex` app types (app-types brief,
 * step 3). `base` is the 12 slots every app uses. `custom` and `complex` use
 * those 12, and every other slot is on unless the file marks it
 * `slotignored`: faf never opens or closes one.
 */
import { describe, test, expect } from 'bun:test';
import { stringify } from 'yaml';
import { SLOTS, appTypeSlots, appTypeUsesSlot, fileUsesSlot, FILE_DECIDES_TYPES } from '../../src/core/slots.js';
import { slotsForType } from '../../src/detect/assemble.js';
import { scoreFafYaml } from '../../src/core/scorer.js';

const slot = (path: string) => SLOTS.find(s => s.path === path)!;
const library = appTypeSlots('library')!;

/** A file of `type` with every slot library leaves out marked slotignored,
 *  every library slot filled, and `extra` laid over it. */
function fileOf(type: string, extra: Record<string, Record<string, string>> = {}): Record<string, unknown> {
  const data: Record<string, Record<string, string>> = {
    project: { name: 'shop', goal: 'Sell things', main_language: 'Rust', type },
    human_context: { who: 'a', what: 'b', why: 'c', where: 'd', when: 'e', how: 'f' },
    stack: {}, monorepo: {},
  };
  for (const p of library.slotignored) {const [s, f] = p.split('.'); (data[s] ??= {})[f] = 'slotignored';}
  for (const p of ['stack.build', 'stack.cicd', 'stack.hosting']) {data.stack[p.split('.')[1]] = 'yes';}
  for (const [s, fields] of Object.entries(extra)) {Object.assign((data[s] ??= {}), fields);}
  return data;
}

describe('ENGINE: base is the 12 slots every app uses', () => {
  test('base uses exactly the slots library uses', () => {
    expect(appTypeSlots('base')).toEqual(library);
    expect(library.active).toHaveLength(12);
  });
});

describe('BRAKE: custom and complex: the file decides the slots beyond the 12', () => {
  test('appTypeSlots gives the 12 as active and the rest as byFile, none slotignored', () => {
    for (const type of ['custom', 'complex']) {
      const s = appTypeSlots(type)!;
      expect(s.active).toEqual(library.active);
      expect(s.slotignored).toEqual([]);
      expect(s.byFile).toEqual(library.slotignored);
    }
    expect([...FILE_DECIDES_TYPES].sort()).toEqual(['complex', 'custom']);
  });

  test('a slot is on unless the file marks it slotignored', () => {
    const data = fileOf('custom', { stack: { database: '' } });
    expect(appTypeUsesSlot('custom', slot('stack.database'))).toBe(false);
    expect(fileUsesSlot(data, slot('stack.database'))).toBe(true);
    expect(fileUsesSlot(data, slot('stack.frontend'))).toBe(false);
    expect(fileUsesSlot(data, slot('stack.build'))).toBe(true);
  });

  test('faf edit keeps an on slot on and an off slot off (custom)', () => {
    const data = fileOf('custom', { stack: { database: '' } });
    const out = slotsForType(data) as { stack: Record<string, string> };
    expect(out.stack.database).toBe('');
    expect(out.stack.frontend).toBe('slotignored');
  });

  test('the score counts the 12 and the slots the file has on: 13 for custom with database on', () => {
    const r = scoreFafYaml(stringify(fileOf('custom', { stack: { database: '' } })));
    expect(r.active).toBe(13);
    expect(r.populated).toBe(12);
  });

  test('complex: faf leaves fafb\'s Advanced slots as they are, empty or filled', () => {
    const data = fileOf('complex', { monorepo: { packages_count: '36', workspaces: '', admin: 'slotignored' } });
    const out = slotsForType(data) as { monorepo: Record<string, string> };
    expect(out.monorepo.packages_count).toBe('36');
    expect(out.monorepo.workspaces).toBe('');
    expect(out.monorepo.admin).toBe('slotignored');
  });

  test('changing a library file to custom opens nothing and closes nothing', () => {
    const lib = fileOf('library');
    const asCustom = slotsForType({ ...lib, project: { ...(lib.project as object), type: 'custom' } }) as { stack: Record<string, string> };
    for (const p of library.slotignored.filter(p => p.startsWith('stack.'))) {expect(asCustom.stack[p.split('.')[1]]).toBe('slotignored');}
    expect(scoreFafYaml(stringify(asCustom)).active).toBe(12);
  });
});
