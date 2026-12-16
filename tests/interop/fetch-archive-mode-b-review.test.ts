/**
 * WJTTC — fetch mode B, the review fixes (8.17.1, from the Fable review of #337).
 *
 * Network-free like fetch-archive-mode-b.test.ts: a real git repo, its
 * `git archive` as codeload's tar.gz, and a fake GitHub that answers the file
 * list from `git ls-tree` and raw downloads from `git show`, with knobs for
 * GitHub's refusals.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fetchRepoArchive } from '../../src/interop/fetch-archive.js';
import { authorFafFromRepo } from '../../src/index.js';

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
let root = '';

interface Fixture { name: string; work: string; sha: string; tgz: Uint8Array }

/** A git repo named `name` with `files`, and its codeload-shaped archive. */
function fixture(name: string, files: Record<string, string>, parent = root): Fixture {
  const work = join(parent, name);
  execFileSync('git', ['init', '-q', '-b', 'main', work], { env: gitEnv });
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(work, rel, '..'), { recursive: true });
    writeFileSync(join(work, rel), body);
  }
  const git = (...a: string[]) => execFileSync('git', ['-C', work, ...a], { env: gitEnv });
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const sha = git('rev-parse', 'HEAD').toString().trim();
  const tgz = new Uint8Array(execFileSync('git', ['-C', work, 'archive', '--format=tar.gz', `--prefix=${name}-${sha.slice(0, 7)}/`, 'HEAD']));
  return { name, work, sha, tgz };
}

interface Knobs {
  /** Extra file-list entries, and entries to take out. */
  extra?: object[];
  drop?: (path: string) => boolean;
  /** GitHub says it cut the list short. */
  cut?: boolean;
  treeStatus?: number;
  /** A raw download's status by path (default 200). */
  rawStatus?: (path: string) => number;
  /** Raw bodies to serve instead of git's. */
  rawBody?: Record<string, string>;
}

function fakeGitHub(fx: Fixture, k: Knobs = {}) {
  const calls: string[] = [];
  const f = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith('https://codeload.github.com/')) return new Response(fx.tgz);
    if (url.includes('/git/trees/')) {
      if (k.treeStatus) return new Response('{}', { status: k.treeStatus });
      const tree = execFileSync('git', ['-C', fx.work, 'ls-tree', '-r', '-l', 'HEAD']).toString().trim().split('\n').map((line) => {
        const [meta, path] = line.split('\t');
        const [mode, type, , size] = meta.split(/\s+/);
        return { path, mode, type, size: Number(size) };
      }).filter((e) => !k.drop?.(e.path));
      return Response.json({ sha: fx.sha, tree: [...tree, ...(k.extra ?? [])], truncated: k.cut === true });
    }
    const raw = `https://raw.githubusercontent.com/acme/${fx.name}/${fx.sha}/`;
    if (url.startsWith(raw)) {
      const path = decodeURIComponent(url.slice(raw.length));
      const status = k.rawStatus?.(path) ?? 200;
      if (status !== 200) return new Response('no', { status });
      if (k.rawBody?.[path] !== undefined) return new Response(k.rawBody[path]);
      try {
        return new Response(execFileSync('git', ['-C', fx.work, 'show', `HEAD:${path}`]));
      } catch {
        return new Response('404', { status: 404 });
      }
    }
    return new Response('unexpected', { status: 500 });
  }) as unknown as typeof fetch;
  return { f, calls, raws: () => calls.filter((u) => u.startsWith('https://raw.githubusercontent.com/')) };
}

const typeOf = (dir: string, repoUrl: string) => authorFafFromRepo(dir, { repoUrl }).project?.type;

/** Many crates that sort before the app crate, so the budget runs out on them. */
function crates(n: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    files[`crates/aaa-lib${String(i).padStart(2, '0')}/Cargo.toml`] = `[package]\nname = "aaa-lib${i}"\nversion = "0.1.0"\n`;
    files[`crates/aaa-lib${String(i).padStart(2, '0')}/src/lib.rs`] = `pub fn f${i}() {}\n`;
  }
  return files;
}
const WORKSPACE = { 'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n', 'README.md': '# app\n' };
/** The app crate with no [[bin]] table: a program because it has src/main.rs and no src/lib.rs. */
const IMPLICIT_BIN = {
  'crates/turborepo/Cargo.toml': '[package]\nname = "turbo"\nversion = "2.0.0"\n\n[dependencies]\nclap = "4"\n',
  'crates/turborepo/src/main.rs': 'fn main() {}\n',
};

let implicit: Fixture;
let many: Fixture;
let single: Fixture;
let mainLib: Fixture;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-mode-b-review-'));
  implicit = fixture('turborepo', { ...WORKSPACE, ...crates(12), ...IMPLICIT_BIN });
  // Same repo name, more crates: its own parent folder.
  mkdirSync(join(root, 'many'));
  many = fixture('turborepo', { ...WORKSPACE, ...crates(60), ...IMPLICIT_BIN }, join(root, 'many'));
  // One crate at the root: the root Cargo.toml is read (root allowance), its src/main.rs is not.
  const docs: Record<string, string> = {};
  for (let i = 0; i < 10; i++) docs[`docs/page${i}.md`] = `# page ${i}\n`;
  mkdirSync(join(root, 'single'));
  single = fixture('tool', { 'Cargo.toml': '[package]\nname = "tool"\nversion = "1.0.0"\n\n[dependencies]\nclap = "4"\n', ...docs, 'src/main.rs': 'fn main() {}\n' }, join(root, 'single'));
  // A crate with both main.rs and lib.rs: a library to a full read.
  mkdirSync(join(root, 'mainlib'));
  mainLib = fixture('turborepo', { ...WORKSPACE, ...crates(12), 'crates/turborepo/Cargo.toml': '[package]\nname = "turbo"\nversion = "2.0.0"\n', 'crates/turborepo/src/main.rs': 'fn main() {}\n', 'crates/turborepo/src/lib.rs': 'pub fn x() {}\n' }, join(root, 'mainlib'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const SMALL = { maxFiles: 6 };

describe('ENGINE: the fill gives the facts a full read gives', () => {
  test('1. an app crate with no [[bin]] (src/main.rs only) stays a program: its entry files are filled too', async () => {
    const full = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit).f });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit).f, limits: SMALL, fill: true });
    try {
      expect(r.filled).toContain('crates/turborepo/Cargo.toml');
      expect(r.filled).toContain('crates/turborepo/src/main.rs');
      expect(typeOf(r.dir, r.repoUrl)).toBe(typeOf(full.dir, full.repoUrl));
    } finally {
      full.cleanup();
      r.cleanup();
    }
  });

  test('2. the folder named like the repo comes first, so a small cap still finds the app crate; the note counts the rest', async () => {
    const gh = fakeGitHub(many);
    const full = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(many).f });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: { ...SMALL, maxFillFiles: 3 }, fill: true });
    try {
      expect(r.filled.slice(0, 2)).toEqual(['crates/turborepo/Cargo.toml', 'crates/turborepo/src/main.rs']);
      expect(typeOf(r.dir, r.repoUrl)).toBe(typeOf(full.dir, full.repoUrl));
      expect(r.fillNote).toMatch(/more files not filled \(maxFillFiles 3\)/);
    } finally {
      full.cleanup();
      r.cleanup();
    }
  });

  test('3. a file list GitHub cut short is said so', async () => {
    const r = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit, { cut: true }).f, limits: SMALL, fill: true });
    r.cleanup();
    expect(r.fillNote).toMatch(/GitHub cut the file list short/);
  });
});

describe('BRAKE: the fill is bounded and honest', () => {
  test('4. maxFillFiles bounds downloads, not successes; a 403 or 429 stops the fill', async () => {
    const extra = Array.from({ length: 299 }, (_, i) => ({ path: `pkgs/p${i}/package.json`, mode: '100644', type: 'blob', size: 10 }));
    const gone = fakeGitHub(implicit, { extra, rawStatus: (p) => (p.startsWith('pkgs/') ? 404 : 200), drop: (p) => p.startsWith('crates/') });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gone.f, limits: { ...SMALL, maxFillFiles: 10 }, fill: true });
    r.cleanup();
    expect(gone.raws().length).toBe(10);
    expect(r.filled).toEqual([]);
    const limited = fakeGitHub(implicit, { rawStatus: () => 429 });
    const q = await fetchRepoArchive('acme/turborepo', { fetch: limited.f, limits: SMALL, fill: true });
    q.cleanup();
    expect(limited.raws().length).toBe(1);
    expect(q.fillNote).toMatch(/GitHub answered 429/);
  });

  test('5 and 6. a download is read only up to maxFileBytes; over it, the file is written empty and listed in emptied, even with no size in the list', async () => {
    const big = 'x'.repeat(4_000);
    const gh = fakeGitHub(implicit, {
      extra: [{ path: 'tools/big/package.json', mode: '100644', type: 'blob' }], // no size
      rawBody: { 'tools/big/package.json': big },
    });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: { ...SMALL, maxFileBytes: 1_000 }, fill: true });
    try {
      expect(r.filled).toContain('tools/big/package.json');
      expect(r.emptied).toContain('tools/big/package.json');
      expect(readFileSync(join(r.dir, 'tools/big/package.json'), 'utf8')).toBe('');
      expect(r.emptied).not.toContain('crates/turborepo/Cargo.toml'); // a normal file is not "emptied"
    } finally {
      r.cleanup();
    }
  });

  test('7. a file the disk refuses is skipped; the read stays good', async () => {
    // README.md is a file the read wrote; a listed README.md/package.json can't be written under it.
    const gh = fakeGitHub(implicit, { extra: [{ path: 'README.md/package.json', mode: '100644', type: 'blob', size: 10 }], rawBody: { 'README.md/package.json': '{}' } });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: SMALL, fill: true });
    try {
      expect(existsSync(r.dir)).toBe(true);
      expect(r.filled).not.toContain('README.md/package.json');
      expect(r.filled).toContain('crates/turborepo/Cargo.toml');
    } finally {
      r.cleanup();
    }
  });

  test('8. fillNote tells a refused file list from "nothing was missing"', async () => {
    const refused = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit, { treeStatus: 403 }).f, limits: SMALL, fill: true });
    refused.cleanup();
    expect(refused.filled).toEqual([]);
    expect(refused.fillNote).toBe('GitHub answered 403 for the file list; nothing filled');
    const whole = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit).f, fill: true });
    whole.cleanup();
    expect(whole.fillNote).toBeNull();
    const done = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit).f, limits: SMALL, fill: true });
    done.cleanup();
    expect(done.fillNote).toBeNull(); // every wanted file was tried
  });
});

describe('ENGINE: confirm-pass fixes (#343)', () => {
  test('a crate whose Cargo.toml the read already wrote still gets its entry files (a single-crate repo)', async () => {
    const full = await fetchRepoArchive('acme/tool', { fetch: fakeGitHub(single).f });
    const r = await fetchRepoArchive('acme/tool', { fetch: fakeGitHub(single).f, limits: { maxFiles: 4 }, fill: true });
    try {
      expect(r.truncated).not.toBeNull();
      expect(r.filled).toContain('src/main.rs');
      expect(typeOf(r.dir, r.repoUrl)).toBe(typeOf(full.dir, full.repoUrl));
    } finally {
      full.cleanup();
      r.cleanup();
    }
  });

  test('main.rs is never filled without the lib.rs beside it: a library stays a library', async () => {
    const full = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(mainLib).f });
    const gh = fakeGitHub(mainLib, { rawStatus: (p) => (p === 'crates/turborepo/src/lib.rs' ? 404 : 200) });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: SMALL, fill: true });
    try {
      expect(r.filled).not.toContain('crates/turborepo/src/main.rs');
      expect(typeOf(r.dir, r.repoUrl)).toBe(typeOf(full.dir, full.repoUrl));
      expect(r.fillNote).toMatch(/files left out/);
    } finally {
      full.cleanup();
      r.cleanup();
    }
    const ok = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(mainLib).f, limits: SMALL, fill: true });
    try {
      const at = (f: string) => ok.filled.indexOf(f);
      expect(at('crates/turborepo/src/lib.rs')).toBeLessThan(at('crates/turborepo/src/main.rs'));
      expect(typeOf(ok.dir, ok.repoUrl)).toBe(typeOf(full.dir, full.repoUrl));
    } finally {
      ok.cleanup();
    }
  });

  test('every file left out is in the note, not only the cap', async () => {
    const extra = Array.from({ length: 5 }, (_, i) => ({ path: `pkgs/p${i}/package.json`, mode: '100644', type: 'blob', size: 10 }));
    const r = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub(implicit, { extra, rawStatus: (p) => (p.startsWith('pkgs/') ? 404 : 200) }).f, limits: SMALL, fill: true });
    r.cleanup();
    expect(r.fillNote).toMatch(/5 files left out/);
  });
});

