/**
 * The pure parts of `faf git` — no git, no network, no child process.
 *
 * `faf git <url>` validates the URL, clones the repo into a temp folder, and
 * authors a fresh .faf from it with the same pipeline `faf auto` runs. The
 * clone is the only step that runs git, and it stays in the CLI command. The
 * rest lives here so consumers (claude-faf-mcp's faf_git, faf-mcp) compose it:
 * they fetch the repo their own way, then call `authorFafFromRepo(dir)` and get
 * the same .faf `faf git` would write — canonical keys, scored by faf's own
 * scorer — instead of a hand-rolled extractor with its own schema.
 */

import { manifestIdentity } from './identity.js';
import { primaryPython } from './python.js';
import type { FafData } from '../core/types.js';
import { assembleFreshFaf } from './assemble.js';
import { detectCommands, detectRuntime, mainLanguageFor, readPackageJson, runtimeForLanguage } from './scanner.js';
import { languageCountFrom } from './language-bytes.js';
import { repoNameFromUrl } from './git-url.js';

// The URL gate and repo name live in git-url.ts (no imports), so the fetch
// entry (faf-cli/fetch) can use them without bundling detection.
export { normalizeGitUrl, repoNameFromUrl } from './git-url.js';

export interface AuthorFafFromRepoOptions {
  /** The repo's URL (a clone URL, or any form `normalizeGitUrl` accepts).
   *  When the fetched folder gives the project no name of its own (no
   *  package.json name), the project is named after the repo instead of the
   *  folder it was fetched into. */
  repoUrl?: string;
  /** Bytes per language as the forge counts them (GitHub's /languages), for a
   *  folder that holds only part of the repo (an archive read past its
   *  budget). The main language then comes from these counts by the same
   *  rule; without them, from the files in the folder. */
  languages?: Record<string, number>;
}

/**
 * Author a fresh .faf, as data, from a repo that is already on disk — the
 * function form of `faf git`. Pass the folder you cloned or unpacked the repo
 * into. Runs the full `faf auto` pipeline (detect → interrogate → slotignore →
 * Turbo-Cat → Relentless) on that folder only, and returns the FafData —
 * nothing is written, nothing is fetched, no git is run.
 *
 * Write it with `writeFaf` and score the written text with `scoreFafYaml`, so
 * the score you report is the one faf reports.
 */
export function authorFafFromRepo(dir: string, opts: AuthorFafFromRepoOptions = {}): FafData {
  const data = assembleFreshFaf(dir) as FafData;
  // Name the project after the REPO, not the folder it was fetched into. A
  // name package.json or Python declares is kept. Otherwise the manifests are
  // read again knowing the repo's name (a wrapper root's member named like
  // it; `specnaz-all` in specnaz is the wrapper's); with none, the repo's name.
  if (opts.repoUrl && data.project && !readPackageJson(dir)?.name && !primaryPython(dir)?.name) {
    const repoName = repoNameFromUrl(opts.repoUrl);
    data.project.name = manifestIdentity(dir, { repoName })?.name ?? repoName;
  }
  const meta = (data as FafData & { _meta?: { found?: string[]; language?: string; stepLanguage?: string } })._meta;
  const polyglot = meta?.found?.some((f) => f.startsWith('polyglot:')) ?? false;
  if (opts.languages && data.project && !polyglot) {
    const forge = languageCountFrom(opts.languages);
    const picked = mainLanguageFor(dir, forge, meta?.stepLanguage);
    const before = data.project.main_language;
    data.project.main_language = picked.language;
    // When the forge's count changes the language, the runtime follows it
    // (#354). A runtime the old language gave is worked out again for the new
    // one (Go → TypeScript reads Node.js again); one a later stage filled
    // (compose, .ruby-version) is kept unless a JS runtime yields to it.
    const stack = data.stack as Record<string, string> | undefined;
    if (picked.language !== before && stack?.runtime && stack.runtime !== 'slotignored') {
      const base = detectRuntime(dir);
      const fromOld = stack.runtime === runtimeForLanguage(dir, before ?? '', base);
      stack.runtime = runtimeForLanguage(dir, picked.language, fromOld ? base : stack.runtime);
    }
    if (picked.language !== before) {followLanguage(dir, data, before ?? '', picked.language);}
    if (meta) {
      if (picked.why) {
        meta.language = `${picked.why}, by the forge's count`;
      } else {
        delete meta.language;
      }
    }
  }
  return data;
}

/** Commands and tech_stack follow a language the forge's count changed (#354).
 *  Only the commands the old language's detection gave are worked out again;
 *  one a build file gave (a Makefile's, a justfile's) is ground truth and stays. */
function followLanguage(dir: string, data: FafData, before: string, after: string): void {
  const d = data as FafData & { commands?: Record<string, string>; tech_stack?: string[] };
  const pkg = readPackageJson(dir);
  const old = detectCommands(dir, pkg, before);
  const fresh = detectCommands(dir, pkg, after);
  const commands: Record<string, string> = {};
  for (const [key, cmd] of Object.entries(d.commands ?? {})) {
    if (cmd !== old[key]) {commands[key] = cmd;}
  }
  for (const [key, cmd] of Object.entries(fresh)) {
    if (!(key in commands)) {commands[key] = cmd;}
  }
  if (Object.keys(commands).length > 0) {
    d.commands = commands;
  } else {
    delete d.commands;
  }
  if (Array.isArray(d.tech_stack)) {
    d.tech_stack = d.tech_stack.map(t => (t === before ? after : t));
  }
}
