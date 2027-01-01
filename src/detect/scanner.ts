import { basename, join } from 'path';
import { mainCrate, crateDependencyText, crateDependsOn, crateHasBin, crateIsLib, crateMainOnly, crateSource, crateWebFramework, RUST_DESKTOP, workspaceDependencyText } from './cargo.js';
import type { CargoCrate } from './cargo.js';
import { readRepoDir, readRepoFile, repoExists, statRepoFile, withRepoRoot } from '../core/safe-write.js';
import type { DetectedFramework, Signal } from '../core/types.js';
import { familyShare, languageBacked, languageCount, mainLanguageFromBytes, MIN_CODE_BYTES, TYPE_MIN_SHARE, type LanguageCount } from './language-bytes.js';
import { FRAMEWORKS } from './frameworks.js';
import { detectDartProject } from './dart.js';
import { detectGoProject } from './go.js';
import { detectCsharpProject, listRootCsprojs } from './csharp.js';
import { detectJvmProject, isJvmRoot } from './jvm.js';
import { detectRubyProject } from './ruby.js';
import { detectSwiftProject } from './swift.js';
import { primaryPython, publishesToPypi, pythonRuntime } from './python.js';
import { scriptRunner, stackCommands, usesPytest } from './commands.js';
import { clojureRepo, clojureRuntime } from './clojure.js';
import { mainNpmMember, type WorkspaceMember } from './workspace-member.js';

interface PackageJson {
  name?: string;
  version?: string;
  description?: string;
  keywords?: string[];
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  type?: string;
  main?: string;
  types?: string;
  exports?: unknown;
  bin?: string | Record<string, string>;
  private?: boolean;
  workspaces?: string[] | { packages?: string[] };
  files?: string[];
}

/** The `[package].name` of the crate that names the project: the root's, or
 *  a workspace member's (#269). */
function readCargoName(dir: string): string | null {
  return mainCrate(dir)?.name ?? null;
}

/** Detect SDK signals — keyword-based per the SDK-priority doctrine.
 *  Returns the matched evidence string, or null if no SDK signal. */
function detectSdkSignal(dir: string, pkg: PackageJson | null): string | null {
  // pkg.keywords contains 'sdk'
  if (pkg?.keywords?.some(k => /^sdk(?:\s|-|$)|-sdk$/i.test(k))) {
    return 'package.json keywords contains "sdk"';
  }
  // pkg.name contains 'sdk' or '-sdk' suffix
  if (pkg?.name && /(?:^|[-_/])sdk(?:[-_/]|$)/i.test(pkg.name)) {
    return `package.json name "${pkg.name}" → sdk`;
  }
  // Cargo.toml [package].name contains 'sdk'
  const cargoName = readCargoName(dir);
  if (cargoName && /(?:^|[-_])sdk(?:[-_]|$)/i.test(cargoName)) {
    return `Cargo.toml name "${cargoName}" → sdk`;
  }
  return null;
}

/** Browser / Chrome extension signal — a manifest.json that declares
 *  `manifest_version` (the defining MV2/MV3 trait, absent from PWA web-app
 *  manifests). Checked at the repo root and common source/build locations,
 *  since extensions often keep the manifest under public/ or src/. */
function detectExtensionSignal(dir: string): string | null {
  const candidates = [
    'manifest.json',
    'public/manifest.json',
    'src/manifest.json',
    'app/manifest.json',
    'extension/manifest.json',
    'dist/manifest.json',
  ];
  for (const rel of candidates) {
    const text = readRepoFile(dir, rel);
    if (text === null) {continue;}
    try {
      const parsed = JSON.parse(text) as { manifest_version?: unknown };
      if (typeof parsed.manifest_version === 'number') {
        return `${rel} manifest_version ${parsed.manifest_version} (browser extension)`;
      }
    } catch { /* not valid JSON / unreadable — keep scanning */ }
  }
  return null;
}

/** Python data-science dependency detection (pyproject.toml + requirements.txt). */
function detectDataScienceSignal(dir: string): string | null {
  const dsPatterns = /(numpy|pandas|jupyter|scikit-learn|sklearn|pytorch|tensorflow|matplotlib|scipy)/i;
  const pyproject = readRepoFile(dir, 'pyproject.toml');
  if (pyproject !== null) {
    const match = pyproject.match(dsPatterns);
    if (match) {return `pyproject.toml depends on ${match[1]}`;}
  }
  const reqs = readRepoFile(dir, 'requirements.txt');
  if (reqs !== null) {
    const match = reqs.match(dsPatterns);
    if (match) {return `requirements.txt contains ${match[1]}`;}
  }
  return null;
}

/** Mobile platform signal — JS mobile (React Native / Expo / Capacitor / Ionic)
 *  + native ios/android dirs. Flutter/Dart is handled by detectDartProject. */
function detectMobileSignal(dir: string, pkg: PackageJson | null): string | null {
  const mobileDeps = ['react-native', 'expo', '@capacitor/core', '@ionic/core'];
  if (pkg) {
    for (const dep of mobileDeps) {
      if (pkg.dependencies?.[dep] || pkg.devDependencies?.[dep]) {
        return `${dep} dependency`;
      }
    }
  }
  if (repoExists(dir, 'ios') && repoExists(dir, 'android')) {
    return 'ios/ + android/ dirs';
  }
  return null;
}

/** WASM target detection (Cargo cdylib + wasm32 OR build.zig wasm OR pkg WASM build scripts). */
function detectWasmSignal(dir: string, pkg: PackageJson | null): string | null {
  const cargo = readRepoFile(dir, 'Cargo.toml');
  if (cargo !== null) {
    // crate-type = ["cdylib"] is the canonical wasm-output marker
    if (/crate-type\s*=\s*\[[^\]]*"cdylib"/.test(cargo)) {
      return 'Cargo.toml crate-type = ["cdylib"]';
    }
    // wasm-bindgen / wasm-pack as deps
    if (/wasm-bindgen|wasm-pack/i.test(cargo)) {
      return 'Cargo.toml wasm-bindgen/wasm-pack';
    }
  }
  // Zig WASM target — build.zig with .wasm or wasm in script
  const buildZig = readRepoFile(dir, 'build.zig');
  if (buildZig !== null && /\.wasm\b|wasm32|setOutputFormat\(\.wasm/i.test(buildZig)) {
    return 'build.zig wasm target';
  }
  // pkg keywords contains 'wasm' AND no app frameworks
  if (pkg?.keywords?.some(k => /^wasm(?:-|$)|webassembly/i.test(k))) {
    return 'package.json keywords contains "wasm"';
  }
  return null;
}

/** Bare HTML / vanilla site detection. */
function detectHtmlSignal(dir: string, pkg: PackageJson | null): string | null {
  // Must have index.html at root
  if (!repoExists(dir, 'index.html')) {return null;}
  // Must NOT have any frontend deps (those would classify as frontend/website/etc)
  if (pkg?.dependencies || pkg?.devDependencies) {
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const frontendDeps = ['react', 'vue', 'svelte', '@sveltejs/kit', 'next', 'nuxt', 'astro', 'gatsby', 'solid-js', 'qwik'];
    if (frontendDeps.some(d => allDeps[d])) {return null;}
  }
  return 'index.html (vanilla, no frontend framework)';
}

/** Documentation / spec-only repo signal. */
function detectDocumentationSignal(_dir: string, pkg: PackageJson | null): string | null {
  // Strong signal: name or keywords contains 'specification'
  if (pkg?.name && /specification|^@.*\/spec/i.test(pkg.name)) {
    return `package name "${pkg.name}" → documentation`;
  }
  if (pkg?.keywords?.some(k => /^(specification|format-spec|standard)$/i.test(k))) {
    return 'package keywords contains "specification"';
  }
  // A publishable CLI/bin package is never "docs-only" — even if `files` is
  // npm-publish-narrow (e.g. ["dist", "README.md"]). Bare `dist`/`src`/`bin`
  // without a trailing slash is still source, not documentation.
  // (agents-md-facts false positive: bin present + files:["dist","README.md","LICENSE"]
  // classified as documentation before the cli check could run.)
  if (pkg?.bin) {
    return null;
  }
  // pkg.files contains only md / examples / assets (no dist/, no src/)
  if (pkg?.files && pkg.files.length > 0) {
    // Match "dist", "dist/", "src/cli.ts", "*.js", etc. — bare publish dirs count as source
    const sourcePatterns =
      /^(dist|src|lib|build|bin)(\/|$)|\/(dist|src|lib|build|bin)(\/|$)|(\.|\/)(js|ts|tsx|jsx|mjs|cjs|py|rs|go)$/;
    const hasSource = pkg.files.some(f => sourcePatterns.test(f));
    const hasDocs = pkg.files.some(f => /\.(md|MD)$|examples?\//.test(f) || f === 'README.md' || f === 'docs' || f === 'docs/');
    if (!hasSource && hasDocs) {
      return 'package.json files = docs/examples only (no source)';
    }
  }
  return null;
}

/** Marketing / website signal — Astro/Gatsby static OR pkg keywords. */
function detectWebsiteSignal(_dir: string, pkg: PackageJson | null, frameworks: DetectedFramework[]): string | null {
  // Astro/Gatsby are typically used for content/marketing sites
  const astroOrGatsby = frameworks.find(f => f.slug === 'astro' || f.slug === 'gatsby');
  if (astroOrGatsby) {return `${astroOrGatsby.name} (static-site framework)`;}
  // pkg.keywords explicitly marketing
  if (pkg?.keywords?.some(k => /^(website|marketing|landing|brochure|portfolio)$/i.test(k))) {
    return 'package keywords contains "website"/"marketing"/"landing"';
  }
  return null;
}

/** SAAS shape — auth + payments + database + dashboard. */
function detectSaasSignal(_dir: string, pkg: PackageJson | null): string | null {
  if (!pkg) {return null;}
  const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const authDeps = ['@clerk/nextjs', '@clerk/clerk-react', 'next-auth', '@auth/core', 'auth0', '@auth0/nextjs-auth0'];
  const paymentDeps = ['stripe', '@stripe/stripe-js', 'lemonsqueezy'];
  const hasAuth = authDeps.some(d => allDeps[d]);
  const hasPayment = paymentDeps.some(d => allDeps[d]);
  if (hasAuth && hasPayment) {
    return 'auth + payment dependencies';
  }
  return null;
}

/** MCPaaS (post-MCP platform) shape — multiple MCP signals + hosting + DB. */
function detectMcpaasSignal(_dir: string, pkg: PackageJson | null, frameworks: DetectedFramework[]): string | null {
  // pkg.keywords contains 'mcpaas' is the strongest signal
  if (pkg?.keywords?.some(k => /mcpaas/i.test(k))) {
    return 'package keywords contains "mcpaas"';
  }
  // pkg.name contains 'mcpaas'
  if (pkg?.name && /mcpaas/i.test(pkg.name)) {
    return `package name "${pkg.name}" → mcpaas`;
  }
  // Multi-signal: MCP framework + database + hosting (a platform, not a single server)
  const hasMcp = frameworks.some(f => f.slug === 'mcp');
  const hasDb = frameworks.some(f => f.category === 'database');
  if (hasMcp && hasDb && pkg?.dependencies && Object.keys(pkg.dependencies).length > 10) {
    return 'MCP + database + complex deps (platform shape)';
  }
  return null;
}

/** Monorepo-root — private workspace with multiple packages, no single dominant FW. */
function detectMonorepoRootSignal(dir: string, pkg: PackageJson | null): string | null {
  if (!pkg?.private) {return null;}
  const hasWorkspaces = !!pkg.workspaces || repoExists(dir, 'pnpm-workspace.yaml');
  if (!hasWorkspaces) {return null;}
  const tool = monorepoTool(dir);
  return `private workspace + multi-package${tool ? ` (${tool})` : ''}; fafb scores a monorepo in full`;
}

/** The monorepo tool a workspace names by its config file, or null. */
function monorepoTool(dir: string): string | null {
  const tools: Array<[string, string]> = [
    ['turbo.json', 'Turborepo'],
    ['nx.json', 'Nx'],
    ['lerna.json', 'Lerna'],
    ['rush.json', 'Rush'],
    ['pnpm-workspace.yaml', 'pnpm workspaces'],
  ];
  return tools.find(([file]) => repoExists(dir, file))?.[1] ?? null;
}

/** Top-level dirs that never hold an app component. */
const SUBDIR_IGNORE = new Set([
  'node_modules', 'dist', 'build', 'out', 'vendor', 'target', 'coverage',
  'docs', 'doc', 'e2e', 'tests', 'test', '__tests__', 'scripts', 'deploy',
  'bin', 'public', 'examples', 'example', 'fixtures', 'assets', 'static',
  'migrations', 'config', 'contracts', 'proto', 'protos',
]);

const BACKEND_LANG_RE = /^(Python|Go|Rust|Ruby|Java|Kotlin)$/;

/** One app component discovered directly under the repo root. */
export interface SubdirStack {
  /** basename */
  name: string;
  /** detectLanguage() of the subdir */
  language: string;
  /** highest-confidence real-stack framework in the subdir (never Docker/CI/etc.) */
  topFramework: string | null;
  frontend: boolean;
  backend: boolean;
  /** a real-stack framework (not infra) was detected — ranks it as the "primary" */
  hasFramework: boolean;
  /** a "this dir IS the app" marker (manage.py / config.ru / bin/rails) */
  appRoot: boolean;
}

/** Framework categories that describe the app's own stack (not infra/tooling). */
const STACK_FW_CATEGORIES = new Set(['frontend', 'backend', 'database', 'css', 'ui', 'state']);

/** Links a README must list to be a list of links (an awesome-list). */
const LINK_LIST_MIN = 30;

/** Bytes of files other than docs a list of links may carry (a tiny script). */
const LINK_LIST_OTHER_MAX = 4 * 1024;

/** Entries walked before a tree is too big to be a list of links. */
const LINK_LIST_WALK_MAX = 2000;

/** Files that are docs, not code or config: prose, images and their design
 *  sources (awesome's logo.ai, .sketch), video, licence files. */
const DOC_FILE = /\.(md|markdown|mdx|txt|rst|adoc|png|jpe?g|gif|svg|webp|avif|bmp|ico|pdf|ai|eps|psd|sketch|fig|xd|mp4|webm|mov)$|^(licen[cs]e|copying|notice|authors|contributors|code[-_]of[-_]conduct|contributing|changelog|funding)(\.[a-z]+)?$/i;

/** The repo is docs only: outside dot-folders, files other than docs come to
 *  under LINK_LIST_OTHER_MAX bytes. A tree too big to walk is not. */
function docsOnly(dir: string): boolean {
  let other = 0;
  let seen = 0;
  const walk = (rel: string): boolean => {
    for (const e of readRepoDir(dir, rel) ?? []) {
      if (++seen > LINK_LIST_WALK_MAX) {return false;}
      if (e.name.startsWith('.')) {continue;}
      const path = rel === '.' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!walk(path)) {return false;}
      } else if (!DOC_FILE.test(e.name)) {
        other += statRepoFile(dir, path)?.size ?? 0;
        if (other >= LINK_LIST_OTHER_MAX) {return false;}
      }
    }
    return true;
  };
  return walk('.');
}

/** A link list item: `- [name](https://…)` (any bullet), or reStructuredText
 *  `- \`name <https://…>\`_`. */
const LINK_ITEM = /^\s*[-*+]\s+(\[[^\]]+\]\(https?:\/\/|`[^`]+<https?:\/\/)/;

/** A list of links: no language manifest or package.json, a README with at
 *  least LINK_LIST_MIN linked list items, a docs-only tree, and a complete
 *  count with under MIN_CODE_BYTES of code, set-aside code included
 *  (`count()` is made only when the rest fits). */
function detectLinkListSignal(dir: string, count: () => LanguageCount): string | null {
  if (hasLanguageManifest(dir) || repoExists(dir, 'package.json')) {return null;}
  // The name as the folder lists it (a case-blind disk would answer README.md
  // for readme.md).
  const file = (readRepoDir(dir) ?? []).find(e => e.isFile() && /^readme(\.(md|markdown|rst))?$/i.test(e.name))?.name;
  const readme = file ? readRepoFile(dir, file) : null;
  if (!file || !readme) {return null;}
  const links = readme.split('\n').filter(l => LINK_ITEM.test(l)).length;
  if (links < LINK_LIST_MIN || !docsOnly(dir)) {return null;}
  const c = count();
  const code = [...c.bytes, ...(c.aside ?? [])].reduce((n, [, b]) => n + b, 0) + c.notebooks;
  if (c.partial || code >= MIN_CODE_BYTES) {return null;}
  return `${file} lists ${links} links, no code (a list of links)`;
}

/** A directory carries a real language manifest (not just tooling/config). */
function hasLanguageManifest(d: string): boolean {
  if (
    repoExists(d, 'pyproject.toml') || repoExists(d, 'manage.py') ||
    repoExists(d, 'setup.py') || fileExists(d, 'requirements*.txt')
  ) {return true;}
  if (repoExists(d, 'go.mod')) {return true;}
  if (repoExists(d, 'Cargo.toml')) {return true;}
  if (repoExists(d, 'Gemfile')) {return true;}
  if (repoExists(d, 'deps.edn') || repoExists(d, 'project.clj')) {return true;}
  if (repoExists(d, 'pom.xml') || fileExists(d, 'build.gradle*')) {return true;}
  if (listRootCsprojs(d).length > 0) {return true;}
  const pkg = readPackageJson(d);
  if (pkg && Object.keys(pkg.dependencies ?? {}).length > 0) {return true;}
  return false;
}

/** Shallow (depth-1) scan for per-subdirectory app stacks. Feeds the polyglot
 *  classifier + `main_language` aggregation. A dir counts only when it carries a
 *  real language manifest. This is NOT monorepo tooling — it only exists to stop
 *  a repo whose real stack lives in subdirs from falling to the `library` lie. */
export function detectSubdirStacks(dir: string): SubdirStack[] {
  // The project folder bounds every read below it: a subfolder's manifest may
  // link anywhere inside the project, never out of it.
  return withRepoRoot(dir, () => subdirStacks(dir));
}

function subdirStacks(dir: string): SubdirStack[] {
  const entries = readRepoDir(dir) ?? [];
  const out: SubdirStack[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || SUBDIR_IGNORE.has(e.name)) {continue;}
    const sub = join(dir, e.name);
    if (!hasLanguageManifest(sub)) {continue;}
    const language = detectLanguage(sub);
    if (!language) {continue;}
    const fws = detectFrameworks(sub).filter(f => STACK_FW_CATEGORIES.has(f.category));
    const fe = fws.find(f => f.category === 'frontend');
    const be = fws.find(f => f.category === 'backend');
    const top = fe ?? be ?? fws[0] ?? null;
    out.push({
      name: e.name,
      language,
      topFramework: top?.name ?? null,
      frontend: !!fe,
      backend: !!be || BACKEND_LANG_RE.test(language),
      hasFramework: !!top,
      appRoot:
        repoExists(sub, 'manage.py') ||
        repoExists(sub, 'config.ru') ||
        repoExists(sub, 'bin/rails') ||
        repoExists(sub, 'artisan'),
    });
  }
  return out;
}

/** Polyglot signal — ≥2 sibling app dirs, ≥2 distinct languages, a frontend AND
 *  a backend among them. Returns the `# found:` evidence string, or null. */
export function detectPolyglotSignal(dir: string, pkg: PackageJson | null): string | null {
  if (pkg?.workspaces || repoExists(dir, 'pnpm-workspace.yaml')) {return null;}
  const subs = detectSubdirStacks(dir);
  const langs = new Set(subs.map(s => s.language));
  if (subs.length < 2 || langs.size < 2) {return null;}
  if (!subs.some(s => s.frontend) || !subs.some(s => s.backend)) {return null;}
  return `polyglot: ${subs.map(s => `${s.name}/ (${s.language})`).join(', ')}`;
}

/** Aggregate the polyglot `main_language` string — primary first (a framework-
 *  bearing backend dir wins), deduped by language, roles annotated.
 *  e.g. "Python (Django · backend); JavaScript (React · frontend); Go (service)" */
export function detectPolyglotLanguage(dir: string): string | null {
  const subs = detectSubdirStacks(dir);
  if (subs.length < 2) {return null;}
  const score = (s: SubdirStack): number =>
    (s.appRoot ? 2 : 0) +
    (BACKEND_LANG_RE.test(s.language) ? 2 : 0) +
    (s.hasFramework ? 1 : 0) +
    (s.frontend ? 0.5 : 0);
  const ranked = [...subs].sort((a, b) => score(b) - score(a));
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const s of ranked) {
    if (seen.has(s.language)) {continue;}
    seen.add(s.language);
    const role = s.frontend ? 'frontend' : s.backend ? 'backend' : 'service';
    parts.push(s.topFramework ? `${s.language} (${s.topFramework} · ${role})` : `${s.language} (${role})`);
  }
  return parts.join('; ');
}

/** Read and parse package.json from a directory */
export function readPackageJson(dir: string): PackageJson | null {
  const text = readRepoFile(dir, 'package.json');
  if (text === null) {return null;}
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Scan a directory for files matching patterns */
function fileExists(dir: string, pattern: string): boolean {
  // Handle simple file checks
  if (!pattern.includes('*')) {
    return repoExists(dir, pattern);
  }

  // Handle glob patterns like "next.config.*" or ".github/workflows/*.yml"
  const parts = pattern.split('/');
  if (parts.length === 1) {
    // Simple wildcard: "next.config.*"
    const prefix = pattern.split('*')[0];
    return (readRepoDir(dir) ?? []).some(e => e.name.startsWith(prefix));
  }

  // Multi-level: ".github/workflows/*.yml"
  const subdir = join(...parts.slice(0, -1));
  const filePattern = parts[parts.length - 1];
  const prefix = filePattern.split('*')[0];
  const suffix = filePattern.split('*')[1] || '';
  return (readRepoDir(dir, subdir) ?? []).some(e => e.name.startsWith(prefix) && e.name.endsWith(suffix));
}

/** Match a single signal against project data */
function matchSignal(signal: Signal, pkg: PackageJson | null, dir: string): boolean {
  switch (signal.type) {
    case 'dependency':
      return !!(pkg?.dependencies?.[signal.key!]);
    case 'devDependency':
      return !!(pkg?.devDependencies?.[signal.key!]);
    case 'anyDependency': {
      const key = signal.key ?? '';
      return !!(pkg?.dependencies?.[key] || pkg?.devDependencies?.[key]);
    }
    case 'file':
      return fileExists(dir, signal.pattern!);
    case 'content': {
      // File must exist AND contain key (case-insensitive). Used so pom/gradle
      // alone never claim Spring Boot — JVM Edition kill line for tech_stack.
      if (!signal.pattern || !signal.key) {return false;}
      if (!fileExists(dir, signal.pattern)) {return false;}
      // A glob pattern names no one file: there is nothing to read, so no match.
      const body = readRepoFile(dir, signal.pattern);
      return body !== null && body.toLowerCase().includes(signal.key.toLowerCase());
    }
    default:
      return false;
  }
}

/** The framework rests on more than a dev dependency: a runtime dependency,
 *  a file or its content (#340). Prisma's CLI alone in devDependencies is a
 *  tool, not a database. */
export function runtimeBacked(dir: string, name: string): boolean {
  const pkg = readPackageJson(dir);
  const sig = FRAMEWORKS.find(f => f.name === name)?.signals;
  if (!sig) {return true;}
  return sig.some(s => s.type !== 'devDependency' && matchSignal(s, pkg, dir));
}

/** Detect frameworks in a directory */
export function detectFrameworks(dir: string): DetectedFramework[] {
  const pkg = readPackageJson(dir);

  return FRAMEWORKS
    .map(fw => {
      const matched = fw.signals.filter(s => matchSignal(s, pkg, dir));
      const confidence = matched.length / fw.signals.length;
      return { name: fw.name, slug: fw.slug, category: fw.category, confidence };
    })
    .filter(fw => fw.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence);
}

/** Detect the primary language of a project from its manifests — `''` when
 *  there is no evidence. */
export function detectLanguage(dir: string): string {
  const pkg = readPackageJson(dir);

  // Check for TypeScript
  if (pkg?.devDependencies?.typescript || pkg?.dependencies?.typescript) {return 'TypeScript';}
  if (repoExists(dir, 'tsconfig.json')) {return 'TypeScript';}

  // Check for common language indicators
  if (repoExists(dir, 'Cargo.toml')) {return 'Rust';}
  if (repoExists(dir, 'go.mod')) {return 'Go';}
  if (listRootCsprojs(dir).length > 0) {return 'C#';}
  if (repoExists(dir, 'pyproject.toml') || repoExists(dir, 'setup.py')) {return 'Python';}
  if (repoExists(dir, 'Gemfile')) {return 'Ruby';}
  if (isJvmRoot(dir)) {
    const jvm = detectJvmProject(dir);
    if (jvm) {return jvm.mainLanguage === 'Java/Kotlin' ? 'Kotlin' : jvm.mainLanguage;}
    return 'Java';
  }
  if (repoExists(dir, 'Package.swift')) {return 'Swift';}
  if (repoExists(dir, 'build.zig')) {return 'Zig';}
  if (repoExists(dir, 'pubspec.yaml')) {return 'Dart';}
  // setup.cfg, Pipfile or requirements.txt: Python when it is the repo's own stack
  if (primaryPython(dir)) {return 'Python';}
  // deps.edn / project.clj, when the repo is Clojure's (clojure.ts's gate)
  if (clojureRepo(dir)) {return 'Clojure';}

  // A package.json with none of the manifests above: JavaScript
  if (pkg) {return 'JavaScript';}

  // No evidence: nothing (never a placeholder word for project.faf)
  return '';
}

/** Project-type detection result + rationale (the #found list).
 *  Each `found` entry is a human-readable signal that contributed to the
 *  classification — emitted as a YAML comment by `writeFaf` for transparency
 *  ("Glass Hood" doctrine: the user sees WHY the cli classified as it did). */
export interface ProjectTypeDetection {
  type: string;
  /** Signals that matched, in order observed. */
  found: string[];
  /** The language whose own server step (backend, cli, mcp) decided the type
   *  (go.mod's, a Gemfile's, a pom's…), when one did: #354's language rule
   *  asks it, not a manifest. */
  language?: string;
}

/** The SKILL.md files a repo ships: one at the root (a single skill), or one
 *  per skill folder, under `skills/` or at the top level (the Agent Skills
 *  layout: a folder per skill). Dot folders are left out — `.claude/skills`
 *  holds a project's own skills, not what the repo ships. */
export function findSkillFiles(dir: string): string[] {
  const files: string[] = [];
  if (repoExists(dir, 'SKILL.md')) {files.push('SKILL.md');}
  for (const base of ['skills', '']) {
    for (const entry of readRepoDir(dir, base || '.') ?? []) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') {continue;}
      if (base === '' && entry.name === 'skills') {continue;}
      const rel = base ? `${base}/${entry.name}/SKILL.md` : `${entry.name}/SKILL.md`;
      if (repoExists(dir, rel)) {files.push(rel);}
    }
  }
  return files;
}

/** A skills repo: it ships SKILL.md files. With a Claude Code plugin
 *  manifest the skills ship as a plugin (`skills-plugin`). */
function detectSkillsSignal(dir: string): ProjectTypeDetection | null {
  const files = findSkillFiles(dir);
  if (files.length === 0) {return null;}
  const found = [files.length === 1 ? files[0] : `${files.length} SKILL.md folders`];
  if (repoExists(dir, '.claude-plugin/plugin.json')) {
    found.push('.claude-plugin/plugin.json');
    return { type: 'skills-plugin', found };
  }
  return { type: 'skills', found };
}

/** An Agent Plugins schema URL, as the spec's manifests declare it. */
const AGENT_PLUGINS_SCHEMA = /^https:\/\/agent-plugins\.org\/schemas\/[^/]+\/(plugin|mcp)\.schema\.json$/;

/** The Agent Plugins manifests in `dir` (#262): a `plugin.json` or `mcp.json`
 *  whose `$schema` is agent-plugins.org's, at the root or in `plugins/<name>/`.
 *  Declared, not judged: a manifest without that `$schema` is not counted. */
function agentPluginManifests(dir: string): string[] {
  const folders = ['', ...(readRepoDir(dir, 'plugins') ?? []).filter(e => e.isDirectory()).map(e => `plugins/${e.name}/`).sort()];
  const out: string[] = [];
  for (const folder of folders) {
    for (const file of ['plugin.json', 'mcp.json']) {
      const text = readRepoFile(dir, `${folder}${file}`);
      if (text === null) {continue;}
      try {
        const schema = (JSON.parse(text) as { $schema?: unknown }).$schema;
        if (typeof schema === 'string' && AGENT_PLUGINS_SCHEMA.test(schema)) {out.push(`${folder}${file}`);}
      } catch { /* not JSON: not a manifest */ }
    }
  }
  return out;
}

/** The format an Agent Plugins package ships — its framework slot. */
export function detectAgentPluginFormat(dir: string): string {
  return agentPluginManifests(dir).length ? 'Agent Plugins' : '';
}

/** The skills format a repo ships — the framework slot of the skills
 *  app-types: `Claude Code plugin` with a plugin manifest, `Agent Skills`
 *  for SKILL.md files alone, `''` when it ships none. */
export function detectSkillsFormat(dir: string): string {
  if (findSkillFiles(dir).length === 0) {return '';}
  return repoExists(dir, '.claude-plugin/plugin.json') ? 'Claude Code plugin' : 'Agent Skills';
}

/** Detect the project type with rationale. The `found` list captures every
 *  positive signal that contributed to the classification — used downstream
 *  by `writeFaf` to render `# found: <list>` next to `type:` in the .faf.
 *
 *  Priority order per v6.6.md doctrine (most-specific first). About is a
 *  repo role (`about.represents`), not an app_type — never matches here.
 *  Rule: SDK keyword takes priority (sdk wins over library/cli/wasm). */
export function detectProjectTypeWithRationale(dir: string, languages?: LanguageCount): ProjectTypeDetection {
  const detected = typeLadder(dir, languages);
  // Only a server step (backend, cli, mcp) names the language for #354's rule:
  // a Capacitor plugin's Swift library is not the project's language
  if (detected.language && !SERVER_TYPES.has(detected.type)) {delete detected.language;}
  return withJsFrontend(dir, detected, languages);
}

/** The types a language's server step returns. */
const SERVER_TYPES = new Set(['backend', 'cli', 'mcp']);

/** Packages that make a root package.json a docs site, not an app's frontend. */
const DOCS_GENERATORS = ['@docusaurus/core', 'docusaurus', 'vitepress', 'nextra', '@astrojs/starlight'];

/** Frontend frameworks that build a website, not an app's UI (the JS ladder
 *  calls them `website`). */
const SITE_FRAMEWORKS = new Set(['astro', 'gatsby']);

/**
 * A backend with a JS frontend at the root is fullstack (#354): a language
 * step's `backend` (Go, Ruby, JVM, Rust, Clojure…), a frontend framework at the
 * root that is not a docs generator or a site builder, and real JS/TS code:
 * at least TYPE_MIN_SHARE of 10 KB or more, set-aside code (docs, examples)
 * not counted. Only a
 * `backend` moves: a workspace root reads monorepo-root or framework, never
 * backend, and a JS workspace beside a server (mastodon's `.` + streaming,
 * gitea's pnpm list) is still the server's frontend.
 */
function withJsFrontend(dir: string, detected: ProjectTypeDetection, languages?: LanguageCount): ProjectTypeDetection {
  if (detected.type !== 'backend' || !detected.language) {return detected;}
  const pkg = readPackageJson(dir);
  if (!pkg) {return detected;}
  const deps = { ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) };
  if (DOCS_GENERATORS.some(d => d in deps)) {return detected;}
  const frontend = detectFrameworks(dir).find(f => f.category === 'frontend' && !SITE_FRAMEWORKS.has(f.slug));
  if (!frontend || !hasJsCode(languages ?? languageCount(dir))) {return detected;}
  return { ...detected, type: 'fullstack', found: [...detected.found, `frontend framework ${frontend.name} at the root`] };
}

/** Real JS/TS code: 10 KB or more of code, and the JS family at least
 *  TYPE_MIN_SHARE of it, set-aside code (docs, examples, tests data) left out. */
function hasJsCode(count: LanguageCount): boolean {
  const code = count.bytes.reduce((n, [, b]) => n + b, 0);
  const js = count.bytes.filter(([l]) => isJsLanguage(l)).reduce((n, [, b]) => n + b, 0);
  return code >= MIN_CODE_BYTES && js >= TYPE_MIN_SHARE * code;
}

/** The type ladder: the first rule that matches, most specific first. */
function typeLadder(dir: string, languages?: LanguageCount): ProjectTypeDetection {
  const pkg = readPackageJson(dir);
  const frameworks = detectFrameworks(dir);
  const found: string[] = [];

  // The twin rule: a manifest or build file sets the type only when the
  // repo's code backs its language (a build.zig in a Vim Script + C + Lua repo,
  // a Gemfile beside a TypeScript app, are stray files). One that doesn't is
  // kept in `found` as a hint, once per language, and the ladder goes on. The
  // count is made only when a language-specific signal fires.
  let count = languages;
  const unbacked = new Set<string>();
  const twin = (language: string, signal: string): boolean => {
    if (unbacked.has(language)) {return false;} // said once already
    count ??= languageCount(dir);
    const { backed, hint } = languageBacked(language, count);
    if (!backed) {
      unbacked.add(language);
      found.push(`${signal}: a hint, ${hint}`);
    }
    return backed;
  };

  // ─── 1. documentation — spec-only / docs-only repos ─────────────────────
  const docSignal = detectDocumentationSignal(dir, pkg);
  if (docSignal) {
    found.push(docSignal);
    return { type: 'documentation', found };
  }

  // ─── 2. sdk — SDK keyword/structure WINS over mcpaas/saas/wasm/cli/library ─
  // wolfejam doctrine: if a repo signals SDK (name contains "-sdk", keywords
  // contains "sdk"), it's an SDK regardless of what platform/wasm/cli signals
  // would also fire. Confirmed for mcpaas-sdk (SDK FOR the platform, not the
  // platform itself).
  const sdkSignal = detectSdkSignal(dir, pkg);
  if (sdkSignal) {
    found.push(sdkSignal);
    return { type: 'sdk', found };
  }

  // ─── 3. extension — browser/chrome extension (manifest_version) ─────────
  // manifest_version is the unambiguous MV2/MV3 trait — must beat the framework
  // heuristics below (a framework-built extension would otherwise classify as
  // svelte/frontend/fullstack — confirmed on Stack⚡️Grabber).
  const extensionSignal = detectExtensionSignal(dir);
  if (extensionSignal) {
    found.push(extensionSignal);
    return { type: 'extension', found };
  }

  // ─── 4. mcpaas — post-MCP platforms (multiple MCP signals + auth + DB) ──
  const mcpaasSignal = detectMcpaasSignal(dir, pkg, frameworks);
  if (mcpaasSignal) {
    found.push(mcpaasSignal);
    return { type: 'mcpaas', found };
  }

  // ─── 5. saas — subscription products (auth + payment) ───────────────────
  const saasSignal = detectSaasSignal(dir, pkg);
  if (saasSignal) {
    found.push(saasSignal);
    return { type: 'saas', found };
  }

  // ─── 6. wasm — WASM target in build config ──────────────────────────────
  const wasmSignal = detectWasmSignal(dir, pkg);
  // A Cargo or build.zig target names its language; a package.json keyword
  // names none (it sits on C, C++ or Rust compiled to wasm), so it is not checked.
  const wasmLanguage = wasmSignal?.startsWith('Cargo') ? 'Rust' : wasmSignal?.startsWith('build.zig') ? 'Zig' : null;
  if (wasmSignal && (wasmLanguage === null || twin(wasmLanguage, wasmSignal))) {
    found.push(wasmSignal);
    return { type: 'wasm', found };
  }

  // ─── 7. dart/flutter — content-aware pubspec classification. The same
  //        manifest backs Flutter apps, Dart CLIs, packages, servers, and MCP
  //        servers — branch by deps (Flutter→mobile, Dart MCP→mcp, Dart
  //        server→backend, CLI→cli, package→library). Unambiguous Dart. ──────
  const dart = detectDartProject(dir);
  if (dart && twin('Dart', dart.found)) {
    found.push(dart.found);
    return { type: dart.appType, found, language: 'Dart' };
  }

  // ─── 7a. go — content-aware go.mod classification (same composition as Dart).
  //        go.mod alone ≠ backend: MCP · Gin/Echo/… · Cobra/cmd · library. ───
  const go = detectGoProject(dir);
  if (go && twin('Go', go.found)) {
    found.push(go.found);
    return { type: go.appType, found, language: 'Go' };
  }

  // ─── 7a2. csharp — content-aware .csproj classification.
  //        .csproj alone ≠ type: Sdk first · MCP · web/worker · CLI · library. ─
  const csharp = detectCsharpProject(dir);
  if (csharp && twin('C#', csharp.found)) {
    found.push(csharp.found);
    return { type: csharp.appType, found, language: 'C#' };
  }

  // ─── 7a3. jvm — content-aware pom/gradle classification.
  //        pom/gradle alone ≠ type: plugins · parents · catalogs · MCP · Android/KMP. ─
  const jvm = detectJvmProject(dir);
  if (jvm && twin('Java', jvm.found)) {
    found.push(jvm.found);
    return { type: jvm.appType, found, language: jvm.mainLanguage === 'Java/Kotlin' ? 'Kotlin' : jvm.mainLanguage };
  }

  // ─── 7a3b. clojure — content-aware deps.edn / project.clj (#351).
  //        Top-level deps only: a router or server stack → backend, tools.cli →
  //        cli, else library. A ClojureScript/JS frontend with no server is
  //        left to the JS ladder (logseq), and Clojure must out-weigh JS/TS. ─
  const clojure = clojureRepo(dir, count ??= languageCount(dir));
  if (clojure && twin('Clojure', clojure.found)) {
    found.push(clojure.found);
    return { type: clojure.appType, found, language: 'Clojure' };
  }

  // ─── 7a4. ruby — content-aware Gemfile classification.
  //        Gemfile alone ≠ Rails: gem names · layout · MCP · CLI · library. ─
  const ruby = detectRubyProject(dir);
  if (ruby && twin('Ruby', ruby.found)) {
    found.push(ruby.found);
    return { type: ruby.appType, found, language: 'Ruby' };
  }

  // ─── 7a5. swift — content-aware Package.swift / Xcode classification.
  //        Package.swift alone ≠ app: products · deps · MCP · Vapor · CLI · library. ─
  const swift = detectSwiftProject(dir);
  if (swift && twin('Swift', swift.found)) {
    found.push(swift.found);
    return { type: swift.appType, found, language: 'Swift' };
  }

  // ─── 7a6. python — content-aware pyproject / setup / requirements.
  //        A manifest alone ≠ type: MCP · framework · scripts · DS · package.
  //        Only when Python is the repo's own stack (primaryPython): another
  //        stack's manifest or a JS project at the root keeps its ladder. ──
  const python = primaryPython(dir);
  // A plain library package beside SKILL.md folders stays a skills repo
  // (step 21), as before; a CLI, backend or MCP server that ships a skill
  // keeps its own type.
  const skillsBeside = python?.appType === 'library' && detectSkillsSignal(dir) !== null;
  // A Python root with sibling app folders in other languages is a polyglot
  // repo (step 19b), as before
  if (python?.appType && !skillsBeside && !detectPolyglotSignal(dir, pkg) && twin('Python', python.found)) {
    found.push(python.found);
    return { type: python.appType, found, language: 'Python' };
  }

  // ─── 7b. mobile — JS mobile platform deps / native dirs ─────────────────
  const mobileSignal = detectMobileSignal(dir, pkg);
  if (mobileSignal) {
    found.push(mobileSignal);
    return { type: 'mobile', found };
  }

  // ─── 8. mcp — single MCP server ─────────────────────────────────────────
  const hasMcp = frameworks.some(f => f.slug === 'mcp');
  if (hasMcp) {
    found.push('MCP SDK signal');
    return { type: 'mcp', found };
  }

  // A Rust MCP server: the app crate builds a binary and depends on rmcp, the
  // official Rust MCP SDK, with its `server` feature (on by default). A
  // program that uses rmcp only as a client (an agent, a CLI) is not a server.
  const mcpCrate = mainCrate(dir);
  if (mcpCrate && (crateHasBin(mcpCrate) || crateMainOnly(dir, mcpCrate)) && rmcpServer(dir, mcpCrate) && twin('Rust', `${crateSource(mcpCrate)} rmcp`)) {
    found.push(`${crateSource(mcpCrate)} rmcp (MCP server)`);
    return { type: 'mcp', found, language: 'Rust' };
  }

  // ─── 9. cli — Node bin / Cargo [[bin]] / Zig main.zig ───────────────────
  if (pkg?.bin) {
    found.push('package.json bin');
    return { type: 'cli', found };
  }
  // The app crate (a single crate, or the workspace member named like the
  // repo) declares a [[bin]]: a server when it serves with a web framework
  // (and no CLI framework), else a CLI (deno, uv, ripgrep). A crate with only
  // src/main.rs is read later (step 17b), after the app's own frameworks.
  const crate = mainCrate(dir);
  const binSignal = crate ? `${crateSource(crate)} [[bin]]` : '';
  if (crate && crateHasBin(crate) && !crateDependsOn(crate, RUST_DESKTOP) && twin('Rust', binSignal)) {
    const web = crateWebFramework(crate);
    found.push(web ? `${binSignal} + ${web} (Rust server)` : binSignal);
    return { type: web ? 'backend' : 'cli', found, language: 'Rust' };
  }

  // Zig project-type detection — build.zig + entry-file convention.
  // src/main.zig → cli (executable); src/root.zig → library.
  // main.zig wins when both exist (typical: cli with internal lib exports).
  if (repoExists(dir, 'build.zig') && twin('Zig', 'build.zig')) {
    found.push('build.zig');
    if (repoExists(dir, 'src/main.zig')) {
      found.push('src/main.zig');
      return { type: 'cli', found };
    }
    if (repoExists(dir, 'src/root.zig')) {
      found.push('src/root.zig');
      return { type: 'library', found };
    }
  }

  // ─── 10. framework — private workspace + Svelte ──────────────────────────
  const hasSvelte = frameworks.some(f => f.slug === 'svelte' || f.slug === 'sveltekit');
  const isPrivateWorkspace = pkg?.private === true && (
    repoExists(dir, 'pnpm-workspace.yaml') ||
    pkg?.workspaces !== undefined
  );
  if (isPrivateWorkspace && hasSvelte) {
    found.push('private workspace', 'Svelte');
    return { type: 'framework', found };
  }

  // ─── 11. svelte — Svelte/SvelteKit app (fullstack by nature) ────────────
  if (hasSvelte) {
    found.push('Svelte/SvelteKit');
    return { type: 'svelte', found };
  }

  // ─── 12. enterprise — private workspace + multi-FW (more specific than monorepo-root) ──
  // Must be checked BEFORE monorepo-root (which is private workspace fallback).
  const hasFrontendFw = frameworks.some(f => f.category === 'frontend');
  const hasBackendFw = frameworks.some(f => f.category === 'backend');
  if (
    pkg?.private &&
    (pkg.workspaces || repoExists(dir, 'pnpm-workspace.yaml')) &&
    hasFrontendFw && hasBackendFw
  ) {
    found.push('private workspace + frontend + backend frameworks');
    return { type: 'enterprise', found };
  }

  // ─── 12b. mcp in a member — the server lives in a workspace member (#349).
  //        Only after the root's own signals (bin, frameworks) have had their
  //        say, and only for a member named as an MCP server that declares the
  //        SDK: a platform whose main package uses the SDK (n8n) is not one. ──
  const mcpMember = npmMemberMcpSdk(dir);
  if (mcpMember) {
    found.push(`${mcpMember} (MCP SDK)`);
    return { type: 'mcp', found };
  }

  // ─── 13. monorepo-root — private workspace, multi-package, no specific FW story ──
  const monoSignal = detectMonorepoRootSignal(dir, pkg);
  if (monoSignal) {
    found.push(monoSignal);
    return { type: 'monorepo-root', found };
  }

  // ─── 14. website — marketing-shape (Astro/Gatsby OR keywords) ───────────
  const websiteSignal = detectWebsiteSignal(dir, pkg, frameworks);
  if (websiteSignal) {
    found.push(websiteSignal);
    return { type: 'website', found };
  }

  // ─── 15. fullstack — Next/Nuxt OR (frontend + backend) ──────────────────
  const hasNextOrNuxt = frameworks.some(f => f.slug === 'nextjs' || f.slug === 'nuxt');
  if (hasNextOrNuxt) {
    found.push(frameworks.find(f => f.slug === 'nextjs') ? 'Next.js' : 'Nuxt');
    return { type: 'fullstack', found };
  }

  const hasFrontend = frameworks.some(f => f.category === 'frontend');
  const hasBackend = frameworks.some(f => f.category === 'backend');
  if (hasFrontend && hasBackend) {
    found.push('frontend framework', 'backend framework');
    return { type: 'fullstack', found };
  }

  // ─── 16. frontend — frontend framework only ─────────────────────────────
  if (hasFrontend) {
    found.push('frontend framework');
    return { type: 'frontend', found };
  }

  // ─── 17. backend — backend framework only ───────────────────────────────
  if (hasBackend) {
    found.push('backend framework');
    return { type: 'backend', found };
  }

  // ─── 17b. a Rust program — the app crate has src/main.rs and no library
  //          (vaultwarden on rocket → backend; turborepo's turbo → cli). After
  //          the frameworks and monorepos, so a Tauri or web app with a Rust
  //          crate keeps its type; a desktop shell (tauri) is not claimed. ──
  if (crate && crateMainOnly(dir, crate) && !crateDependsOn(crate, RUST_DESKTOP)) {
    const mainSignal = `${crateSource(crate)} src/main.rs`;
    if (twin('Rust', mainSignal)) {
      const web = crateWebFramework(crate);
      found.push(web ? `${mainSignal} + ${web} (Rust server)` : mainSignal);
      return { type: web ? 'backend' : 'cli', found, language: 'Rust' };
    }
  }

  // ─── 18. data-science — Python DS deps (numpy/pandas/jupyter/sklearn) ───
  const dsSignal = detectDataScienceSignal(dir);
  if (dsSignal && twin('Python', dsSignal)) {
    found.push(dsSignal);
    return { type: 'data-science', found };
  }

  // ─── 19. html — bare index.html, no framework ──────────────────────────
  const htmlSignal = detectHtmlSignal(dir, pkg);
  if (htmlSignal) {
    found.push(htmlSignal);
    return { type: 'html', found };
  }

  // ─── 19b. polyglot — real stack lives in sibling app dirs (FE + BE, ≥2
  //          languages). NOT a monorepo tool (that's xai-faf-rust) — this only
  //          keeps the repo from being read as `base`. Uses the
  //          existing `fullstack` type (21 slots); no new app_type. ──────────
  const polyglotSignal = detectPolyglotSignal(dir, pkg);
  if (polyglotSignal) {
    found.push(polyglotSignal);
    return { type: 'fullstack', found };
  }

  // ─── 20. library — has main/exports but no bin ─────────────────────────
  if (pkg?.main && !pkg?.bin) {
    found.push('package.json main (no bin)');
    return { type: 'library', found };
  }

  // ─── 20b. library — a Rust crate with src/lib.rs or [lib], no src/main.rs
  //          (a workspace's main member counts, #269) ────────────────────────
  if (crate && !repoExists(dir, crate.rel ? `${crate.rel}/src/main.rs` : 'src/main.rs')) {
    const lib = crateIsLib(dir, crate);
    if (lib) {
      found.push(`${crateSource(crate)}: ${lib}`);
      return { type: 'library', found };
    }
  }

  // ─── 20c. agent-plugin — Agent Plugins manifests and no code signal above
  //          (#262). Before skills: the plugin is the package. ───────────────
  // A language manifest (pyproject, Cargo, package.json with dependencies…) or
  // a tsconfig means code: the manifests ship with it, the repo isn't only a plugin.
  const pluginManifests = hasLanguageManifest(dir) || repoExists(dir, 'tsconfig.json') ? [] : agentPluginManifests(dir);
  if (pluginManifests.length) {
    found.push(`Agent Plugins ${pluginManifests.join(', ')}`);
    return { type: 'agent-plugin', found };
  }

  // ─── 21. skills — SKILL.md folders and no code signal above. Last before
  //         the fallback, so a CLI that ships a skill (faf-cli's
  //         skills/faf-expert) stays a CLI. ─────────────────────────────────
  const skills = detectSkillsSignal(dir);
  if (skills) {
    found.push(...skills.found);
    return { type: skills.type, found };
  }

  // ─── 22. documentation — a list of links (an awesome-list): a README of
  //         links and almost no code. Last, so any code signal wins. ───────
  const linkList = detectLinkListSignal(dir, () => (count ??= languageCount(dir)));
  if (linkList) {
    found.push(linkList);
    return { type: 'documentation', found };
  }

  // No named type matches: `base`, the 12 slots every app uses. assemble.ts
  // makes it `custom` when the repo shows frontend or backend facts. No
  // signal matched, so none is named on the type line; a stray file's hint
  // (`build.zig: a hint, Zig is 0% of the code`) stays, once, to say why it
  // is not that type.
  return { type: 'base', found: found.filter(f => f.includes(': a hint, ')) };
}

/** Detect the project type for slot mapping. Backward-compatible wrapper —
 *  returns just the type string. New code should prefer
 *  `detectProjectTypeWithRationale` to access the `#found` rationale. */
export function detectProjectType(dir: string): string {
  return detectProjectTypeWithRationale(dir).type;
}

/** Detect the runtime from a runtime file or manifest — `''` when there is
 *  no evidence. */
export function detectRuntime(dir: string): string {
  // A Clojure server runs on the JVM, whatever bunfig.toml its frontend keeps
  const first = clojureRuntime(dir) || jsRuntimeConfig(dir);
  if (first) {return first;}
  // A Python repo whose package.json is tooling only runs on Python
  const python = primaryPython(dir);
  if (python) {return pythonRuntime(python);}
  if (readPackageJson(dir)) {return 'Node.js';}
  if (repoExists(dir, 'Cargo.toml')) {return 'Rust';}
  if (repoExists(dir, 'go.mod')) {return 'Go';}
  if (listRootCsprojs(dir).length > 0) {return '.NET';}
  if (repoExists(dir, 'pubspec.yaml')) {return 'Dart';}
  return '';
}

/** The runtimes a package.json or a Bun/Deno config names. */
const JS_RUNTIMES = new Set(['Node.js', 'Bun', 'Deno']);

/**
 * The runtime, made to follow the main language (#354): when the main language
 * has its own manifest at the root, a JS runtime (the Node.js a frontend's
 * package.json implies, a bunfig.toml's Bun) is replaced by that language's
 * runtime. Gitea (Go, go.mod) runs on Go. Any other language, or one without
 * its manifest at the root (a C++ Node addon, a Rails app's stray Cargo.toml
 * is Rust's, not Ruby's), keeps the runtime as it is.
 */
export function runtimeForLanguage(dir: string, language: string, runtime: string): string {
  if (!JS_RUNTIMES.has(runtime)) {return runtime;}
  const lang = knownLanguage(language);
  const read = lang ? LANGUAGE_RUNTIMES[lang] : undefined;
  return read?.(dir) || runtime;
}

const jvmRuntime = (d: string): string => (isJvmRoot(d) ? 'JVM' : '');
const dotnetRuntime = (d: string): string => ((readRepoDir(d) ?? []).some(e => /\.(cs|fs|vb)proj$/i.test(e.name)) ? '.NET' : '');

/** Each server language's runtime, read from its own root manifest; `''`
 *  when the manifest isn't at the root. */
const LANGUAGE_RUNTIMES: Record<string, (dir: string) => string> = {
  Go: d => (repoExists(d, 'go.mod') ? 'Go' : ''),
  Rust: d => (repoExists(d, 'Cargo.toml') ? 'Rust' : ''),
  'C#': dotnetRuntime,
  'F#': dotnetRuntime,
  Dart: d => (repoExists(d, 'pubspec.yaml') ? 'Dart' : ''),
  Ruby: d => (repoExists(d, 'Gemfile') || repoExists(d, 'gems.rb') ? 'Ruby' : ''),
  Java: jvmRuntime,
  Kotlin: jvmRuntime,
  Scala: d => (repoExists(d, 'build.sbt') || isJvmRoot(d) ? 'JVM' : ''),
  Groovy: jvmRuntime,
  Clojure: d => clojureRuntime(d),
  Python: d => {
    const python = primaryPython(d);
    if (python) {return pythonRuntime(python);}
    const manifest = ['pyproject.toml', 'setup.py', 'setup.cfg', 'Pipfile'].some(f => repoExists(d, f)) || fileExists(d, 'requirements*.txt');
    return manifest ? 'Python' : '';
  },
};

/**
 * The main language (#354): the manifests' answer, weighed by the code
 * (mainLanguageFromBytes), except that TypeScript or JavaScript yields to the
 * language whose own step decided the type (a Go server, a Rails app, a
 * Spring app) when that language's family has more code than the JS family.
 * A JS app with another language's tooling (a requirements.txt for scripts, a
 * Capacitor plugin's Package.swift) keeps its language: no server step fired.
 * `stepLanguage` is ProjectTypeDetection.language; `count` faf's or the forge's.
 */
export function mainLanguageFor(dir: string, count: LanguageCount, stepLanguage?: string): { language: string; why: string | null } {
  const fromManifest = detectLanguage(dir);
  const server = serverOverJs(dir, fromManifest, count, stepLanguage);
  const picked = mainLanguageFromBytes(server ?? fromManifest, count);
  if (server && !picked.why) {
    const pct = (l: string): string => `${Math.round(familyShare(l, count) * 100)}%`;
    const what = stepLanguage ? `the ${server} server` : server;
    return { language: picked.language, why: `${what} has more code (${pct(server)}) than JavaScript/TypeScript (${pct('TypeScript')})` };
  }
  return picked;
}

/** The server step's language when TS/JS from the manifests yields to it, else null. */
function serverOverJs(dir: string, fromManifest: string, count: LanguageCount, stepLanguage?: string): string | null {
  if (fromManifest !== 'TypeScript' && fromManifest !== 'JavaScript') {return null;}
  const code = count.bytes.reduce((n, [, b]) => n + b, 0);
  if (code < MIN_CODE_BYTES) {return null;}
  if (stepLanguage && !isJsLanguage(stepLanguage)) {
    return familyShare(stepLanguage, count) > familyShare('TypeScript', count) ? stepLanguage : null;
  }
  // A ClojureScript app has no server step: its own manifest and more Clojure
  // than JS/TS make it Clojure (logseq; his call on #354)
  const bytes = (langs: (l: string) => boolean): number => count.bytes.filter(([l]) => langs(l)).reduce((n, [, b]) => n + b, 0);
  const cljs = ['deps.edn', 'project.clj', 'shadow-cljs.edn'].some(f => repoExists(dir, f));
  return cljs && bytes(l => l === 'Clojure') > bytes(isJsLanguage) ? 'Clojure' : null;
}

/** Bun or Deno, when the repo keeps its config file; `''` otherwise. */
function jsRuntimeConfig(dir: string): string {
  if (repoExists(dir, 'bunfig.toml')) {return 'Bun';}
  return repoExists(dir, 'deno.json') || repoExists(dir, 'deno.jsonc') ? 'Deno' : '';
}

/** The JS package managers package.json's `packageManager` field names. */
const JS_PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);

/** The package manager package.json's `packageManager` field declares
 *  (`"pnpm@9.1.0"`, corepack's format) — `''` when it names none. */
function declaredPackageManager(dir: string): string {
  const declared = (readPackageJson(dir) as { packageManager?: unknown } | null)?.packageManager;
  if (typeof declared !== 'string') {return '';}
  const name = /^([a-z]+)(?:@|$)/i.exec(declared.trim())?.[1]?.toLowerCase() ?? '';
  return JS_PACKAGE_MANAGERS.has(name) ? name : '';
}

/** The package manager a non-JS manifest implies, or `''`. */
function manifestPackageManager(dir: string): string {
  if (repoExists(dir, 'pubspec.yaml')) {return 'pub';}
  if (repoExists(dir, 'go.mod')) {return 'go modules';}
  if (listRootCsprojs(dir).length > 0) {return 'NuGet';}
  if (repoExists(dir, 'pom.xml')) {return 'maven';}
  const gradle = ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];
  if (gradle.some(f => repoExists(dir, f))) {return 'gradle';}
  const clojure = clojureRepo(dir);
  if (clojure) {return clojure.manifest === 'project.clj' ? 'leiningen' : 'tools.deps';}
  return primaryPython(dir)?.packageManager ?? '';
}

/** The JS package manager a committed lockfile names, or `''`. */
const LOCKFILES: ReadonlyArray<[file: string, manager: string]> = [
  ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['package-lock.json', 'npm'],
];

/** Detect the package manager from repo facts — a manifest that implies one,
 *  package.json's `packageManager` field, then a lockfile. `''` when there is
 *  no evidence: a package.json alone does not say which manager installs it. */
export function detectPackageManager(dir: string): string {
  return manifestPackageManager(dir) || declaredPackageManager(dir) || (LOCKFILES.find(([f]) => repoExists(dir, f))?.[1] ?? '');
}

/** Detect CI/CD */
export function detectCicd(dir: string): string | null {
  if (repoExists(dir, '.github/workflows')) {return 'GitHub Actions';}
  if (repoExists(dir, '.gitlab-ci.yml')) {return 'GitLab CI';}
  if (repoExists(dir, '.circleci')) {return 'CircleCI';}
  if (repoExists(dir, 'Jenkinsfile')) {return 'Jenkins';}
  return null;
}

/** Detect hosting platform — from a platform's own config file. A bare
 *  Dockerfile is not one: it shows a container build, not where the app runs. */
export function detectHosting(dir: string): string | null {
  if (repoExists(dir, 'vercel.json')) {return 'Vercel';}
  if (repoExists(dir, 'netlify.toml')) {return 'Netlify';}
  if (repoExists(dir, 'wrangler.toml')) {return 'Cloudflare';}
  if (repoExists(dir, 'fly.toml')) {return 'Fly.io';}
  if (repoExists(dir, 'render.yaml')) {return 'Render';}
  // A published package's hosting is its registry (decision 1, 2026-12-04)
  if (primaryPython(dir) && publishesToPypi(dir)) {return 'PyPI';}
  return null;
}

/** Config files that can name a SvelteKit adapter: svelte.config.js up to
 *  SvelteKit 2, vite.config.* from SvelteKit 3. */
const SVELTE_ADAPTER_CONFIGS = ['svelte.config.js', 'vite.config.ts', 'vite.config.js', 'vite.config.mts', 'vite.config.mjs'];

/** The adapter package's suffix (`vercel`, `node`), from the first config
 *  that imports one, else from package.json; null when nothing names one. */
function svelteAdapterName(dir: string): string | null {
  // Match adapter imports: import adapter from '@sveltejs/adapter-vercel'
  // Or: import { adapter } from '@sveltejs/adapter-node'
  // Or: const adapter = require('@sveltejs/adapter-static')
  for (const file of SVELTE_ADAPTER_CONFIGS) {
    const match = readRepoFile(dir, file)?.match(/@sveltejs\/adapter-(\w+)/);
    if (match) {return match[1];}
  }
  const pkg = readPackageJson(dir);
  const deps = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
  return deps.map(d => /^@sveltejs\/adapter-(\w+)$/.exec(d)?.[1]).find(Boolean) ?? null;
}

/** Detect SvelteKit adapter from svelte.config.js, vite.config.* or package.json */
export function detectSvelteAdapter(dir: string): string | null {
  const adapter = svelteAdapterName(dir);
  if (adapter) {
    switch (adapter) {
      case 'vercel': return 'Vercel';
      case 'node': return 'Node';
      case 'static': return 'Static';
      case 'cloudflare': return 'Cloudflare';
      case 'netlify': return 'Netlify';
      case 'auto': return 'Auto';
      default: return adapter;
    }
  }
  return null;
}

/** "Vite 8" from the vite range package.json declares (`^8.3.2` → 8), or
 *  plain "Vite" when the range carries no version number (`latest`). */
export function viteLabel(pkg: PackageJson | null): string {
  const range = pkg?.devDependencies?.vite ?? pkg?.dependencies?.vite;
  const major = typeof range === 'string' ? /\d+/.exec(range)?.[0] : undefined;
  return major === undefined ? 'Vite' : `Vite ${major}`;
}

/** Build tools a build script runs, by the command's first word (a second
 *  word where the tool needs one: `next build`, `bun build`), with a rank: a
 *  framework or bundler makes the artefact and beats an orchestrator, which
 *  beats a type-check (`tsc -b && vite build` builds with Vite). */
const BUILD_TOOLS: Array<[RegExp, (pkg: PackageJson) => string, number]> = [
  [/^next build(?=\s|$)/, () => 'Next.js', 3],
  [/^nux[ti] (?:build|generate)(?=\s|$)/, () => 'Nuxt', 3],
  [/^astro build(?=\s|$)/, () => 'Vite', 3],
  [/^gatsby build(?=\s|$)/, () => 'Gatsby', 3],
  [/^ng build(?=\s|$)/, () => 'Angular CLI', 3],
  [/^react-scripts build(?=\s|$)/, () => 'Create React App', 3],
  [/^(?:remix (?:vite:)?build|react-router build)(?=\s|$)/, pkg => viteLabel(pkg), 3],
  [/^vue-cli-service build(?=\s|$)/, () => 'Vue CLI', 3],
  [/^vite(\s+build)?(?=\s|$)/, pkg => viteLabel(pkg), 2],
  [/^vp (?:build|pack)(?=\s|$)/, () => 'Vite+', 2],
  [/^webpack(?:-cli)?(?=\s|$)/, () => 'webpack', 2],
  [/^rspack(?=\s|$)/, () => 'Rspack', 2],
  [/^rollup(?=\s|$)/, () => 'Rollup', 2],
  [/^rolldown(?=\s|$)/, () => 'Rolldown', 2],
  [/^esbuild(?=\s|$)/, () => 'esbuild', 2],
  [/^tsup(?:-node)?(?=\s|$)/, () => 'tsup', 2],
  [/^tsdown(?=\s|$)/, () => 'tsdown', 2],
  [/^unbuild(?=\s|$)/, () => 'unbuild', 2],
  [/^parcel(?=\s|$)/, () => 'Parcel', 2],
  [/^bun build(?=\s|$)/, () => 'Bun', 2],
  [/^turbo(?=\s|$)/, () => 'Turborepo', 1],
  [/^nx(?=\s|$)/, () => 'Nx', 1],
  [/^lerna run(?=\s|$)/, () => 'Lerna', 1],
  [/^babel(?=\s|$)/, () => 'Babel', 1],
  // tsc --noEmit only type-checks: it builds nothing
  [/^tsc(?=\s|$)(?![^\n]*--noEmit\b)/, () => 'TypeScript (tsc)', 0],
];

/** Tools `node <file>` can name by the file (`node esbuild.config.mjs`). */
const NODE_SCRIPT_TOOLS = ['esbuild', 'webpack', 'rollup', 'rspack', 'vite', 'tsup', 'parcel'];

/** Bun's own commands: `bun build` is Bun's bundler, not the build script. */
const BUN_BUILTINS = new Set(['build', 'test', 'install', 'add', 'remove', 'x', 'create', 'init', 'upgrade', 'pm', 'link', 'exec', 'repl']);

/** Words in front of the command that only launch it: env settings, npx and
 *  the like, dotenv up to its `--`, node_modules/.bin, shell keywords. */
const LAUNCHER = new RegExp(
  [
    String.raw`[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+`,
    String.raw`(?:npx|pnpx)(?:\s+(?:-y|--yes|-p\s+\S+|--package(?:=|\s+)\S+))*\s+`,
    String.raw`bunx(?:\s+--bun)?\s+`,
    String.raw`(?:pnpm (?:exec|dlx)|yarn (?:dlx|exec)|npm exec|bun x)(?:\s+--)?\s+`,
    String.raw`(?:cross-env-shell|cross-env|env)\s+`,
    String.raw`dotenv\b[^\n]*?\s--\s+`,
    String.raw`(?:\./)?node_modules/\.bin/`,
    String.raw`(?:then|else|do)\s+`,
  ].map(x => `(?:${x})`).join('|'),
);

/** The tools a package.json script runs, following the scripts it runs
 *  (npm/pnpm/yarn/bun run, run-p/run-s/npm-run-all, concurrently). */
/** Script visits one detection may make: scripts that run each other by
 *  wildcard (`run-p build:*` in every `build:*`) multiply, and a crafted
 *  package.json must not stall faf on a stranger's repo. */
const SCRIPT_VISIT_BUDGET = 200;

function scriptTools(pkg: PackageJson, name: string, seen: Set<string>, depth = 0, budget = { visits: 0 }): Array<[string, number]> {
  const script = pkg.scripts?.[name];
  if (++budget.visits > SCRIPT_VISIT_BUDGET) {return [];}
  // A script runs once per path (no loops), at most 6 deep; a test, lint or
  // check script run on the way is not the build (its tools aren't the build's)
  if (script === undefined || seen.has(name) || depth > 6) {return [];}
  if (depth > 0 && NOT_BUILD_SCRIPT.test(name)) {return [];}
  const path = new Set(seen).add(name);
  return script.split(/&&|\|\||[;|&\n]/).flatMap(raw => commandTools(pkg, raw, path, depth, budget));
}

/** Scripts a build runs that are not the build: tests, lint, checks. */
const NOT_BUILD_SCRIPT = /^(?:test|lint|format|check|typecheck|type-check|e2e)(?:[:_-]|$)/;

/** The tools one command runs. */
function commandTools(pkg: PackageJson, raw: string, seen: Set<string>, depth = 0, budget = { visits: 0 }): Array<[string, number]> {
  let cmd = raw.trim();
  for (let prev = ''; prev !== cmd; ) {
    prev = cmd;
    cmd = cmd.replace(new RegExp(`^(?:${LAUNCHER.source})`), '').trim();
  }
  const scripts = pkg.scripts ?? {};
  const isScript = (n: string): boolean => scripts[n] !== undefined;
  // concurrently "a" "b": each quoted argument is a command; `npm:<script>`
  // (also pnpm:, yarn:, bun:) names a script, `*` a pattern
  if (/^concurrently\s/.test(cmd)) {
    return [...cmd.matchAll(/"([^"]+)"|'([^']+)'|(?:^|\s)((?:npm|pnpm|yarn|bun):\S+)/g)].flatMap(m => {
      const arg = m[1] ?? m[2] ?? m[3];
      const named = arg.match(/^(?:npm|pnpm|yarn|bun):(\S+)$/);
      if (!named) {return commandTools(pkg, arg, seen, depth, budget);}
      const re = new RegExp(`^${named[1].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
      return Object.keys(scripts).filter(k => re.test(k)).flatMap(k => scriptTools(pkg, k, seen, depth + 1, budget));
    });
  }
  // run-p / run-s / npm-run-all: each argument names scripts (a `*` is a pattern)
  if (/^(?:run-p|run-s|npm-run-all)\s/.test(cmd)) {
    const names = cmd.split(/\s+/).slice(1).map(t => t.replace(/^["']|["']$/g, '')).filter(t => t && !t.startsWith('-') && !t.startsWith('{'));
    return names.flatMap(n => {
      const re = new RegExp(`^${n.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
      return Object.keys(scripts).filter(k => re.test(k)).flatMap(k => scriptTools(pkg, k, seen, depth + 1, budget));
    });
  }
  // A package manager runs a script by name, or else the installed tool
  const pm = cmd.match(/^(npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?((?:-{1,2}[\w-]+\s+)*)(\S+)(.*)$/);
  if (pm) {
    const [, manager, , target, rest] = pm;
    const explicitRun = /^\S+\s+run/.test(cmd);
    if (manager === 'bun' && !explicitRun && BUN_BUILTINS.has(target)) {
      return toolOf(pkg, cmd);
    }
    if (isScript(target)) {return scriptTools(pkg, target, seen, depth + 1, budget);}
    if (manager !== 'npm' || explicitRun) {return toolOf(pkg, `${target}${rest}`);}
    return [];
  }
  // node <file>: a config or build file named for an installed tool
  const node = cmd.match(/^node\s+(?:-\S+\s+)*(\S+)/);
  if (node) {
    const file = node[1].split('/').pop() ?? '';
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const tool = NODE_SCRIPT_TOOLS.find(t => new RegExp(`^${t}[._-]`).test(file) && deps[t] !== undefined);
    return tool ? toolOf(pkg, tool) : [];
  }
  return toolOf(pkg, cmd);
}

function toolOf(pkg: PackageJson, cmd: string): Array<[string, number]> {
  const hit = BUILD_TOOLS.find(([re]) => re.test(cmd));
  return hit ? [[hit[1](pkg), hit[2]]] : [];
}

/** The build tool a package.json script runs: of the known tools it runs
 *  (through the scripts it runs), the one that makes the artefact. Null when
 *  it runs none. */
export function buildToolOfScript(pkg: PackageJson, name: string): string | null {
  const tools = scriptTools(pkg, name, new Set());
  if (tools.length === 0) {return null;}
  return tools.reduce((best, t) => (t[1] > best[1] ? t : best))[0];
}

/** The scripts that may build, in the order they are tried until one names
 *  a tool: `build`, each `build:*` / `build-*` that is not for docs or a
 *  storybook, then `compile`, `bundle` and `prepare`. */
export function buildScriptNames(pkg: PackageJson | null): string[] {
  const scripts = pkg?.scripts ?? {};
  // A side build, by a whole part of its name (build:docs, build-storybook),
  // never a part of a word (build:latest, build:history are builds)
  const side = /(?:^|[:_-])(?:docs?|storybook|stories|story|tests?|lint)(?=$|[:_-])/i;
  return [
    ...(scripts.build !== undefined ? ['build'] : []),
    ...Object.keys(scripts).filter(k => /^build[:_-]/.test(k) && !side.test(k.slice('build'.length))),
    ...['compile', 'bundle', 'prepare'].filter(k => scripts[k] !== undefined),
  ];
}

/** The script that builds (the first of {@link buildScriptNames}), or null. */
export function buildScriptName(pkg: PackageJson | null): string | null {
  return buildScriptNames(pkg)[0] ?? null;
}

/** The tool a build script runs; only when it runs none, the tool its `pre`
 *  or `post` script runs (a `prebuild: tsc --noEmit` type-check never
 *  outranks the build itself). */
function buildToolWithHooks(pkg: PackageJson, name: string): string | null {
  const best = (tools: Array<[string, number]>): [string, number] | null =>
    tools.length === 0 ? null : tools.reduce((b, t) => (t[1] > b[1] ? t : b));
  const own = best(scriptTools(pkg, name, new Set()));
  // A bundler or framework the build runs decides; a type-check or a runner
  // (tsc, turbo) yields to a bundler its pre/post script runs
  if (own && own[1] >= 2) {return own[0];}
  const hooks = best([`pre${name}`, `post${name}`].flatMap(n => scriptTools(pkg, n, new Set([name]))));
  if (hooks && (!own || hooks[1] > own[1])) {return hooks[0];}
  return own ? own[0] : null;
}

/** Detect build tool. In a Python-led repo, its PEP 517 backend: the backend
 *  makes the package, whatever a package.json script runs (an asset step,
 *  a type-check). Otherwise the tool the build script runs (#322: a
 *  dependency that is only installed is not the build tool). */
export function detectBuildTool(dir: string): string | null {
  const backend = primaryPython(dir)?.buildBackend || null;
  if (backend) {return backend;}
  const pkg = readPackageJson(dir);
  for (const name of pkg ? buildScriptNames(pkg) : []) {
    const tool = buildToolWithHooks(pkg as PackageJson, name);
    if (tool) {return tool;}
  }
  return null;
}

/* ─── FAFb v2 chunk helpers (canonical YAML keys read by compile_fafb) ──────
 *
 * These detect content for the brick's `tech_stack`, `key_files`, and
 * `commands` chunks. `architecture` and `context` are deliberately left empty
 * for user fill (architecture overlaps with human_context.how; context is
 * free-form additional signal beyond the 6Ws).
 */

/** Detect a list of important file paths for the `key_files` chunk.
 *  Returns up to ~10 entries, ordered by canonical importance. */
export function detectKeyFiles(dir: string): string[] {
  const candidates = [
    // Manifests
    'package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod',
    'setup.py', 'setup.cfg', 'requirements.txt', 'Pipfile',
    'build.zig', 'build.zig.zon', 'deps.edn', 'project.clj', 'shadow-cljs.edn', 'bb.edn',
    // Entry points (TS/JS)
    'src/index.ts', 'src/index.js', 'src/main.ts', 'src/cli.ts',
    // Entry points (Rust)
    'src/main.rs', 'src/lib.rs',
    // Entry points (Zig)
    'src/main.zig', 'src/root.zig',
    // Entry points (Python)
    'src/__init__.py', 'main.py', '__main__.py',
    // Entry points (Go)
    'main.go', 'cmd/main.go',
    // Specs / docs
    'README.md', 'SPECIFICATION.md', 'BINARY-FORMAT.md',
    // Config
    'tsconfig.json', 'wrangler.toml', 'vercel.json',
  ];
  return candidates.filter(f => repoExists(dir, f));
}

/** Detect build/test/lint commands for the `commands` chunk.
 *  Returns a Record<string, string> mapping command name → shell command. */
/** Another stack's manifest at the root (package.json aside). */
function otherStackManifest(dir: string): boolean {
  return ['Cargo.toml', 'go.mod', 'pyproject.toml', 'setup.py', 'setup.cfg', 'Gemfile', 'pom.xml', 'build.zig', 'Package.swift', 'pubspec.yaml', 'mix.exs', 'composer.json']
    .some(f => repoExists(dir, f)) || fileExists(dir, 'build.gradle*') || fileExists(dir, 'requirements*.txt') || listRootCsprojs(dir).length > 0 ||
    // A Clojure server or library; a ClojureScript app's package.json is its own toolchain
    clojureRepo(dir) !== null;
}

/** A JS-family language name, in any case or short form. */
const JS_LANGUAGE = /^(?:java\s?script|js|jsx|mjs|type\s?script|ts|tsx|vue|svelte|astro|node(?:\.?js)?|deno|bun)\b/i;

/** A main language package.json scripts serve. faf's polyglot list
 *  (`Rust; TypeScript`) counts when any part is JS-family; any other value
 *  is read by the language it names first (`TypeScript 5`, `typescript`,
 *  `TS`, `JavaScript/TypeScript` are JS; `Python/JavaScript` and
 *  `Python (Vue admin)` are Python). */
function isJsLanguage(language: string): boolean {
  const parts = language.includes(';') ? language.split(';') : [language.split(/[/,|(]|\s+(?:and|with|\+)\s+/)[0]];
  return parts.some(p => JS_LANGUAGE.test(p.trim()));
}

/** A main_language that says nothing (`Unknown`, `None`, empty) is no language. */
function knownLanguage(language: string | undefined): string | undefined {
  const l = language?.trim();
  return l && !/^(?:unknown|none|n\/a|-)$/i.test(l) ? l : undefined;
}

/** The project's commands. In a JavaScript project (a JS-family main
 *  language, or no other stack's manifest) package.json scripts come first.
 *  In another stack's repo its own commands come first, and package.json
 *  fills only an empty build, dev or start (the asset pipeline: Laravel,
 *  Rails), never test or lint (#323: Django's package.json runs only its JS
 *  tooling). `mainLanguage` is the main_language faf found, if known. */
export function detectCommands(dir: string, pkg: PackageJson | null, mainLanguage?: string): Record<string, string> {
  const commands: Record<string, string> = {};
  const language = knownLanguage(mainLanguage);
  const jsProject = language ? isJsLanguage(language) || !otherStackManifest(dir) : true;
  const lockfile = (): string => LOCKFILES.find(([f]) => repoExists(dir, f))?.[1] ?? (repoExists(dir, 'pnpm-workspace.yaml') ? 'pnpm' : '');
  const fromScripts = (keys: string[]): void => {
    if (!pkg?.scripts) {return;}
    // The runner the repo declares (packageManager), else its lockfile's, else npm
    const runner = scriptRunner(declaredPackageManager(dir), lockfile());
    for (const key of keys) {
      if (pkg.scripts[key] && !commands[key]) {commands[key] = `${runner} ${key}`;}
    }
  };

  // From package.json scripts (most reliable) in a JavaScript project
  if (jsProject) {fromScripts(['build', 'test', 'lint', 'dev', 'start']);}

  // Rust: cargo builds and tests every Cargo package. Clippy only when the
  // repo configures it — a Cargo.toml alone does not say the project lints with it.
  if (repoExists(dir, 'Cargo.toml')) {
    if (!commands.build) {commands.build = 'cargo build --release';}
    if (!commands.test) {commands.test = 'cargo test';}
    if (!commands.lint && configuresClippy(dir)) {commands.lint = 'cargo clippy';}
  }

  // Zig: build.zig is `zig build`'s own script; `zig build test` only when
  // it defines a test step.
  if (repoExists(dir, 'build.zig')) {
    if (!commands.build) {commands.build = 'zig build';}
    if (!commands.test && /\.step\(\s*"test"/.test(readText(dir, 'build.zig'))) {commands.test = 'zig build test';}
  }

  // Go: the go tool builds and tests every module.
  if (repoExists(dir, 'go.mod')) {
    if (!commands.build) {commands.build = 'go build ./...';}
    if (!commands.test) {commands.test = 'go test ./...';}
  }

  // Python, JVM, C#, Ruby, Swift and Dart: each stack's own tool, from what the
  // repo declares (commands.ts)
  for (const [k, v] of Object.entries(stackCommands(dir))) {
    if (!commands[k]) {commands[k] = v;}
  }

  // pytest named by a repo Python does not lead: pytest only when the repo
  // says pytest — a pyproject.toml alone does not (unittest, nox and tox are as common)
  if (!commands.test && usesPytest(dir)) {commands.test = 'pytest';}

  // Another stack's repo: package.json's asset pipeline fills what is left
  if (!jsProject) {fromScripts(['build', 'dev', 'start']);}

  return commands;
}

/** A file's text, or `''` when it cannot be read. */
function readText(dir: string, name: string): string {
  return readRepoFile(dir, name) ?? '';
}

/** The repo configures Clippy: a clippy.toml, or a `[lints.clippy]` table in Cargo.toml. */
function configuresClippy(dir: string): boolean {
  if (repoExists(dir, 'clippy.toml') || repoExists(dir, '.clippy.toml')) {return true;}
  return /^[^\S\r\n\u2028\u2029]*\[(workspace\.)?lints\.clippy\]/m.test(readText(dir, 'Cargo.toml'));
}

/** Detect a tech-stack list for the `tech_stack` chunk.
 *  Combines language + frameworks + runtime into a flat list of strings. */
export function detectTechStack(
  dir: string,
  pkg: PackageJson | null,
  frameworks: DetectedFramework[],
  language: string,
): string[] {
  const stack: string[] = [];

  // Language goes first
  if (language && language !== 'Unknown') {stack.push(language);}
  // A Clojure server's framework (Compojure, Reitit…), read from deps.edn / project.clj
  const clojureFw = language === 'Clojure' ? clojureRepo(dir)?.framework : '';
  if (clojureFw) {stack.push(clojureFw);}

  // Notable frameworks (frontend / backend / database / build)
  const notableCategories = new Set(['frontend', 'backend', 'database', 'build', 'css', 'state', 'monorepo']);
  for (const fw of frameworks) {
    if (notableCategories.has(fw.category)) {
      stack.push(fw.name);
    }
  }

  // Runtime if non-trivial (Node.js by default for JS — only call out Bun/Deno/etc.)
  if (repoExists(dir, 'bunfig.toml')) {stack.push('Bun');}
  else if (repoExists(dir, 'deno.json') || repoExists(dir, 'deno.jsonc')) {stack.push('Deno');}

  // Top deps from package.json/Cargo.toml — only if stack is still sparse
  if (stack.length < 3 && pkg?.dependencies) {
    const topDeps = Object.keys(pkg.dependencies).slice(0, 5);
    for (const dep of topDeps) {
      if (!stack.some(s => s.toLowerCase().includes(dep.toLowerCase()))) {
        stack.push(dep);
      }
    }
  }

  return stack;
}

/** The MCP SDK package names an npm server depends on. */
const NPM_MCP_SDKS = ['@modelcontextprotocol/sdk', '@modelcontextprotocol/server'];

/** Folders whose members show or test a project; they never name it. */
const NON_PROJECT_FOLDERS = new Set(['examples', 'example', 'docs', 'doc', 'demo', 'demos', 'samples', 'sample', 'fixtures', 'test', 'tests', 'playground']);

/** `mcp` as a word: `acme-mcp`, `mcp-server`, `mcp` (not `mcpaas`). */
const MCP_WORD = /(^|[^a-z0-9])mcp([^a-z0-9]|$)/i;

/** The member that names an npm workspace project, when it is named as an MCP
 *  server (`mcp` in its package name or folder), sits outside example and docs
 *  folders, and declares an MCP SDK in its dependencies, read as the root's are.
 *  Returns "<member manifest> <sdk>", or null. */
function npmMemberMcpSdk(dir: string): string | null {
  const member = mainNpmMember(dir);
  if (!member || !namedAsMcpServer(member)) {return null;}
  const deps = runtimeDependencies(member.content);
  const sdk = NPM_MCP_SDKS.find(name => !!deps?.[name]);
  return sdk ? `${member.file} ${sdk}` : null;
}

/** A member outside example and docs folders whose package name or folder says `mcp`. */
function namedAsMcpServer(member: WorkspaceMember): boolean {
  const top = member.rel.replace(/^\.\//, '').split('/')[0]?.toLowerCase() ?? '';
  if (NON_PROJECT_FOLDERS.has(top)) {return false;}
  return MCP_WORD.test(member.name ?? '') || MCP_WORD.test(basename(member.rel));
}

/** A manifest's `dependencies` object, or undefined when missing, malformed or unparseable. */
function runtimeDependencies(content: string): Record<string, unknown> | undefined {
  try {
    const d = (JSON.parse(content) as { dependencies?: unknown } | null)?.dependencies;
    return d && typeof d === 'object' && !Array.isArray(d) ? d as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

/** The crate depends on rmcp with its `server` feature: named in `features`,
 *  or on by default (default features kept and no `client`-only list). */
function rmcpServer(dir: string, crate: CargoCrate): boolean {
  const ownText = crateDependencyText(crate, 'rmcp');
  if (ownText === null) {return false;}
  const own = tomlUncommented(ownText);
  // `rmcp.workspace = true` inherits the root's entry: its features (the
  // member's own add to them) and its default-features, which the member's
  // own `default-features` overrides (#340)
  const root = /(^|[\s{,.])workspace\s*=\s*true/.test(own) ? tomlUncommented(workspaceDependencyText(dir, 'rmcp') ?? '') : '';
  const features = [...`${own}\n${root}`.matchAll(/features\s*=\s*\[([^\]]*)\]/g)].flatMap(l => [...l[1].matchAll(/["']([^"']+)["']/g)].map(m => m[1]));
  if (features.includes('server')) {return true;}
  if ((defaultFeatures(own) ?? defaultFeatures(root)) === false) {return false;}
  return !features.includes('client');
}

/** A dependency entry's `default-features` setting, or null when it sets none. */
function defaultFeatures(text: string): boolean | null {
  const m = /default-features\s*=\s*(true|false)/.exec(text);
  return m ? m[1] === 'true' : null;
}

/** TOML text with each `#` comment left out (a `#` inside a string kept). */
function tomlUncommented(text: string): string {
  return text.split('\n').map(line => {
    let quote = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === quote) {quote = '';}
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '#') {
        return line.slice(0, i);
      }
    }
    return line;
  }).join('\n');
}
