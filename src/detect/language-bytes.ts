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
  '.cljc': 'Clojure',
  '.bb': 'Clojure',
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

/** Folders never walked, at any depth: installed packages, caches and build
 *  output, which say nothing about the language written. Every dot folder is
 *  left out too (.yarn, .wrangler, .vercel, .git): tool state, never source,
 *  and often on your machine only, so the count matches what fafHub reads.
 *  Names match exactly (Vendors/ or Target/ can be source); set-aside names
 *  below match in any case. */
const SKIP = new Set([
  'node_modules',
  'bower_components',
  'jspm_packages',
  'vendor',
  'vendors',
  'third_party',
  'third-party',
  'thirdparty',
  'dist',
  'target',
  'cdk.out',
  'storybook-static',
  'coverage',
  'htmlcov',
  '__pycache__',
  'site-packages',
  'Pods',
  'Carthage',
  'DerivedData',
]);

/** Folders whose code is set aside, at any depth: test data and built docs.
 *  Set-aside code never becomes the main language, but it backs the
 *  manifest's own (a parser's JS fixtures don't make it a JS repo; a Java
 *  repo's code is still Java wherever it sits). */
const ASIDE = new Set(['fixtures', 'fixture', '__fixtures__', 'test-fixtures', 'testdata', 'test-data', 'test_data', 'specs', '__snapshots__', '_build', 'obj']);

/** The same, only as top-level folders: there they are docs, examples or
 *  build scripts; deeper, these names are often real source (Go's build/ and
 *  env/ packages, CPython's Lib/venv). */
const ASIDE_AT_ROOT = new Set(['docs', 'doc', 'documentation', 'examples', 'samples', 'build', 'out', 'env', 'venv', 'external', 'deps']);

/** Generated or minified files, which say nothing about the language written. */
const GENERATED =
  /(\.min\.(js|css)|\.bundle\.js|-lock\.json|\.lock|\.pb\.(go|cc|h)|_pb2(_grpc)?\.py|\.g\.dart|\.freezed\.dart|\.designer\.cs|\.generated\.\w+|_generated\.\w+|\.d\.ts)$|^zz_generated/i;

/** A walk stops after this many entries; the folders are walked in name order,
 *  so where it stops is the same on every machine, and the count says so. */
const MAX_ENTRIES = 60_000;

/** What the forge counts that is not code (markup, styles, data, docs, build files). */
const NOT_CODE = new Set([
  'Blade',
  'Mustache',
  'EJS',
  'Pug',
  'Twig',
  'Liquid',
  'Smarty',
  'Go Template',
  'Nunjucks',
  'Haml',
  'Slim',
  'HTML+ERB',
  'HTML+Razor',
  'HTML+EEX',
  'HTML+PHP',
  'Jinja2',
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
  /** Bytes of code set aside (test data, docs, examples): never the main
   *  language, but they back the manifest's own. */
  aside: Array<[language: string, bytes: number]>;
  /** True when the walk stopped at MAX_ENTRIES. */
  partial: boolean;
}

/** The count as a forge gives it (GitHub's /languages), for a folder that
 *  holds only part of the repo (an archive read past its budget). */
export function languageCountFrom(counts: Record<string, number>): LanguageCount {
  const bytes = Object.entries(counts)
    .filter(([l, b]) => b > 0 && !NOT_CODE.has(l) && l !== 'Jupyter Notebook')
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { bytes, notebooks: counts['Jupyter Notebook'] ?? 0, aside: [], partial: false };
}

/** Count the code in the project folder `dir` from its files' sizes. */
export function languageCount(dir: string): LanguageCount {
  const root = repoFile(dir, '.');
  const totals = new Map<string, number>();
  const asideTotals = new Map<string, number>();
  let headers = 0;
  let notebooks = 0;
  let seen = 0;
  let partial = false;
  const walk = (abs: string, depth: number, aside: boolean): void => {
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
        const name = e.name.toLowerCase();
        if (!SKIP.has(e.name)) {
          walk(child, depth + 1, aside || ASIDE.has(name) || (depth === 0 && ASIDE_AT_ROOT.has(name)));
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
        // Notebooks back a Python manifest wherever they sit, and never win.
        notebooks += size;
      } else if (aside) {
        if (lang) {
          asideTotals.set(lang, (asideTotals.get(lang) ?? 0) + size);
        }
      } else if (ext === '.h') {
        headers += size;
      } else {
        totals.set(lang, (totals.get(lang) ?? 0) + size);
      }
    }
  };
  if (root) {
    walk(root, 0, false);
  }
  // A `.h` is C++'s when the repo's C++ source outweighs its C, else C's.
  if (headers > 0) {
    const owner = (totals.get('C++') ?? 0) > (totals.get('C') ?? 0) ? 'C++' : 'C';
    totals.set(owner, (totals.get(owner) ?? 0) + headers);
  }
  const sorted = (m: Map<string, number>): Array<[string, number]> =>
    [...m.entries()].filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { bytes: sorted(totals), notebooks, aside: sorted(asideTotals), partial };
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
  Swift: 'apple',
  'Objective-C': 'apple',
  'Objective-C++': 'apple',
  Python: 'python',
  Cython: 'python',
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

/** Families whose members may take the call from one another. A Python
 *  manifest stays Python however much Cython it builds. */
const MEMBER_SWITCH = new Set(['js', 'c', 'jvm', 'apple']);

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
  const share = familyShare(fromManifest, count);
  if (share >= MANIFEST_MIN_SHARE) {
    // The family stands; within it, the bytes pick the member only by a clear
    // margin (a repo typed with Flow or JSDoc is JavaScript though a tsconfig
    // is there; a committed bundle is not).
    const own = (bytes.find(([l]) => l === fromManifest)?.[1] ?? 0) + ((count.aside ?? []).find(([l]) => l === fromManifest)?.[1] ?? 0);
    const lead = inFamily[0];
    if (lead && lead[0] !== fromManifest && MEMBER_SWITCH.has(fam) && lead[1] >= MEMBER_MARGIN * own) {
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

/** The share of the code in `language`'s family. Set-aside code (test data,
 *  docs, examples) backs that family only: it is added to the family and to
 *  the whole, never to another language's side; a Python family counts the
 *  notebooks. */
function familyShare(language: string, count: LanguageCount): number {
  const fam = FAMILY[language] ?? language;
  const ofFam = ([l]: [string, number]): boolean => (FAMILY[l] ?? l) === fam;
  const sum = (list: Array<[string, number]>): number => list.reduce((n, [, b]) => n + b, 0);
  // Notebooks are Python's: they count, on both sides, only for Python.
  const notebooks = fam === 'python' ? count.notebooks : 0;
  const aside = sum((count.aside ?? []).filter(ofFam));
  return (sum(count.bytes.filter(ofFam)) + notebooks + aside) / (sum(count.bytes) + notebooks + aside);
}

/** The share of the code a type signal's language needs (the twin check for
 *  types). Lower than the main-language bar on purpose: a signal is ruled out
 *  only when another language clearly owns the repo (neovim's build.zig: Zig
 *  is 0%), not when a native core, a committed UI bundle or a runner outweighs
 *  a real app's own code. */
export const TYPE_MIN_SHARE = 0.05;

/** How a family is named in a hint. */
const FAMILY_LABEL: Record<string, string> = {
  js: 'JavaScript/TypeScript',
  c: 'C/C++',
  apple: 'Swift/Objective-C',
  python: 'Python',
  jvm: 'Java/Kotlin',
};

/**
 * The twin check for a type signal: a manifest or build file that would set
 * the project's type (build.zig → wasm or cli, a Gemfile → a Ruby type) counts
 * only when the repo's code backs its language family (TYPE_MIN_SHARE). With
 * too little code to weigh, it counts. `hint` names the family and its share,
 * rounded down, for the `# found` line.
 */
export function languageBacked(language: string, count: LanguageCount): { backed: boolean; share: number; hint: string } {
  const fam = FAMILY[language] ?? language;
  // Clojure shares the JVM family, but its hint names it: "Clojure/Java is N%"
  const label = language === 'Clojure' ? 'Clojure/Java' : FAMILY_LABEL[fam] ?? language;
  const code = count.bytes.reduce((n, [, b]) => n + b, 0);
  if (code < MIN_CODE_BYTES) {
    return { backed: true, share: 1, hint: '' };
  }
  const share = familyShare(language, count);
  const shown = share < 0.01 ? 'under 1%' : `${Math.floor(share * 100)}%`;
  return { backed: share >= TYPE_MIN_SHARE, share, hint: `${label} is ${shown} of the code` };
}

function pct(n: number, total: number): string {
  return `${Math.round((n / total) * 100)}%`;
}
