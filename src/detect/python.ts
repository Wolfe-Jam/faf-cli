import { basename, join } from 'path';
import { readRepoDir, readRepoFile, repoExists } from '../core/safe-write.js';
import { commonPrefix, expandMember } from './cargo.js';
import { listRootCsprojs } from './csharp.js';
import { isJvmRoot } from './jvm.js';
import { readToml, tomlHas, tomlKeys, tomlString, tomlStrings, tomlSubtables, type TomlTables } from './toml-lite.js';
import spec from './python-detection.json';

/**
 * Python detection — CONTENT-AWARE, from what the repo declares.
 *
 * A pyproject.toml or requirements.txt alone does not say "library" or
 * "backend". We read the manifests a Python project declares itself in —
 * pyproject.toml (`[project]`, PEP 621; `[tool.poetry]`), setup.cfg, setup.py
 * (as text, never run), requirements*.txt and Pipfile — and branch on what
 * they state: the package's own name, its scripts, its dependencies, its
 * trove classifiers and whether the repo holds an app entry point.
 *
 * Python speaks only for a Python repo: {@link primaryPython} is null when
 * another stack's manifest sits at the root (a Rust crate built with maturin,
 * a SvelteKit app with a docs requirements.txt). Every Python-derived slot
 * fill goes through it, so a helper pyproject.toml never renames, retypes or
 * re-describes another stack's project.
 *
 * The same composition as go.ts / ruby.ts: knowledge in
 * python-detection.json, logic here.
 */

export type PythonAppType = 'mcp' | 'backend' | 'cli' | 'data-science' | 'library';

export interface PythonProject {
  /** faf app_type, or null when the manifests classify nothing (a bare
   *  requirements.txt, a pyproject.toml holding only tool settings). */
  appType: PythonAppType | null;
  /** Rationale for the `# found:` comment ('' when appType is null). */
  found: string;
  /** The file that declares the project (`pyproject.toml`, `pkg/pyproject.toml`). */
  manifest: string;
  /** The project is named by a uv workspace member, not the root. */
  fromMember: boolean;
  /** The package's declared name, or ''. */
  name: string;
  /** Its declared one-line description, or ''. */
  description: string;
  /** The file the description came from (`setup.cfg`), or ''. */
  descriptionFile: string;
  /** `requires-python` (or Poetry's / Pipfile's python), as written, or ''. */
  requiresPython: string;
  /** uv · poetry · pdm · pipenv · pip, from a lockfile or tool table, or ''. */
  packageManager: string;
  /** The PEP 517 build backend (hatchling, setuptools, maturin…), or ''. */
  buildBackend: string;
  /** The framework the project is built on (backend, cli) or for (a
   *  library such as a Django plugin), or ''. */
  framework: string;
  /** Trove classifiers, as written. */
  classifiers: string[];
  /** uv workspace members (folders), as found. */
  workspaceMembers: string[];
  /** The manifests declare something: a package, a dependency or workspace
   *  members. A pyproject.toml holding only tool settings declares nothing. */
  declares: boolean;
  /** The root (or the member naming it) declares a package or a workspace. */
  isPackage: boolean;
}

const MCP_PACKAGES = spec.mcpPackages as string[];
const SERVER_FRAMEWORKS = spec.serverFrameworks as Array<[string, string]>;
const CLI_FRAMEWORKS = spec.cliFrameworks as Array<[string, string]>;
const DS_PACKAGES = spec.dataSciencePackages as string[];
const CLASSIFIER_FRAMEWORKS = spec.classifierFrameworks as Array<[string, string]>;
const BUILD_BACKENDS = spec.buildBackends as Array<[string, string]>;
const PYPI_PUBLISH = spec.pypiPublish as string[];
const APP_ENTRIES = spec.appEntries as string[];
const OTHER_STACK_MANIFESTS = spec.otherStackManifests as string[];
const DEV_REQUIREMENT_WORDS = new Set(spec.devRequirementWords as string[]);
const PACKAGE_ENTRIES = spec.packageEntries as string[];
const SERVER_COMMANDS = new RegExp(`\\b(${(spec.serverCommands as string[]).join('|')})\\b`);
const TOOLING_PACKAGE_KEYS = new Set(spec.toolingPackageJsonKeys as string[]);
const DS_PULLED_FRAMEWORKS = new Set(spec.dataSciencePulledFrameworks as string[]);

/** A requirement's distribution name, PEP 503-normalised
 *  (`FastAPI[standard]>=0.110 ; python_version>"3.9"` → `fastapi`). */
export function requirementName(req: string): string {
  const m = req.trim().match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
  return m ? m[1].toLowerCase().replace(/[-_.]+/g, '-') : '';
}

/** One package's declared facts, read from its manifests in one folder. */
interface Declared {
  manifest: string;
  name: string;
  description: string;
  descriptionFile: string;
  requiresPython: string;
  /** Dependency name → the file that declares it. */
  dependencies: Map<string, string>;
  scripts: string[];
  classifiers: string[];
  /** The folder declares a package ([project], [tool.poetry], setup.*). */
  isPackage: boolean;
}

/* ─── setup.cfg (INI) ─────────────────────────────────────────────────── */

/** An INI section's `key = value` lines; a value may continue on indented
 *  lines. null when the section is absent. */
function iniSection(content: string, section: string): Map<string, string> | null {
  const out = new Map<string, string>();
  let seen = false;
  let inSection = false;
  let key: string | null = null;
  for (const raw of content.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*[#;]/.test(raw)) {continue;}
    const header = raw.match(/^\[([^\]]+)\]\s*$/);
    if (header) {
      inSection = header[1].trim() === section;
      seen ||= inSection;
      key = null;
      continue;
    }
    if (!inSection) {continue;}
    if (/^\s+\S/.test(raw) && key) {out.set(key, `${out.get(key) ?? ''}\n${raw.trim()}`); continue;}
    const kv = raw.match(/^([A-Za-z0-9_.-]+)\s*[=:]\s*(.*)$/);
    if (kv) {key = kv[1]; out.set(key, kv[2].trim());}
  }
  return seen ? out : null;
}

/** The lines of an INI multi-line value, without blanks. */
function iniList(value: string | undefined): string[] {
  return (value ?? '').split('\n').map(l => l.trim()).filter(Boolean);
}

/* ─── setup.py (read as text, never run) ──────────────────────────────── */

/** `text` inside the bracket at `open` up to its matching close, strings skipped. */
function bracketed(text: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') {i++; continue;}
      if (c === quote) {quote = null;}
      continue;
    }
    if (c === '"' || c === "'") {quote = c;}
    else if ('([{'.includes(c)) {depth++;}
    else if (')]}'.includes(c)) {
      depth--;
      if (depth === 0) {return text.slice(open + 1, i);}
    }
  }
  return text.slice(open + 1);
}

/** The keyword arguments of the `setup(…)` call, keyword → raw value text.
 *  Only its own arguments: a `name=` inside a nested `Extension(…)` is not one. */
function setupArgs(text: string): Map<string, string> {
  const args = new Map<string, string>();
  const body = withoutPyComments(text);
  const call = body.match(/\bsetup\s*\(/);
  if (!call || call.index === undefined) {return args;}
  const inner = bracketed(body, call.index + call[0].length - 1);
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      if (c === '\\') {i++; continue;}
      if (c === quote) {quote = null;}
      continue;
    }
    if (c === '"' || c === "'") {quote = c;}
    else if ('([{'.includes(c)) {depth++;}
    else if (')]}'.includes(c)) {depth--;}
    else if (c === ',' && depth === 0) {parts.push(inner.slice(start, i)); start = i + 1;}
  }
  parts.push(inner.slice(start));
  for (const p of parts) {
    const kv = p.match(/^\s*([A-Za-z_]\w*)\s*=\s*([\s\S]*)$/);
    if (kv) {args.set(kv[1], kv[2].trim());}
  }
  return args;
}

/** Python source without its `#` comments and docstrings (a `#` inside a
 *  string stays; a triple-quoted string is emptied, so `setup(` written in
 *  a docstring is not the call). */
function withoutPyComments(text: string): string {
  return text.replace(/^(\s*)("""|''')[\s\S]*?\2/gm, "$1''").split('\n').map(line => {
    let quote: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === '\\') {i++; continue;}
        if (c === quote) {quote = null;}
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '#') {
        return line.slice(0, i);
      }
    }
    return line;
  }).join('\n');
}

/** A literal string value, or ''. */
function literal(value: string | undefined): string {
  const v = value ?? '';
  const triple = v.match(/^(?:"""([\s\S]*?)"""|'''([\s\S]*?)''')$/);
  if (triple) {return (triple[1] ?? triple[2]).trim();}
  const m = v.match(/^(?:"([^"\n]*)"|'([^'\n]*)')$/);
  return m ? (m[1] ?? m[2]) : '';
}

/** The literal strings in a value's text. */
function literals(value: string | undefined): string[] {
  return [...(value ?? '').matchAll(/"([^"\n]*)"|'([^'\n]*)'/g)].map(x => x[1] ?? x[2]);
}

/** A setup() argument's text; when it is a bare name (`entry_points=entry_points`),
 *  the text of the dicts or lists assigned to that name in the file (thefuck
 *  sets it in both branches of an if). */
function setupValue(setupPy: string, value: string | undefined): string | undefined {
  const name = value?.trim();
  if (!name || !/^[A-Za-z_]\w*$/.test(name)) {return value;}
  const parts: string[] = [];
  for (const m of setupPy.matchAll(new RegExp(`^[ \\t]*${name}\\s*=\\s*([[{])`, 'gm'))) {
    const open = (m.index ?? 0) + m[0].length - 1;
    parts.push(`${m[1]}${bracketed(setupPy, open)}${m[1] === '{' ? '}' : ']'}`);
  }
  return parts.length ? parts.join('\n') : value;
}

/** The console scripts in setup.py's `entry_points`: the dict form
 *  (`{"console_scripts": [...]}`) or the INI-string form. */
function setupScripts(entryPoints: string | undefined): string[] {
  if (!entryPoints) {return [];}
  const key = entryPoints.match(/["']console_scripts["']\s*:\s*\[/);
  if (key && key.index !== undefined) {
    return literals(bracketed(entryPoints, key.index + key[0].length - 1)).map(l => l.split('=')[0].trim());
  }
  const ini = entryPoints.match(/\[console_scripts\]([^[]*)/);
  return ini ? ini[1].split('\n').map(l => l.split('=')[0].trim()).filter(l => /^[\w.-]+$/.test(l)) : [];
}

/* ─── requirements files ──────────────────────────────────────────────── */

/** A requirements file is a dev, test, docs, lint or CI set
 *  (`requirements-dev.txt`, `requirements/test.txt`), by whole word. */
function isDevRequirements(file: string): boolean {
  return file.replace(/\.txt$/, '').split(/[-_./]+/).some(w => DEV_REQUIREMENT_WORDS.has(w.toLowerCase()));
}

/** Requirement files that describe what the project runs on: requirements.txt
 *  and requirements/*.txt, without the dev, test, docs, lint and CI sets. */
function requirementFiles(dir: string, rel: string): string[] {
  const files: string[] = [];
  const at = (f: string): string => (rel ? `${rel}/${f}` : f);
  if (repoExists(dir, at('requirements.txt'))) {files.push(at('requirements.txt'));}
  for (const e of readRepoDir(dir, rel || '.') ?? []) {
    if (/^requirements[-_].+\.txt$/i.test(e.name) && !isDevRequirements(e.name)) {files.push(at(e.name));}
  }
  for (const e of readRepoDir(dir, at('requirements')) ?? []) {
    if (e.name.endsWith('.txt') && !isDevRequirements(e.name)) {files.push(at(`requirements/${e.name}`));}
  }
  return files;
}

/** The requirement names a requirements file declares (options, includes
 *  and URLs skipped). A pip-compile file marks each pin with `# via`: a pin
 *  that is there only because another package needs it (`# via black`) is
 *  not one the project declares; `# via -r requirements.in` is. */
function requirementsIn(dir: string, file: string): string[] {
  const names: string[] = [];
  let last = -1;
  let via: string[] | null = null;
  const settle = (): void => {
    // Direct: `-r requirements.in`, `-c …`, or the project's own file
    // (`# via tidesrv (setup.py)`, `(pyproject.toml)`), as pip-compile and uv write
    const direct = (v: string): boolean => /^-[rc]\b/.test(v) || /\((setup\.py|setup\.cfg|pyproject\.toml)\)/.test(v);
    if (via && last >= 0 && via.length > 0 && !via.some(direct)) {names[last] = '';}
    via = null;
  };
  for (const raw of (readRepoFile(dir, file) ?? '').split('\n')) {
    const line = raw.trim();
    const comment = line.match(/^#\s*(.*)$/);
    if (comment) {
      const viaHead = comment[1].match(/^via\b\s*(.*)$/);
      if (viaHead) {via = viaHead[1] ? [viaHead[1].trim()] : [];}
      else if (via && comment[1]) {via.push(comment[1].trim());}
      continue;
    }
    settle();
    if (!line || line.startsWith('-') || /^[a-z+]+:\/\//i.test(line)) {continue;}
    const inline = line.match(/\s#\s*via\s+(.+)$/);
    names.push(requirementName(line));
    last = names.length - 1;
    if (inline) {via = [inline[1].trim()]; settle();}
  }
  settle();
  return names.filter(Boolean);
}

/* ─── one folder's declarations ───────────────────────────────────────── */

/** What the manifests in `rel` declare. Precedence: pyproject.toml `[project]`,
 *  then `[tool.poetry]`, then setup.cfg, then setup.py. null when the folder
 *  holds no Python manifest (a setup.cfg holding only tool settings is none). */
function readDeclared(dir: string, rel: string): Declared | null {
  const at = (f: string): string => (rel ? `${rel}/${f}` : f);
  const pyText = readRepoFile(dir, at('pyproject.toml'));
  const py: TomlTables | null = pyText === null ? null : readToml(pyText);
  const cfgText = readRepoFile(dir, at('setup.cfg'));
  const cfgMeta = cfgText === null ? null : iniSection(cfgText, 'metadata');
  const cfgOptions = cfgText === null ? null : iniSection(cfgText, 'options');
  const setupPy = readRepoFile(dir, at('setup.py'));
  const pipfileText = readRepoFile(dir, at('Pipfile'));
  const pipfile = pipfileText === null ? null : readToml(pipfileText);
  const reqFiles = requirementFiles(dir, rel);
  if (!py && !cfgMeta && !cfgOptions && setupPy === null && !pipfile && reqFiles.length === 0) {return null;}

  const d: Declared = {
    manifest: '', name: '', description: '', descriptionFile: '', requiresPython: '',
    dependencies: new Map(), scripts: [], classifiers: [], isPackage: false,
  };
  const take = (manifest: string, name: string, description: string): void => {
    if (!d.name && name) {d.name = name; d.manifest = manifest;}
    if (!d.description && description) {
      d.description = description.replace(/\s+/g, ' ').trim();
      d.descriptionFile = manifest;
    }
  };
  const depend = (file: string, names: string[]): void => {
    for (const n of names) {
      if (n && !d.dependencies.has(n)) {d.dependencies.set(n, file);}
    }
  };

  if (py) {
    const file = at('pyproject.toml');
    if (py.has('project')) {
      d.isPackage = true;
      take(file, tomlString(py, 'project', 'name') ?? '', tomlString(py, 'project', 'description') ?? '');
      d.requiresPython ||= tomlString(py, 'project', 'requires-python') ?? '';
      depend(file, tomlStrings(py, 'project', 'dependencies').map(requirementName));
      d.scripts.push(...tomlKeys(py, 'project.scripts'), ...tomlKeys(py, 'project.gui-scripts'));
      d.classifiers.push(...tomlStrings(py, 'project', 'classifiers'));
    }
    if (tomlHas(py, 'tool.poetry')) {
      d.isPackage = true;
      take(file, tomlString(py, 'tool.poetry', 'name') ?? '', tomlString(py, 'tool.poetry', 'description') ?? '');
      d.requiresPython ||= tomlString(py, 'tool.poetry.dependencies', 'python') ?? '';
      const poetryDeps = [...tomlKeys(py, 'tool.poetry.dependencies'), ...tomlSubtables(py, 'tool.poetry.dependencies')];
      depend(file, poetryDeps.filter(k => k !== 'python').map(requirementName));
      d.scripts.push(...tomlKeys(py, 'tool.poetry.scripts'));
      d.classifiers.push(...tomlStrings(py, 'tool.poetry', 'classifiers'));
    }
  }
  if (cfgMeta || cfgOptions) {
    const file = at('setup.cfg');
    d.isPackage = true;
    take(file, cfgMeta?.get('name') ?? '', cfgMeta?.get('description') ?? '');
    d.requiresPython ||= cfgOptions?.get('python_requires') ?? '';
    depend(file, iniList(cfgOptions?.get('install_requires')).map(requirementName));
    const entry = cfgText === null ? null : iniSection(cfgText, 'options.entry_points');
    d.scripts.push(...iniList(entry?.get('console_scripts')).map(l => l.split('=')[0].trim()));
    d.classifiers.push(...iniList(cfgMeta?.get('classifiers')));
  }
  if (setupPy !== null) {
    const file = at('setup.py');
    const args = setupArgs(setupPy);
    d.isPackage = true;
    take(file, literal(args.get('name')), literal(args.get('description')));
    d.requiresPython ||= literal(args.get('python_requires'));
    depend(file, literals(args.get('install_requires')).map(requirementName));
    d.scripts.push(...setupScripts(setupValue(setupPy, args.get('entry_points'))));
    d.classifiers.push(...literals(args.get('classifiers')));
  }
  if (pipfile) {
    depend(at('Pipfile'), tomlKeys(pipfile, 'packages').map(requirementName));
    d.requiresPython ||= tomlString(pipfile, 'requires', 'python_version') ?? '';
  }
  for (const f of reqFiles) {depend(f, requirementsIn(dir, f));}
  d.scripts = [...new Set(d.scripts.filter(Boolean))];
  d.classifiers = [...new Set(d.classifiers)];
  return d;
}

/* ─── workspace, tools, evidence ──────────────────────────────────────── */

/** The uv workspace members of the root pyproject.toml that declare a package
 *  (`exclude` globs expanded the same way as `members`). */
function uvMembers(dir: string, py: TomlTables | null): string[] {
  if (!py) {return [];}
  const exclude = new Set(tomlStrings(py, 'tool.uv.workspace', 'exclude').flatMap(p => expandMember(dir, p)));
  return tomlStrings(py, 'tool.uv.workspace', 'members')
    .flatMap(p => expandMember(dir, p))
    .filter(rel => !exclude.has(rel) && repoExists(dir, `${rel}/pyproject.toml`));
}

/** The member that names a workspace whose root declares no package: the one
 *  named like the folder, else the only one, else the common-prefix one. */
function pickMember(dir: string, members: string[]): Declared | null {
  const declared = members.map(rel => readDeclared(dir, rel)).filter((d): d is Declared => !!d?.name);
  if (declared.length === 0) {return null;}
  const folder = requirementName(basename(dir));
  const prefix = commonPrefix(declared.map(d => d.name));
  return declared.find(d => requirementName(d.name) === folder)
    ?? (declared.length === 1 ? declared[0] : declared.find(d => d.name === prefix))
    ?? null;
}

/** The uv workspace member that names a workspace whose root declares no
 *  package: the member {@link detectPythonProject} reads for the project's
 *  identity (one rule), with its manifest and runtime dependencies. Null for a
 *  root that is a package itself, or when no member is picked. */
export function mainUvMember(dir: string): { manifest: string; dependencies: ReadonlyMap<string, string> } | null {
  const pyText = readRepoFile(dir, 'pyproject.toml');
  const root = readDeclared(dir, '');
  if (pyText === null || !root || root.name) {return null;}
  const member = pickMember(dir, uvMembers(dir, readToml(pyText)));
  return member ? { manifest: member.manifest, dependencies: member.dependencies } : null;
}

/** The package manager a lockfile or tool table names, or ''. */
function packageManagerOf(dir: string, py: TomlTables | null): string {
  if (repoExists(dir, 'uv.lock') || (py !== null && tomlHas(py, 'tool.uv'))) {return 'uv';}
  if (repoExists(dir, 'poetry.lock') || (py !== null && tomlHas(py, 'tool.poetry'))) {return 'poetry';}
  if (repoExists(dir, 'pdm.lock') || (py !== null && tomlHas(py, 'tool.pdm'))) {return 'pdm';}
  if (repoExists(dir, 'Pipfile') || repoExists(dir, 'Pipfile.lock')) {return 'pipenv';}
  if (requirementFiles(dir, '').length > 0) {return 'pip';}
  return '';
}

/** The PEP 517 build backend's name (`hatchling.build` → hatchling), or ''. */
function buildBackendOf(py: TomlTables | null): string {
  const backend = py ? tomlString(py, 'build-system', 'build-backend') : null;
  if (!backend) {return '';}
  return BUILD_BACKENDS.find(([mod]) => backend === mod || backend.startsWith(`${mod}.`))?.[1] ?? backend.split('.')[0];
}

/** An app entry point: the repo runs something. At the root (manage.py,
 *  wsgi.py, asgi.py, a Procfile, app.py, main.py, server.py, __main__.py);
 *  in the package's own folder (`pkg/`, `src/pkg/`, `app/`, `src/`); or a
 *  Dockerfile whose CMD or ENTRYPOINT starts a server (uvicorn, gunicorn…).
 *  Other folders' files don't count: `tools/main.py` is not the project's. */
function appEntry(dir: string, name: string): string | null {
  return rootEntry(dir) ?? packageEntry(dir, name);
}

/** An app entry at the root, or a Dockerfile that starts a server. */
function rootEntry(dir: string): string | null {
  const direct = APP_ENTRIES.find(f => repoExists(dir, f));
  if (direct) {return direct;}
  const docker = readRepoFile(dir, 'Dockerfile') ?? '';
  return docker.split('\n').some(l => /^\s*(CMD|ENTRYPOINT)\b/.test(l) && SERVER_COMMANDS.test(l)) ? 'Dockerfile CMD' : null;
}

/** An app entry in the package's own folder (`pkg/`, `src/pkg/`, `app/`). */
function packageEntry(dir: string, name: string): string | null {
  const pkg = requirementName(name).replace(/-/g, '_');
  const folders = [pkg && pkg, pkg && `src/${pkg}`, 'app', 'src', 'src/app'].filter(Boolean);
  for (const sub of readRepoDir(dir, 'src') ?? []) {
    if (sub.isDirectory() && !sub.name.startsWith('.') && !folders.includes(`src/${sub.name}`)) {folders.push(`src/${sub.name}`);}
  }
  for (const folder of folders) {
    const f = PACKAGE_ENTRIES.find(e => repoExists(dir, `${folder}/${e}`));
    if (f) {return `${folder}/${f}`;}
  }
  return null;
}

/** Every framework or tool package faf knows by name — a repo whose own
 *  package is one of these is that framework's repo, a library (decision 7). */
const OWN_FRAMEWORK_NAMES = new Set([
  ...MCP_PACKAGES,
  ...SERVER_FRAMEWORKS.map(([p]) => p),
  ...CLI_FRAMEWORKS.map(([p]) => p),
]);

/* ─── classification ──────────────────────────────────────────────────── */

/** Classify the Python project in `dir`; null when the root holds no Python
 *  manifest. Not gated: callers that fill slots use {@link primaryPython}.
 *
 *  App evidence decides (decision, 2026-12-05): a framework dependency makes
 *  a backend (an MCP SDK dependency, an MCP server) only when the repo runs
 *  something — an app entry, a script, or no package of its own
 *  (requirements only). A package without one is a library built for it. */
export function detectPythonProject(dir: string): PythonProject | null {
  const pyText = readRepoFile(dir, 'pyproject.toml');
  const py = pyText === null ? null : readToml(pyText);
  const root = readDeclared(dir, '');
  if (!root) {return null;}

  const members = uvMembers(dir, py);
  // The root's own package names the project; a workspace root without one
  // is named by its main member (decision 3, 2026-12-04).
  const member = root.name ? null : pickMember(dir, members);
  const d = member ?? root;
  const deps = d.dependencies;
  const own = requirementName(d.name);
  const fileOf = (dep: string): string => deps.get(dep) ?? d.manifest;

  const ds = DS_PACKAGES.find(p => deps.has(p));
  // Beside data-science packages, a server that Jupyter itself pulls in
  // (tornado, in a frozen file) is not the project's framework
  const server = SERVER_FRAMEWORKS.find(([p]) => deps.has(p) && !(ds && DS_PULLED_FRAMEWORKS.has(p)));
  const classified = CLASSIFIER_FRAMEWORKS.find(([c]) => d.classifiers.some(x => x === c || x.startsWith(`${c} ::`)));
  const cliFw = CLI_FRAMEWORKS.find(([p]) => deps.has(p));
  const mcp = MCP_PACKAGES.find(p => deps.has(p));
  const entry = appEntry(dir, d.name);
  const runs = entry !== null || !d.isPackage;
  const manifest = d.manifest
    || ['pyproject.toml', 'setup.cfg', 'setup.py', 'Pipfile'].find(f => repoExists(dir, f))
    || (requirementFiles(dir, '')[0] ?? 'pyproject.toml');
  const builtFor = server?.[1] ?? classified?.[1] ?? '';

  let appType: PythonAppType | null = null;
  let framework = '';
  let found = '';
  // A framework's own repo: its own modules (fastapi/__main__.py, flask's
  // app.py) are the framework, not an app; only a root entry overrides
  if (own && OWN_FRAMEWORK_NAMES.has(own) && rootEntry(dir) === null) {
    appType = 'library';
    found = `${manifest} name ${d.name} (the package itself)`;
  } else if (ds && d.scripts.length === 0 && (entry === null || !server)) {
    // A data-science repo lists many packages (a frozen file lists every
    // one Jupyter pulls in, tornado and click among them): with no app
    // entry, or no web framework of its own, they say what it is.
    appType = 'data-science';
    found = `${fileOf(ds)} depends on ${ds}`;
  } else if (mcp && (d.scripts.length > 0 || runs)) {
    appType = 'mcp';
    found = `${fileOf(mcp)} depends on ${mcp} (Python MCP server)`;
  } else if (server && runs) {
    appType = 'backend';
    framework = server[1];
    found = `${fileOf(server[0])} depends on ${server[0]}${entry ? ` + ${entry}` : ''} (Python backend)`;
  } else if (entry === 'manage.py' && /\bdjango\b/i.test(readRepoFile(dir, 'manage.py') ?? '')) {
    appType = 'backend';
    framework = 'Django';
    found = 'manage.py (Django)';
  } else if (d.scripts.length > 0) {
    appType = 'cli';
    framework = cliFw?.[1] ?? '';
    found = `${manifest} scripts: ${d.scripts.slice(0, 3).join(', ')}`;
  } else if (cliFw && entry !== null) {
    // A CLI framework with an entry; in a frozen requirements file it may be
    // any tool's dependency, so a requirements-only repo needs the entry too
    appType = 'cli';
    framework = cliFw[1];
    found = `${fileOf(cliFw[0])} depends on ${cliFw[0]} (Python CLI)`;
  } else if (ds) {
    appType = 'data-science';
    found = `${fileOf(ds)} depends on ${ds}`;
  } else if (d.isPackage) {
    appType = 'library';
    framework = builtFor;
    found = builtFor
      ? `${manifest} declares package ${d.name || '(unnamed)'} for ${builtFor}, no app entry`
      : `${manifest} declares package ${d.name || '(unnamed)'}, no scripts`;
  }

  return {
    appType,
    found,
    manifest,
    fromMember: member !== null,
    name: d.name,
    description: d.description,
    descriptionFile: d.descriptionFile,
    requiresPython: d.requiresPython || root.requiresPython,
    packageManager: packageManagerOf(dir, py),
    buildBackend: buildBackendOf(py),
    framework,
    classifiers: d.classifiers,
    workspaceMembers: members,
    declares: root.isPackage || root.dependencies.size > 0 || members.length > 0,
    isPackage: d.isPackage || members.length > 0,
  };
}

/** A root package.json that is a JS project. It is tooling only when it
 *  holds nothing beyond a name, version, description, scripts and the
 *  repo's metadata (python-detection.json toolingPackageJsonKeys); any
 *  other field (`type`, `files`, `engines`, `main`, dependencies…) makes it
 *  a JS project. */
export function isJsProject(dir: string): boolean {
  const raw = readRepoFile(dir, 'package.json');
  if (raw === null) {return false;}
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    return Object.keys(p).some(k => !TOOLING_PACKAGE_KEYS.has(k));
  } catch {
    return true;
  }
}

/** Another stack's manifest at the root (Cargo.toml, go.mod, Gemfile, a
 *  .csproj, pom.xml…), or a JS project's package.json. */
export function otherStackAtRoot(dir: string): boolean {
  return OTHER_STACK_MANIFESTS.some(f => repoExists(dir, f))
    || listRootCsprojs(dir).length > 0
    || isJvmRoot(dir)
    || isJsProject(dir);
}

/** The Python project, when Python is the repo's own stack: a Python
 *  manifest at the root and no other stack's manifest beside it. Every
 *  Python-derived slot fill reads this, never detectPythonProject directly. */
export function primaryPython(dir: string): PythonProject | null {
  if (otherStackAtRoot(dir)) {return null;}
  const p = detectPythonProject(dir);
  if (!p?.declares) {return null;}
  // Beside any package.json, Python leads only when it declares a package
  // (pyproject, setup.*) or a workspace: a docs requirements.txt beside a
  // plain JS site leaves the site as it is
  if (repoExists(dir, 'package.json') && !p.isPackage) {return null;}
  return p;
}

/** The runtime as declared: `Python >=3.10`, or `Python` with no range. */
export function pythonRuntime(p: PythonProject): string {
  return p.requiresPython ? `Python ${p.requiresPython.replace(/\s+/g, '')}` : 'Python';
}

/** A workflow's jobs, each as its own text (comment lines dropped). A file
 *  without a `jobs:` map (GitLab CI) is one block. */
function workflowJobs(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter(l => !/^\s*#/.test(l)).map(l => l.replace(/\s#.*$/, ''));
  const start = lines.findIndex(l => /^jobs:\s*$/.test(l));
  if (start < 0) {return [lines.join('\n')];}
  const jobs: string[][] = [];
  let indent = -1;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) {break;}
    const lead = line.match(/^(\s*)\S/)?.[1].length ?? -1;
    if (lead < 0) {continue;}
    if (indent < 0) {indent = lead;}
    if (lead === indent) {jobs.push([]);}
    jobs[jobs.length - 1]?.push(line);
  }
  return jobs.map(j => j.join('\n'));
}

/** A job uploads to PyPI itself: a publish step that is not a dry run, and
 *  no TestPyPI or other index named as the target. */
function jobPublishesToPypi(job: string): boolean {
  // One shell command per segment: continuation lines joined, then split at
  // `&&`, `||`, `;` and `|`, so `pip install -r … && twine upload` reads
  // the upload alone, and an echo only hides what it prints
  const commands = job.replace(/\\\n\s*/g, ' ').split('\n').flatMap(l => l.split(/&&|\|\||;|\|/));
  const steps = commands.filter(c => PYPI_PUBLISH.some(s => c.includes(s)) && !/--dry-run\b/.test(c) && !/^\s*(-\s*)?(run:\s*)?["']?\s*(echo|printf)\b/.test(c));
  if (steps.length === 0) {return false;}
  if (/test\.pypi\.org|testpypi/i.test(job)) {return false;}
  // The index a step names: a URL (`repository-url:`, `--repository-url`,
  // `--publish-url`) or a configured name (`--repository corp`)
  const urls = [...job.matchAll(/(?:repository[-_]url|--repository-url|--publish-url)(?:\s*[:=]\s*|\s+)["']?([^\s"']+)/gi)].map(m => m[1]);
  // Named indexes on the publish command itself (`twine upload -r corp`, `uv publish --index corp`)
  const named = steps.flatMap(l => [...l.matchAll(/(?:--repository|\s-r|--index)(?:\s+|=)["']?([\w.-]+)/g)].map(m => m[1]));
  return urls.every(u => /^https?:\/\/upload\.pypi\.org\b/.test(u)) && named.every(n => n.toLowerCase() === 'pypi');
}

/** A workflow publishes to PyPI (decision 1: a published package's hosting
 *  is its registry), judged job by job: TestPyPI jobs, dry runs and private
 *  indexes don't count. */
export function publishesToPypi(dir: string): boolean {
  const texts: string[] = [];
  for (const e of readRepoDir(dir, '.github/workflows') ?? []) {
    if (/\.ya?ml$/.test(e.name)) {texts.push(readRepoFile(dir, join('.github/workflows', e.name)) ?? '');}
  }
  texts.push(readRepoFile(dir, '.gitlab-ci.yml') ?? '');
  return texts.some(text => workflowJobs(text).some(jobPublishesToPypi));
}

/** The values of the classifiers under `prefix`, `Intended Audience` →
 *  `Developers`; for a Development Status, the words after the number. */
export function classifierValues(p: PythonProject, prefix: string): string[] {
  return p.classifiers
    .filter(c => c.startsWith(`${prefix} :: `))
    .map(c => c.slice(prefix.length + 4).replace(/^\d+\s*-\s*/, '').replace(/ :: /g, ' › ').trim())
    .filter(Boolean);
}
