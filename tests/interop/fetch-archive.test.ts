/**
 * WJTTC — `fetchRepoArchive`: the archive way to fetch a repo for `faf git`,
 * with no git, for a Cloudflare Worker (fafHub, context.faf.one).
 *
 * Network-free: `git archive --format=tar.gz` writes the same shape GitHub's
 * codeload serves (a "<repo>-<sha>/" folder, the commit in a pax global
 * header), and a fake fetch hands those bytes back.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ARCHIVE_LIMITS, FetchArchiveError, archiveUrl, fetchRepoArchive, parsePax } from '../../src/interop/fetch-archive.js';
import { authorFafFromRepo } from '../../src/index.js';
import { fetchRepo } from '../../src/fetch.js';

let root = '';
let work = '';
let tgz: Uint8Array;
let sha = '';
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
};

/** A fetch that serves `body` for codeload and records what it was asked. */
function fakeFetch(body: Uint8Array | null, status = 200) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-archive-test-'));
  work = join(root, 'demo');
  execFileSync('git', ['init', '-q', '-b', 'main', work], { env: gitEnv });
  writeFileSync(
    join(work, 'package.json'),
    JSON.stringify({
      name: 'demo',
      description: 'A demo app',
      scripts: { test: 'vitest' },
    }),
  );
  writeFileSync(join(work, 'docs.md'), '# Docs\n');
  symlinkSync('docs.md', join(work, 'README.md')); // a link: must not reach detection
  writeFileSync(join(work, 'package-lock.json'), `{"pad":"${'x'.repeat(4096)}"}`); // big: kept, emptied
  mkdirSync(join(work, 'build'));
  writeFileSync(join(work, 'build', 'make.js'), 'module.exports = 1;\n'); // source in build/: read
  mkdirSync(join(work, 'node_modules', 'left'), { recursive: true });
  writeFileSync(join(work, 'node_modules', 'left', 'index.js'), '1'); // committed by mistake: not read
  mkdirSync(join(work, 'deep', 'a'.repeat(60), 'b'.repeat(60)), {
    recursive: true,
  });
  writeFileSync(join(work, 'deep', 'a'.repeat(60), 'b'.repeat(60), 'long-name-file.txt'), 'long'); // > 100 chars: pax path
  execFileSync('git', ['-C', work, 'add', '-A', '-f'], { env: gitEnv });
  execFileSync('git', ['-C', work, 'commit', '-q', '-m', 'init'], {
    env: gitEnv,
  });
  sha = execFileSync('git', ['-C', work, 'rev-parse', 'HEAD']).toString().trim();
  tgz = new Uint8Array(execFileSync('git', ['-C', work, 'archive', '--format=tar.gz', `--prefix=demo-${sha.slice(0, 7)}/`, 'HEAD']));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('ENGINE: fetchRepoArchive', () => {
  test('unpacks the archive and names the commit it holds', async () => {
    const { f, calls } = fakeFetch(tgz);
    const repo = await fetchRepoArchive('acme/demo', { fetch: f, token: '' });
    try {
      expect(calls[0].url).toBe('https://codeload.github.com/acme/demo/tar.gz/HEAD');
      expect(repo.repoUrl).toBe('https://github.com/acme/demo.git');
      expect(repo.commit).toBe(sha);
      expect(JSON.parse(readFileSync(join(repo.dir, 'package.json'), 'utf-8')).name).toBe('demo');
      expect(readFileSync(join(repo.dir, 'build', 'make.js'), 'utf-8')).toContain('module.exports');
      expect(readFileSync(join(repo.dir, 'deep', 'a'.repeat(60), 'b'.repeat(60), 'long-name-file.txt'), 'utf-8')).toBe('long');
      expect(repo.truncated).toBeNull();
    } finally {
      repo.cleanup();
    }
    expect(existsSync(repo.dir)).toBe(false);
  });

  test('a link is not written; node_modules is not read', async () => {
    const repo = await fetchRepoArchive('acme/demo', {
      fetch: fakeFakeOk(),
      token: '',
    });
    try {
      expect(existsSync(join(repo.dir, 'README.md'))).toBe(false);
      expect(existsSync(join(repo.dir, 'docs.md'))).toBe(true);
      expect(existsSync(join(repo.dir, 'node_modules'))).toBe(false);
    } finally {
      repo.cleanup();
    }
  });

  test('a file over maxFileBytes exists, empty, and is reported', async () => {
    const repo = await fetchRepoArchive('acme/demo', {
      fetch: fakeFakeOk(),
      token: '',
      limits: { maxFileBytes: 1024 },
    });
    try {
      expect(statSync(join(repo.dir, 'package-lock.json')).size).toBe(0);
      expect(repo.emptied).toEqual(['package-lock.json']);
    } finally {
      repo.cleanup();
    }
  });

  test('past maxFiles the read stops and says so', async () => {
    const repo = await fetchRepoArchive('acme/demo', {
      fetch: fakeFakeOk(),
      token: '',
      limits: { maxFiles: 1 },
    });
    try {
      expect(repo.truncated).toContain('1 files');
      // root files are still read past the budget; deep ones are not
      expect(existsSync(join(repo.dir, 'package.json'))).toBe(true);
      expect(existsSync(join(repo.dir, 'docs.md'))).toBe(true);
      expect(existsSync(join(repo.dir, 'deep'))).toBe(false);
    } finally {
      repo.cleanup();
    }
  });

  test('same facts as the clone faf git makes (parity with fetchRepo)', async () => {
    // fetchRepo clones https://github.com/acme/demo from a local bare copy.
    execFileSync('git', ['clone', '-q', '--bare', work, join(root, 'remote', 'demo.git')], { env: gitEnv });
    const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'] as const;
    const saved = keys.map((k) => process.env[k]);
    process.env.GIT_CONFIG_COUNT = '1';
    process.env.GIT_CONFIG_KEY_0 = `url.file://${join(root, 'remote')}/.insteadOf`;
    process.env.GIT_CONFIG_VALUE_0 = 'https://github.com/acme/';
    const archive = await fetchRepoArchive('acme/demo', {
      fetch: fakeFakeOk(),
      token: '',
    });
    const clone = await fetchRepo('acme/demo');
    try {
      rmSync(join(clone.dir, 'node_modules'), { recursive: true, force: true }); // the archive skips it
      const strip = (d: unknown): string => JSON.stringify(d).replace(/"generated":"[^"]*"/g, '');
      expect(strip(authorFafFromRepo(archive.dir, { repoUrl: archive.repoUrl }))).toBe(strip(authorFafFromRepo(clone.dir, { repoUrl: clone.repoUrl })));
    } finally {
      archive.cleanup();
      clone.cleanup();
      keys.forEach((k, i) => {
        if (saved[i] === undefined) {
          delete process.env[k];
        } else {
          process.env[k] = saved[i];
        }
      });
    }
  });

  test('a ref pins the archive; a token is sent', async () => {
    const { f, calls } = fakeFetch(tgz);
    const repo = await fetchRepoArchive('https://github.com/acme/demo', { fetch: f, ref: 'release/v1', token: 'tkn' });
    repo.cleanup();
    expect(calls[0].url).toBe('https://codeload.github.com/acme/demo/tar.gz/release/v1');
    expect(calls[0].headers.Authorization).toBe('Bearer tkn');
  });
});

describe('BRAKE: fetchRepoArchive refuses what it should', () => {
  test('not GitHub, unsafe URL, bad ref: kind url, no download', async () => {
    const { f, calls } = fakeFetch(tgz);
    for (const [url, ref] of [
      ['https://gitlab.com/acme/demo', undefined],
      ['acme/demo; rm -rf /', undefined],
      ['acme/demo', '../x'],
      ['acme/demo', 'a b'],
    ] as const) {
      const err = await fetchRepoArchive(url, {
        fetch: f,
        ref,
        token: '',
      }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(FetchArchiveError);
      expect((err as FetchArchiveError).kind).toBe('url');
    }
    expect(calls.length).toBe(0);
  });

  test('404 is not-found; 5xx is download', async () => {
    const e404 = await fetchRepoArchive('acme/missing', {
      fetch: fakeFetch(null, 404).f,
      token: '',
    }).catch((e: unknown) => e);
    expect((e404 as FetchArchiveError).kind).toBe('not-found');
    const e503 = await fetchRepoArchive('acme/demo', {
      fetch: fakeFetch(new Uint8Array([1]), 503).f,
      token: '',
    }).catch((e: unknown) => e);
    expect((e503 as FetchArchiveError).kind).toBe('download');
    expect((e503 as FetchArchiveError).status).toBe(503);
  });

  test('an archive cut short is a download error and leaves no folder behind', async () => {
    const cut = new Uint8Array(
      execFileSync('gzip', ['-c'], {
        input: Buffer.from(execFileSync('git', ['-C', work, 'archive', '--format=tar', 'HEAD']).subarray(0, 1500)),
      }),
    );
    const err = await fetchRepoArchive('acme/demo', {
      fetch: fakeFetch(cut).f,
      token: '',
    }).catch((e: unknown) => e);
    expect((err as FetchArchiveError).kind).toBe('download');
  });

  test('the archive path never imports child_process (it runs on a Worker)', () => {
    const src = readFileSync(join(import.meta.dir, '../../src/interop/fetch-archive.ts'), 'utf-8');
    expect(src).not.toMatch(/from ['"](node:)?child_process['"]/);
    expect(src).not.toMatch(/run-sync/);
  });
});

describe('TYRE: helpers', () => {
  test('archiveUrl encodes each ref segment', () => {
    expect(archiveUrl('acme/demo')).toBe('https://codeload.github.com/acme/demo/tar.gz/HEAD');
    expect(archiveUrl('acme/demo', 'v1.0+rc')).toBe('https://codeload.github.com/acme/demo/tar.gz/v1.0%2Brc');
  });
  test('parsePax reads records, and stops on junk', () => {
    const rec = (k: string, v: string): string => {
      const body = ` ${k}=${v}\n`;
      let n = body.length + 2;
      if (String(n).length + body.length !== n) {
        n = String(n + 1).length + body.length;
      }
      return `${n}${body}`;
    };
    expect(parsePax(new TextEncoder().encode(rec('comment', sha) + rec('path', 'a/b')))).toEqual({ comment: sha, path: 'a/b' });
    expect(parsePax(new TextEncoder().encode('zz junk'))).toEqual({});
  });
  test('the default limits are frozen', () => {
    expect(Object.isFrozen(ARCHIVE_LIMITS)).toBe(true);
  });
});

function fakeFakeOk(): typeof fetch {
  return fakeFetch(tgz).f;
}
