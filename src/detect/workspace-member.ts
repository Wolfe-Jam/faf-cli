/**
 * The workspace member that names the project, for npm (and pnpm) and uv
 * workspaces: the same rule a Cargo workspace uses (`pickMember`, as
 * `mainCrate` applies it). A monorepo's app often lives in a member, so a
 * fact the root's own manifest doesn't declare may be declared there.
 *
 * Members come only from what the root declares (`workspaces`,
 * `pnpm-workspace.yaml`, `[tool.uv.workspace] members`): a folder nothing
 * declares is not read. A `*` expands in a pattern's last segment only, as
 * Cargo members do; `**` and `!` patterns are passed over.
 */
import { join } from 'path';
import { parse as parseYaml } from 'yaml';
import { readRepoFile } from '../core/safe-write.js';
import { expandMember, pickMember } from './cargo.js';
import { readToml, tomlString, tomlStrings } from './toml-lite.js';

export interface WorkspaceMember {
  /** The member's folder, relative to the project. */
  rel: string;
  /** Its manifest's text (package.json or pyproject.toml). */
  content: string;
  /** The manifest's name, without an npm scope (`@acme/server` → `server`), or null. */
  name: string | null;
  /** The manifest file, relative to the project (`packages/server/package.json`). */
  file: string;
}

function patternsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : (value as { packages?: unknown } | null)?.packages;
  return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string' && !p.startsWith('!') && !p.includes('**')) : [];
}

function members(dir: string, patterns: string[], manifest: string, nameOf: (text: string) => string | null): WorkspaceMember[] {
  const out: WorkspaceMember[] = [];
  for (const pattern of patterns) {
    for (const rel of expandMember(dir, pattern)) {
      if (rel === '' || rel === '.' || out.some(m => m.rel === rel)) {continue;}
      const file = `${rel}/${manifest}`;
      const content = readRepoFile(dir, join(rel, manifest));
      if (content === null) {continue;}
      out.push({ rel, content, name: nameOf(content), file });
    }
  }
  return out;
}

function npmName(text: string): string | null {
  try {
    const name = (JSON.parse(text) as { name?: unknown }).name;
    return typeof name === 'string' && name ? name.replace(/^@[^/]+\//, '') : null;
  } catch {
    return null;
  }
}

/** The npm or pnpm workspace member that names the project, or null. */
export function mainNpmMember(dir: string): WorkspaceMember | null {
  let patterns: string[] = [];
  const root = readRepoFile(dir, 'package.json');
  if (root !== null) {
    try { patterns = patternsOf((JSON.parse(root) as { workspaces?: unknown }).workspaces); } catch { patterns = []; }
  }
  const pnpm = readRepoFile(dir, 'pnpm-workspace.yaml');
  if (pnpm !== null) {
    try { patterns = [...patterns, ...patternsOf(parseYaml(pnpm) as unknown)]; } catch { /* not YAML: no members */ }
  }
  return patterns.length ? pickMember(dir, members(dir, patterns, 'package.json', npmName)) : null;
}

/** The uv workspace member that names the project, or null. */
export function mainUvMember(dir: string): WorkspaceMember | null {
  const root = readRepoFile(dir, 'pyproject.toml');
  if (root === null) {return null;}
  const patterns = tomlStrings(readToml(root), 'tool.uv.workspace', 'members').filter(p => !p.includes('**'));
  return patterns.length ? pickMember(dir, members(dir, patterns, 'pyproject.toml', (t) => tomlString(readToml(t), 'project', 'name'))) : null;
}
