/**
 * The tie flag (finish line: PLANET-FAF faf-core/TIE-FLAG-8-19-0.md). When two
 * values have an equal claim on a slot faf picks one, notes the other on the
 * line, and the person decides in `faf go` — once.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { spawnSync } from 'child_process';
import { offerInterview } from '../../src/commands/interview';
import { askTies } from '../../src/commands/go';
import { pendingTies, resolveTie, tieNote } from '../../src/core/tie-note';
import { assembleFreshFaf } from '../../src/detect/assemble';
import type { FieldDone } from '../../src/ui/suggest-field';

const ROOT = join(import.meta.dir, '../..');
const CLI = join(ROOT, 'src/cli.ts');
const NOTE = /# picked by faf; also found: /;

let dirs: string[] = [];
afterEach(() => { for (const d of dirs) {rmSync(d, { recursive: true, force: true });} dirs = []; });
const temp = (prefix: string): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(d);
  return d;
};
function repo(files: Record<string, string>): string {
  const d = temp('faf-tie-');
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(d, name)), { recursive: true });
    writeFileSync(join(d, name), text);
  }
  return d;
}
function faf(dir: string, args: string[], input = ''): { status: number | null; stdout: string } {
  const r = spawnSync('bun', [CLI, ...args], { cwd: dir, input, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1', HOME: temp('home-') } });
  return { status: r.status, stdout: r.stdout };
}
const fafText = (dir: string): string => readFileSync(join(dir, 'project.faf'), 'utf-8');
const line = (text: string, key: string): string => text.split('\n').find(l => l.trimStart().startsWith(`${key}:`)) ?? '';

const COMPOSE_FLY = {
  'docker-compose.yml': 'services:\n  web:\n    build: .\n',
  'fly.toml': 'app = "shop"\n',
  'app.py': 'print(1)\n',
};
const RAILWAY_K8S = {
  'railway.toml': '[build]\n',
  'kubernetes.yml': 'apiVersion: v1\nkind: Service\n',
  'app.py': 'print(1)\n',
};
const TROPHY = readFileSync(join(ROOT, 'project.faf'), 'utf-8');
const TROPHY_TIE = TROPHY.replace(/^( {2}hosting: npm \+ Homebrew)$/m, `$1 #${tieNote(['GitHub Releases'])}`);

describe('ENGINE: the Done test', () => {
  test('Compose + fly.toml: hosting is Fly.io, noting Docker Compose', () => {
    const dir = repo(COMPOSE_FLY);
    expect(faf(dir, ['auto']).status).toBe(0);
    const l = line(fafText(dir), 'hosting');
    expect(l).toMatch(/hosting: Fly\.io # picked by faf; also found: Docker Compose \(faf go asks\)$/);
    expect(pendingTies(fafText(dir))).toEqual([{ path: 'stack.hosting', value: 'Fly.io', others: ['Docker Compose'] }]);
  });

  test('a Turbo-Cat tie that reaches the file gets the same note', () => {
    const dir = repo(RAILWAY_K8S);
    expect(faf(dir, ['auto']).status).toBe(0);
    expect(line(fafText(dir), 'hosting')).toMatch(/hosting: Kubernetes # picked by faf; also found: Railway/);
  });

  test('an existing file whose empty hosting faf auto fills is flagged', () => {
    const dir = repo({ ...COMPOSE_FLY, 'project.faf': 'project:\n  name: shop\n  type: backend\nstack:\n  hosting:\n  build: pip\n' });
    expect(faf(dir, ['auto']).status).toBe(0);
    expect(line(fafText(dir), 'hosting')).toMatch(/hosting: Fly\.io # picked by faf; also found: Docker Compose/);
  });
});

describe('BRAKE: no flag where there is no tie', () => {
  test('a slot that already had a value: unchanged, no note', () => {
    const dir = repo({ ...COMPOSE_FLY, 'project.faf': 'project:\n  name: shop\n  type: backend\nstack:\n  hosting: Heroku\n  build: pip\n' });
    expect(faf(dir, ['auto']).status).toBe(0);
    expect(line(fafText(dir), 'hosting')).toBe('  hosting: Heroku');
  });

  test("the person's own comment on the empty line is kept, no note added", () => {
    const dir = repo({ ...COMPOSE_FLY, 'project.faf': 'project:\n  name: shop\n  type: backend\nstack:\n  hosting: # ask ops\n  build: pip\n' });
    faf(dir, ['auto']);
    const l = line(fafText(dir), 'hosting');
    expect(l).toContain('# ask ops');
    expect(l).not.toMatch(NOTE);
  });

  test('a tie a detector settles is not flagged (vercel.json beside the tied pair)', () => {
    const out = assembleFreshFaf(repo({ ...RAILWAY_K8S, 'vercel.json': '{}' }));
    expect((out.stack as Record<string, unknown>).hosting).toBe('Vercel');
    expect(((out._meta as { ties?: Array<{ path: string }> } | undefined)?.ties ?? []).map(t => t.path)).not.toContain('stack.hosting');
  });

  test('Compose alone: Docker Compose, no note', () => {
    const dir = repo({ 'docker-compose.yml': 'services:\n  web:\n    build: .\n', 'app.py': 'print(1)\n' });
    faf(dir, ['auto']);
    expect(fafText(dir)).not.toMatch(NOTE);
  });
});

describe('BRAKE: asked once, at a terminal', () => {
  const run = async (dir: string, answers: FieldDone[]): Promise<boolean> => {
    const file = join(dir, 'project.faf');
    return askTies(file, pendingTies(readFileSync(file, 'utf-8')), async () => answers.shift()!);
  };

  test('an answer is written and the note goes', async () => {
    const dir = repo(COMPOSE_FLY);
    faf(dir, ['auto']);
    const before = fafText(dir);
    await run(dir, [{ kind: 'value', value: 'Docker Compose' }]);
    const after = fafText(dir);
    expect(line(after, 'hosting')).toBe('  hosting: Docker Compose');
    expect(pendingTies(after)).toEqual([]);
    // Only that line changed.
    expect(after.split('\n').filter((l, i) => l !== before.split('\n')[i]).length).toBe(1);
  });

  test('Enter keeps the pick and the note still goes', async () => {
    const dir = repo(COMPOSE_FLY);
    faf(dir, ['auto']);
    await run(dir, [{ kind: 'skip' }]);
    expect(line(fafText(dir), 'hosting')).toBe('  hosting: Fly.io');
    expect(pendingTies(fafText(dir))).toEqual([]);
  });

  test('quit leaves the note for next time', async () => {
    const dir = repo(COMPOSE_FLY);
    faf(dir, ['auto']);
    expect(await run(dir, [{ kind: 'quit' }])).toBe(true);
    expect(pendingTies(fafText(dir)).length).toBe(1);
  });

  test('piped faf go never meets a tie: the answers land where they did', () => {
    const dir = repo({ 'project.faf': TROPHY_TIE.replace(/^ {2}goal: .*$/m, '  goal:') });
    faf(dir, ['go'], 'Ships project context\n');
    expect(line(fafText(dir), 'goal')).toBe('  goal: Ships project context');
    expect(line(fafText(dir), 'hosting')).toMatch(NOTE);
  });

  test('at 100% with a tie pending, the interview is offered', async () => {
    const dir = repo({ 'project.faf': TROPHY_TIE });
    const io = { tty: true, asked: [] as string[], interviewed: 0, ask: async (q: string) => { io.asked.push(q); return ''; }, interview: async () => { io.interviewed++; } };
    await offerInterview(dir, io);
    expect(io.asked.join('')).toContain('faf picked between two values for hosting');
    expect(io.interviewed).toBe(1);
  });

  test('at 100% with no tie, nothing is offered', async () => {
    const dir = repo({ 'project.faf': TROPHY });
    const io = { tty: true, asked: [] as string[], interviewed: 0, ask: async (q: string) => { io.asked.push(q); return ''; }, interview: async () => { io.interviewed++; } };
    await offerInterview(dir, io);
    expect(io.asked).toEqual([]);
  });
});

describe('TYRE: the rewrite keeps the file', () => {
  test('CRLF and the other lines survive', () => {
    const text = `a: 1\r\nstack:\r\n  hosting: Fly.io #${tieNote(['Docker Compose'])}\r\n  build: pip\r\n`;
    expect(resolveTie(text, 'stack.hosting', null)).toBe('a: 1\r\nstack:\r\n  hosting: Fly.io\r\n  build: pip\r\n');
    expect(resolveTie(text, 'stack.hosting', 'Render')).toBe('a: 1\r\nstack:\r\n  hosting: Render\r\n  build: pip\r\n');
  });
  test('a value that needs quotes is quoted', () => {
    const text = `stack:\n  hosting: Fly.io #${tieNote(['Docker Compose'])}\n`;
    expect(resolveTie(text, 'stack.hosting', 'yes: maybe')).toBe('stack:\n  hosting: "yes: maybe"\n');
  });
  test('a line without faf\'s note is not touched', () => {
    expect(resolveTie('stack:\n  hosting: Fly.io # mine\n', 'stack.hosting', null)).toBeNull();
  });
});

describe('BRAKE: review of #367', () => {
  test('a Compose monorepo whose hosting is slotignored gets no note (B1)', () => {
    const dir = repo({
      'docker-compose.yml': 'services:\n  web:\n    build: .\n',
      'package.json': JSON.stringify({ name: 'mono', private: true, workspaces: ['packages/*'] }),
      'packages/a/package.json': JSON.stringify({ name: 'a' }),
      'packages/b/package.json': JSON.stringify({ name: 'b' }),
    });
    faf(dir, ['auto']);
    expect(fafText(dir)).not.toMatch(NOTE);
  });

  test('Compose + railway.toml: Railway, noting Docker Compose (B2)', () => {
    const dir = repo({ 'docker-compose.yml': 'services:\n  web:\n    build: .\n', 'railway.toml': '[build]\n', 'app.py': 'print(1)\n' });
    faf(dir, ['auto']);
    expect(line(fafText(dir), 'hosting')).toMatch(/hosting: Railway # picked by faf; also found: Docker Compose/);
  });

  test('Compose + a SvelteKit adapter is no deploy config: Docker Compose, no note (S2)', () => {
    const dir = repo({
      'docker-compose.yml': 'services:\n  web:\n    build: .\n',
      'package.json': JSON.stringify({ name: 'kit', devDependencies: { '@sveltejs/kit': '^2.0.0', '@sveltejs/adapter-node': '^5.0.0' } }),
      'svelte.config.js': "import adapter from '@sveltejs/adapter-node';\nexport default { kit: { adapter: adapter() } };\n",
    });
    faf(dir, ['auto']);
    const text = fafText(dir);
    expect(line(text, 'hosting')).toBe('  hosting: Docker Compose');
  });

  test('faf edit on a noted slot: the person decided, the note goes (S1)', () => {
    const dir = repo(COMPOSE_FLY);
    faf(dir, ['auto']);
    faf(dir, ['edit', 'stack.hosting', 'AWS ECS']);
    expect(line(fafText(dir), 'hosting')).toBe('  hosting: AWS ECS');
    expect(pendingTies(fafText(dir))).toEqual([]);
  });

  test('a file with its own _meta: no swap, no note (S3)', () => {
    const dir = repo({ ...COMPOSE_FLY, 'project.faf': 'project:\n  name: shop\n  type: backend\nstack:\n  hosting:\n  build: pip\n_meta:\n  mine: true\n' });
    faf(dir, ['auto']);
    const l = line(fafText(dir), 'hosting');
    expect(l).not.toMatch(NOTE);
    expect(l).not.toContain('Fly.io');
  });

  test('an answer naming an offered value takes its spelling (N2a)', async () => {
    const dir = repo(COMPOSE_FLY);
    faf(dir, ['auto']);
    const file = join(dir, 'project.faf');
    await askTies(file, pendingTies(fafText(dir)), async () => ({ kind: 'value', value: 'docker compose' }));
    expect(line(fafText(dir), 'hosting')).toBe('  hosting: Docker Compose');
  });
});
