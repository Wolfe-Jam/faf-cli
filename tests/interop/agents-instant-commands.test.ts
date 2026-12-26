/**
 * R8: a .faf that keeps its commands under the legacy `instant_context.commands`
 * (rust-faf-mcp) loses none of them in AGENTS.md: the repo's own lint command
 * is in "Always OK" and "Done when". A top-level `commands` key wins.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { renderAgentsMd } from '../../src/interop/agents.js';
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

  test('a top-level commands key wins over instant_context', () => {
    const data = { ...RUST, commands: { lint: 'cargo clippy --all-targets' } } as FafData;
    expect(declaredCommands(data).lint).toBe('cargo clippy --all-targets');
    expect(declaredCommands(data).test).toBe('cargo test');
  });
});
