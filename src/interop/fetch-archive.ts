/**
 * The archive fetch: the second way to fetch a repo for `faf git`, with no git.
 * One download of the archive GitHub serves for a commit, branch or tag
 * (codeload), unpacked into a folder, so authorFafFromRepo reads it as it reads
 * any folder. It runs where git can't: a Cloudflare Worker (nodejs_compat, its
 * in-memory /tmp), a browser-like runtime with node:fs, or a locked-down CI.
 *
 * It needs only `fetch`, `DecompressionStream` and node:fs. Neither it nor
 * what it imports touches child_process: import it from `faf-cli/fetch-archive`
 * on a Worker (`faf-cli/fetch` also carries the git clone).
 *
 * What it reads matches the shallow clone `fetchRepo` makes, with these
 * differences, each reported back:
 *  - links (and devices, folders) are not written, as the clone takes link
 *    placeholders out;
 *  - a file over `maxFileBytes` is written EMPTY (`emptied`): it exists, so a
 *    check like "is there a package-lock.json" still sees it, but its text is
 *    not read;
 *  - anything under a `node_modules` folder is not written (`skipped`);
 *  - past the budget, the rest is not read (`truncated`);
 *  - files a repo marks `export-ignore` in .gitattributes are not in GitHub's
 *    archive at all.
 *
 * Mode B (`fill`): past the budget, the package manifests the read didn't
 * reach are fetched at the archive's commit (GitHub's tree API, then one raw
 * download each), through the same guards, within maxFillFiles / maxFillBytes,
 * and named in `filled`. `truncated` still says the read was partial.
 */
import { existsSync } from 'fs';
import { join } from 'path';
import { isPackageManifestName } from '../core/project-root.js';
import { makeDirInside, makeTempDir, removeTempDir, safeWriteFile } from '../core/safe-write.js';
import { githubRepoOf, normalizeGitUrl } from '../detect/git-url.js';
import { repoFolderName } from './repo-folder.js';

/** Why an archive fetch failed: `url` (not a GitHub repo URL, or a bad ref),
 *  `not-found` (private, renamed, empty or no such ref), `download` (GitHub
 *  answered with an error, or the archive ended early), `empty` (no files). */
export class FetchArchiveError extends Error {
  constructor(
    message: string,
    readonly kind: 'url' | 'not-found' | 'download' | 'empty',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'FetchArchiveError';
  }
}

/** Caps on one read. The defaults hold a big repo (torvalds/linux) inside a
 *  Worker's memory; a repo past them is read in part, and `truncated` says so. */
export interface ArchiveLimits {
  /** One file's text is read up to this size; a bigger file is written empty. */
  maxFileBytes: number;
  /** All file text written. */
  maxTotalBytes: number;
  /** Files written. */
  maxFiles: number;
  /** Unpacked archive bytes read before stopping. */
  maxTarBytes: number;
  /** Past maxFiles / maxTotalBytes, root files are still written, up to this
   *  many more files and bytes (a root file decides most facts). */
  maxRootFiles: number;
  maxRootBytes: number;
  /** Mode B: package manifests filled in past the budget, at most this many
   *  files (one download each) and bytes. */
  maxFillFiles: number;
  maxFillBytes: number;
}

export const ARCHIVE_LIMITS: Readonly<ArchiveLimits> = Object.freeze({
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 40 * 1024 * 1024,
  maxFiles: 15_000,
  maxTarBytes: 300 * 1024 * 1024,
  maxRootFiles: 500,
  maxRootBytes: 8 * 1024 * 1024,
  maxFillFiles: 40,
  maxFillBytes: 2 * 1024 * 1024,
});

/** A pax or long-name header body bigger than this is not a real one. */
const MAX_META_BYTES = 1024 * 1024;

/** Folders not written: `.git` (never in an archive; safe-write refuses it) and
 *  installed packages. Everything else is read, as the clone reads it: built
 *  output and a folder named `venv` can be a repo's own source. */
const SKIP_DIRS = new Set(['.git', 'node_modules']);

export interface FetchArchiveOptions {
  /** A commit SHA, branch or tag; default the repo's default branch. */
  ref?: string;
  /** Give up after this many milliseconds (default 120 000). */
  timeoutMs?: number;
  /** A GitHub token, for a private repo. Sent only when given here: a stale
   *  token in the environment must not break a public read. */
  token?: string;
  /** Caps on one read (merged over ARCHIVE_LIMITS). */
  limits?: Partial<ArchiveLimits>;
  /** The fetch to use (tests, a Worker's own fetch). Default globalThis.fetch. */
  fetch?: typeof fetch;
  /** The User-Agent GitHub sees. Default `faf-cli`. */
  userAgent?: string;
  /** Mode B: when the read is cut short, fill in the package manifests it
   *  didn't reach, at the archive's commit: one GitHub API call (the tree) and
   *  one download per file, within maxFillFiles / maxFillBytes. `token` is
   *  sent with these too when given. Off by default. */
  fill?: boolean;
}

export interface FetchedArchive {
  /** The unpacked folder. Read it; don't keep it. */
  dir: string;
  /** The normalized URL, for authorFafFromRepo(dir, { repoUrl }). */
  repoUrl: string;
  /** The commit the archive holds (40 hex), from the archive itself; null if
   *  GitHub didn't name it. Pin the .faf to this, not to the ref you asked for. */
  commit: string | null;
  /** Files written, and the bytes of text in them. */
  files: number;
  bytes: number;
  /** Files written empty because they were over maxFileBytes. */
  emptied: string[];
  /** Folders not written (each `node_modules`), at most 20 named. */
  skipped: string[];
  /** Why the read stopped early, or null when the whole archive was read.
   *  Still set after a fill: the rest of the repo was not read. */
  truncated: string | null;
  /** Mode B: the files filled in past the budget (repo-relative), or []. */
  filled: string[];
  /** Removes the temp folder. Safe to call more than once. */
  cleanup(): void;
}

const REF = /^[A-Za-z0-9._/-]{1,200}$/;

/** The codeload URL for owner/repo at ref (HEAD = the default branch). */
export function archiveUrl(slug: string, ref?: string): string {
  const r = ref ?? 'HEAD';
  return `https://codeload.github.com/${slug}/tar.gz/${r.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * Fetch a GitHub repo as its archive and unpack it, for `faf git` without git.
 * Call `cleanup()` when done, in a `finally`.
 *
 * ```ts
 * import { fetchRepoArchive } from 'faf-cli/fetch-archive'; // no git: Worker-safe
 * import { authorFafFromRepo } from 'faf-cli';
 * const repo = await fetchRepoArchive('tokio-rs/axum');
 * try {
 *   const data = authorFafFromRepo(repo.dir, { repoUrl: repo.repoUrl });
 *   console.log(repo.commit); // the commit those facts describe
 * } finally {
 *   repo.cleanup();
 * }
 * ```
 */
export async function fetchRepoArchive(url: string, options: FetchArchiveOptions = {}): Promise<FetchedArchive> {
  let repoUrl: string;
  try {
    repoUrl = normalizeGitUrl(url);
  } catch (e) {
    throw new FetchArchiveError((e as Error).message, 'url');
  }
  const slug = githubRepoOf(repoUrl, { urlOnly: true });
  if (!slug) {
    throw new FetchArchiveError(`the archive fetch reads GitHub repos; ${repoUrl} is not one (fetchRepo clones any git host)`, 'url');
  }
  const { ref } = options;
  if (ref !== undefined && (!REF.test(ref) || ref.split('/').some((p) => p === '' || p === '.' || p === '..'))) {
    throw new FetchArchiveError(`not a ref faf accepts: ${JSON.stringify(ref)}`, 'url');
  }
  const limits: ArchiveLimits = { ...ARCHIVE_LIMITS, ...options.limits };
  const doFetch = options.fetch ?? globalThis.fetch;
  const { token } = options;

  let res: Response;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 120_000);
  try {
    res = await doFetch(archiveUrl(slug, ref), {
      headers: {
        'User-Agent': options.userAgent ?? 'faf-cli',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      redirect: 'follow',
      signal,
    });
  } catch (e) {
    throw new FetchArchiveError(`could not download ${slug}: ${(e as Error).message}`, 'download');
  }
  if (res.status === 404) {
    throw new FetchArchiveError(
      `github.com/${slug}${ref ? `@${ref}` : ''} wasn't found: it may be private, renamed, empty, or the ref may not exist`,
      'not-found',
      404,
    );
  }
  if (!res.ok || !res.body) {
    throw new FetchArchiveError(`GitHub answered ${res.status} for github.com/${slug}`, 'download', res.status);
  }

  // A fresh temp folder of faf's own (makeTempDir, with faf's marker file);
  // the repo goes in a subfolder beside the marker, named for the repo, as
  // fetchRepo's clone does.
  const tmp = makeTempDir('faf-archive-');
  const dir = makeDirInside(tmp, repoFolderName(slug));
  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    removeTempDir(tmp);
  };

  try {
    const read = await unpack(res.body.pipeThrough(new DecompressionStream('gzip')), dir, limits);
    if (read.files === 0) {
      throw new FetchArchiveError(`github.com/${slug} has no files to read`, 'empty');
    }
    // Mode B: only for a cut-short read whose commit is known, so both halves
    // are the same snapshot.
    const filled =
      options.fill && read.truncated && read.commit
        ? await fill(slug, read.commit, dir, read, limits, {
            doFetch,
            token,
            userAgent: options.userAgent ?? 'faf-cli',
            signal,
          })
        : [];
    return { dir, repoUrl, ...read, filled, cleanup };
  } catch (e) {
    cleanup();
    if (e instanceof FetchArchiveError) {
      throw e;
    }
    throw new FetchArchiveError(`could not read the archive of ${slug}: ${(e as Error).message}`, 'download');
  }
}

/** Unpack a tar stream into dir. Exported for tests. */
export async function unpack(
  stream: ReadableStream<Uint8Array>,
  dir: string,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): Promise<{
  commit: string | null;
  files: number;
  bytes: number;
  emptied: string[];
  skipped: string[];
  truncated: string | null;
}> {
  const out = {
    commit: null as string | null,
    files: 0,
    bytes: 0,
    emptied: [] as string[],
    skipped: [] as string[],
    truncated: null as string | null,
  };
  const tar = new TarReader(stream.getReader(), limits.maxTarBytes);
  let rootFiles = 0;
  let rootBytes = 0;
  const overTar = `the archive is over ${mb(limits.maxTarBytes)} unpacked; only the start was read`;
  const overBudget = `the repo has more than one read takes (${limits.maxFiles} files or ${mb(limits.maxTotalBytes)}); the rest was not read`;
  const made = new Set<string>();
  let longName: string | null = null;
  let paxPath: string | null = null;

  try {
    for (;;) {
      const h = await tar.header();
      if (!h) {
        break;
      }
      if ((h.type === 'g' || h.type === 'x' || h.type === 'L') && h.size > MAX_META_BYTES) {
        throw new FetchArchiveError(`the archive has a ${h.type} header of ${h.size} bytes; not a real one`, 'download');
      }
      // pax global header: GitHub puts the commit in its comment.
      if (h.type === 'g') {
        const c = parsePax(await tar.body(h.size)).comment;
        if (c && /^[0-9a-f]{40}$/.test(c)) {
          out.commit = c;
        }
        continue;
      }
      if (h.type === 'x') {
        paxPath = parsePax(await tar.body(h.size)).path ?? null;
        continue;
      }
      if (h.type === 'L') {
        longName = new TextDecoder().decode(await tar.body(h.size)).replace(/\0[\s\S]*$/, '');
        continue;
      }

      const full = paxPath ?? longName ?? h.name;
      paxPath = null;
      longName = null;
      const parts = full.split('/').slice(1); // drop GitHub's "repo-sha/" folder
      const rel = parts.join('/');
      const isFile = h.type === '0' || h.type === '\0';
      if (!rel || !isFile || parts.some((p) => p === '' || p === '.' || p === '..')) {
        await tar.skip(h.size);
        continue;
      }
      const skipAt = parts.slice(0, -1).findIndex((p) => SKIP_DIRS.has(p));
      if (skipAt >= 0) {
        const folder = parts.slice(0, skipAt + 1).join('/');
        if (out.skipped.length < 20 && !out.skipped.includes(folder)) {
          out.skipped.push(folder);
        }
        await tar.skip(h.size);
        continue;
      }
      // The archive is in tree order (folders and files interleaved, by name),
      // so a big repo's budget can run out before root files that sort late
      // (Cargo.toml after compiler/). Past the budget, root files are still
      // written, within their own cap: they decide most facts.
      const cost = h.size > limits.maxFileBytes ? 0 : h.size; // an over-cap file is written empty
      const overMain = out.files >= limits.maxFiles || out.bytes + cost > limits.maxTotalBytes;
      if (overMain) {
        out.truncated ??= overBudget;
        const rootFits = parts.length === 1 && rootFiles < limits.maxRootFiles && rootBytes + cost <= limits.maxRootBytes;
        if (!rootFits) {
          await tar.skip(h.size);
          continue;
        }
        rootFiles++;
        rootBytes += cost;
      }
      let data: Uint8Array;
      if (h.size > limits.maxFileBytes) {
        await tar.skip(h.size);
        data = new Uint8Array(0);
        out.emptied.push(rel);
      } else {
        data = await tar.body(h.size);
      }
      const path = join(dir, ...parts);
      const parent = join(dir, ...parts.slice(0, -1));
      if (!made.has(parent)) {
        makeDirInside(dir, parent);
        made.add(parent);
      }
      safeWriteFile(path, data, { root: dir });
      out.files++;
      out.bytes += data.length;
    }
  } catch (e) {
    if (!(e instanceof TarLimit)) {
      throw e;
    }
    out.truncated = overTar;
  } finally {
    await tar.close();
  }
  return out;
}

/** One entry of GitHub's git tree API. */
interface TreeEntry {
  path?: unknown;
  mode?: unknown;
  type?: unknown;
  size?: unknown;
}

interface Net {
  doFetch: typeof fetch;
  token?: string;
  userAgent: string;
  signal: AbortSignal;
}

const authOf = (net: Net): Record<string, string> => (net.token ? { Authorization: `Bearer ${net.token}` } : {});

/** GitHub's recursive tree at `commit`, or [] when GitHub doesn't give it. */
async function readTree(slug: string, commit: string, net: Net): Promise<TreeEntry[]> {
  try {
    const res = await net.doFetch(`https://api.github.com/repos/${slug}/git/trees/${commit}?recursive=1`, {
      headers: { 'User-Agent': net.userAgent, Accept: 'application/vnd.github+json', ...authOf(net) },
      signal: net.signal,
    });
    if (!res.ok) {
      return [];
    }
    const body = (await res.json()) as { tree?: unknown };
    return Array.isArray(body?.tree) ? (body.tree as TreeEntry[]) : [];
  } catch {
    return [];
  }
}

/** The package manifests in the tree the read didn't write: regular files
 *  only (no links, no submodules), unpack's path guards, shallowest first. */
function manifestsToFill(entries: TreeEntry[], dir: string): { parts: string[]; size: number }[] {
  const wanted: { parts: string[]; size: number }[] = [];
  for (const e of entries) {
    // 100644 or 100755: a regular file (120000 is a link, 160000 a submodule).
    const regular = e.type === 'blob' && (e.mode === '100644' || e.mode === '100755');
    if (!regular || typeof e.path !== 'string') {
      continue;
    }
    const parts = e.path.split('/');
    const unsafe = parts.some((p) => p === '' || p === '.' || p === '..') || parts.slice(0, -1).some((p) => SKIP_DIRS.has(p));
    if (unsafe || !isPackageManifestName(parts[parts.length - 1]) || existsSync(join(dir, ...parts))) {
      continue;
    }
    wanted.push({ parts, size: typeof e.size === 'number' && e.size >= 0 ? e.size : 0 });
  }
  return wanted.sort((a, b) => a.parts.length - b.parts.length || a.parts.join('/').localeCompare(b.parts.join('/')));
}

/** One file's bytes at `commit`: the bytes, null when GitHub doesn't give
 *  them, or 'stop' when the read's time is up. */
async function download(slug: string, commit: string, parts: string[], net: Net): Promise<Uint8Array | null | 'stop'> {
  try {
    const res = await net.doFetch(`https://raw.githubusercontent.com/${slug}/${commit}/${parts.map(encodeURIComponent).join('/')}`, {
      headers: { 'User-Agent': net.userAgent, ...authOf(net) },
      signal: net.signal,
    });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return net.signal.aborted ? 'stop' : null;
  }
}

/**
 * Mode B: write the package manifests the cut-short read didn't reach, at
 * `commit`, through unpack's guards and per-file cap, within maxFillFiles /
 * maxFillBytes. Counts go into `read`. A tree or file GitHub doesn't give is
 * left out (the read stays as it was): never an error.
 */
async function fill(
  slug: string,
  commit: string,
  dir: string,
  read: { files: number; bytes: number; emptied: string[] },
  limits: ArchiveLimits,
  net: Net,
): Promise<string[]> {
  const filled: string[] = [];
  let bytes = 0;
  for (const { parts, size } of manifestsToFill(await readTree(slug, commit, net), dir)) {
    if (filled.length >= limits.maxFillFiles) {
      break;
    }
    const rel = parts.join('/');
    let data: Uint8Array = new Uint8Array(0);
    if (size <= limits.maxFileBytes) {
      if (bytes + size > limits.maxFillBytes) {
        continue;
      }
      const got = await download(slug, commit, parts, net);
      if (got === 'stop') {
        break;
      }
      if (got === null || (got.length <= limits.maxFileBytes && bytes + got.length > limits.maxFillBytes)) {
        continue;
      }
      data = got.length > limits.maxFileBytes ? new Uint8Array(0) : got;
    }
    if (data.length === 0 && size > 0) {
      read.emptied.push(rel); // over the cap: it exists, its text is not read, as unpack does
    }
    makeDirInside(dir, join(dir, ...parts.slice(0, -1)));
    safeWriteFile(join(dir, ...parts), data, { root: dir });
    bytes += data.length;
    read.files++;
    read.bytes += data.length;
    filled.push(rel);
  }
  return filled;
}

function mb(n: number): string {
  return `${Math.round(n / 1024 / 1024)} MB`;
}

/** pax records: "<len> <key>=<value>\n", repeated. */
export function parsePax(bytes: Uint8Array): Record<string, string> {
  // The length counts BYTES (UTF-8), so records are cut on bytes and each one
  // decoded on its own.
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  let i = 0;
  while (i < bytes.length) {
    const sp = bytes.indexOf(0x20, i);
    if (sp < 0) {
      break;
    }
    const len = Number(dec.decode(bytes.subarray(i, sp)));
    if (!Number.isInteger(len) || len <= sp - i + 1 || i + len > bytes.length || bytes[i + len - 1] !== 0x0a) {
      break;
    }
    const rec = dec.decode(bytes.subarray(sp + 1, i + len - 1));
    const eq = rec.indexOf('=');
    if (eq > 0) {
      out[rec.slice(0, eq)] = rec.slice(eq + 1);
    }
    i += len;
  }
  return out;
}

/** Thrown inside the reader when maxTarBytes is reached. */
class TarLimit extends Error {}

/** A streaming ustar reader: chunks are kept as a list and sliced on demand,
 *  so a big archive is never copied into one growing buffer. */
class TarReader {
  private chunks: Uint8Array[] = [];
  private have = 0;
  private done = false;
  consumed = 0;

  constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>,
    private readonly maxBytes: number,
  ) {}

  private async fill(n: number): Promise<boolean> {
    while (this.have < n && !this.done) {
      const { value, done } = await this.reader.read();
      if (done) {
        this.done = true;
        break;
      }
      if (value.length) {
        this.chunks.push(value);
        this.have += value.length;
      }
    }
    return this.have >= n;
  }

  /** Take n bytes; copy them out only when `keep`. */
  private async take(n: number, keep: boolean): Promise<Uint8Array> {
    if (this.consumed + n > this.maxBytes) {
      throw new TarLimit();
    }
    if (!(await this.fill(n))) {
      throw new FetchArchiveError('the archive ended early', 'download');
    }
    const out = keep ? new Uint8Array(n) : new Uint8Array(0);
    let at = 0;
    while (at < n) {
      const c = this.chunks[0];
      const use = Math.min(c.length, n - at);
      if (keep) {
        out.set(c.subarray(0, use), at);
      }
      at += use;
      if (use === c.length) {
        this.chunks.shift();
      } else {
        this.chunks[0] = c.subarray(use);
      }
    }
    this.have -= n;
    this.consumed += n;
    return out;
  }

  async header(): Promise<{ name: string; size: number; type: string } | null> {
    // A tar ends with zero blocks; a stream that stops before one was cut short.
    const b = await this.take(512, true);
    if (b.every((x) => x === 0)) {
      return null;
    }
    const str = (o: number, l: number): string => new TextDecoder().decode(b.subarray(o, o + l)).replace(/\0[\s\S]*$/, '');
    const name = str(0, 100);
    const prefix = str(345, 155);
    const size = parseInt(str(124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) {
      throw new FetchArchiveError('the archive has a bad header', 'download');
    }
    return {
      name: prefix ? `${prefix}/${name}` : name,
      size,
      type: String.fromCharCode(b[156]),
    };
  }

  async body(size: number): Promise<Uint8Array> {
    const data = await this.take(size, true);
    const pad = (512 - (size % 512)) % 512;
    if (pad) {
      await this.take(pad, false);
    }
    return data;
  }

  async skip(size: number): Promise<void> {
    let left = size + ((512 - (size % 512)) % 512);
    while (left > 0) {
      const n = Math.min(left, 1 << 20);
      await this.take(n, false);
      left -= n;
    }
  }

  async close(): Promise<void> {
    try {
      await this.reader.cancel();
    } catch {
      /* already closed */
    }
  }
}
