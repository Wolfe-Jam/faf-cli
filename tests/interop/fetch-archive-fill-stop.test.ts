/**
 * WJTTC — fetch mode B: why a fill stopped, as a fixed word (fillStop), and
 * every body faf doesn't read is closed.
 *
 * ENGINE: `fillStop` is null when nothing is missing, `cap` or `gone` when a
 *         retry gives the same, `refused` or `time` when a retry may give more.
 * BRAKE:  every answer faf doesn't read (the archive's 404 or error, a refused
 *         file list, a refused file) has its body cancelled: an unread body
 *         holds its connection open.
 *
 * Network-free: a real git repo, its `git archive` as codeload's tar.gz, and a
 * fake GitHub with knobs.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { execFileSync } from 'child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { gzipSync } from 'zlib';
import { fetchRepoArchive, FetchArchiveError } from '../../src/interop/fetch-archive.js';

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
let root = '';

interface Fixture { work: string; sha: string; tgz: Uint8Array }

let fx: Fixture;
/** The same files as a plain tar.gz with no commit in it (no pax global header). */
let noCommitTgz: Uint8Array;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-fill-stop-'));
  const work = join(root, 'app');
  execFileSync('git', ['init', '-q', '-b', 'main', work], { env: gitEnv });
  const files: Record<string, string> = { 'README.md': '# app\n', 'package.json': '{"name":"app","workspaces":["pkgs/*"]}\n' };
  for (let i = 0; i < 12; i++) {files[`pkgs/p${String(i).padStart(2, '0')}/package.json`] = `{"name":"p${i}"}\n`;}
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(work, rel, '..'), { recursive: true });
    writeFileSync(join(work, rel), body);
  }
  const git = (...a: string[]) => execFileSync('git', ['-C', work, ...a], { env: gitEnv });
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const sha = git('rev-parse', 'HEAD').toString().trim();
  const tgz = new Uint8Array(execFileSync('git', ['-C', work, 'archive', '--format=tar.gz', `--prefix=app-${sha.slice(0, 7)}/`, 'HEAD']));
  fx = { work, sha, tgz };
  const plain = join(root, 'plain', `app-${sha.slice(0, 7)}`);
  cpSync(work, plain, { recursive: true, filter: (src) => !src.includes('/.git') });
  // plain tar, gzipped here: macOS tar -z leaves bytes after the gzip stream
  noCommitTgz = new Uint8Array(gzipSync(execFileSync('tar', ['-cf', '-', '-C', join(root, 'plain'), `app-${sha.slice(0, 7)}`])));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Knobs {
  archiveStatus?: number;
  /** Serve this archive instead of the fixture's. */
  archive?: Uint8Array;
  treeStatus?: number;
  /** The file list request throws (no answer). */
  treeThrows?: boolean;
  /** Serve this as the file list body with a 200. */
  treeBody?: string;
  /** Serve a file list this many bytes long. */
  treeBytes?: number;
  /** This file's download never comes. */
  rawHangs?: string;
  /** The file list never comes: the request waits for the time to run out. */
  treeHangs?: boolean;
  cut?: boolean;
  rawStatus?: (path: string) => number;
}

/** A body that records whether it was cancelled. */
/** Waits until the signal aborts, then rejects (or rejects at once if it already has). */
function hang(signal?: AbortSignal | null): Promise<Response> {
  return new Promise<Response>((_, reject) => {
    if (signal?.aborted) {reject(new Error('aborted')); return;}
    signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });
}

function tracked(text: string, status: number, cancelled: string[], label: string): Response {
  const body = new ReadableStream<Uint8Array>({
    pull(c) { c.enqueue(new TextEncoder().encode(text)); },
    cancel() { cancelled.push(label); },
  });
  return new Response(body, { status });
}

function fakeGitHub(k: Knobs = {}) {
  const cancelled: string[] = [];
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://codeload.github.com/')) {
      return k.archiveStatus ? tracked('error page', k.archiveStatus, cancelled, 'archive') : new Response(k.archive ?? fx.tgz);
    }
    if (url.includes('/git/trees/')) {
      if (k.treeHangs) {return hang(init?.signal);}
      if (k.treeThrows) {throw new TypeError('fetch failed');}
      if (k.treeStatus) {return tracked('{"message":"rate limited"}', k.treeStatus, cancelled, 'tree');}
      if (k.treeBody !== undefined) {return new Response(k.treeBody);}
      if (k.treeBytes) {return new Response('x'.repeat(k.treeBytes));}
      const tree = execFileSync('git', ['-C', fx.work, 'ls-tree', '-r', '-l', 'HEAD']).toString().trim().split('\n').map((line) => {
        const [meta, path] = line.split('\t');
        const [mode, type, , size] = meta.split(/\s+/);
        return { path, mode, type, size: Number(size) };
      });
      return Response.json({ sha: fx.sha, tree, truncated: k.cut === true });
    }
    const raw = `https://raw.githubusercontent.com/acme/app/${fx.sha}/`;
    if (url.startsWith(raw)) {
      const path = decodeURIComponent(url.slice(raw.length));
      if (k.rawHangs === path) {return hang(init?.signal);}
      const status = k.rawStatus?.(path) ?? 200;
      if (status !== 200) {return tracked('no', status, cancelled, `raw ${path}`);}
      return new Response(execFileSync('git', ['-C', fx.work, 'show', `HEAD:${path}`]));
    }
    return new Response('unexpected', { status: 500 });
  }) as unknown as typeof fetch;
  return { f, cancelled };
}

const SMALL = { maxFiles: 3 };

async function stopOf(k: Knobs, extra: Record<string, unknown> = {}) {
  const r = await fetchRepoArchive('acme/app', { fetch: fakeGitHub(k).f, limits: SMALL, fill: true, ...extra });
  r.cleanup();
  return r;
}

describe('ENGINE: fillStop says why a fill left files out', () => {
  test('null when no fill ran, or when every wanted file was filled', async () => {
    const plain = await fetchRepoArchive('acme/app', { fetch: fakeGitHub().f, limits: SMALL });
    plain.cleanup();
    expect(plain.fillStop).toBeNull();
    const r = await stopOf({});
    expect(r.filled.length).toBeGreaterThan(0);
    expect(r.fillNote).toBeNull();
    expect(r.fillStop).toBeNull();
  });

  test('cap: maxFillFiles or maxFillBytes reached, GitHub cut the file list, it is over 16 MB, or the archive names no commit', async () => {
    expect((await stopOf({}, { limits: { ...SMALL, maxFillFiles: 2 } })).fillStop).toBe('cap');
    expect((await stopOf({}, { limits: { ...SMALL, maxFillBytes: 20 } })).fillStop).toBe('cap');
    expect((await stopOf({ cut: true })).fillStop).toBe('cap');
    expect((await stopOf({ treeBytes: 16 * 1024 * 1024 + 1 })).fillStop).toBe('cap');
    const none = await stopOf({ archive: noCommitTgz });
    expect(none.truncated).not.toBeNull();
    expect(none.fillNote).toMatch(/no commit/);
    expect(none.fillStop).toBe('cap');
  });

  test('gone: GitHub answered that a listed file is not there (404, 410, 451)', async () => {
    for (const status of [404, 410, 451]) {
      const r = await stopOf({ rawStatus: (p) => (p === 'pkgs/p05/package.json' ? status : 200) });
      expect(r.filled.length).toBeGreaterThan(0);
      expect(r.fillStop).toBe('gone');
    }
  });

  test('refused: GitHub refused, failed or gave no file list, or refused a file (403, 429, 5xx)', async () => {
    expect((await stopOf({ treeStatus: 403 })).fillStop).toBe('refused');
    expect((await stopOf({ treeThrows: true })).fillStop).toBe('refused');
    expect((await stopOf({ treeBody: '{"message":"x"}' })).fillStop).toBe('refused');
    expect((await stopOf({ treeBody: 'null' })).fillStop).toBe('refused');
    expect((await stopOf({ rawStatus: () => 429 })).fillStop).toBe('refused');
    const one = await stopOf({ rawStatus: (p) => (p === 'pkgs/p05/package.json' ? 502 : 200) });
    expect(one.filled.length).toBeGreaterThan(0);
    expect(one.fillStop).toBe('refused');
  });

  test('time: the time ran out before the file list came, or during a download', async () => {
    const r = await stopOf({ treeHangs: true }, { timeoutMs: 400 });
    expect(r.fillNote).toMatch(/time ran out/);
    expect(r.fillStop).toBe('time');
    const d = await stopOf({ rawHangs: 'pkgs/p05/package.json' }, { timeoutMs: 600 });
    expect(d.fillNote).toMatch(/the time ran out; \d+ files not filled/);
    expect(d.fillStop).toBe('time');
  });

  test('a retry word wins over cap', async () => {
    const r = await stopOf({ cut: true, rawStatus: (p) => (p === 'pkgs/p05/package.json' ? 500 : 200) });
    expect(r.fillStop).toBe('refused');
  });
});

describe('BRAKE: bodies faf does not read are closed', () => {
  test('the archive answered 404', async () => {
    const gh = fakeGitHub({ archiveStatus: 404 });
    await expect(fetchRepoArchive('acme/app', { fetch: gh.f })).rejects.toBeInstanceOf(FetchArchiveError);
    expect(gh.cancelled).toEqual(['archive']);
  });

  test('the archive answered an error', async () => {
    const gh = fakeGitHub({ archiveStatus: 502 });
    await expect(fetchRepoArchive('acme/app', { fetch: gh.f })).rejects.toBeInstanceOf(FetchArchiveError);
    expect(gh.cancelled).toEqual(['archive']);
  });

  test('the file list was refused', async () => {
    const gh = fakeGitHub({ treeStatus: 403 });
    const r = await fetchRepoArchive('acme/app', { fetch: gh.f, limits: SMALL, fill: true });
    r.cleanup();
    expect(gh.cancelled).toEqual(['tree']);
  });

  test('a file was refused', async () => {
    const gh = fakeGitHub({ rawStatus: (p) => (p === 'pkgs/p05/package.json' ? 500 : 200) });
    const r = await fetchRepoArchive('acme/app', { fetch: gh.f, limits: SMALL, fill: true });
    r.cleanup();
    expect(gh.cancelled).toEqual(['raw pkgs/p05/package.json']);
  });

  test('a 404 whose body is not a stream still throws not-found', async () => {
    const f = (async () => ({ status: 404, ok: false, body: {} }) as unknown as Response) as unknown as typeof fetch;
    const e = await fetchRepoArchive('acme/app', { fetch: f }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(FetchArchiveError);
    expect((e as FetchArchiveError).kind).toBe('not-found');
  });
});
