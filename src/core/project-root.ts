import { existsSync, readdirSync, statSync } from 'fs';
import { homedir } from 'os';
import { basename, dirname, join, parse, resolve } from 'path';

/**
 * The golden rule: project.faf goes in the repo's root folder (beside
 * README.md in most repos, between package.json and README.md in an npm
 * project). faf creates project.faf, .faf and project.fafm only there:
 *
 *   - In a git repo: its top-level folder, or a package inside it that has
 *     its own manifest (packages/acme-api/package.json, a crate, a Python
 *     package published on its own). Never any other folder inside it.
 *   - Not a git repo (yet): the folder itself, unless it is home, the
 *     filesystem root, or a folder of projects (~/Projects: its subfolders
 *     are repos or have their own manifests).
 *
 * A file a developer has placed elsewhere is theirs: faf reads and edits it,
 * but never creates one there. README.md is a guide, not the test.
 */

/** Same directory on disk, however it is spelled: device + inode, not the path
 *  string. Catches a case-variant spelling of home on case-insensitive
 *  APFS, a symlink to home, and the macOS Data-volume firmlink of the home
 *  folder. An unreadable path, or a filesystem that reports no inode (0),
 *  is never "the same". */
export function sameDir(a: string, b: string): boolean {
  try {
    const sa = statSync(a, { bigint: true });
    const sb = statSync(b, { bigint: true });
    return sa.isDirectory() && sa.ino !== 0n && sa.dev === sb.dev && sa.ino === sb.ino;
  } catch {
    return false;
  }
}

/** Which non-project folder `dir` is — home, the filesystem root — or null. */
export function homeOrRootKind(dir: string): 'home' | 'root' | null {
  const resolved = resolve(dir);
  const home = resolve(homedir());
  const root = parse(resolved).root; // '/' on POSIX, 'C:\' on Windows
  if (resolved === home) {return 'home';}
  if (resolved === root || resolved === '/' || /^[A-Za-z]:[\\/]?$/.test(resolved)) {return 'root';}
  if (sameDir(resolved, home)) {return 'home';}
  if (sameDir(resolved, root)) {return 'root';}
  return null;
}

/** Files that mark a project on their own (a folder of projects is told
 *  apart by its subfolders holding these). */
const PROJECT_MARKERS: readonly string[] = [
  '.git', 'package.json', 'deno.json', 'deno.jsonc', 'pyproject.toml', 'setup.py', 'setup.cfg',
  'requirements.txt', 'Pipfile', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts',
  'Gemfile', 'gems.rb', 'Package.swift', 'pubspec.yaml', 'build.zig', 'build.zig.zon', 'composer.json',
  'mix.exs', 'gleam.toml', 'deps.edn', 'project.clj', 'CMakeLists.txt', 'Makefile', 'SKILL.md', 'project.faf',
];
const MARKER_EXTENSIONS = ['.csproj', '.fsproj', '.vbproj', '.sln', '.gemspec'];

/** Package manifests: a folder inside a repo that holds one of these is a
 *  package of its own (published on its own), and a root for its project.faf. */
const PACKAGE_MANIFESTS: readonly string[] = [
  'package.json', 'deno.json', 'deno.jsonc', 'pyproject.toml', 'setup.py', 'setup.cfg', 'Cargo.toml', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'Gemfile', 'gems.rb', 'Package.swift', 'pubspec.yaml',
  'build.zig.zon', 'composer.json', 'mix.exs', 'gleam.toml',
];
const PACKAGE_EXTENSIONS = ['.csproj', '.fsproj', '.vbproj', '.gemspec'];

/** True when a file name is a package manifest (one list: the archive fetch's
 *  mode B fills these in past its read budget). */
export function isPackageManifestName(name: string): boolean {
  return PACKAGE_MANIFESTS.includes(name) || PACKAGE_EXTENSIONS.some(ext => name.endsWith(ext));
}

/** True when `dir` holds a package manifest of its own. */
function isPackageFolder(dir: string): boolean {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return false;
  }
  return names.some(isPackageManifestName);
}

function looksLikeProject(dir: string): boolean {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return false;
  }
  return names.some(n => PROJECT_MARKERS.includes(n) || /^readme(\.[a-z]+)?$/i.test(n) || MARKER_EXTENSIONS.some(ext => n.endsWith(ext)));
}

/** The top-level folder of the git repo `dir` is in, or null. A repo at
 *  home or above (a dotfiles repo in ~) is not a project's repo. */
export function gitTopLevel(dir: string): string | null {
  let cur = resolve(dir);
  for (;;) {
    if (homeOrRootKind(cur) !== null) {return null;}
    if (existsSync(join(cur, '.git'))) {return cur;}
    const up = dirname(cur);
    if (up === cur) {return null;}
    cur = up;
  }
}

/** The subfolders of `dir` that are projects of their own, when `dir` itself
 *  is not one: a folder of projects such as ~/Projects. */
function projectsIn(dir: string): string[] {
  if (looksLikeProject(dir)) {return [];}
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter(e => e.isDirectory() && looksLikeProject(join(dir, e.name))).map(e => e.name).sort();
}

/** The file names faf creates only in a repo's root folder: the project's
 *  context (project.faf, or the legacy .faf) and its memory (project.fafm),
 *  in any letter case (a case-insensitive disk reads Project.faf as
 *  project.faf). A soul (soul.fafm) is personal and is written where its
 *  owner says, as is a .faf the developer names (x.faf). */
export function isRootOnlyFafName(name: string): boolean {
  const n = basename(name).toLowerCase();
  return n === 'project.faf' || n === '.faf' || n === 'project.fafm';
}

/** Why faf will not create project.faf in `dir`, or null when `dir` is a
 *  repo's root folder. */
export function projectRootProblem(dir: string, name = 'project.faf'): string | null {
  return rootProblemFor(dir, projectRootHint(dir), name);
}

/** projectRootProblem's sentence for a hint already worked out, so a caller
 *  that also prints the cd line reads the folder once. */
export function rootProblemFor(dir: string, hint: RootHint | null, name = 'project.faf'): string | null {
  const full = resolve(dir);
  const file = basename(name);
  if (hint === null) {return null;}
  if (hint.kind === 'repo') {
    return `${full} is inside the git repo ${hint.root} and is not a package with its own manifest, so faf did not create ${file} there. ${file} goes in the repo's root folder: ${hint.root}`;
  }
  if (hint.kind === 'projects') {
    const shown = hint.projects.slice(0, 3).join(', ') + (hint.projects.length > 3 ? ', …' : '');
    return `${full} holds projects (${shown}), so faf did not create ${file} there. ${file} goes in each project's root folder.`;
  }
  const where = hint.kind === 'home' ? 'your home folder' : 'the filesystem root';
  return `${full} is ${where}, not a project, so faf did not create ${file} there. ${file} goes in the repo's root folder.`;
}

/** Why `dir` is not a repo's root folder, with what faf knows of where to go:
 *  home or the filesystem root (nowhere to name), inside a git repo (its root),
 *  or a folder of projects (their names). Null when `dir` is a root (#335). */
export type RootHint =
  | { kind: 'home' | 'root' }
  | { kind: 'repo'; root: string }
  | { kind: 'projects'; projects: string[] };

export function projectRootHint(dir: string): RootHint | null {
  const full = resolve(dir);
  const kind = homeOrRootKind(full);
  if (kind !== null) {return { kind };}
  const top = gitTopLevel(full);
  if (top !== null) {
    return top === full || sameDir(top, full) || isPackageFolder(full) ? null : { kind: 'repo', root: top };
  }
  const projects = projectsIn(full);
  return projects.length > 0 ? { kind: 'projects', projects } : null;
}

/** True when `dir` is a repo's root folder, where faf may create project.faf. */
export function isProjectRoot(dir: string): boolean {
  return projectRootProblem(dir) === null;
}
