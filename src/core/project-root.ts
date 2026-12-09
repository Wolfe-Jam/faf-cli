import { readdirSync } from 'fs';
import { basename } from 'path';

/**
 * The golden rule: project.faf lives in the project's root folder, beside
 * README.md (in an npm project, between package.json and README.md). faf
 * creates project.faf, .faf and project.fafm only in a project root, and never in
 * home, the filesystem root, a folder of projects such as ~/Projects, or any
 * other folder. A file a developer has placed elsewhere is theirs: faf reads
 * and edits it, but never creates one there.
 *
 * A project root is a folder that holds README.md (any case) or a manifest
 * of a stack faf reads.
 */
export const PROJECT_ROOT_MANIFESTS: readonly string[] = [
  'package.json', 'deno.json', 'deno.jsonc', 'bun.lockb',
  'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'Pipfile',
  'Cargo.toml', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts',
  'Gemfile', 'Package.swift', 'pubspec.yaml',
  'build.zig', 'build.zig.zon', 'composer.json', 'mix.exs',
];

/** Manifests named by their extension: a .NET project or solution, a gem spec. */
const MANIFEST_EXTENSIONS = ['.csproj', '.fsproj', '.vbproj', '.sln', '.gemspec'];

/** The file names faf creates only in a project root: the project's context
 *  (project.faf, or the legacy .faf) and its memory (project.fafm). A soul
 *  (soul.fafm) is personal and is written where its owner says. */
export function isRootOnlyFafName(name: string): boolean {
  const n = basename(name);
  return n === 'project.faf' || n === '.faf' || n === 'project.fafm';
}

/** True when `dir` holds README.md (any case) or a stack manifest. An
 *  unreadable or missing folder is not a project root. */
export function isProjectRoot(dir: string): boolean {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return false;
  }
  return names.some(n => /^readme\.md$/i.test(n)
    || PROJECT_ROOT_MANIFESTS.includes(n)
    || MANIFEST_EXTENSIONS.some(ext => n.endsWith(ext)));
}

/** The one refusal, in the same words everywhere. */
export function notProjectRootMessage(dir: string, name = 'project.faf'): string {
  return `${dir} is not a project root (no README.md or manifest such as package.json), so faf did not create ${basename(name)} there. project.faf lives in the project's root folder, beside README.md.`;
}
