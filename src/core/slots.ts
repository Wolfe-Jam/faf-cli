import type { SlotDef, SlotCategory } from './types.js';

/** All 33 Mk4 canonical slots */
export const SLOTS: SlotDef[] = [
  // Project Meta (3)
  { index: 1, path: 'project.name', label: 'Name', description: 'Project name', category: 'project' },
  { index: 2, path: 'project.goal', label: 'Goal', description: 'Goal (use case)', category: 'project' },
  { index: 3, path: 'project.main_language', label: 'Language', description: 'Primary language', category: 'project' },

  // Human Context (6)
  { index: 4, path: 'human_context.who', label: 'Who', description: 'Who is this for?', category: 'human' },
  { index: 5, path: 'human_context.what', label: 'What', description: 'What is it', category: 'human' },
  { index: 6, path: 'human_context.why', label: 'Why', description: 'Why does it exist', category: 'human' },
  { index: 7, path: 'human_context.where', label: 'Where', description: 'Where does it run', category: 'human' },
  { index: 8, path: 'human_context.when', label: 'When', description: 'The stage it is at, and since when', category: 'human' },
  { index: 9, path: 'human_context.how', label: 'How', description: 'How it works', category: 'human' },

  // Frontend Stack (4)
  { index: 10, path: 'stack.frontend',         canonical: 'stack.framework', label: 'Framework',  description: 'Framework (React, Svelte, etc.)', category: 'frontend' },
  { index: 11, path: 'stack.css_framework',    canonical: 'stack.css',       label: 'CSS',        description: 'CSS framework',                   category: 'frontend' },
  { index: 12, path: 'stack.ui_library',                                     label: 'UI Library', description: 'UI component library',            category: 'frontend' },
  { index: 13, path: 'stack.state_management', canonical: 'stack.state',     label: 'State',      description: 'State management',                category: 'frontend' },

  // Backend Stack (5)
  { index: 14, path: 'stack.backend',                                        label: 'Backend',    description: 'Backend framework',                 category: 'backend' },
  { index: 15, path: 'stack.api_type',         canonical: 'stack.api',       label: 'API',        description: 'API style (REST, GraphQL, etc.)',   category: 'backend' },
  { index: 16, path: 'stack.runtime',                                        label: 'Runtime',    description: 'Runtime (Node, Bun, Python, etc.)', category: 'backend' },
  { index: 17, path: 'stack.database',         canonical: 'stack.db',        label: 'Database',   description: 'Database',                          category: 'backend' },
  { index: 18, path: 'stack.connection',                                     label: 'Connection', description: 'Connection method (Prisma, etc.)',  category: 'backend' },

  // Universal Stack (3)
  { index: 19, path: 'stack.hosting', label: 'Hosting', description: 'Hosting platform', category: 'universal' },
  { index: 20, path: 'stack.build', label: 'Build', description: 'Build tool', category: 'universal' },
  { index: 21, path: 'stack.cicd', label: 'CI/CD', description: 'CI/CD', category: 'universal' },

  // Enterprise Infra (5)
  { index: 22, path: 'stack.monorepo_tool',                                  label: 'Monorepo',        description: 'Monorepo tool',     category: 'enterprise_infra' },
  { index: 23, path: 'stack.package_manager',  canonical: 'stack.pkg_manager', label: 'Package Manager', description: 'Package manager', category: 'enterprise_infra' },
  { index: 24, path: 'stack.workspaces', label: 'Workspaces', description: 'Workspace configuration', category: 'enterprise_infra' },
  { index: 25, path: 'monorepo.packages_count', label: 'Packages', description: 'Number of packages', category: 'enterprise_infra' },
  { index: 26, path: 'monorepo.build_orchestrator', label: 'Build Orchestrator', description: 'Build orchestration tool', category: 'enterprise_infra' },

  // Enterprise App (4)
  { index: 27, path: 'stack.admin', label: 'Admin', description: 'Admin panel', category: 'enterprise_app' },
  { index: 28, path: 'stack.cache', label: 'Cache', description: 'Caching layer', category: 'enterprise_app' },
  { index: 29, path: 'stack.search', label: 'Search', description: 'Search engine', category: 'enterprise_app' },
  { index: 30, path: 'stack.storage', label: 'Storage', description: 'Object storage', category: 'enterprise_app' },

  // Enterprise Ops (3)
  { index: 31, path: 'monorepo.versioning_strategy', label: 'Versioning', description: 'Version strategy', category: 'enterprise_ops' },
  { index: 32, path: 'monorepo.shared_configs', label: 'Shared Configs', description: 'Shared configs', category: 'enterprise_ops' },
  { index: 33, path: 'monorepo.remote_cache', label: 'Remote Cache', description: 'Remote build cache', category: 'enterprise_ops' },
];

/** Slot lookup by path — dual-keyed (current on-wire `path` AND Mk4 `canonical`
 *  where defined) so callers can look up by either name. See issue #66. */
export const SLOT_BY_PATH = new Map<string, SlotDef>(
  SLOTS.flatMap(s => s.canonical ? [[s.path, s], [s.canonical, s]] : [[s.path, s]])
);

/** Mk4 canonical → current on-wire path. Used by read helpers to resolve
 *  a canonical name back to the path that read/write/kernel actually uses
 *  today. Empty for slots whose path is already canonical. */
export const CANONICAL_TO_CURRENT: ReadonlyMap<string, string> = new Map(
  SLOTS.filter(s => s.canonical).map(s => [s.canonical as string, s.path])
);

/** Current on-wire path → Mk4 canonical. Used by display helpers when the
 *  UI wants to surface the forward-spec name. */
export const CURRENT_TO_CANONICAL: ReadonlyMap<string, string> = new Map(
  SLOTS.filter(s => s.canonical).map(s => [s.path, s.canonical as string])
);

/** Resolve any path (legacy or canonical) to the slot definition. */
export function getSlotByAnyPath(path: string): SlotDef | undefined {
  return SLOT_BY_PATH.get(path);
}

/** Read a value from a .faf data object, checking both the slot's current
 *  `path` and its Mk4 `canonical` (if defined). Returns the first non-undefined
 *  value. Lets the cli read .faf files that contain either legacy or canonical
 *  keys without forcing a migration. */
export function readSlotValue(
  data: Record<string, unknown>,
  slot: SlotDef
): unknown {
  const tryPath = (p: string): unknown => {
    const parts = p.split('.');
    let cur: unknown = data;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[part];
      } else {
        return undefined;
      }
    }
    return cur;
  };
  const primary = tryPath(slot.path);
  if (primary !== undefined) {return primary;}
  if (slot.canonical) {return tryPath(slot.canonical);}
  return undefined;
}

/** Slots grouped by category */
export function slotsByCategory(category: SlotCategory): SlotDef[] {
  return SLOTS.filter(s => s.category === category);
}

/** Base-tier slots (1-21) — the slots faf-cli fills; the other 12 are `slotignored` */
export const BASE_SLOTS = SLOTS.filter(s => s.index <= 21);

/** Enterprise-tier slots (1-33) — used by score_faf_enterprise */
export const ENTERPRISE_SLOTS = SLOTS;

/** Placeholder values treated as Empty */
export const PLACEHOLDERS = new Set([
  'describe your project goal',
  'development teams',
  'cloud platform',
  'null',
  'none',
  'unknown',
  'tbd',
  'todo',
  'n/a',
  'not applicable',
]);

/** `None`, `N/A`, `not applicable` (any case):
 *  a typed none — counts as an empty slot. It scores 0 until filled; faf auto
 *  fills a tech slot from a repo fact and otherwise keeps the words as typed.
 *  Only in a tech slot the app-type leaves out does faf auto write
 *  `slotignored` over them — the app-type's decision, never the words'. */
export const EXPLICIT_NONE: ReadonlySet<string> = new Set(['none', 'n/a', 'not applicable']);

/** The value that marks a slot as not required and not scored (the What-Not).
 *  It comes only from the app-type; a typed word never means it. */
export const SLOTIGNORED = 'slotignored';

/** True for a typed none — counts as an empty slot: `None`, `N/A`,
 *  `not applicable`, `none` (any case, any padding). */
export function isExplicitNone(value: unknown): boolean {
  return typeof value === 'string' && EXPLICIT_NONE.has(value.trim().toLowerCase());
}

/** True for words typed into a slot that do not fill it: a typed none
 *  (`None`, `N/A`, `not applicable`) or any other placeholder word
 *  (`unknown`, `null` written as a string, …), any case, any padding. Like a
 *  typed none, they count as an empty slot, and faf keeps them as typed until
 *  a repo fact fills a tech slot (or, in a tech slot the app-type leaves out,
 *  `faf auto` marks it `slotignored`). An empty value (`''`, YAML null) is
 *  not typed words. */
export function isTypedWords(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '' && isPlaceholder(value);
}

/** Check if a value is a placeholder (empty) */
export function isPlaceholder(value: unknown): boolean {
  if (value === null || value === undefined || value === '') {return true;}
  if (typeof value === 'string') {
    return PLACEHOLDERS.has(value.toLowerCase().trim());
  }
  if (Array.isArray(value) && value.length === 0) {return true;}
  if (typeof value === 'object' && Object.keys(value as object).length === 0) {return true;}
  return false;
}

/** The `# found:` note older faf-cli wrote on `library` when no type
 *  matched (it writes `base` now). Kept so those files read as before: a
 *  type carrying it is not a fact about the repo, so `faf auto` writes no
 *  `slotignored` over typed words on it, and `faf score` promises none.
 *  The text is the old note, word for word. */
export const NO_CLASSIFYING_SIGNALS = 'no classifying signals — fallback';

/** The stack slots whose fact makes a repo with no named type `custom`
 *  rather than `base`: the frontend and backend slots, but not runtime,
 *  which follows from the language. */
export const CUSTOM_SIGNALS = {
  frontend: ['frontend', 'css_framework', 'ui_library', 'state_management'],
  backend: ['backend', 'api_type', 'database', 'connection'],
} as const;

/** The named type nearest a `custom` repo, from its stack facts (field →
 *  value, '' for none): `backend` (backend facts only), `frontend` (frontend
 *  facts only), `fullstack` (both), or null when it shows neither, so it is
 *  `base`. Read by the slot paths' last part. */
export function closestType(facts: Record<string, string>): 'backend' | 'frontend' | 'fullstack' | null {
  const shows = (fields: readonly string[]): boolean => fields.some(f => isRealValue(facts[f]));
  const front = shows(CUSTOM_SIGNALS.frontend);
  const back = shows(CUSTOM_SIGNALS.backend);
  return front && back ? 'fullstack' : front ? 'frontend' : back ? 'backend' : null;
}

/** A value the repo verified: not empty, not a placeholder or typed words,
 *  not `slotignored`. */
function isRealValue(v: unknown): boolean {
  return typeof v === 'string' && v.trim() !== '' && v.trim() !== SLOTIGNORED && !isPlaceholder(v) && !isTypedWords(v);
}

/** The slots a type leaves out although their categories are active.
 *  - `framework`: framework source code has no CSS framework, UI library,
 *    database, connection or hosting of its own.
 *  - `mcp-stateless`: an MCP server with no database driver has no database
 *    or connection to name: 17 - 2 = 15. */
export const APP_TYPE_LEAVES_OUT: Readonly<Record<string, ReadonlySet<string>>> = {
  framework: new Set(['stack.css_framework', 'stack.ui_library', 'stack.database', 'stack.connection', 'stack.hosting']),
  'mcp-stateless': new Set(['stack.database', 'stack.connection']),
  // jira: a Jira project with no code; its language comes from the linked repo's own .faf
  jira: new Set(['project.main_language']),
};

/** The MCP server types. `mcp` is the general one; `faf auto` narrows it to
 *  `mcp-database` (a database driver in the manifest) or `mcp-stateless` (the
 *  manifest names none) from the repo's facts. */
export const MCP_TYPES: ReadonlySet<string> = new Set(['mcp', 'mcp-stateless', 'mcp-database']);

/** The slots a type uses although their categories are not active. Both
 *  skills types name their framework (the skills format they ship: Agent
 *  Skills, a Claude Code plugin): `skills` 9 + 1 = 10. A `skills-plugin`
 *  also names its runtime (what runs its build and scripts): 12 + 2 = 14. */
export const APP_TYPE_ADDS: Readonly<Record<string, ReadonlySet<string>>> = {
  skills: new Set(['stack.frontend']),
  'skills-plugin': new Set(['stack.frontend', 'stack.runtime']),
  // agent-plugin (#262): the format it ships (Agent Plugins) and where it
  // ships. Nothing is built, so no build, runtime or CI: 9 + 2 = 11.
  'agent-plugin': new Set(['stack.frontend', 'stack.hosting']),
};

/** The types whose slots beyond the 12 every app uses (name, goal,
 *  language, the six W's, build, CI, hosting) the type decides from the
 *  file, not from a fixed list: a slot is on unless the file marks it
 *  `slotignored`. `slotignored` still comes only from the app type (#336);
 *  faf applies the type's rule.
 *  - `custom`: a repo no named type matches, with frontend or backend facts.
 *    It covers the 21 free slots: the 12, and each of the other 9 where the
 *    repo verifies a fact. The 12 Advanced slots are not part of the type:
 *    it leaves them out (`slotignored`), as any type leaves out a category.
 *    A repo that needs them is `complex`.
 *  - `complex`: fafb's name for a repo that needs Advanced slots its type
 *    doesn't have. faf-cli knows the name and leaves those slots as fafb
 *    wrote them.
 *  `faf auto` and `faf edit` never open or close one of these slots. They
 *  fill an empty on slot from the repo's facts, except complex's Advanced
 *  slots, which they leave exactly as written. In a custom file, a slot the
 *  file doesn't hold is on only when the repo verifies a fact for it. */
export const FILE_DECIDES_TYPES: ReadonlySet<string> = new Set(['custom', 'complex']);

/** Whether a `type` file decides `slot` itself: a FILE_DECIDES_TYPES type,
 *  a slot beyond its 12, and not an Advanced slot of `custom` (custom leaves
 *  those out). */
export function fileDecidesSlot(type: unknown, slot: SlotDef): boolean {
  if (typeof type !== 'string' || !FILE_DECIDES_TYPES.has(type) || appTypeUsesSlot(type, slot) !== false) {return false;}
  return !(type === 'custom' && slot.category.startsWith('enterprise'));
}

/** Whether `slot` is on in a file of a FILE_DECIDES_TYPES type: none of the
 *  slot's names the file holds says `slotignored`. A slot the file doesn't
 *  hold is on (the scorer counts it, empty). */
function onInFile(data: Record<string, unknown>, slot: SlotDef): boolean {
  const names = slot.canonical ? [slot.path, slot.canonical] : [slot.path];
  return !names.some(name => {
    const [section, field] = name.split('.');
    const s = data[section];
    const value = s !== null && typeof s === 'object' && !Array.isArray(s) ? (s as Record<string, unknown>)[field] : undefined;
    return typeof value === 'string' && value.trim() === SLOTIGNORED;
  });
}

/** Whether the file `data` uses `slot`, by its own `project.type`: the
 *  type's rule (appTypeUsesSlot), except that in a FILE_DECIDES_TYPES file a
 *  slot beyond the type's 12 is on unless the file marks it `slotignored`.
 *  `null` when the file's type is not one faf knows. */
export function fileUsesSlot(data: Record<string, unknown>, slot: SlotDef): boolean | null {
  const project = data.project;
  const type = project !== null && typeof project === 'object' && !Array.isArray(project) ? (project as Record<string, unknown>).type : undefined;
  if (fileDecidesSlot(type, slot)) {return onInFile(data, slot);}
  return appTypeUsesSlot(type, slot);
}

/** Whether the app-type `type` uses `slot` — the one rule for which slots
 *  count: the type's active categories, plus the slots it adds, less the
 *  slots it leaves out (APP_TYPE_LEAVES_OUT). `null` when `type` is not an
 *  app-type faf knows (then faf cannot tell, and decides nothing from it). */
export function appTypeUsesSlot(type: unknown, slot: SlotDef): boolean | null {
  if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(APP_TYPE_CATEGORIES, type)) {return null;}
  if (APP_TYPE_ADDS[type]?.has(slot.path)) {return true;}
  if (!APP_TYPE_CATEGORIES[type].includes(slot.category)) {return false;}
  return !APP_TYPE_LEAVES_OUT[type]?.has(slot.path);
}

/** App-type to active category mapping. The canonical type ladder —
 *  detectable apps + `encyclopedia` (curated knowledge) + `intent` (seed)
 *  + `jira` (a Jira project with no code).
 *  About is NOT an app_type — it is a repo role (`about.represents`).
 *  (See v6.6.md doctrine memory + fafipedia-vs-grokipedia-architecture.)
 *  Sorted ascending by active slot count for readability.
 *
 *  v6.5.0 changes vs prior:
 *  - Added `universal` to cli / library / mcp / frontend / data-science.
 *    These types ship/build/CI somewhere — slotignoring those slots was
 *    losing real signal. (cli/library: 9→12; mcp/data-science: 14→17;
 *    frontend: 13→16.)
 *  - Order is by ascending slot count, not insertion order.
 */
export const APP_TYPE_CATEGORIES: Record<string, SlotCategory[]> = {
  // jira: a Jira project, with no codebase of its own: name, goal and the
  // six W's. Language and stack belong to the linked repo's .faf, so they are
  // left out (APP_TYPE_LEAVES_OUT): 8 slots.
  jira: ['project', 'human'],
  // 9 slots — minimal (project meta + human only)
  documentation: ['project', 'human'],
  // intent: the human-intent SEED type, produced by builder.faf.one — a human
  // captures name/goal + the 6 Ws (no stack yet). Same 9 active slots as
  // documentation, but named honestly: it is intent awaiting a stack. An AI that
  // fills the stack re-types it to the real app_type (cli/mcp/frontend/…). Reads
  // honestly even if abandoned ("intent captured, never built").
  intent: ['project', 'human'],
  // encyclopedia: same shape as documentation — content repo with project
  // metadata + human context. Used by FAFipedia and similar curated-knowledge
  // surfaces. Per fafipedia-vs-grokipedia-architecture doctrine, this is the
  // structured, git-versioned, agent-consumable knowledge layer. Each .fafi
  // file under an encyclopedia repo is itself a valid .faf (inclusion marker).
  encyclopedia: ['project', 'human'],
  // skills: plain-English instructions for AI — SKILL.md folders, no
  // pipeline. The 9 slots of documentation, plus framework (APP_TYPE_ADDS):
  // 10 slots.
  skills: ['project', 'human'],
  // agent-plugin: an Agent Plugins package (plugin.json / mcp.json with the
  // agent-plugins.org $schema) — manifests that point at a server, nothing
  // built. The 9 slots of documentation, plus framework and hosting
  // (APP_TYPE_ADDS): 11 slots.
  'agent-plugin': ['project', 'human'],

  // 12 slots — project + human + universal (build/ci/hosting matters)
  cli: ['project', 'human', 'universal'],
  // skills-plugin: skills published as a plugin (a directory, a
  // marketplace) with a build and CI — the cli shape, plus framework and
  // runtime (APP_TYPE_ADDS): 14 slots.
  'skills-plugin': ['project', 'human', 'universal'],
  library: ['project', 'human', 'universal'],
  // base: a repo no named type matches, with no frontend or backend facts
  // of its own. The 12 slots every app uses; what the project is goes in
  // the person's own words, human_context.what.
  base: ['project', 'human', 'universal'],
  // custom and complex: these 12 always, and each slot beyond them as the
  // file marks it (FILE_DECIDES_TYPES): custom's are the slots the repo
  // shows, complex's are fafb's (Advanced).
  custom: ['project', 'human', 'universal'],
  complex: ['project', 'human', 'universal'],
  sdk: ['project', 'human', 'universal'],
  wasm: ['project', 'human', 'universal'],
  html: ['project', 'human', 'universal'],
  // server-card: a published MCP Server Card (discovery manifest) — artifact-class
  // like sdk/wasm/html. Identity + human context + build/ship matter; frontend,
  // backend and DB are slotignored. By design it carries the FAF context-block in the
  // card's `_meta["one.faf/context"]` by default — so anyone generating a Server
  // Card through FAF gets FAF context for free. See faf-server-card-ref.
  'server-card': ['project', 'human', 'universal'],

  // 16 slots — project + frontend + human + universal
  frontend: ['project', 'frontend', 'human', 'universal'],
  website: ['project', 'frontend', 'human', 'universal'],
  mobile: ['project', 'frontend', 'human', 'universal'],
  // Swift / Apple client apps (iOS/macOS/…) — same ladder as mobile; name is
  // `app` so SPM libraries/servers/CLIs are not forced into "mobile".
  app: ['project', 'frontend', 'human', 'universal'],
  // browser/chrome extension — popup/content-script UI + build/CI/store
  // (manifest_version), NO backend. Detected via manifest_version in scanner.ts.
  extension: ['project', 'frontend', 'human', 'universal'],

  // 17 slots — project + backend + universal + human
  // mcp: an MCP server. `faf auto` narrows it from the repo's facts to
  // mcp-database (17: a database driver names database and connection) or
  // mcp-stateless (15: no driver, so database and connection are left out,
  // APP_TYPE_LEAVES_OUT).
  mcp: ['project', 'backend', 'human', 'universal'],
  'mcp-database': ['project', 'backend', 'human', 'universal'],
  'mcp-stateless': ['project', 'backend', 'human', 'universal'],
  backend: ['project', 'backend', 'universal', 'human'],
  'data-science': ['project', 'backend', 'human', 'universal'],

  // 21 slots — full base ladder
  fullstack: ['project', 'frontend', 'backend', 'universal', 'human'],
  svelte: ['project', 'frontend', 'backend', 'universal', 'human'],
  framework: ['project', 'frontend', 'backend', 'universal', 'human'],
  'monorepo-root': ['project', 'human', 'enterprise_infra', 'enterprise_app', 'enterprise_ops'],

  // 24-25 slots — platform / SaaS shapes (base + selected enterprise)
  mcpaas: ['project', 'backend', 'universal', 'human', 'enterprise_app', 'enterprise_ops'],
  saas: ['project', 'frontend', 'backend', 'universal', 'human', 'enterprise_app'],

  // 33 slots — full enterprise
  enterprise: ['project', 'frontend', 'backend', 'universal', 'human', 'enterprise_infra', 'enterprise_app', 'enterprise_ops'],
};

/** The slots `type` scores (`active`) and the ones it leaves out
 *  (`slotignored`), as slot paths in SLOTS order; for custom and complex
 *  also `byFile`, the slots each file decides (FILE_DECIDES_TYPES): a tool
 *  that writes such a file marks each byFile slot itself (custom:
 *  `slotignored` where the repo verifies no fact). custom's `slotignored` is
 *  the 12 Advanced slots; complex's is empty; null when faf does not know
 *  the type. The same table `faf init`, `faf auto` and `faf edit project.type`
 *  apply: a tool that writes a .faf without them reads it here instead of
 *  keeping a copy. */
export function appTypeSlots(type: string): { active: string[]; slotignored: string[]; byFile?: string[] } | null {
  if (appTypeUsesSlot(type, SLOTS[0]) === null) {return null;}
  const active: string[] = [];
  const slotignored: string[] = [];
  const byFile: string[] = [];
  const fileDecides = FILE_DECIDES_TYPES.has(type);
  for (const slot of SLOTS) {
    if (appTypeUsesSlot(type, slot)) {active.push(slot.path);} else {(fileDecidesSlot(type, slot) ? byFile : slotignored).push(slot.path);}
  }
  // custom and complex: `active` is the 12 always on; `byFile` the slots each
  // file decides (on unless it marks them slotignored). custom leaves the 12
  // Advanced slots out, so they are in `slotignored`.
  return fileDecides ? { active, slotignored, byFile } : { active, slotignored };
}
