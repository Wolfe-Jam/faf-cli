/**
 * WJTTC — app-types canonical ladder (v6.6.0)
 *
 * ENGINE: locks the 33-type ladder, slot allocation, and the universal-
 *         category extension to small types (cli/library/mcp/frontend/
 *         data-science).
 *
 * About is a repo role (`about.represents`), not an app_type — it is
 * not on this ladder. Per memory/private-source-public-about-pattern.md.
 *
 * Per v6.6.md doctrine memory.
 */

import { describe, test, expect } from 'bun:test';
import { APP_TYPE_ADDS, APP_TYPE_CATEGORIES, SLOTS, SLOT_BY_PATH, appTypeUsesSlot } from '../../src/core/slots.js';
import type { SlotCategory } from '../../src/core/types.js';

/** Slot count per category (derived from SLOTS) — kept in sync with the
 *  canonical doctrine. If SLOTS is restructured, this map updates with it
 *  via the `category sizes match canonical` test below. */
const CATEGORY_SIZES: Record<SlotCategory, number> = {
  project: 3,
  human: 6,
  frontend: 4,
  backend: 5,
  universal: 3,
  enterprise_infra: 5,
  enterprise_app: 4,
  enterprise_ops: 3,
};

describe('WJTTC ENGINE: app-types canonical ladder (33 types)', () => {
  test('exactly 33 types defined', () => {
    expect(Object.keys(APP_TYPE_CATEGORIES).length).toBe(33);
  });

  test('all canonical types present', () => {
    const expected = [
      'jira',
      'intent',
      'documentation',
      'encyclopedia',
      'skills', 'agent-plugin',
      'cli', 'library', 'base', 'custom', 'complex', 'sdk', 'wasm', 'html', 'server-card', 'skills-plugin',
      'frontend', 'website', 'mobile', 'app', 'extension',
      'mcp', 'mcp-database', 'mcp-stateless', 'backend', 'data-science',
      'fullstack', 'svelte', 'framework', 'monorepo-root',
      'mcpaas', 'saas',
      'enterprise',
    ];
    for (const t of expected) {
      expect(APP_TYPE_CATEGORIES).toHaveProperty(t);
    }
  });

  test('about is not an app_type', () => {
    expect(APP_TYPE_CATEGORIES).not.toHaveProperty('about');
  });
});

describe('WJTTC ENGINE: per-type slot allocation', () => {
  // Per v6.6.md — sorted ascending by slot count.
  const expectedSlotCounts: Record<string, number> = {
    intent: 9,
    documentation: 9,
    encyclopedia: 9,
    skills: 10,
    'agent-plugin': 11,
    cli: 12,
    library: 12,
    base: 12,
    custom: 12,
    complex: 12,
    sdk: 12,
    wasm: 12,
    html: 12,
    'server-card': 12,
    'skills-plugin': 14,
    frontend: 16,
    website: 16,
    mobile: 16,
    app: 16,
    extension: 16,
    mcp: 17,
    'mcp-database': 17,
    backend: 17,
    'data-science': 17,
    fullstack: 21,
    svelte: 21,
    framework: 21,
    'monorepo-root': 21,
    mcpaas: 24,
    saas: 25,
    enterprise: 33,
  };

  for (const [type, expectedCount] of Object.entries(expectedSlotCounts)) {
    test(`${type} → ${expectedCount} active slots`, () => {
      const cats = APP_TYPE_CATEGORIES[type];
      expect(cats).toBeDefined();
      const count = cats.reduce((sum, cat) => sum + CATEGORY_SIZES[cat], 0) + (APP_TYPE_ADDS[type]?.size ?? 0);
      expect(count).toBe(expectedCount);
    });
  }
});

describe('WJTTC ENGINE: the MCP variants (#336)', () => {
  const used = (type: string) => SLOTS.filter(s => appTypeUsesSlot(type, s)).map(s => s.path);
  test('mcp-stateless counts 15: mcp less database and connection', () => {
    expect(used('mcp-stateless')).toHaveLength(15);
    expect(used('mcp').filter(p => !used('mcp-stateless').includes(p))).toEqual(['stack.database', 'stack.connection']);
  });
  test('mcp and mcp-database count the same 17', () => {
    expect(used('mcp-database')).toEqual(used('mcp'));
    expect(used('mcp')).toHaveLength(17);
  });
});

describe('WJTTC ENGINE: slots a type adds beyond its categories', () => {
  const slot = (path: string) => SLOT_BY_PATH.get(path)!;
  test('skills-plugin uses framework and runtime; cli does not', () => {
    for (const path of ['stack.framework', 'stack.runtime']) {
      expect(appTypeUsesSlot('skills-plugin', slot(path))).toBe(true);
      expect(appTypeUsesSlot('cli', slot(path))).toBe(false);
    }
  });
  test('skills uses framework but not runtime', () => {
    expect(appTypeUsesSlot('skills', slot('stack.framework'))).toBe(true);
    expect(appTypeUsesSlot('skills', slot('stack.runtime'))).toBe(false);
  });
  test('skills uses 10 slots and skills-plugin 14', () => {
    expect(SLOTS.filter(s => appTypeUsesSlot('skills', s)).length).toBe(10);
    expect(SLOTS.filter(s => appTypeUsesSlot('skills-plugin', s)).length).toBe(14);
  });
  test('an added slot sits outside the type\'s categories', () => {
    for (const [type, paths] of Object.entries(APP_TYPE_ADDS)) {
      for (const path of paths) {
        expect(APP_TYPE_CATEGORIES[type]).not.toContain(slot(path).category);
      }
    }
  });
});

describe('WJTTC ENGINE: universal-category extension (Phase 2 — small types now build/ci/host aware)', () => {
  test('cli has universal', () => {
    expect(APP_TYPE_CATEGORIES.cli).toContain('universal');
  });
  test('library has universal', () => {
    expect(APP_TYPE_CATEGORIES.library).toContain('universal');
  });
  test('mcp has universal', () => {
    expect(APP_TYPE_CATEGORIES.mcp).toContain('universal');
  });
  test('frontend has universal', () => {
    expect(APP_TYPE_CATEGORIES.frontend).toContain('universal');
  });
  test('data-science has universal', () => {
    expect(APP_TYPE_CATEGORIES['data-science']).toContain('universal');
  });
});

describe('WJTTC ENGINE: SLOTS array structure invariants', () => {
  test('33 slots total', () => {
    expect(SLOTS.length).toBe(33);
  });

  test('category sizes match canonical', () => {
    const counts: Record<string, number> = {};
    for (const slot of SLOTS) {
      counts[slot.category] = (counts[slot.category] ?? 0) + 1;
    }
    for (const [cat, expected] of Object.entries(CATEGORY_SIZES)) {
      expect(counts[cat]).toBe(expected);
    }
  });

  test('slot indexes 1-33 in order, no gaps', () => {
    const indexes = SLOTS.map(s => s.index).sort((a, b) => a - b);
    for (let i = 0; i < indexes.length; i++) {
      expect(indexes[i]).toBe(i + 1);
    }
  });
});

describe('WJTTC ENGINE: documentation type — minimal-shell (lowest slot count)', () => {
  test('documentation has only project + human', () => {
    expect(APP_TYPE_CATEGORIES.documentation).toEqual(['project', 'human']);
  });
});

describe('WJTTC ENGINE: enterprise type — full-shell (highest slot count)', () => {
  test('enterprise activates all 8 categories', () => {
    const expected: SlotCategory[] = [
      'project', 'frontend', 'backend', 'universal', 'human',
      'enterprise_infra', 'enterprise_app', 'enterprise_ops',
    ];
    expect(new Set(APP_TYPE_CATEGORIES.enterprise)).toEqual(new Set(expected));
  });
});
