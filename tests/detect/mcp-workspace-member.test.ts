/**
 * WJTTC — an MCP SDK declared in the workspace member that names the project (#349)
 *
 * ENGINE: a private or nameless npm/pnpm workspace root whose picked member
 *         depends on the MCP SDK is an MCP server (`mcp`, then narrowed to
 *         `mcp-stateless` or `mcp-database`), with the member named in `found`.
 * BRAKE:  a root that names a package is the project, so its members are not
 *         read; a dev dependency doesn't count; an SDK in a member the picker
 *         doesn't choose doesn't count; a broken member manifest is skipped.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { detectProjectTypeWithRationale } from '../../src/detect/scanner.js';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-mcp-member-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
/** A project folder named `acme-mcp` (the name the picker matches) with `files`. */
function repo(files: Record<string, string>): string {
  const dir = join(root, String(n++), 'acme-mcp');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const json = (v: unknown) => `${JSON.stringify(v)}\n`;
const SDK = { '@modelcontextprotocol/sdk': '^1.0.0' };
const type = (dir: string) => detectProjectTypeWithRationale(dir).type;

describe('ENGINE: the SDK in the member that names the project makes it an MCP server', () => {
  test('private npm workspace, SDK only in packages/server (the one member): mcp, found names it', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/server/package.json': json({ name: '@acme/server', dependencies: SDK }),
    });
    const got = detectProjectTypeWithRationale(dir);
    expect(got.type).toBe('mcp');
    expect(got.found.join(' ')).toContain('packages/server/package.json @modelcontextprotocol/sdk');
  });

  test('nameless, not-private root; member named like the folder: mcp', () => {
    const dir = repo({
      'package.json': json({ workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
      'packages/docs/package.json': json({ name: 'docs' }),
    });
    expect(type(dir)).toBe('mcp');
  });

  test('pnpm-workspace.yaml member list, @modelcontextprotocol/server: mcp', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true }),
      'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n',
      'apps/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { '@modelcontextprotocol/server': '^2.0.0' } }),
    });
    expect(type(dir)).toBe('mcp');
  });

  test('the full read narrows it: no database → mcp-stateless', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-stateless');
  });

  test('the full read narrows it: a driver in the member → mcp-database', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-database');
  });
});

describe('BRAKE: only the picked member of a workspace root, only runtime dependencies', () => {
  test('a root that names a package is the project: an SDK in examples/* does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'acme-lib', workspaces: ['examples/*'], main: 'index.js' }),
      'examples/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('the SDK as a dev dependency of the member does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', devDependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('an SDK in a member the picker does not choose does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp' }),
      'packages/tools/package.json': json({ name: 'tools', dependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('a broken member manifest is skipped, not thrown', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': '{ "name": "acme-mcp", "dependencies": ',
    });
    expect(() => type(dir)).not.toThrow();
    expect(type(dir)).not.toMatch(/^mcp/);
  });
});
