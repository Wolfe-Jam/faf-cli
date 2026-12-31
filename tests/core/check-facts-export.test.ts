/**
 * checkFacts is public API (8.20.1): claude-faf-mcp's faf_check composes it,
 * so the MCP and `faf check --facts` give the same answer from the same code.
 * Checked present AND populated on a real temp repo, and read-only.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import * as api from '../../src/index.js';

const FAF = `faf_version: "3.0"
project:
  name: demo
  main_language: Python
`;

describe('ENGINE: checkFacts export', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'check-facts-export-'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', devDependencies: { typescript: '^5.0.0' } }));
    writeFileSync(join(dir, 'tsconfig.json'), '{}');
    writeFileSync(join(dir, 'index.ts'), 'export const x: number = 1;\n');
    writeFileSync(join(dir, 'project.faf'), FAF);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('checkFacts is exported and finds the wrong language, writing nothing', () => {
    expect(typeof api.checkFacts).toBe('function');
    const data = api.readFaf(join(dir, 'project.faf'));
    const report = api.checkFacts(data, dir);
    const row = report.facts.find((f) => f.path === 'project.main_language');
    expect(row).toEqual(expect.objectContaining({ status: 'question', value: 'Python', detected: 'TypeScript' }));
    expect(report.counts.question).toBeGreaterThanOrEqual(1);
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toBe(FAF);
  });

  test('sameFact is exported: whole words, never Java for JavaScript', () => {
    expect(api.sameFact('Bun (bun build) + tsc', 'Bun')).toBe(true);
    expect(api.sameFact('JavaScript', 'Java')).toBe(false);
  });
});
