/**
 * WJTTC BRAKE — `faf edit project.type` keeps the read check (#340, from #338)
 *
 * Setting a type rebuilds the slots (the type owns them), and that new data
 * still carries the file it was read from. So writeFaf refuses to write it
 * over a project.faf that changed on disk since the read: an edit made
 * meanwhile is never written over.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { readFaf, writeFaf } from '../../src/interop/faf.js';
import { withTypeSlots } from '../../src/commands/edit.js';
import { fafSourceOf } from '../../src/core/faf-source.js';

const made: string[] = [];
afterAll(() => { for (const d of made) {rmSync(d, { recursive: true, force: true });} });

const FAF = 'faf_version: "3.0"\nproject:\n  name: acme\n  type: library\n  goal: Ship it\n';

describe('BRAKE: the new type\'s data carries the read', () => {
  test('withTypeSlots keeps the file the data was read from', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faf-edit-type-'));
    made.push(dir);
    const path = join(dir, 'project.faf');
    writeFileSync(path, FAF);
    const data = readFaf(path);
    (data as { project: Record<string, unknown> }).project.type = 'mcp-stateless';
    expect(fafSourceOf(withTypeSlots(data))).toBe(fafSourceOf(data));
  });

  test('a project.faf changed on disk since the read is not written over', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faf-edit-type-'));
    made.push(dir);
    const path = join(dir, 'project.faf');
    writeFileSync(path, FAF);
    const data = readFaf(path);
    (data as { project: Record<string, unknown> }).project.type = 'mcp-stateless';
    const meanwhile = FAF.replace('Ship it', 'Ship it, said someone else');
    writeFileSync(path, meanwhile);
    expect(() => writeFaf(path, withTypeSlots(data))).toThrow();
    expect(readFileSync(path, 'utf-8')).toBe(meanwhile);
  });
});
