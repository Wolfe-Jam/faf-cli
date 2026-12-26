/**
 * WJTTC BRAKE — a workspace member's `rmcp.workspace = true` inherits the
 * root's features (#340)
 *
 * In a Cargo workspace a member can take rmcp from `[workspace.dependencies]`.
 * Its features and default-features come from that entry, and the member's own
 * features add to them. A client-only rmcp set at the root is not a server.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { detectProjectTypeWithRationale } from '../../src/detect/scanner.js';

const made: string[] = [];
afterAll(() => { for (const d of made) {rmSync(d, { recursive: true, force: true });} });

/** A workspace in a folder named acme-mcp, with the member acme-mcp (a binary). */
function workspace(rootRmcp: string, memberRmcp: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'faf-rmcp-ws-')), 'acme-mcp');
  made.push(dirname(dir));
  const files: Record<string, string> = {
    'Cargo.toml': `[workspace]\nmembers = ["acme-mcp"]\n\n[workspace.dependencies]\n${rootRmcp}\n`,
    'acme-mcp/Cargo.toml': `[package]\nname = "acme-mcp"\nversion = "0.1.0"\n\n[dependencies]\n${memberRmcp}\n`,
    'acme-mcp/src/main.rs': 'fn main() {}\n',
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const type = (dir: string) => detectProjectTypeWithRationale(dir).type;
const CLIENT = 'rmcp = { version = "0.9", default-features = false, features = ["client"] }';

describe('BRAKE: rmcp inherited from [workspace.dependencies]', () => {
  test('client-only features at the root: not an MCP server (dotted and inline forms)', () => {
    expect(type(workspace(CLIENT, 'rmcp.workspace = true'))).not.toBe('mcp');
    expect(type(workspace(CLIENT, 'rmcp = { workspace = true }'))).not.toBe('mcp');
  });

  test('client-only with default features off, as a [workspace.dependencies.rmcp] table: not a server', () => {
    const root = '\n[workspace.dependencies.rmcp]\nversion = "0.9"\ndefault-features = false\nfeatures = ["client"]';
    expect(type(workspace(root, 'rmcp.workspace = true'))).not.toBe('mcp');
  });

  test('the member adds "server" to the root\'s client features: a server', () => {
    expect(type(workspace(CLIENT, 'rmcp = { workspace = true, features = ["server"] }'))).toBe('mcp');
  });

  test('the root sets "server", or leaves the defaults on: a server', () => {
    expect(type(workspace('rmcp = { version = "0.9", features = ["server"] }', 'rmcp.workspace = true'))).toBe('mcp');
    expect(type(workspace('rmcp = "0.9"', 'rmcp.workspace = true'))).toBe('mcp');
  });
});

describe('BRAKE: the member\'s own settings and comments (#361 review)', () => {
  test('the member\'s default-features = true overrides the root\'s false: a server', () => {
    expect(type(workspace('rmcp = { version = "0.9", default-features = false }', 'rmcp = { workspace = true, default-features = true }'))).toBe('mcp');
  });
  test('workspace = true inside a comment is not inheriting: the member\'s own rmcp is a server', () => {
    expect(type(workspace(CLIENT, 'rmcp = "0.9" # was: workspace = true'))).toBe('mcp');
  });
  test('a feature list inside a trailing comment does not count, in the root or the member', () => {
    expect(type(workspace(`${CLIENT} # add features = ["server"] for the daemon`, 'rmcp.workspace = true'))).not.toBe('mcp');
    expect(type(workspace('serde = "1"', `${CLIENT} # features = ["server"]`))).not.toBe('mcp');
  });
});
