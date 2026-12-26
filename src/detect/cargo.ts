/**
 * The crate that names a Rust project (#269).
 *
 * A single crate: the root Cargo.toml's `[package]`. A Cargo workspace root
 * has `[workspace]` and no `[package]`, so the project's name, description
 * and crate kind live in a member. The member that names the project is the
 * one whose `name` is the folder's name, else the only member, else the one
 * named by the members' common prefix (axum, axum-core, axum-extra → axum).
 * No such member: null, and detection falls back as before.
 *
 * Reads go through the repo-file helpers: a member reached by a link out of
 * the project is not seen.
 */

import { basename, join, posix } from 'path';
import { readRepoDir, readRepoFile, repoExists } from '../core/safe-write.js';
import { upToLast } from './text-scan.js';

export interface CargoCrate {
  /** The crate's folder, relative to the project ('' for the root). */
  rel: string;
  /** Its Cargo.toml text. */
  content: string;
  /** `[package].name`, or null. */
  name: string | null;
}

/** The lines of one TOML table (`[package]`, `[workspace]`), without its header. */
export function tableText(content: string, table: string): string | null {
  const lines = content.split('\n');
  let inTable = false;
  let seen = false;
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\[/.test(trimmed)) {
      inTable = trimmed.replace(/\s*#.*$/, '') === `[${table}]`;
      seen ||= inTable;
      continue;
    }
    if (inTable) {out.push(line);}
  }
  return seen ? out.join('\n') : null;
}

/** Every table's lines by its header (`[dependencies.serde]`), read in one
 *  pass: tableText(content, t) equals tables.get(`[${t}]`) ?? null. */
export function tableTexts(content: string): Map<string, string> {
  const parts = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (/^\[/.test(trimmed)) {
      const header = trimmed.replace(/\s*#.*$/, '');
      current = parts.get(header) ?? [];
      parts.set(header, current);
      continue;
    }
    if (current) {current.push(line);}
  }
  return new Map([...parts].map(([h, ls]) => [h, ls.join('\n')]));
}

/** One string field of a TOML table: `field = "value"` on one line; null for
 *  a value that isn't a string (`description = { workspace = true }`). */
export function cargoField(content: string, field: string, table = 'package'): string | null {
  const text = tableText(content, table);
  if (text === null) {return null;}
  for (const line of text.split('\n')) {
    const m = line.trim().match(new RegExp(`^${field}\\s*=\\s*(.+)$`));
    if (!m) {continue;}
    const value = m[1].trim().replace(/\s*#.*$/, '').trim();
    // A string value only: `{ workspace = true }` (inherited) or any other
    // table, array or number is not the crate's own text.
    const quoted = value.match(/^"((?:[^"\\]|\\.)*)"$/) || value.match(/^'((?:[^'\\]|\\.)*)'$/);
    return quoted ? quoted[1] : null;
  }
  return null;
}

/** `[workspace] members = [...]`, as written (paths or one-level globs). */
function workspaceMembers(content: string): string[] {
  const text = tableText(content, 'workspace');
  if (text === null) {return [];}
  const m = upToLast(text, ']')[0].match(/^[^\S\r\n\u2028\u2029]*members\s*=\s*\[([\s\S]*?)\]/m);
  if (!m) {return [];}
  return [...m[1].replace(/#.*$/gm, '').matchAll(/"([^"]+)"|'([^']+)'/g)].map(x => x[1] ?? x[2]);
}

/** A member pattern → the folders it names. A `*` is expanded in the last
 *  segment only; `..` and absolute paths are not followed. */
export function expandMember(dir: string, pattern: string): string[] {
  const p = posix.normalize(pattern.replace(/\\/g, '/')).replace(/\/$/, '');
  if (p.startsWith('/') || p === '..' || p.startsWith('../')) {return [];}
  if (!p.includes('*')) {return [p];}
  const parent = posix.dirname(p);
  const last = posix.basename(p);
  if (parent.includes('*')) {return [];}
  const re = new RegExp(`^${last.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  const entries = readRepoDir(dir, parent === '.' ? '.' : parent) ?? [];
  return entries
    .filter(e => re.test(e.name) && !e.name.startsWith('.'))
    .map(e => (parent === '.' ? e.name : `${parent}/${e.name}`))
    .sort();
}

/** The longest common prefix of the names, cut back to a whole word. */
export function commonPrefix(names: string[]): string {
  let prefix = names[0] ?? '';
  for (const n of names.slice(1)) {
    while (prefix && !n.startsWith(prefix)) {prefix = prefix.slice(0, -1);}
  }
  return prefix.replace(/[-_]+$/, '');
}

/** The workspace members of `root` that are crates, in member order. */
function workspaceCrates(dir: string, root: string): CargoCrate[] {
  const members: CargoCrate[] = [];
  for (const pattern of workspaceMembers(root)) {
    for (const rel of expandMember(dir, pattern)) {
      const content = readRepoFile(dir, join(rel, 'Cargo.toml'));
      if (content === null || tableText(content, 'package') === null || members.some(m => m.rel === rel)) {continue;}
      members.push({ rel, content, name: cargoField(content, 'name') });
    }
  }
  return members;
}

/** The member named like the folder, else the only one, else the one the
 *  common prefix names, else the one in a folder named like the project whose
 *  name shares its stem (turborepo's crates/turborepo, crate `turbo`; not a
 *  helper crate in tools/<project>). Names match in any case. */
export function pickMember<T extends { rel: string; name: string | null }>(dir: string, members: T[]): T | null {
  const named = members.filter(m => m.name);
  if (named.length === 0) {return null;}
  const folder = basename(dir).toLowerCase();
  const prefix = commonPrefix(named.map(n => n.name as string));
  return named.find(m => (m.name as string).toLowerCase() === folder)
    ?? (named.length === 1 ? named[0] : named.find(m => m.name === prefix))
    ?? named.find(m => {
      const name = (m.name as string).toLowerCase();
      return basename(m.rel).toLowerCase() === folder && (folder.startsWith(name) || name.startsWith(folder));
    })
    ?? null;
}

/** The crate that names the project in `dir`, or null (see the file header). */
export function mainCrate(dir: string): CargoCrate | null {
  const root = readRepoFile(dir, 'Cargo.toml');
  if (root === null) {return null;}
  if (tableText(root, 'package') !== null) {
    return { rel: '', content: root, name: cargoField(root, 'name') };
  }
  return pickMember(dir, workspaceCrates(dir, root));
}

/** Where a fact came from, for `# found:`: `Cargo.toml` for a single crate,
 *  `axum/Cargo.toml (workspace member axum)` for a member. */
export function crateSource(crate: CargoCrate): string {
  return crate.rel ? `${crate.rel}/Cargo.toml (workspace member ${crate.name})` : 'Cargo.toml';
}

/** The crate declares a `[[bin]]`. */
export function crateHasBin(crate: CargoCrate): boolean {
  return /^[^\S\r\n\u2028\u2029]*\[\[bin\]\]/m.test(crate.content);
}

/** The files that say whether a crate builds a program or a library, read by
 *  {@link crateMainOnly} (one list: the archive fetch's mode B fills these in
 *  beside a filled Cargo.toml). */
export const CRATE_ENTRY_FILES: readonly string[] = ['src/main.rs', 'src/lib.rs'];

/** The crate's default program: `src/main.rs`, when there is no `src/lib.rs`
 *  beside it (a library's demo main is not the crate's purpose) and
 *  `autobins = false` doesn't turn it off. A `[[bin]]` table is read by
 *  {@link crateHasBin}. */
export function crateMainOnly(dir: string, crate: CargoCrate): boolean {
  if (/^[^\S\r\n\u2028\u2029]*autobins\s*=\s*false/m.test(crate.content) || /^[^\S\r\n\u2028\u2029]*\[lib\]/m.test(crate.content)) {return false;}
  const [main, lib] = CRATE_ENTRY_FILES;
  return repoExists(dir, join(crate.rel, main)) && !repoExists(dir, join(crate.rel, lib));
}

/** The crate's `[dependencies]`, each with its text, in any form:
 *  `axum = "0.7"`, `axum = { … }`, `axum.workspace = true`, `[dependencies.axum]`. */
const BRACKET_STEP: Record<string, number> = { '{': 1, '[': 1, '}': -1, ']': -1 };

/** Opening less closing `{`/`[` in a TOML line, outside strings and comments. */
function bracketDepth(line: string): number {
  let depth = 0;
  let quote = '';
  for (const ch of line) {
    if (quote) {
      if (ch === quote) {quote = '';}
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#') {
      break;
    } else {
      depth += BRACKET_STEP[ch] ?? 0;
    }
  }
  return depth;
}

function crateDependencies(content: string, table = 'dependencies'): Map<string, string> {
  const deps = new Map<string, string>();
  const add = (name: string, text: string): void => {
    const key = name.replace(/^["']|["']$/g, '').replace(/_/g, '-').toLowerCase();
    deps.set(key, `${deps.get(key) ?? ''} ${text}`);
  };
  const lines = (tableText(content, table) ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*("[^"]+"|'[^']+'|[A-Za-z0-9_-]+)(\.[A-Za-z0-9_-]+)?\s*=(.*)$/);
    if (!m) {continue;}
    // An inline table or list may run over several lines (rustfmt's layout
    // for a long `features = [ … ]`): read on until its brackets close.
    let value = m[3];
    let depth = bracketDepth(value);
    while (depth > 0 && i + 1 < lines.length) {
      i++;
      value += `\n${lines[i]}`;
      depth += bracketDepth(lines[i]);
    }
    add(m[1], `${m[2] ?? ''}=${value}`);
  }
  for (const [name, text] of subTables(content, table)) {add(name, text);}
  return deps;
}

/** Each `[<table>.<name>]` table (`[dependencies.axum]`): its name and text. */
function subTables(content: string, table: string): [string, string][] {
  const header = new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*\\[${table.replace('.', '\\.')}\\.("[^"]+"|[A-Za-z0-9_-]+)\\]\\s*$`, 'gm');
  let tables: Map<string, string> | null = null; // read once, not once per header
  const out: [string, string][] = [];
  for (const m of content.matchAll(header)) {
    tables ??= tableTexts(content);
    out.push([m[1], tables.get(`[${table}.${m[1]}]`) ?? '']);
  }
  return out;
}

/** The text of the crate's non-optional `[dependencies]` entry for `name`
 *  (`= { version = "0.9", features = ["server"] }`), or null. */
export function crateDependencyText(crate: CargoCrate, name: string): string | null {
  const text = crateDependencies(crate.content).get(name);
  return text !== undefined && !/optional\s*=\s*true/.test(text) ? text : null;
}

/** The workspace root's `[workspace.dependencies]` entry for `name`, which a
 *  member's `name.workspace = true` inherits (its features and
 *  default-features), or null (#340). */
export function workspaceDependencyText(dir: string, name: string): string | null {
  const root = readRepoFile(dir, 'Cargo.toml');
  return root === null ? null : crateDependencies(root, 'workspace.dependencies').get(name) ?? null;
}

/** Rust web frameworks: a program that depends on one is a server. */
const RUST_WEB = ['axum', 'actix-web', 'rocket', 'warp', 'poem', 'salvo', 'tide', 'loco-rs'];

/** Full CLI frameworks: a program built on one is a CLI first, even when it
 *  also serves (mdBook's `serve`, trunk's dev server). */
const RUST_CLI = ['clap', 'structopt', 'argh'];

/** Desktop app shells: a program on one is an app, not a CLI or a server. */
export const RUST_DESKTOP = ['tauri'];

/** The non-optional dependency of the crate that is in `names`, or null. */
export function crateDependsOn(crate: CargoCrate, names: string[]): string | null {
  const deps = crateDependencies(crate.content);
  for (const name of names) {
    const text = deps.get(name);
    if (text !== undefined && !/optional\s*=\s*true/.test(text)) {return name;}
  }
  return null;
}

/** The web framework a program serves with: a non-optional web framework
 *  dependency and no full CLI framework. Null otherwise. */
export function crateWebFramework(crate: CargoCrate): string | null {
  const web = crateDependsOn(crate, RUST_WEB);
  return web && !crateDependsOn(crate, RUST_CLI) ? web : null;
}

/** The crate is a library: `src/lib.rs` or a `[lib]` table. */
export function crateIsLib(dir: string, crate: CargoCrate): string | null {
  if (repoExists(dir, join(crate.rel, 'src/lib.rs'))) {return 'src/lib.rs';}
  if (/^[^\S\r\n\u2028\u2029]*\[lib\]/m.test(crate.content)) {return '[lib]';}
  return null;
}
