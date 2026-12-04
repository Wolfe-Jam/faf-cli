import { basename, join } from "path";
import { readRepoDir, readRepoFile, repoExists } from "../core/safe-write.js";
import { commonPrefix, expandMember } from "./cargo.js";
import {
  readToml,
  tomlKeys,
  tomlString,
  tomlStrings,
  type TomlTables,
} from "./toml-lite.js";
import spec from "./python-detection.json";

/**
 * Python detection — CONTENT-AWARE, from what the repo declares.
 *
 * A pyproject.toml or requirements.txt alone does not say "library" or
 * "backend". We read the manifests a Python project declares itself in —
 * pyproject.toml (`[project]`, PEP 621; `[tool.poetry]`), setup.cfg, setup.py
 * (as text, never run), requirements*.txt and Pipfile — and branch on what
 * they state: the package's own name, its scripts, its dependencies and its
 * trove classifiers.
 *
 * The same composition as go.ts / ruby.ts: knowledge in
 * python-detection.json, logic here. The scanner, stack.ts, suggest.ts and
 * Turbo-Cat all read detectPythonProject, so they agree by construction.
 */

export type PythonAppType =
  "mcp" | "backend" | "cli" | "data-science" | "library";

export interface PythonProject {
  /** faf app_type, or null when the manifests classify nothing (a bare
   *  requirements.txt, a pyproject.toml holding only tool settings). */
  appType: PythonAppType | null;
  /** Rationale for the `# found:` comment ('' when appType is null). */
  found: string;
  /** The file that declares the project (`pyproject.toml`, `pkg/pyproject.toml`). */
  manifest: string;
  /** The package's declared name, or ''. */
  name: string;
  /** Its declared one-line description, or ''. */
  description: string;
  /** `requires-python` (or Poetry's / Pipfile's python), as written, or ''. */
  requiresPython: string;
  /** uv · poetry · pdm · pipenv · pip, from a lockfile or tool table, or ''. */
  packageManager: string;
  /** The PEP 517 build backend (hatchling, setuptools, maturin…), or ''. */
  buildBackend: string;
  /** The web or CLI framework the project is built on, or ''. */
  framework: string;
  /** Trove classifiers, as written. */
  classifiers: string[];
  /** uv workspace members (folders), as found. */
  workspaceMembers: string[];
}

const MCP_PACKAGES = spec.mcpPackages as string[];
const SERVER_FRAMEWORKS = spec.serverFrameworks as Array<[string, string]>;
const CLI_FRAMEWORKS = spec.cliFrameworks as Array<[string, string]>;
const DS_PACKAGES = spec.dataSciencePackages as string[];
const CLASSIFIER_FRAMEWORKS = spec.classifierFrameworks as Array<
  [string, string]
>;
const BUILD_BACKENDS = spec.buildBackends as Array<[string, string]>;
const PYPI_PUBLISH = spec.pypiPublish as string[];

/** A requirement's distribution name, PEP 503-normalised
 *  (`FastAPI[standard]>=0.110 ; python_version>"3.9"` → `fastapi`). */
export function requirementName(req: string): string {
  const m = req.trim().match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
  return m ? m[1].toLowerCase().replace(/[-_.]+/g, "-") : "";
}

/** One package's declared facts, read from its manifests in `rel`. */
interface Declared {
  manifest: string;
  name: string;
  description: string;
  requiresPython: string;
  dependencies: string[];
  scripts: string[];
  classifiers: string[];
  /** The repo declares a package at all ([project], [tool.poetry], setup.*). */
  isPackage: boolean;
}

/** An INI section's `key = value` lines; a value may continue on indented lines. */
function iniSection(content: string, section: string): Map<string, string> {
  const out = new Map<string, string>();
  let inSection = false;
  let key: string | null = null;
  for (const raw of content.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*[#;]/.test(raw)) {
      continue;
    }
    const header = raw.match(/^\[([^\]]+)\]\s*$/);
    if (header) {
      inSection = header[1].trim() === section;
      key = null;
      continue;
    }
    if (!inSection) {
      continue;
    }
    if (/^\s+\S/.test(raw) && key) {
      out.set(key, `${out.get(key) ?? ""}\n${raw.trim()}`);
      continue;
    }
    const kv = raw.match(/^([A-Za-z0-9_.-]+)\s*[=:]\s*(.*)$/);
    if (kv) {
      key = kv[1];
      out.set(key, kv[2].trim());
    }
  }
  return out;
}

/** The lines of an INI multi-line value, without blanks. */
function iniList(value: string | undefined): string[] {
  return (value ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** A literal string keyword argument in setup.py: `name="acme"`. */
function setupPyString(body: string, kw: string): string {
  const m = body.match(
    new RegExp(`\\b${kw}\\s*=\\s*(?:"([^"\\n]*)"|'([^'\\n]*)')`),
  );
  return m ? (m[1] ?? m[2]) : "";
}

/** The literal strings of a list keyword argument in setup.py. */
function setupPyList(body: string, kw: string): string[] {
  const m = body.match(new RegExp(`\\b${kw}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  return m
    ? [...m[1].matchAll(/"([^"\n]*)"|'([^'\n]*)'/g)].map((x) => x[1] ?? x[2])
    : [];
}

/** Requirement files that describe what the project runs on: requirements.txt
 *  and requirements/*.txt, without the dev, test, docs, lint and CI sets. */
function requirementFiles(dir: string, rel: string): string[] {
  const files: string[] = [];
  const at = (f: string): string => (rel ? `${rel}/${f}` : f);
  if (repoExists(dir, at("requirements.txt"))) {
    files.push(at("requirements.txt"));
  }
  for (const e of readRepoDir(dir, at("requirements")) ?? []) {
    if (e.name.endsWith(".txt") && !/dev|test|doc|lint|ci|type/i.test(e.name)) {
      files.push(at(`requirements/${e.name}`));
    }
  }
  return files;
}

/** The requirement names in a requirements file (options, includes and URLs skipped). */
function requirementsIn(dir: string, file: string): string[] {
  return (readRepoFile(dir, file) ?? "")
    .split("\n")
    .map((l) => l.replace(/\s#.*$|^#.*$/, "").trim())
    .filter((l) => l && !l.startsWith("-") && !/^[a-z+]+:\/\//i.test(l))
    .map(requirementName)
    .filter(Boolean);
}

/** What the manifests in `rel` declare. Precedence: pyproject.toml `[project]`,
 *  then `[tool.poetry]`, then setup.cfg, then setup.py. */
function readDeclared(dir: string, rel: string): Declared | null {
  const at = (f: string): string => (rel ? `${rel}/${f}` : f);
  const pyText = readRepoFile(dir, at("pyproject.toml"));
  const py: TomlTables | null = pyText === null ? null : readToml(pyText);
  const cfgText = readRepoFile(dir, at("setup.cfg"));
  const setupPy = readRepoFile(dir, at("setup.py"));
  const pipfileText = readRepoFile(dir, at("Pipfile"));
  const pipfile = pipfileText === null ? null : readToml(pipfileText);
  const reqFiles = requirementFiles(dir, rel);
  if (
    !py &&
    cfgText === null &&
    setupPy === null &&
    !pipfile &&
    reqFiles.length === 0
  ) {
    return null;
  }

  const d: Declared = {
    manifest: "",
    name: "",
    description: "",
    requiresPython: "",
    dependencies: [],
    scripts: [],
    classifiers: [],
    isPackage: false,
  };
  const take = (manifest: string, name: string, description: string): void => {
    if (!d.name && name) {
      d.name = name;
      d.manifest = manifest;
    }
    if (!d.description && description) {
      d.description = description;
    }
  };

  if (py) {
    if (py.has("project")) {
      d.isPackage = true;
      take(
        at("pyproject.toml"),
        tomlString(py, "project", "name") ?? "",
        tomlString(py, "project", "description") ?? "",
      );
      d.requiresPython ||= tomlString(py, "project", "requires-python") ?? "";
      d.dependencies.push(
        ...tomlStrings(py, "project", "dependencies").map(requirementName),
      );
      d.scripts.push(
        ...tomlKeys(py, "project.scripts"),
        ...tomlKeys(py, "project.gui-scripts"),
      );
      d.classifiers.push(...tomlStrings(py, "project", "classifiers"));
    }
    if (py.has("tool.poetry")) {
      d.isPackage = true;
      take(
        at("pyproject.toml"),
        tomlString(py, "tool.poetry", "name") ?? "",
        tomlString(py, "tool.poetry", "description") ?? "",
      );
      d.requiresPython ||=
        tomlString(py, "tool.poetry.dependencies", "python") ?? "";
      d.dependencies.push(
        ...tomlKeys(py, "tool.poetry.dependencies")
          .filter((k) => k !== "python")
          .map(requirementName),
      );
      d.scripts.push(...tomlKeys(py, "tool.poetry.scripts"));
      d.classifiers.push(...tomlStrings(py, "tool.poetry", "classifiers"));
    }
  }
  if (cfgText !== null) {
    const meta = iniSection(cfgText, "metadata");
    const options = iniSection(cfgText, "options");
    if (meta.size || options.size) {
      d.isPackage = true;
    }
    take(
      at("setup.cfg"),
      meta.get("name") ?? "",
      meta.get("description") ?? "",
    );
    d.requiresPython ||= options.get("python_requires") ?? "";
    d.dependencies.push(
      ...iniList(options.get("install_requires")).map(requirementName),
    );
    d.scripts.push(
      ...iniList(
        iniSection(cfgText, "options.entry_points").get("console_scripts"),
      ).map((l) => l.split("=")[0].trim()),
    );
    d.classifiers.push(...iniList(meta.get("classifiers")));
  }
  if (setupPy !== null) {
    d.isPackage = true;
    take(
      at("setup.py"),
      setupPyString(setupPy, "name"),
      setupPyString(setupPy, "description"),
    );
    d.requiresPython ||= setupPyString(setupPy, "python_requires");
    d.dependencies.push(
      ...setupPyList(setupPy, "install_requires").map(requirementName),
    );
    if (/console_scripts/.test(setupPy)) {
      d.scripts.push(
        ...setupPyList(setupPy, "console_scripts").map((l) =>
          l.split("=")[0].trim(),
        ),
      );
    }
    d.classifiers.push(...setupPyList(setupPy, "classifiers"));
  }
  if (pipfile) {
    d.dependencies.push(...tomlKeys(pipfile, "packages").map(requirementName));
    d.requiresPython ||=
      tomlString(pipfile, "requires", "python_version") ?? "";
  }
  for (const f of reqFiles) {
    d.dependencies.push(...requirementsIn(dir, f));
  }
  d.dependencies = [...new Set(d.dependencies.filter(Boolean))];
  d.scripts = [...new Set(d.scripts.filter(Boolean))];
  d.classifiers = [...new Set(d.classifiers)];
  return d;
}

/** The uv workspace members of the root pyproject.toml that declare a package. */
function uvMembers(dir: string, py: TomlTables | null): string[] {
  if (!py) {
    return [];
  }
  const exclude = new Set(tomlStrings(py, "tool.uv.workspace", "exclude"));
  return tomlStrings(py, "tool.uv.workspace", "members")
    .flatMap((p) => expandMember(dir, p))
    .filter(
      (rel) => !exclude.has(rel) && repoExists(dir, `${rel}/pyproject.toml`),
    );
}

/** The member that names a workspace whose root declares no package: the one
 *  named like the folder, else the only one, else the common-prefix one. */
function pickMember(dir: string, members: string[]): Declared | null {
  const declared = members
    .map((rel) => readDeclared(dir, rel))
    .filter((d): d is Declared => !!d?.name);
  if (declared.length === 0) {
    return null;
  }
  const folder = basename(dir).toLowerCase();
  const prefix = commonPrefix(declared.map((d) => d.name));
  return (
    declared.find((d) => requirementName(d.name) === requirementName(folder)) ??
    (declared.length === 1
      ? declared[0]
      : declared.find((d) => d.name === prefix)) ??
    null
  );
}

/** The package manager a lockfile or tool table names, or ''. */
function packageManagerOf(dir: string, py: TomlTables | null): string {
  if (
    repoExists(dir, "uv.lock") ||
    py?.has("tool.uv") ||
    [...(py?.keys() ?? [])].some((t) => t.startsWith("tool.uv."))
  ) {
    return "uv";
  }
  if (repoExists(dir, "poetry.lock") || py?.has("tool.poetry")) {
    return "poetry";
  }
  if (repoExists(dir, "pdm.lock") || py?.has("tool.pdm")) {
    return "pdm";
  }
  if (repoExists(dir, "Pipfile") || repoExists(dir, "Pipfile.lock")) {
    return "pipenv";
  }
  if (requirementFiles(dir, "").length > 0) {
    return "pip";
  }
  return "";
}

/** The PEP 517 build backend's name (`hatchling.build` → hatchling), or ''. */
function buildBackendOf(py: TomlTables | null): string {
  const backend = py ? tomlString(py, "build-system", "build-backend") : null;
  if (!backend) {
    return "";
  }
  return (
    BUILD_BACKENDS.find(
      ([mod]) => backend === mod || backend.startsWith(`${mod}.`),
    )?.[1] ?? backend.split(".")[0]
  );
}

/** Every framework or tool package faf knows by name — a repo whose own
 *  package is one of these is that framework's repo, a library. */
const OWN_FRAMEWORK_NAMES = new Set([
  ...MCP_PACKAGES,
  ...SERVER_FRAMEWORKS.map(([p]) => p),
  ...CLI_FRAMEWORKS.map(([p]) => p),
  ...DS_PACKAGES,
]);

/** Classify the Python project in `dir`; null when the repo declares no
 *  Python manifest at its root. */
export function detectPythonProject(dir: string): PythonProject | null {
  const pyText = readRepoFile(dir, "pyproject.toml");
  const py = pyText === null ? null : readToml(pyText);
  const root = readDeclared(dir, "");
  if (!root) {
    return null;
  }

  const members = uvMembers(dir, py);
  // The root's own package names the project; a workspace root without one
  // is named by its main member (decision 3, 2026-12-04).
  const d = root.name ? root : (pickMember(dir, members) ?? root);
  const deps = new Set(d.dependencies);
  const own = requirementName(d.name);

  const server = SERVER_FRAMEWORKS.find(([p]) => deps.has(p));
  const classified = CLASSIFIER_FRAMEWORKS.find(([c]) =>
    d.classifiers.some((x) => x === c || x.startsWith(`${c} ::`)),
  );
  const cliFw = CLI_FRAMEWORKS.find(([p]) => deps.has(p));
  const mcp = MCP_PACKAGES.find((p) => deps.has(p));
  const ds = DS_PACKAGES.find((p) => deps.has(p));
  // The file that declares the package; else the first Python manifest present
  const manifest =
    d.manifest ||
    ["pyproject.toml", "setup.cfg", "setup.py", "Pipfile"].find((f) =>
      repoExists(dir, f),
    ) ||
    (requirementFiles(dir, "")[0] ?? "pyproject.toml");

  let appType: PythonAppType | null = null;
  let framework = "";
  let found = "";
  if (own && OWN_FRAMEWORK_NAMES.has(own)) {
    appType = "library";
    found = `${manifest} name ${d.name} (the package itself)`;
  } else if (mcp) {
    appType = "mcp";
    found = `${manifest} depends on ${mcp} (Python MCP server)`;
  } else if (server || classified || repoExists(dir, "manage.py")) {
    appType = "backend";
    framework = server?.[1] ?? classified?.[1] ?? "Django";
    found = server
      ? `${manifest} depends on ${server[0]} (Python backend)`
      : classified
        ? `${manifest} classifier ${classified[0]}`
        : "manage.py (Django)";
  } else if (d.scripts.length > 0) {
    appType = "cli";
    framework = cliFw?.[1] ?? "";
    found = `${manifest} scripts: ${d.scripts.slice(0, 3).join(", ")}`;
  } else if (cliFw) {
    appType = "cli";
    framework = cliFw[1];
    found = `${manifest} depends on ${cliFw[0]} (Python CLI)`;
  } else if (ds) {
    appType = "data-science";
    found = `${manifest} depends on ${ds}`;
  } else if (d.isPackage) {
    appType = "library";
    found = `${manifest} declares package ${d.name || "(unnamed)"}, no scripts`;
  }

  return {
    appType,
    found,
    manifest,
    name: d.name,
    description: d.description,
    requiresPython: d.requiresPython || root.requiresPython,
    packageManager: packageManagerOf(dir, py),
    buildBackend: buildBackendOf(py),
    framework,
    classifiers: d.classifiers,
    workspaceMembers: members,
  };
}

/** The runtime as declared: `Python >=3.10`, or `Python` with no range. */
export function pythonRuntime(p: PythonProject): string {
  return p.requiresPython
    ? `Python ${p.requiresPython.replace(/\s+/g, "")}`
    : "Python";
}

/** The release workflow publishes to PyPI (decision 1: a published
 *  package's hosting is its registry). */
export function publishesToPypi(dir: string): boolean {
  const texts: string[] = [];
  for (const e of readRepoDir(dir, ".github/workflows") ?? []) {
    if (/\.ya?ml$/.test(e.name)) {
      texts.push(readRepoFile(dir, join(".github/workflows", e.name)) ?? "");
    }
  }
  texts.push(readRepoFile(dir, ".gitlab-ci.yml") ?? "");
  return texts.some((t) => PYPI_PUBLISH.some((s) => t.includes(s)));
}

/** The values of the classifiers under `prefix`, `Intended Audience` →
 *  `Developers`; for a Development Status, the words after the number. */
export function classifierValues(p: PythonProject, prefix: string): string[] {
  return p.classifiers
    .filter((c) => c.startsWith(`${prefix} :: `))
    .map((c) =>
      c
        .slice(prefix.length + 4)
        .replace(/^\d+\s*-\s*/, "")
        .replace(/ :: /g, " › ")
        .trim(),
    )
    .filter(Boolean);
}
