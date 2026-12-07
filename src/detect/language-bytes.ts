/**
 * The repo's languages by bytes of code, counted from the files themselves.
 * The same count on your machine (`faf auto`, `faf git`) and on fafHub, with
 * no network: the file sizes are all it reads. GitHub's language bar measures
 * the same thing with more rules (linguist); this is the plain core of it.
 *
 * Code only: markup, styles, data, docs, notebooks and build files are not
 * counted (a repo of docs with a little code is still that code's language).
 * Installed or vendored folders are not counted.
 */
import { join } from 'path';
import { readRepoDir, statRepoFile } from '../core/safe-write.js';

/** Extension (lower case, with the dot) → language, by GitHub's names. Only
 *  extensions that name one programming language; ambiguous ones (`.v`, `.d`,
 *  `.pl` is Perl here) are chosen by what open source mostly means by them. */
const EXT: Record<string, string> = {
  '.c': 'C',
  '.h': 'C',
  '.cc': 'C++',
  '.cpp': 'C++',
  '.cxx': 'C++',
  '.c++': 'C++',
  '.hh': 'C++',
  '.hpp': 'C++',
  '.hxx': 'C++',
  '.ipp': 'C++',
  '.m': 'Objective-C',
  '.mm': 'Objective-C++',
  '.rs': 'Rust',
  '.go': 'Go',
  '.zig': 'Zig',
  '.nim': 'Nim',
  '.cr': 'Crystal',
  '.odin': 'Odin',
  '.py': 'Python',
  '.pyx': 'Cython',
  '.pyi': 'Python',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.pl': 'Perl',
  '.pm': 'Perl',
  '.lua': 'Lua',
  '.vim': 'Vim Script',
  '.tcl': 'Tcl',
  '.js': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.jsx': 'JavaScript',
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.astro': 'Astro',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.kts': 'Kotlin',
  '.scala': 'Scala',
  '.groovy': 'Groovy',
  '.clj': 'Clojure',
  '.cljs': 'Clojure',
  '.cs': 'C#',
  '.fs': 'F#',
  '.vb': 'Visual Basic .NET',
  '.swift': 'Swift',
  '.dart': 'Dart',
  '.ex': 'Elixir',
  '.exs': 'Elixir',
  '.erl': 'Erlang',
  '.gleam': 'Gleam',
  '.hs': 'Haskell',
  '.ml': 'OCaml',
  '.mli': 'OCaml',
  '.elm': 'Elm',
  '.purs': 'PureScript',
  '.rkt': 'Racket',
  '.lisp': 'Common Lisp',
  '.el': 'Emacs Lisp',
  '.r': 'R',
  '.jl': 'Julia',
  '.f90': 'Fortran',
  '.f': 'Fortran',
  '.for': 'Fortran',
  '.sh': 'Shell',
  '.bash': 'Shell',
  '.zsh': 'Shell',
  '.fish': 'Shell',
  '.ps1': 'PowerShell',
  '.s': 'Assembly',
  '.asm': 'Assembly',
  '.sol': 'Solidity',
  '.move': 'Move',
  '.cairo': 'Cairo',
  '.sv': 'SystemVerilog',
  '.vhd': 'VHDL',
  '.vhdl': 'VHDL',
  '.pas': 'Pascal',
  '.ada': 'Ada',
  '.adb': 'Ada',
  '.cob': 'COBOL',
};

/** Folders whose files are installed, vendored, built or cached: not the
 *  repo's own code, as GitHub's linguist treats them. */
const NOT_OURS = new Set([
  '.git',
  'node_modules',
  'bower_components',
  'vendor',
  'third_party',
  'third-party',
  'thirdparty',
  'external',
  'deps',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'site-packages',
  '.tox',
  'Pods',
  'Carthage',
  '.gradle',
  '.idea',
  '.vscode',
]);

/** Generated or minified files, which say nothing about the language written. */
const GENERATED = /(\.min\.(js|css)|\.bundle\.js|-lock\.json|\.lock|\.pb\.go|_pb2\.py|\.generated\.\w+|\.d\.ts)$/i;

/** A walk stops after this many entries (a huge repo is counted in part). */
const MAX_ENTRIES = 60_000;

/** Bytes per language as a forge counts them (GitHub's /languages): use them
 *  in place of a count from the files when the folder holds only part of the
 *  repo (an archive read past its budget). Same order and shape as languageBytes. */
export function languageBytesFrom(counts: Record<string, number>): Array<[string, number]> {
  return Object.entries(counts)
    .filter(([l, b]) => b > 0 && Object.values(EXT).includes(l))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Bytes of code per language, largest first. */
export function languageBytes(dir: string): Array<[language: string, bytes: number]> {
  const totals = new Map<string, number>();
  let seen = 0;
  const walk = (rel: string): void => {
    const entries = readRepoDir(dir, rel);
    if (!entries) {
      return;
    }
    for (const e of entries) {
      if (++seen > MAX_ENTRIES) {
        return;
      }
      if (e.isSymbolicLink()) {
        continue;
      }
      const child = rel === '.' ? e.name : join(rel, e.name);
      if (e.isDirectory()) {
        if (!NOT_OURS.has(e.name)) {
          walk(child);
        }
        continue;
      }
      if (!e.isFile() || GENERATED.test(e.name)) {
        continue;
      }
      const dot = e.name.lastIndexOf('.');
      const lang = dot > 0 ? EXT[e.name.slice(dot).toLowerCase()] : undefined;
      if (!lang) {
        continue;
      }
      const size = statRepoFile(dir, child)?.size ?? 0;
      totals.set(lang, (totals.get(lang) ?? 0) + size);
    }
  };
  walk('.');
  return [...totals.entries()].filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Languages that are one family for the main-language call: a manifest that
 *  says TypeScript is right about a repo of TS and JS (bytes can't tell a
 *  build's JS from the source), so the family is weighed together. */
const FAMILY: Record<string, string> = {
  JavaScript: 'js',
  TypeScript: 'js',
  Vue: 'js',
  Svelte: 'js',
  Astro: 'js',
  C: 'c',
  'C++': 'c',
  'Objective-C': 'c',
  'Objective-C++': 'c',
  Java: 'jvm',
  Kotlin: 'jvm',
  Scala: 'jvm',
  Groovy: 'jvm',
  Clojure: 'jvm',
};

/** Bytes overrule or fill in only past this much code: a new project's config
 *  files, or a list of links with one small script (an awesome-list), are too
 *  little to weigh. */
export const MIN_CODE_BYTES = 10 * 1024;

/** The share of code a manifest's language needs to keep the call. Below it,
 *  the manifest is a stray file (a pyproject for a C repo's tooling, a Gemfile
 *  for an app's docs site), and the language with the most bytes is the answer. */
export const MANIFEST_MIN_SHARE = 0.2;

/**
 * The twin check for main_language: the manifest's answer stands when the
 * repo's bytes back it (its language family has at least MANIFEST_MIN_SHARE
 * of the code); otherwise the language with the most bytes of code. With no
 * code counted, the manifest's answer (or '') stands as it was.
 */
export function mainLanguageFromBytes(fromManifest: string, bytes: Array<[string, number]>): { language: string; why: string | null } {
  const total = bytes.reduce((n, [, b]) => n + b, 0);
  // Too little code to weigh (a new project, a list of links): the manifest's
  // answer stands, or none.
  if (total < MIN_CODE_BYTES) {
    return { language: fromManifest, why: null };
  }
  const [top] = bytes[0];
  if (!fromManifest) {
    return { language: top, why: `${top} has the most code (${pct(bytes[0][1], total)})` };
  }
  const fam = FAMILY[fromManifest] ?? fromManifest;
  const inFamily = bytes.filter(([l]) => (FAMILY[l] ?? l) === fam);
  const share = inFamily.reduce((n, [, b]) => n + b, 0) / total;
  if (share >= MANIFEST_MIN_SHARE) {
    // The family stands; within it, the bytes pick the member (a repo typed
    // with Flow or JSDoc is JavaScript though a tsconfig is there).
    const [member, memberBytes] = inFamily[0];
    if (member !== fromManifest && FAMILY[fromManifest] && memberBytes > (bytes.find(([l]) => l === fromManifest)?.[1] ?? 0)) {
      return { language: member, why: `${member} has more code than ${fromManifest} (${pct(memberBytes, total)})` };
    }
    return { language: fromManifest, why: null };
  }
  return {
    language: top,
    why: `${top} has the most code (${pct(bytes[0][1], total)}); the ${fromManifest} manifest covers ${Math.round(share * 100)}% of it`,
  };
}

function pct(n: number, total: number): string {
  return `${Math.round((n / total) * 100)}%`;
}
