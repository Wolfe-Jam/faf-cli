/**
 * WJTTC: the `base`, `custom` and `complex` app types (app-types brief,
 * step 3). `base` is the 12 slots every app uses. `custom` and `complex` use
 * those 12, and every other slot is on unless the file marks it
 * `slotignored`: faf never opens or closes one.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { spawnSync } from 'child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { stringify } from 'yaml';
import { SLOTS, appTypeSlots, appTypeUsesSlot, closestType, fileUsesSlot, FILE_DECIDES_TYPES } from '../../src/core/slots.js';
import { assembleFreshFaf, slotsForType, slotsForTypeFromRepo, updateExistingFaf } from '../../src/detect/assemble.js';
import { serializeFaf } from '../../src/interop/faf.js';
import { scoreCeiling } from '../../src/core/ceiling.js';
import { typedNoneHints } from '../../src/core/typed-none.js';
import { scoreFafYaml } from '../../src/core/scorer.js';

const slot = (path: string) => SLOTS.find(s => s.path === path)!;
const library = appTypeSlots('library')!;

/** A file of `type` with every slot library leaves out marked slotignored,
 *  every library slot filled, and `extra` laid over it. */
function fileOf(type: string, extra: Record<string, Record<string, string>> = {}): Record<string, unknown> {
  const data: Record<string, Record<string, string>> = {
    project: { name: 'shop', goal: 'Sell things', main_language: 'Rust', type },
    human_context: { who: 'a', what: 'b', why: 'c', where: 'd', when: 'e', how: 'f' },
    stack: {}, monorepo: {},
  };
  for (const p of library.slotignored) {const [s, f] = p.split('.'); (data[s] ??= {})[f] = 'slotignored';}
  for (const p of ['stack.build', 'stack.cicd', 'stack.hosting']) {data.stack[p.split('.')[1]] = 'yes';}
  for (const [s, fields] of Object.entries(extra)) {Object.assign((data[s] ??= {}), fields);}
  return data;
}

describe('ENGINE: base is the 12 slots every app uses', () => {
  test('base uses exactly the slots library uses', () => {
    expect(appTypeSlots('base')).toEqual(library);
    expect(library.active).toHaveLength(12);
  });
});

describe('BRAKE: custom and complex: the file decides the slots beyond the 12', () => {
  test('appTypeSlots: custom decides its 9 other free slots and leaves out the 12 Advanced; complex decides all 21', () => {
    const advanced = SLOTS.filter(s => s.category.startsWith('enterprise')).map(s => s.path);
    expect(advanced).toHaveLength(12);
    const custom = appTypeSlots('custom')!;
    expect(custom.active).toEqual(library.active);
    expect(custom.slotignored).toEqual(advanced);
    expect(custom.byFile).toEqual(library.slotignored.filter(p => !advanced.includes(p)));
    expect(custom.byFile).toHaveLength(9);
    const complex = appTypeSlots('complex')!;
    expect(complex.active).toEqual(library.active);
    expect(complex.slotignored).toEqual([]);
    expect(complex.byFile).toEqual(library.slotignored);
    expect([...FILE_DECIDES_TYPES].sort()).toEqual(['complex', 'custom']);
  });

  test('a slot is on unless the file marks it slotignored', () => {
    const data = fileOf('custom', { stack: { database: '' } });
    expect(appTypeUsesSlot('custom', slot('stack.database'))).toBe(false);
    expect(fileUsesSlot(data, slot('stack.database'))).toBe(true);
    expect(fileUsesSlot(data, slot('stack.frontend'))).toBe(false);
    expect(fileUsesSlot(data, slot('stack.build'))).toBe(true);
  });

  test('faf edit keeps an on slot on and an off slot off (custom)', () => {
    const data = fileOf('custom', { stack: { database: '' } });
    const out = slotsForType(data) as { stack: Record<string, string> };
    expect(out.stack.database).toBe('');
    expect(out.stack.frontend).toBe('slotignored');
  });

  test('the score counts the 12 and the slots the file has on: 13 for custom with database on', () => {
    const r = scoreFafYaml(stringify(fileOf('custom', { stack: { database: '' } })));
    expect(r.active).toBe(13);
    expect(r.populated).toBe(12);
  });

  test('complex: faf leaves fafb\'s Advanced slots as they are, empty or filled', () => {
    const data = fileOf('complex', { monorepo: { packages_count: '36', workspaces: '', admin: 'slotignored' } });
    const out = slotsForType(data) as { monorepo: Record<string, string> };
    expect(out.monorepo.packages_count).toBe('36');
    expect(out.monorepo.workspaces).toBe('');
    expect(out.monorepo.admin).toBe('slotignored');
  });

  test('changing a library file to custom opens nothing and closes nothing', () => {
    const lib = fileOf('library');
    const asCustom = slotsForType({ ...lib, project: { ...(lib.project as object), type: 'custom' } }) as { stack: Record<string, string> };
    for (const p of library.slotignored.filter(p => p.startsWith('stack.'))) {expect(asCustom.stack[p.split('.')[1]]).toBe('slotignored');}
    expect(scoreFafYaml(stringify(asCustom)).active).toBe(12);
  });
});

const made: string[] = [];
afterAll(() => { for (const d of made) {rmSync(d, { recursive: true, force: true });} });
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'faf-base-custom-'));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
type Faf = { stack: Record<string, string>; monorepo: Record<string, string> };
/** A Node CLI repo: detection reads it as a type that leaves out database and frontend. */
const NODE_CLI = { 'package.json': JSON.stringify({ name: 'shop', bin: { shop: 'cli.js' }, dependencies: { commander: '^12.0.0' } }) };

describe('BRAKE: faf auto never opens or closes a slot the custom file decides', () => {
  test('an on, empty slot stays on although detection reads the repo as a type that leaves it out', () => {
    const out = updateExistingFaf(repo(NODE_CLI), fileOf('custom', { stack: { database: '' } })) as Faf;
    expect(out.stack.database).toBe('');
  });

  test('an off slot opens with the fact when the repo verifies one (custom: on where the repo shows it)', () => {
    const dir = repo({ 'package.json': JSON.stringify({ name: 'shop', dependencies: { react: '^19.0.0' } }) });
    const out = updateExistingFaf(dir, fileOf('custom')) as Faf;
    expect(out.stack.frontend).toBe('React');
  });

  test('an off slot with no fact in the repo stays off', () => {
    const out = updateExistingFaf(repo(NODE_CLI), fileOf('custom')) as Faf;
    expect(out.stack.database).toBe('slotignored');
  });

  test('an on, empty slot takes the repo\'s fact', () => {
    const out = updateExistingFaf(repo(NODE_CLI), fileOf('custom', { stack: { runtime: '' } })) as Faf;
    expect(out.stack.runtime).toBe('Node.js');
  });

  test('a slot the file doesn\'t hold: on with a verified fact, slotignored without one', () => {
    const data = fileOf('custom');
    delete (data.stack as Record<string, string>).runtime;
    delete (data.stack as Record<string, string>).database;
    const out = updateExistingFaf(repo(NODE_CLI), data) as Faf;
    expect(out.stack.runtime).toBe('Node.js');
    expect(out.stack.database).toBe('slotignored');
  });

  test('a second faf auto changes nothing', () => {
    const dir = repo(NODE_CLI);
    const once = updateExistingFaf(dir, fileOf('custom', { stack: { database: '', runtime: '' } }));
    expect(updateExistingFaf(dir, once)).toEqual(once);
  });
});

const PNPM_WORKSPACE = {
  'package.json': JSON.stringify({ name: 'mono', private: true, workspaces: ['packages/*'] }),
  'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
  'pnpm-lock.yaml': 'lockfileVersion: 9.0\n',
};

describe('BRAKE: the custom type leaves out the 12 Advanced slots', () => {
  test('faf auto marks them slotignored, held or not, even where the repo shows a fact', () => {
    const data = fileOf('custom', { stack: { package_manager: '' } });
    delete (data.stack as Record<string, string>).workspaces;
    const out = updateExistingFaf(repo(PNPM_WORKSPACE), data) as Faf;
    expect(out.stack.package_manager).toBe('slotignored');
    expect(out.stack.workspaces).toBe('slotignored');
  });

  test('a value a person typed there is kept, as for every type', () => {
    const out = slotsForType(fileOf('custom', { monorepo: { packages_count: '4' } })) as Faf;
    expect(out.monorepo.packages_count).toBe('4');
  });
});

describe('BRAKE: faf auto leaves complex\'s Advanced slots exactly as written', () => {
  test('a pnpm workspace fills no Advanced slot, empty or not', () => {
    const dir = repo(PNPM_WORKSPACE);
    const data = fileOf('complex', { stack: { package_manager: '' }, monorepo: { packages_count: '36', workspaces: '', admin: 'slotignored' } });
    const out = updateExistingFaf(dir, data) as Faf;
    expect(out.stack.package_manager).toBe('');
    expect(out.monorepo.packages_count).toBe('36');
    expect(out.monorepo.workspaces).toBe('');
    expect(out.monorepo.admin).toBe('slotignored');
  });
});

describe('ENGINE: the ceiling and the typed-words hints read a custom file\'s own slots', () => {
  const yaml = stringify(fileOf('custom', { stack: { database: 'None' } }));
  test('database \'None\' on a custom file with database on caps the score', () => {
    const c = scoreCeiling(yaml, scoreFafYaml(yaml));
    expect(c?.causes).toEqual(["stack.database 'None'"]);
  });
  test('the hint never says the type doesn\'t use an on slot', () => {
    const hints = typedNoneHints(yaml, scoreFafYaml(yaml));
    expect(hints.join('\n')).not.toContain("doesn't use it");
  });
});

describe('BRAKE: complex is fafb\'s to write', () => {
  test('faf edit project.type complex is refused and the file is unchanged', () => {
    const dir = repo({ 'project.faf': stringify(fileOf('library')) });
    const before = readFileSync(join(dir, 'project.faf'), 'utf-8');
    const cli = join(import.meta.dir, '..', '..', 'src', 'cli.ts');
    const r = spawnSync('bun', [cli, 'edit', 'project.type', 'complex'], { cwd: dir, env: { ...process.env, HOME: dir }, encoding: 'utf-8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('complex is the app type fafb writes');
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toBe(before);
  });
});

/** A Node repo no named type matches, with a PostgreSQL driver: a backend fact. */
const NODE_PG = { 'package.json': JSON.stringify({ name: 'jobs', dependencies: { pg: '^8.0.0' } }), 'index.js': 'require("pg")\n' };
const FREE_NINE = ['frontend', 'css_framework', 'ui_library', 'state_management', 'backend', 'api_type', 'runtime', 'database', 'connection'];

describe('BRAKE: no named type — base, or custom when the repo shows frontend or backend facts', () => {
  test('a repo with no match and no facts beyond its runtime is base: the 12, runtime left out, no note', () => {
    const out = assembleFreshFaf(repo({ 'package.json': JSON.stringify({ name: 'tool', dependencies: { lodash: '^4.0.0' } }), 'index.js': 'x\n' })) as Faf & { project: Record<string, string> };
    expect(out.project.type).toBe('base');
    for (const f of FREE_NINE) {expect(out.stack[f]).toBe('slotignored');}
    expect(serializeFaf(out)).toMatch(/^ {2}type: base$/m);
  });

  test('a repo with no match and a database is custom (closest: backend): database, connection and runtime on, the rest out', () => {
    const out = assembleFreshFaf(repo(NODE_PG)) as Faf & { project: Record<string, string> };
    expect(out.project.type).toBe('custom');
    expect(out.stack.database).toBe('PostgreSQL');
    expect(out.stack.connection).toBe('pg');
    expect(out.stack.runtime).toBe('Node.js');
    for (const f of ['frontend', 'css_framework', 'ui_library', 'state_management', 'backend', 'api_type']) {expect(out.stack[f]).toBe('slotignored');}
    for (const s of SLOTS.filter(x => x.category.startsWith('enterprise') && x.path.startsWith('stack.'))) {
      expect(out.stack[s.path.slice('stack.'.length)]).toBe('slotignored');
    }
    expect(serializeFaf(out)).toMatch(/^ {2}type: custom {2}# closest: backend$/m);
  });

  test('closest: backend facts only, frontend facts only, both; runtime alone is none', () => {
    expect(closestType({ database: 'PostgreSQL', runtime: 'Node.js' })).toBe('backend');
    expect(closestType({ ui_library: 'Radix' })).toBe('frontend');
    expect(closestType({ frontend: 'React', backend: 'Express' })).toBe('fullstack');
    expect(closestType({ runtime: 'Node.js', frontend: '', database: 'slotignored' })).toBeNull();
  });

  test('faf auto: a base file becomes custom when the repo shows a database, and never goes back', () => {
    const dir = repo(NODE_PG);
    const once = updateExistingFaf(dir, fileOf('base')) as Faf & { project: Record<string, string>; _meta?: { closest?: string } };
    expect(once.project.type).toBe('custom');
    expect(once._meta?.closest).toBe('backend');
    expect(once.stack.database).toBe('PostgreSQL');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'jobs', dependencies: {} }));
    const later = updateExistingFaf(dir, { ...once, _meta: undefined }) as Faf & { project: Record<string, string> };
    expect(later.project.type).toBe('custom');
    expect(later.stack.database).toBe('PostgreSQL');
  });

  test('faf auto never turns a named type into base or custom', () => {
    const out = updateExistingFaf(repo(NODE_PG), fileOf('cli')) as Faf & { project: Record<string, string> };
    expect(out.project.type).toBe('cli');
  });

  test('faf edit project.type base runs the same detection: a repo with a database gets custom', () => {
    const out = slotsForTypeFromRepo(repo(NODE_PG), fileOf('base')) as Faf & { project: Record<string, string>; _meta?: { closest?: string } };
    expect(out.project.type).toBe('custom');
    expect(out._meta?.closest).toBe('backend');
    expect(out.stack.database).toBe('PostgreSQL');
  });

  test('faf edit project.type custom on a repo with no facts: a slot the file had on stays on; the rest are left out', () => {
    const custom = slotsForTypeFromRepo(repo({ 'notes.txt': 'hi' }), { ...fileOf('backend', { stack: { backend: 'Express' } }), project: { name: 'x', type: 'custom' } }) as Faf;
    expect(custom.stack.backend).toBe('Express');
    expect(custom.stack.css_framework).toBe('slotignored');
  });

  test('a named library stays library on a repo with a database', () => {
    const data = fileOf('library');
    const out = updateExistingFaf(repo(NODE_PG), data) as Faf & { project: Record<string, string> };
    expect(out.project.type).toBe('library');
  });
});

describe('BRAKE: review fixes on #376', () => {
  test('base has no note on its type line, even where a signal was read first (build.zig)', () => {
    const out = assembleFreshFaf(repo({ 'build.zig': '' })) as Faf & { project: Record<string, string> };
    expect(out.project.type).toBe('base');
    expect(serializeFaf(out)).toMatch(/^ {2}type: base$/m);
  });

  test('faf edit project.type base never writes closest into a _meta the file keeps', () => {
    const out = slotsForTypeFromRepo(repo(NODE_PG), { ...fileOf('base'), _meta: { mine: true } }) as Faf & { project: Record<string, string>; _meta?: Record<string, unknown> };
    expect(out.project.type).toBe('custom');
    expect(out._meta).toEqual({ mine: true });
  });

  test('Tailwind in devDependencies is the app\'s CSS: it opens css_framework in a custom file', () => {
    const dir = repo({ 'package.json': JSON.stringify({ name: 'shop', dependencies: { pg: '^8.0.0' }, devDependencies: { tailwindcss: '^4.0.0' } }), 'index.js': 'x\n' });
    const out = updateExistingFaf(dir, fileOf('custom')) as Faf;
    expect(out.stack.css_framework).toBe('Tailwind CSS');
  });

  test('a database framework only in devDependencies is a tool: it never makes a repo custom', () => {
    const out = assembleFreshFaf(repo({ 'package.json': JSON.stringify({ name: 'jobs', devDependencies: { prisma: '^5.0.0', '@types/pg': '^8.0.0' } }), 'index.js': 'x\n' })) as Faf & { project: Record<string, string> };
    expect(out.project.type).toBe('base');
    expect(out.stack.database).toBe('slotignored');
  });
});
