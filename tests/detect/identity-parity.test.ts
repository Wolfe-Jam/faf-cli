/**
 * Manifest identity — PARITY contract (stack parity, step 2).
 * Every claimed stack names and describes the project from its manifest.
 */

import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { manifestIdentity } from '../../src/detect/identity.js';
import fixtureSet from './identity-parity-fixtures.json';

interface Fixture {
  name: string;
  files: Record<string, string>;
  expected: Record<string, string | null> | null;
}

const fixtures = fixtureSet.fixtures as Fixture[];

let dir: string;
beforeEach(() => {
  dir = join(tmpdir(), `identity-parity-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('PIT: PARITY: manifest identity — shared fixtures', () => {
  test('fixture set covers every stack', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(20);
  });

  for (const fx of fixtures) {
    test(fx.name, () => {
      for (const [rel, content] of Object.entries(fx.files)) {
        const p = join(dir, rel);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, content);
      }
      expect(manifestIdentity(dir)).toEqual(fx.expected as never);
    });
  }
});
