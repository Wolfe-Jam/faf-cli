/**
 * R8: a .faf that keeps its commands under the legacy `instant_context.commands`
 * (rust-faf-mcp) loses none of them in AGENTS.md: the repo's own lint command
 * is in "Always OK" and "Done when". A top-level `commands` key wins.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { readFileSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';
import { join } from 'path';
import { tmpdir } from 'os';
import { renderAgentsMd } from '../../src/interop/agents.js';
import { renderGeminiMd } from '../../src/interop/gemini.js';
import { enrichFromRepo } from '../../src/detect/enrich.js';
import { declaredCommands } from '../../src/interop/command-note.js';
import { tempDirs } from '../helpers/temp-dirs.js';
import type { FafData } from '../../src/core/types.js';

const tempFolders = tempDirs();
afterAll(() => tempFolders.removeAll());

const RUST: FafData = {
  project: { name: 'rust-demo', main_language: 'Rust', type: 'mcp' },
  instant_context: {
    commands: { build: 'cargo build', test: 'cargo test', lint: 'cargo clippy -- -D warnings', fmt: 'cargo fmt --check' },
  },
} as unknown as FafData;

describe('BRAKE: commands under instant_context reach AGENTS.md (R8)', () => {
  test('a bare render keeps the lint command in Always OK and Done when', () => {
    const md = renderAgentsMd(RUST);
    expect(md).toMatch(/Always OK:[^\n]*`cargo clippy -- -D warnings`/);
    expect(md).toMatch(/Done when:[^\n]*`cargo clippy -- -D warnings` exits 0/);
  });

  test('export enrichment keeps them over what it detects from Cargo.toml', () => {
    const dir = tempFolders.mkdtemp(join(tmpdir(), 'faf-r8-'));
    writeFileSync(join(dir, 'Cargo.toml'), '[package]\nname = "rust-demo"\nversion = "0.1.0"\n');
    const out = enrichFromRepo(dir, RUST);
    expect(out.commands?.lint).toBe('cargo clippy -- -D warnings');
    expect(out.commands?.build).toBe('cargo build');
    const md = renderAgentsMd(out);
    expect(md).toMatch(/Done when:[^\n]*`cargo clippy -- -D warnings` exits 0/);
  });

  test('a top-level commands block wins whole: leftover legacy commands never come back', () => {
    const data = { ...RUST, commands: { lint: 'cargo clippy --all-targets' } } as FafData;
    expect(declaredCommands(data)).toEqual({ lint: 'cargo clippy --all-targets' });
    const md = renderAgentsMd(data);
    expect(md).not.toContain('cargo clippy -- -D warnings');
    expect(md).toMatch(/Done when:[^\n]*`cargo clippy --all-targets` exits 0/);
  });

  test('a hand-authored null still keeps the detected command out', () => {
    const dir = tempFolders.mkdtemp(join(tmpdir(), 'faf-r8-'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'vitest', lint: 'eslint .' } }));
    const data = { project: { name: 'demo' }, commands: { lint: null } } as unknown as FafData;
    const md = renderAgentsMd(enrichFromRepo(dir, data));
    expect(md).not.toMatch(/Done when:[^\n]*lint/);
  });

  test('GEMINI.md keeps them too, with nothing to detect', () => {
    const dir = tempFolders.mkdtemp(join(tmpdir(), 'faf-r8-'));
    const md = renderGeminiMd(enrichFromRepo(dir, RUST));
    expect(md).toContain('cargo clippy -- -D warnings');
    expect(md).toContain('cargo test');
  });

  test('publish is never in the setup block (Ask first)', () => {
    const data = { ...RUST, instant_context: { commands: { build: 'cargo build', publish: 'cargo publish', test: 'cargo test' } } } as unknown as FafData;
    const md = renderAgentsMd(data);
    expect(md).not.toContain('cargo publish');
    expect(md).toContain('publish/release');
  });

  test('faf export --agents on a written .faf keeps the lint command', () => {
    const dir = tempFolders.mkdtemp(join(tmpdir(), 'faf-r8-'));
    writeFileSync(join(dir, 'Cargo.toml'), '[package]\nname = "rust-demo"\nversion = "0.1.0"\n');
    writeFileSync(join(dir, 'README.md'), '# rust-demo\n');
    writeFileSync(join(dir, 'project.faf'), [
      'faf_version: "3.3"', 'project:', '  name: rust-demo', '  main_language: Rust', '  type: mcp',
      'instant_context:', '  commands:', '    build: cargo build', '    test: cargo test', '    lint: cargo clippy -- -D warnings', '',
    ].join('\n'));
    const r = spawnSync('bun', [join(import.meta.dir, '../../src/cli.ts'), 'export', '--agents'], { cwd: dir, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1', HOME: tempFolders.mkdtemp(join(tmpdir(), 'faf-r8-home-')) } });
    expect(r.status).toBe(0);
    const md = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
    expect(md).toMatch(/Always OK:[^\n]*`cargo clippy -- -D warnings`/);
    expect(md).toMatch(/Done when:[^\n]*`cargo clippy -- -D warnings` exits 0/);
  });
});
