import { describe, test, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'fs';
import { spawnSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { readFafFromString } from '../../src/interop/faf.js';
import { checkCommand } from '../../src/commands/check.js';
import { checkFacts, sameFact, type FactRow } from '../../src/core/fact-check.js';

// `faf check --facts`: the file's facts against the repo, read-only.
// The repo below has the shape of mcp-server-card-check (a TypeScript CLI on
// npm, ajv, GitHub Actions); CORRECT is a correct project.faf for it.

const git = (cwd: string, ...args: string[]) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf-8' });

function makeRepo(dir: string): void {
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, '.github', 'workflows'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name: 'card-check',
    version: '0.4.1',
    bin: { 'card-check': 'dist/cli.js' },
    scripts: { build: 'tsc', test: 'node --test' },
    dependencies: { ajv: '^8.17.1', 'ajv-formats': '^3.0.1' },
    devDependencies: { typescript: '^5.6.0' },
  }, null, 2));
  writeFileSync(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "outDir": "dist" } }\n');
  writeFileSync(join(dir, 'src', 'cli.ts'), 'console.log("card-check");\n');
  writeFileSync(join(dir, 'README.md'), '# card-check\n');
  writeFileSync(join(dir, '.github', 'workflows', 'ci.yml'), 'on: push\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n');
}

const CORRECT = `faf_version: "3.0"
project:
  name: card-check
  goal: "Check an MCP server's Server Card against the spec"
  main_language: TypeScript
  type: cli
stack:
  hosting: "npm; Cloudflare Workers for the web version"
  build: TypeScript (tsc)
  cicd: GitHub Actions
human_context:
  who: "People who run MCP servers"
  what: "A checker for MCP Server Cards"
tech_stack:
  - TypeScript
  - ajv
  - ajv-formats
key_files:
  - package.json
  - src/cli.ts
  - README.md
commands:
  build: npm run build
  test: npm run test
`;

/** The six wrong facts from OPS's test (2026-12-30). */
const WRONG = CORRECT
  .replace('main_language: TypeScript', 'main_language: Python')
  .replace('cicd: GitHub Actions', 'cicd: CircleCI')
  .replace('build: TypeScript (tsc)', 'build: Webpack')
  .replace('  - ajv-formats', '  - django')
  .replace('test: npm run test', 'test: pytest')
  .replace('src/cli.ts', 'src/gone.ts');

function facts(dir: string, yaml: string): FactRow[] {
  writeFileSync(join(dir, 'project.faf'), yaml);
  return checkFacts(readFafFromString(yaml, join(dir, 'project.faf')), dir).facts;
}

const questions = (rows: FactRow[]) => rows.filter(f => f.status === 'question').map(f => `${f.path}=${f.value}`);

describe('BRAKE: check --facts', () => {
  let dir: string;

  beforeEach(() => {
    dir = join(tmpdir(), `faf-test-facts-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    makeRepo(dir);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('a correct file has nothing to check', () => {
    expect(questions(facts(dir, CORRECT))).toEqual([]);
  });

  test('all six wrong facts are reported', () => {
    expect(questions(facts(dir, WRONG)).sort()).toEqual([
      'commands.test=pytest',
      'key_files=src/gone.ts',
      'project.main_language=Python',
      'stack.build=Webpack',
      'stack.cicd=CircleCI',
      'tech_stack=django',
    ]);
  });

  test('the repo value is shown beside a wrong fact', () => {
    const cicd = facts(dir, WRONG).find(f => f.path === 'stack.cicd');
    expect(cicd?.detected).toBe('GitHub Actions');
  });

  test('the goal and the six W\'s are only a person\'s to confirm', () => {
    const rows = facts(dir, CORRECT);
    const person = rows.filter(f => f.status === 'person').map(f => f.path);
    expect(person).toEqual(['project.goal', 'human_context.who', 'human_context.what']);
    expect(rows.some(f => f.path.startsWith('human_context.') && f.status !== 'person')).toBe(false);
  });

  test('a fact detection finds nothing for is not checked, never wrong', () => {
    const hosting = facts(dir, CORRECT).find(f => f.path === 'stack.hosting');
    expect(hosting?.status).toBe('not-checked');
  });

  test('a type the repo reads differently is a question (type is not a slot)', () => {
    const type = facts(dir, CORRECT.replace('type: cli', 'type: library')).find(f => f.path === 'project.type');
    expect(type?.status).toBe('question');
    expect(type?.detected).toBe('cli');
  });

  test('a real disagreement on a correct file is a question: hosting with a vercel.json', () => {
    writeFileSync(join(dir, 'vercel.json'), '{}\n');
    const hosting = facts(dir, CORRECT.replace('hosting: "npm; Cloudflare Workers for the web version"', 'hosting: npm + Homebrew'))
      .find(f => f.path === 'stack.hosting');
    expect(hosting?.status).toBe('question');
    expect(hosting?.detected).toBe('Vercel');
  });

  test('Java is not JavaScript', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'js-app', version: '1.0.0', main: 'index.js' }));
    rmSync(join(dir, 'tsconfig.json'));
    rmSync(join(dir, 'src', 'cli.ts'));
    writeFileSync(join(dir, 'index.js'), 'module.exports = 1;\n');
    const lang = facts(dir, 'faf_version: "3.0"\nproject:\n  name: js-app\n  main_language: Java\n')
      .find(f => f.path === 'project.main_language');
    expect(lang?.status).toBe('question');
    expect(lang?.detected).toBe('JavaScript');
  });

  test('nothing is written: project.faf, .faf-dna and git status are the same after a run', () => {
    writeFileSync(join(dir, 'project.faf'), WRONG);
    writeFileSync(join(dir, '.faf-dna'), 'birth: kept\n');
    writeFileSync(join(dir, '.gitignore'), '.faf-dna\n');
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'base');
    const status = () => git(dir, 'status', '--porcelain', '--ignored').stdout;
    const before = { status: status(), faf: readFileSync(join(dir, 'project.faf')), dna: readFileSync(join(dir, '.faf-dna')) };

    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    const exitSpy = spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    checkCommand(join(dir, 'project.faf'), { facts: true });
    checkCommand(join(dir, 'project.faf'), { facts: true, json: true });
    logSpy.mockRestore();
    exitSpy.mockRestore();

    expect(status()).toBe(before.status);
    expect(readFileSync(join(dir, 'project.faf')).equals(before.faf)).toBe(true);
    expect(readFileSync(join(dir, '.faf-dna')).equals(before.dna)).toBe(true);
  });

  test('a mismatch warns (exit 0); --fail-on-mismatch exits 1; --json carries the same result', () => {
    writeFileSync(join(dir, 'project.faf'), WRONG);
    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    const exitSpy = spyOn(process, 'exit').mockImplementation((() => undefined) as never);

    checkCommand(join(dir, 'project.faf'), { facts: true });
    const warned = exitSpy.mock.calls.length;
    exitSpy.mockClear();
    checkCommand(join(dir, 'project.faf'), { facts: true, failOnMismatch: true });
    const failed = exitSpy.mock.calls.map(c => c[0]);
    logSpy.mockClear();
    exitSpy.mockClear();
    checkCommand(join(dir, 'project.faf'), { facts: true, json: true });
    const json = JSON.parse(String(logSpy.mock.calls[0][0]));

    logSpy.mockRestore();
    exitSpy.mockRestore();

    expect(warned).toBe(0);
    expect(failed).toEqual([1]);
    expect(json.counts.question).toBe(6);
    expect(json.facts.filter((f: FactRow) => f.status === 'question')).toHaveLength(6);
  });

  test('--strict keeps its meaning (require 100%) with --facts', () => {
    writeFileSync(join(dir, 'project.faf'), CORRECT);
    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    const exitSpy = spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    checkCommand(join(dir, 'project.faf'), { facts: true, strict: true });
    const exits = exitSpy.mock.calls.map(c => c[0]);
    logSpy.mockRestore();
    exitSpy.mockRestore();
    expect(exits).toEqual([1]);
  });
});

describe('ENGINE: sameFact matches whole words', () => {
  test.each([
    ['Bun (bun build) + tsc', 'Bun', true],
    ['bun run build — clean, bundle src/cli.ts to dist, then tsc', 'bun run build', true],
    ['TypeScript (tsc)', 'TypeScript (tsc)', true],
    ['github actions', 'GitHub Actions', true],
    ['Node.js', 'Node.js', true],
    ['JavaScript', 'Java', false],
    ['Java', 'JavaScript', false],
    ['Django', 'Go', false],
    ['Go', 'Django', false],
    ['C#', 'C', false],
    ['CircleCI', 'GitHub Actions', false],
    ['pytest', 'npm run test', false],
  ])('%p vs %p → %p', (a, b, want) => {
    expect(sameFact(a, b)).toBe(want);
  });
});
