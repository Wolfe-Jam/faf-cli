/**
 * The npm or pnpm workspace member that names the project: the rule a Cargo
 * workspace uses (`pickMember`, as `mainCrate` applies it). A monorepo's app
 * often lives in a member, so a fact the root's manifest doesn't declare may
 * be declared there. (A uv workspace's member is python.ts's `mainUvMember`.)
 *
 * Read only for a workspace root, one that is not a package itself: a
 * `package.json` that is `private` or has no `name`. A root that names itself
 * is the project, whatever its members hold, unless it holds no code at all
 * (`codeLessRoot`, #349): then only the member named like the repo folder is
 * read. A private or code-less
 * root that declares runtime dependencies of its own may be the app itself
 * (an unpublished server): then only a member named like the project is read,
 * never a lone `examples/*` or `docs` member. Members
 * come only from what the root declares: `pnpm-workspace.yaml` when there is
 * one (pnpm ignores `workspaces`), else `workspaces`. A `*` expands in a
 * pattern's last segment only, as Cargo members do; `**` patterns are passed
 * over, and a `!` pattern takes its folders out.
 */
import { readdirSync } from 'fs';
import { basename, join } from 'path';
import { parse as parseYaml } from 'yaml';
import { readRepoFile } from '../core/safe-write.js';
import { expandMember, pickMember } from './cargo.js';
import { FRAMEWORKS } from './frameworks.js';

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

/** Fields through which a package.json hands out or runs code of its own. */
const CODE_FIELDS = ['main', 'module', 'exports', 'bin', 'types', 'typings', 'browser', 'files', 'publishConfig', 'peerDependencies', 'dependencies', 'optionalDependencies'];

/** Another stack's manifest: the root is that stack's project. */
const OTHER_MANIFESTS = /^(Cargo\.toml|go\.mod|pyproject\.toml|setup\.py|setup\.cfg|manage\.py|requirements.*\.txt|Gemfile|pom\.xml|build\.gradle.*|build\.zig|Package\.swift|pubspec\.yaml|mix\.exs|composer\.json|deps\.edn|project\.clj|.*\.(cs|fs|vb)proj)$/i;

/** Root folders that hold an app's own code. */
const CODE_FOLDERS = new Set(['src', 'app', 'pages', 'lib', 'server']);

/** A root file in a JS-family language. */
const CODE_FILE = /\.(c|m)?[jt]sx?$/i;

/** A tooling config (lint, format, test, build), not the app's code. */
const TOOLING_CONFIG = /^\.?(eslint|prettier|stylelint|commitlint|lint-staged|babel|jest|vitest|playwright|cypress|turbo|lerna|nx|tsup|rollup|changeset|release|renovate|knip|syncpack)[.-]|(^|\.)config\.[cm]?[jt]s$/i;

/** A frontend or backend framework the root declares, by package or config file. */
function rootFramework(root: Record<string, unknown>, names: string[]): boolean {
  const deps = { ...(root.dependencies as object ?? {}), ...(root.devDependencies as object ?? {}) } as Record<string, unknown>;
  return FRAMEWORKS.filter(f => f.category === 'frontend' || f.category === 'backend').some(f => f.signals.some(sig => {
    if (sig.type === 'file' && sig.pattern) {
      const re = new RegExp(`^${sig.pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
      return names.some(n => re.test(n));
    }
    return (sig.type === 'dependency' || sig.type === 'devDependency' || sig.type === 'anyDependency') && !!sig.key && deps[sig.key] !== undefined;
  }));
}

/** A root that names itself yet holds no code: no field that ships or runs
 *  code (an empty one aside), no `start` script, no frontend or backend
 *  framework, no other stack's manifest, no code file but tooling configs,
 *  and no src/, app/, pages/, lib/ or server/ folder (#349). */
function codeLessRoot(dir: string, root: Record<string, unknown>): boolean {
  if (CODE_FIELDS.some(f => !emptyValue(root[f]))) {return false;}
  if ((root.scripts as Record<string, unknown> | undefined)?.start !== undefined) {return false;}
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  const names = entries.map(e => e.name);
  if (rootFramework(root, names)) {return false;}
  return !entries.some(e => e.isDirectory()
    ? CODE_FOLDERS.has(e.name.toLowerCase())
    : OTHER_MANIFESTS.test(e.name) || (CODE_FILE.test(e.name) && !TOOLING_CONFIG.test(e.name)));
}

/** A root that is not private and names a package. */
function namedRoot(root: Record<string, unknown> | null): root is Record<string, unknown> {
  return root !== null && root.private !== true && typeof root.name === 'string' && root.name !== '';
}

/** The member is named like the repo folder, in any case. */
function namedLikeFolder(dir: string, member: WorkspaceMember | null): boolean {
  return !!member?.name && member.name.toLowerCase() === basename(dir).toLowerCase();
}

/** Absent, null, an empty string, array or object. */
function emptyValue(v: unknown): boolean {
  if (v === undefined || v === null || v === '') {return true;}
  if (Array.isArray(v)) {return v.length === 0;}
  return typeof v === 'object' && Object.keys(v).length === 0;
}

/** The npm or pnpm workspace member that names the project, or null. */
export function mainNpmMember(dir: string): WorkspaceMember | null {
  const rootText = readRepoFile(dir, 'package.json');
  let root: Record<string, unknown> | null = null;
  try { root = rootText === null ? null : JSON.parse(rootText) as Record<string, unknown>; } catch { root = null; }
  const pnpm = readRepoFile(dir, 'pnpm-workspace.yaml');
  const named = namedRoot(root);
  if (namedRoot(root) && !codeLessRoot(dir, root)) {return null;}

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
  if (named && !namedLikeFolder(dir, picked)) {return null;}
  const deps = root === null ? {} : { ...(root.dependencies as object ?? {}), ...(root.optionalDependencies as object ?? {}) };
  if (picked && Object.keys(deps).length > 0 && picked.name?.toLowerCase() !== basename(dir).toLowerCase()) {return null;}
  return picked;
}
