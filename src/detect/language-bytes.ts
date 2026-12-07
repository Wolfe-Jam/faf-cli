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
import { lstatSync, readdirSync, type Dirent } from 'fs';
import { repoFile } from '../core/safe-write.js';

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

/** Folders not counted: installed, vendored, built, cached, or not the code
 *  itself (docs, examples, test fixtures), as GitHub's linguist leaves out
 *  vendored and documentation paths. Every dot folder is left out too
 *  (.yarn, .wrangler, .vercel, .git): tool state, never source, and often on
 *  your machine only, so the count matches what fafHub reads. */
const NOT_OURS = new Set([
  'node_modules',
  'bower_components',
  'jspm_packages',
  'vendor',
  'vendors',
  'third_party',
  'third-party',
  'thirdparty',
  'external',
  'deps',
  'dist',
  'build',
  '_build',
  'out',
  'target',
  'obj',
  'cdk.out',
  'storybook-static',
  'coverage',
  'htmlcov',
  '__pycache__',
  'venv',
  'env',
  'site-packages',
  'Pods',
  'Carthage',
  'DerivedData',
  'docs',
  'doc',
  'documentation',
  'examples',
  'example',
  'samples',
  'fixtures',
  '__fixtures__',
  'testdata',
  'test-data',
  'test_data',
  '__snapshots__',
]);

/** Generated or minified files, which say nothing about the language written. */
const GENERATED =
  /(\.min\.(js|css)|\.bundle\.js|-lock\.json|\.lock|\.pb\.(go|cc|h)|_pb2(_grpc)?\.py|\.g\.dart|\.freezed\.dart|\.designer\.cs|\.generated\.\w+|_generated\.\w+|\.d\.ts)$|^zz_generated/i;

/** A walk stops after this many entries; the folders are walked in name order,
 *  so where it stops is the same on every machine, and the count says so. */
const MAX_ENTRIES = 60_000;

/** What the forge counts that is not code (markup, styles, data, docs, build files). */
const NOT_CODE = new Set([
  'HTML',
  'CSS',
  'SCSS',
  'Sass',
  'Less',
  'Stylus',
  'MDX',
  'Markdown',
  'TeX',
  'Roff',
  'reStructuredText',
  'AsciiDoc',
  'Dockerfile',
  'Makefile',
  'CMake',
  'Meson',
  'M4',
  'JSON',
  'YAML',
  'TOML',
  'XML',
  'CSV',
  'Text',
  'SVG',
  'Jinja',
  'Handlebars',
]);

/** The repo's code by language, and what the count could not weigh as code. */
export interface LanguageCount {
  /** Bytes of code per language, largest first. */
  bytes: Array<[language: string, bytes: number]>;
  /** Bytes in Jupyter notebooks: Python's for the manifest check, never a
   *  main language of their own. */
  notebooks: number;
  /** True when the walk stopped at MAX_ENTRIES. */
  partial: boolean;
}

/** The count as a forge gives it (GitHub's /languages), for a folder that
 *  holds only part of the repo (an archive read past its budget). */
export function languageCountFrom(counts: Record<string, number>): LanguageCount {
  const bytes = Object.entries(counts)
    .filter(([l, b]) => b > 0 && !NOT_CODE.has(l) && l !== 'Jupyter Notebook')
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { bytes, notebooks: counts['Jupyter Notebook'] ?? 0, partial: false };
}

/** Count the code in the project folder `dir` from its files' sizes. */
export function languageCount(dir: string): LanguageCount {
  const root = repoFile(dir, '.');
  const totals = new Map<string, number>();
  let headers = 0;
  let notebooks = 0;
  let seen = 0;
  let partial = false;
  const walk = (abs: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch {
      return;
    }
    for (const e of entries) {
      if (++seen > MAX_ENTRIES) {
        partial = true;
        return;
      }
      // Links are not followed or counted; dot entries are tool state.
      if (e.isSymbolicLink() || e.name.startsWith('.')) {
        continue;
      }
      const child = join(abs, e.name);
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
      const ext = dot > 0 ? e.name.slice(dot).toLowerCase() : '';
      const lang = EXT[ext];
      if (!lang && ext !== '.ipynb') {
        continue;
      }
      let size = 0;
      try {
        size = lstatSync(child).size;
      } catch {
        continue;
      }
      if (ext === '.ipynb') {
        notebooks += size;
      } else if (ext === '.h') {
        headers += size;
      } else {
        totals.set(lang, (totals.get(lang) ?? 0) + size);
      }
    }
  };
  if (root) {
    walk(root);
  }
  // A `.h` is C++'s when the repo's C++ source outweighs its C, else C's.
  if (headers > 0) {
    const owner = (totals.get('C++') ?? 0) > (totals.get('C') ?? 0) ? 'C++' : 'C';
    totals.set(owner, (totals.get(owner) ?? 0) + headers);
  }
  const bytes = [...totals.entries()].filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { bytes, notebooks, partial };
}

/** Bytes of code per language, largest first. */
export function languageBytes(dir: string): Array<[language: string, bytes: number]> {
  return languageCount(dir).bytes;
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

/** Inside a family, another member takes the call from the manifest's
 *  language only with this many times its bytes (a committed bundle or a
 *  vendored .cjs is not a repo written in JavaScript). */
export const MEMBER_MARGIN = 2;

/**
 * The twin check for main_language: the manifest's answer stands when the
 * repo's bytes back it (its language family has at least MANIFEST_MIN_SHARE
 * of the code; a Python manifest counts the notebooks); otherwise the
 * language with the most bytes of code. With too little code to weigh, the
 * manifest's answer (or '') stands as it was.
 */
export function mainLanguageFromBytes(fromManifest: string, count: LanguageCount): { language: string; why: string | null } {
  const { bytes } = count;
  const notebooks = count.notebooks;
  const code = bytes.reduce((n, [, b]) => n + b, 0);
  const total = code + notebooks;
  // Too little code to weigh (a new project, a list of links): the manifest's
  // answer stands, or none.
  if (code < MIN_CODE_BYTES) {
    return { language: fromManifest, why: null };
  }
  const part = count.partial ? ', counted in part' : '';
  const [top, topBytes] = bytes[0];
  if (!fromManifest) {
    return { language: top, why: `${top} has the most code (${pct(topBytes, code)}${part})` };
  }
  const fam = FAMILY[fromManifest] ?? fromManifest;
  const inFamily = bytes.filter(([l]) => (FAMILY[l] ?? l) === fam);
  const familyBytes = inFamily.reduce((n, [, b]) => n + b, 0) + (fromManifest === 'Python' ? notebooks : 0);
  const share = familyBytes / total;
  if (share >= MANIFEST_MIN_SHARE) {
    // The family stands; within it, the bytes pick the member only by a clear
    // margin (a repo typed with Flow or JSDoc is JavaScript though a tsconfig
    // is there; a committed bundle is not).
    const own = bytes.find(([l]) => l === fromManifest)?.[1] ?? 0;
    const lead = inFamily[0];
    if (lead && lead[0] !== fromManifest && FAMILY[fromManifest] && lead[1] >= MEMBER_MARGIN * own) {
      return {
        language: lead[0],
        why: `${lead[0]} has ${own ? `${Math.round(lead[1] / own)}× the code of` : 'the code, not'} ${fromManifest} (${pct(lead[1], code)}${part})`,
      };
    }
    return { language: fromManifest, why: null };
  }
  return {
    language: top,
    why: `${top} has the most code (${pct(topBytes, code)}${part}); the ${fromManifest} manifest covers ${Math.round(share * 100)}% of it`,
  };
}

function pct(n: number, total: number): string {
  return `${Math.round((n / total) * 100)}%`;
}
