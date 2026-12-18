/**
 * WJTTC — a database declared in the workspace member that names the project (#339)
 *
 * ENGINE: for an npm, pnpm or uv workspace, the database check reads the member
 *         that names the project (the rule a Cargo workspace already uses), after
 *         the root's own manifest. An MCP server whose driver is in that member
 *         is `mcp-database`, not `mcp-stateless`.
 * BRAKE:  only a member the root declares and the rule picks is read; dev
 *         dependencies don't count; a member that links out of the project is
 *         not read; the root's own database still wins.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { detectDatabase, narrowMcpType } from '../../src/detect/database.js';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-db-member-')); });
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

describe('ENGINE: the member that names the project is read', () => {
  test('npm workspaces (array): the driver in packages/acme-mcp makes it mcp-database', () => {
    const dir = repo({
      'package.json': json({ name: 'acme-mcp-root', private: true, workspaces: ['packages/*'], dependencies: SDK }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
      'packages/docs/package.json': json({ name: 'docs' }),
    });
    const check = detectDatabase(dir);
    expect(check.database).toEqual({ name: 'PostgreSQL', dependency: 'pg', file: 'packages/acme-mcp/package.json' });
    expect(narrowMcpType('mcp', check)).toEqual({ type: 'mcp-database', note: 'mcp-database: pg in packages/acme-mcp/package.json' });
  });

  test('npm workspaces ({ packages }) and a scoped name: @acme/acme-mcp is matched by its name without the scope', () => {
    const dir = repo({
      'package.json': json({ name: 'root', workspaces: { packages: ['apps/*'] } }),
      'apps/server/package.json': json({ name: '@acme/acme-mcp', dependencies: { mongodb: '^6.0.0' } }),
      'apps/web/package.json': json({ name: '@acme/web' }),
    });
    expect(detectDatabase(dir).database?.file).toBe('apps/server/package.json');
  });

  test('pnpm-workspace.yaml: the only member is read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true }),
      'pnpm-workspace.yaml': 'packages:\n  - "packages/*"\n',
      'packages/server/package.json': json({ name: 'server', dependencies: { mysql2: '^3.0.0' } }),
    });
    expect(detectDatabase(dir).database?.dependency).toBe('mysql2');
  });

  test('uv workspace: the member\'s pyproject.toml is read', () => {
    const dir = repo({
      'pyproject.toml': '[project]\nname = "acme-mcp-root"\nversion = "0.1.0"\n\n[tool.uv.workspace]\nmembers = ["server"]\n',
      'server/pyproject.toml': '[project]\nname = "acme-mcp"\nversion = "0.1.0"\ndependencies = ["mcp>=1.0", "psycopg[binary]>=3"]\n',
    });
    const check = detectDatabase(dir);
    expect(check.database?.file).toBe('server/pyproject.toml');
    expect(check.checked).toContain('server/pyproject.toml');
  });

  test('end to end: the root declares the SDK, the member the driver → type mcp-database', () => {
    const dir = repo({
      'README.md': '# acme-mcp\n',
      'package.json': json({ name: 'acme-mcp-root', private: true, workspaces: ['packages/*'], dependencies: SDK }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
      'packages/acme-mcp/src/index.ts': 'import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";\n',
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-database');
  });

  test('no database anywhere: mcp-stateless, and the note names the member it read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', workspaces: ['packages/*'], dependencies: SDK }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(narrowMcpType('mcp', detectDatabase(dir)).note).toBe('mcp-stateless: no database in package.json, packages/acme-mcp/package.json');
  });
});

describe('BRAKE: only the picked member, only runtime dependencies, only inside the project', () => {
  test('two members, neither named like the project: none is read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', workspaces: ['packages/*'] }),
      'packages/alpha/package.json': json({ name: 'alpha', dependencies: { pg: '^8.0.0' } }),
      'packages/beta/package.json': json({ name: 'beta' }),
    });
    const check = detectDatabase(dir);
    expect(check.database).toBeNull();
    expect(check.checked).toEqual(['package.json']);
  });

  test('a folder the root does not declare is not read', () => {
    const dir = repo({
      'package.json': json({ name: 'root' }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('a driver only in the member\'s devDependencies does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', devDependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('`!` and `**` patterns are passed over', () => {
    const dir = repo({
      'package.json': json({ name: 'root', workspaces: ['!packages/acme-mcp', 'apps/**'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
      'apps/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('a member folder that links out of the project is not read', () => {
    const outside = join(root, 'outside-member');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'package.json'), json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }));
    const dir = repo({ 'package.json': json({ name: 'root', workspaces: ['packages/*'] }) });
    mkdirSync(join(dir, 'packages'), { recursive: true });
    symlinkSync(outside, join(dir, 'packages', 'acme-mcp'));
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('the root\'s own database still wins', () => {
    const dir = repo({
      'package.json': json({ name: 'root', workspaces: ['packages/*'], dependencies: { postgres: '^3.0.0' } }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database?.file).toBe('package.json');
  });
});
