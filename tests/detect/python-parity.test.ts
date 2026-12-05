/**
 * 🏎️ Python detection — PARITY contract (Go composition twin)
 *
 * Shared fixtures in python-parity-fixtures.json run through faf-cli (Truth).
 * Future SDK ports should vendor the same fixtures byte-identical.
 */

import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { detectPythonProject } from '../../src/detect/python.js';
import fixtureSet from './python-parity-fixtures.json';

interface Fixture {
  name: string;
  files: Record<string, string>;
  expected: Record<string, unknown>;
}

const fixtures = fixtureSet.fixtures as Fixture[];

let dir: string;
beforeEach(() => {
  dir = join(tmpdir(), `python-parity-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function materialize(files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}

describe('PIT: PARITY: Python detection — shared fixtures (TS engine = the Truth)', () => {
  test('fixture set is non-trivial', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(40);
  });

  for (const fx of fixtures) {
    test(fx.name, () => {
      materialize(fx.files);
      const result = detectPythonProject(dir);
      expect(result).not.toBeNull();
      expect(result).toEqual(fx.expected);
    });
  }
});
