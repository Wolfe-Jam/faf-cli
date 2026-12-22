/**
 * The npm or pnpm workspace member that names the project: the rule a Cargo
 * workspace uses (`pickMember`, as `mainCrate` applies it). A monorepo's app
 * often lives in a member, so a fact the root's manifest doesn't declare may
 * be declared there. (A uv workspace's member is python.ts's `mainUvMember`.)
 *
 * Read only for a workspace root, one that is not a package itself: a
 * `package.json` that is `private`, has no `name`, or names itself but ships
 * no code of its own (no entry field such as `main`, `exports` or `bin`, and
 * no root `index.js`; #349). A root that names a package with code is the
 * project, whatever its `examples/*` members hold. A private
 * root that declares runtime dependencies of its own may be the app itself
 * (an unpublished server): then only a member named like the project is read,
 * never a lone `examples/*` or `docs` member. Members
 * come only from what the root declares: `pnpm-workspace.yaml` when there is
 * one (pnpm ignores `workspaces`), else `workspaces`. A `*` expands in a
 * pattern's last segment only, as Cargo members do; `**` patterns are passed
 * over, and a `!` pattern takes its folders out.
 */
import { basename, join } from 'path';
import { parse as parseYaml } from 'yaml';
import { readRepoFile } from '../core/safe-write.js';
import { expandMember, pickMember } from './cargo.js';

/** A member manifest larger than this is not read (the root's own cap). */
const MAX_MEMBER_MANIFEST = 512 * 1024;

export interface WorkspaceMember {
  /** The member's folder, relative to the project. */
  rel: string;
  /** Its package.json text. */
  content: string;
  /** Its `name`, without an npm scope (`@acme/server` → `server`), or null. */
  name: string | null;
  /** The manifest, relative to the project (`packages/server/package.json`). */
  file: string;
}

function patternsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : (value as { packages?: unknown } | null)?.packages;
  return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string' && !p.includes('**')) : [];
}

function npmName(text: string): string | null {
  try {
    const name = (JSON.parse(text) as { name?: unknown } | null)?.name;
    return typeof name === 'string' && name ? name.replace(/^@[^/]+\//, '') : null;
  } catch {
    return null;
  }
}

/** The fields through which a package.json hands out code of its own. */
const ENTRY_FIELDS = ['main', 'module', 'exports', 'bin', 'types', 'typings', 'browser'];

/** A named root ships code itself: an entry field, or the `index.js` npm
 *  falls back to when `main` is not set. */
function shipsCode(dir: string, root: Record<string, unknown>): boolean {
  return ENTRY_FIELDS.some(f => root[f] !== undefined) || readRepoFile(dir, 'index.js') !== null;
}

/** The npm or pnpm workspace member that names the project, or null. */
export function mainNpmMember(dir: string): WorkspaceMember | null {
  const rootText = readRepoFile(dir, 'package.json');
  let root: Record<string, unknown> | null = null;
  try { root = rootText === null ? null : JSON.parse(rootText) as Record<string, unknown>; } catch { root = null; }
  const pnpm = readRepoFile(dir, 'pnpm-workspace.yaml');
  if (root !== null && root.private !== true && typeof root.name === 'string' && root.name && shipsCode(dir, root)) {return null;}

  let patterns: string[] = [];
  if (pnpm !== null) {
    try { patterns = patternsOf(parseYaml(pnpm) as unknown); } catch { patterns = []; }
  } else if (root !== null) {
    patterns = patternsOf(root.workspaces);
  }
  const excluded = new Set(patterns.filter(p => p.startsWith('!')).flatMap(p => expandMember(dir, p.slice(1))));

  const members: WorkspaceMember[] = [];
  for (const pattern of patterns.filter(p => !p.startsWith('!'))) {
    for (const rel of expandMember(dir, pattern)) {
      if (rel === '' || rel === '.' || excluded.has(rel) || members.some(m => m.rel === rel)) {continue;}
      const content = readRepoFile(dir, join(rel, 'package.json'));
      if (content === null || Buffer.byteLength(content) > MAX_MEMBER_MANIFEST) {continue;}
      members.push({ rel, content, name: npmName(content), file: `${rel}/package.json` });
    }
  }
  const picked = pickMember(dir, members);
  const deps = root === null ? {} : { ...(root.dependencies as object ?? {}), ...(root.optionalDependencies as object ?? {}) };
  if (picked && Object.keys(deps).length > 0 && picked.name?.toLowerCase() !== basename(dir).toLowerCase()) {return null;}
  return picked;
}
