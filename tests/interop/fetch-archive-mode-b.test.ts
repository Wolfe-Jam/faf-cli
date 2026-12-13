/**
 * WJTTC — fetch mode B: past the archive's read budget, the package manifests
 * the read didn't reach are filled in at the archive's commit (GitHub's tree
 * API, then one raw download each), so a big repo's app crate is still found.
 *
 * Network-free: a real git repo, its `git archive` as codeload's tar.gz, and a
 * fake GitHub that answers the tree API from `git ls-tree` and raw downloads
 * from `git show`.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ARCHIVE_LIMITS, fetchRepoArchive } from '../../src/interop/fetch-archive.js';
import { authorFafFromRepo } from '../../src/index.js';

let root = '';
let work = '';
let tgz: Uint8Array;
let sha = '';
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (...args: string[]) => execFileSync('git', ['-C', work, ...args], { env: gitEnv });

/** The budget the fixture runs past: the root files and some of crates/aaa, never crates/turborepo. */
const SMALL = { maxFiles: 6 };

function put(rel: string, body: string): void {
  mkdirSync(join(work, rel, '..'), { recursive: true });
  writeFileSync(join(work, rel), body);
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-mode-b-'));
  work = join(root, 'turborepo');
  execFileSync('git', ['init', '-q', '-b', 'main', work], { env: gitEnv });
  // turborepo's shape: a Cargo workspace whose app crate (crates/turborepo,
  // crate `turbo`) sorts after many other crates.
  put('Cargo.toml', '[workspace]\nmembers = ["crates/*"]\nresolver = "2"\n');
  put('package.json', JSON.stringify({ name: 'turbo-monorepo', private: true }));
  put('README.md', '# Turborepo\n\nA build system.\n');
  for (let i = 0; i < 12; i++) {
    put(`crates/aaa-lib${i}/Cargo.toml`, `[package]\nname = "aaa-lib${i}"\nversion = "0.1.0"\n`);
    put(`crates/aaa-lib${i}/src/lib.rs`, `pub fn f${i}() {}\n`);
  }
  put('crates/turborepo/Cargo.toml', '[package]\nname = "turbo"\nversion = "2.0.0"\n\n[[bin]]\nname = "turbo"\npath = "src/main.rs"\n\n[dependencies]\nclap = "4"\n');
  put('crates/turborepo/src/main.rs', 'fn main() {}\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  sha = git('rev-parse', 'HEAD').toString().trim();
  tgz = new Uint8Array(execFileSync('git', ['-C', work, 'archive', '--format=tar.gz', `--prefix=turborepo-${sha.slice(0, 7)}/`, 'HEAD']));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Call { url: string; headers: Record<string, string> }

/** A fake GitHub: codeload, the tree API (from git ls-tree, plus `extra` entries) and raw downloads. */
function fakeGitHub(opts: { treeStatus?: number; extra?: object[] } = {}) {
  const calls: Call[] = [];
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.startsWith('https://codeload.github.com/')) return new Response(tgz);
    if (url.startsWith('https://api.github.com/') && url.includes('/git/trees/')) {
      if (opts.treeStatus) return new Response('{}', { status: opts.treeStatus });
      const tree = git('ls-tree', '-r', '-l', 'HEAD').toString().trim().split('\n').map((line) => {
        const [meta, path] = line.split('\t');
        const [mode, type, , size] = meta.split(/\s+/);
        return { path, mode, type, size: Number(size) };
      });
      return Response.json({ sha, tree: [...tree, ...(opts.extra ?? [])], truncated: false });
    }
    const raw = `https://raw.githubusercontent.com/acme/turborepo/${sha}/`;
    if (url.startsWith(raw)) {
      const path = decodeURIComponent(url.slice(raw.length));
      try {
        return new Response(git('show', `HEAD:${path}`));
      } catch {
        return new Response('404', { status: 404 });
      }
    }
    return new Response('unexpected', { status: 500 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const typeOf = (dir: string, repoUrl: string) => authorFafFromRepo(dir, { repoUrl }).project?.type;

describe('ENGINE: mode B fills in what a cut-short read missed', () => {
  test('parity: a cut-short read with fill gives the type a full read gives (crates/turborepo found)', async () => {
    const full = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub().f });
    const short = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub().f, limits: SMALL });
    const gh = fakeGitHub();
    const filledRead = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: SMALL, fill: true });
    try {
      expect(full.truncated).toBeNull();
      expect(full.filled).toEqual([]);
      expect(short.truncated).not.toBeNull();
      expect(existsSync(join(short.dir, 'crates/turborepo/Cargo.toml'))).toBe(false);

      expect(filledRead.truncated).not.toBeNull(); // still honest: the rest was not read
      expect(filledRead.filled).toContain('crates/turborepo/Cargo.toml');
      expect(readFileSync(join(filledRead.dir, 'crates/turborepo/Cargo.toml'), 'utf8')).toContain('name = "turbo"');

      const want = typeOf(full.dir, full.repoUrl);
      expect(typeOf(filledRead.dir, filledRead.repoUrl)).toBe(want);
      expect(typeOf(short.dir, short.repoUrl)).not.toBe(want); // without the fill, the app crate is missed
    } finally {
      full.cleanup();
      short.cleanup();
      filledRead.cleanup();
    }
  });

  test('the tree and every file are read at the archive commit, never a branch name', async () => {
    const gh = fakeGitHub();
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: SMALL, fill: true });
    r.cleanup();
    const later = gh.calls.slice(1);
    expect(later.length).toBeGreaterThan(1);
    for (const c of later) expect(c.url).toContain(sha);
    expect(gh.calls[1].url).toBe(`https://api.github.com/repos/acme/turborepo/git/trees/${sha}?recursive=1`);
  });

  test('the counts include the filled files; files already read are never fetched again', async () => {
    const gh = fakeGitHub();
    const short = await fetchRepoArchive('acme/turborepo', { fetch: fakeGitHub().f, limits: SMALL });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: SMALL, fill: true });
    try {
      expect(r.files).toBe(short.files + r.filled.length);
      const raws = gh.calls.filter((c) => c.url.startsWith('https://raw.githubusercontent.com/'));
      expect(raws.some((c) => c.url.endsWith(`${sha}/Cargo.toml`))).toBe(false); // the root Cargo.toml was read
      for (const rel of r.filled) expect(existsSync(join(short.dir, rel))).toBe(false);
    } finally {
      short.cleanup();
      r.cleanup();
    }
  });
});

describe('BRAKE: mode B keeps unpack\'s guards and the token rule', () => {
  test('off by default, and never on a whole read: no API call', async () => {
    const off = fakeGitHub();
    (await fetchRepoArchive('acme/turborepo', { fetch: off.f, limits: SMALL })).cleanup();
    expect(off.calls.length).toBe(1);
    const whole = fakeGitHub();
    const r = await fetchRepoArchive('acme/turborepo', { fetch: whole.f, fill: true });
    r.cleanup();
    expect(whole.calls.length).toBe(1);
    expect(r.filled).toEqual([]);
  });

  test('no links, submodules, ../ or node_modules paths; an over-cap file is written empty and never downloaded', async () => {
    const gh = fakeGitHub({
      extra: [
        { path: 'crates/linked/Cargo.toml', mode: '120000', type: 'blob', size: 10 },
        { path: 'vendor/sub', mode: '160000', type: 'commit' },
        { path: 'crates/../../evil/Cargo.toml', mode: '100644', type: 'blob', size: 10 },
        { path: 'web/node_modules/x/package.json', mode: '100644', type: 'blob', size: 10 },
        { path: 'crates/huge/Cargo.toml', mode: '100644', type: 'blob', size: ARCHIVE_LIMITS.maxFileBytes + 1 },
      ],
    });
    const r = await fetchRepoArchive('acme/turborepo', { fetch: gh.f, limits: SMALL, fill: true });
    try {
      const urls = gh.calls.map((c) => c.url).join('\n');
      expect(urls).not.toContain('linked');
      expect(urls).not.toContain('evil');
      expect(urls).not.toContain('node_modules');
      expect(urls).not.toContain('huge');
      expect(r.filled).not.toContainEqual(expect.stringContaining('linked'));
      expect(r.filled).toContain('crates/huge/Cargo.toml');
      expect(r.emptied).toContain('crates/huge/Cargo.toml');
      expect(readFileSync(join(r.dir, 'crates/huge/Cargo.toml'), 'utf8')).toBe('');
      expect(existsSync(join(root, 'evil'))).toBe(false);
    } finally {
      r.cleanup();
    }
  });

  test('the token goes to the tree and raw downloads only when passed', async () => {
    const none = fakeGitHub();
    (await fetchRepoArchive('acme/turborepo', { fetch: none.f, limits: SMALL, fill: true })).cleanup();
    for (const c of none.calls) expect(c.headers.Authorization).toBeUndefined();
    const withToken = fakeGitHub();
    (await fetchRepoArchive('acme/turborepo', { fetch: withToken.f, limits: SMALL, fill: true, token: 'tok' })).cleanup();
    expect(withToken.calls.length).toBeGreaterThan(2);
    for (const c of withToken.calls) expect(c.headers.Authorization).toBe('Bearer tok');
  });

  test('within maxFillFiles; a tree GitHub refuses leaves the read as it was', async () => {
    const capped = fakeGitHub();
    const r = await fetchRepoArchive('acme/turborepo', { fetch: capped.f, limits: { ...SMALL, maxFillFiles: 2 }, fill: true });
    r.cleanup();
    expect(r.filled.length).toBe(2);
    expect(capped.calls.filter((c) => c.url.startsWith('https://raw.githubusercontent.com/')).length).toBe(2);

    const refused = fakeGitHub({ treeStatus: 403 });
    const q = await fetchRepoArchive('acme/turborepo', { fetch: refused.f, limits: SMALL, fill: true });
    q.cleanup();
    expect(q.filled).toEqual([]);
    expect(q.truncated).not.toBeNull();
  });
});
