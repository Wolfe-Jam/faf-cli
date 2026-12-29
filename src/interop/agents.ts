import { join } from 'path';
import type { FafData } from '../core/types.js';
import { FAF_CONTEXT_FILES } from '../core/safe-write.js';
import { fafMetaTag } from './claude.js';
import { injectFafBlock } from './inject.js';
import { asWrittenData, notSlotIgnored, titleLabel } from './labels.js';
import { declaredCommands, splitCommandNote, commandOnly } from './command-note.js';
import { ciSection, readRepoInstructions, releaseSection, type RepoInstructions } from './agents-release-ci.js';

/** A value carrying real content — non-empty, not slotignored, non-empty array. */
const present = (v: unknown): boolean =>
  v !== null && v !== undefined && v !== '' && v !== 'slotignored' && !(Array.isArray(v) && v.length === 0);

/** Render a slot value for inline display (arrays → comma list). */
const fmtVal = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : String(v));

/** Preference keys that describe human↔assistant interaction, NOT repo conventions. Excluded from AGENTS.md. */
const HUMAN_PREF = new Set([
  'commit_style', 'communication', 'response_style', 'explanation_level', 'explanations', 'documentation', 'code_first',
]);

/**
 * Author a BETTER-shaped AGENTS.md from .faf data (+ repo enrichment at export).
 *
 * Deterministic projection from curated TRUTH — facts, not hallucinated prose
 * (Gloaguen: LLM freewrite hurts). Sections: orientation · setup · verify ·
 * before a release · CI · map · conventions · three-tier guardrails · DoD · when stuck · security ·
 * commit · project facts. AGENTS.md does not copy the six W's: it points to
 * the facts file (project.faf), which holds them. GEMINI.md, .cursorrules,
 * CLAUDE.md and Copilot carry them (labels.ts sixWsFilled).
 *
 * Design: BETTER guide + hand exemplar (faf-cli AGENTS.md) + agents-md-facts.
 */
export function renderAgentsMd(data: FafData, factsRef = 'project.faf', repo?: RepoInstructions): string {
  data = asWrittenData(data); // numbers as written in the file (#303)
  const lines: string[] = [];
  const push = (s = '') => lines.push(s);

  const ai = data.ai_instructions as
    | { warnings?: string[]; working_style?: Record<string, unknown> }
    | undefined;
  const prefs = data.preferences as Record<string, unknown> | undefined;
  const instant = data.instant_context as { key_files?: string[] } | undefined;
  const security = data.security as
    | { secrets?: string; example?: string; never?: string[] }
    | undefined;
  const commands = declaredCommands(data);
  const keyFiles = data.key_files ?? instant?.key_files;
  // Integration branch — git-flow repos PR into `dev`/`develop`, not `main`.
  // Read from project.default_branch; default `main`.
  const branch = present(data.project?.default_branch) ? String(data.project?.default_branch) : 'main';

  const entries = commands ? Object.entries(commands).filter(([, v]) => present(v)) : [];
  // Mutually exclusive so a key like `test:check` classifies ONCE (as a test).
  const testCmds = entries.filter(([k]) => /test/i.test(k));
  const lintCmds = entries.filter(([k]) => /lint|check/i.test(k) && !/test/i.test(k));
  // Publish, release and deploy are "Ask first" (Guardrails): never in the
  // setup block an agent runs.
  const setupRaw = entries.filter(([k]) => !/test|lint|check|publish|release|deploy/i.test(k));
  // Stable setup order: install → build → dev → start → other (enrich merge order is nondeterministic)
  const setupRank = (k: string): number => {
    const n = k.toLowerCase();
    if (/install|deps/.test(n)) {return 0;}
    if (/^build$|build/.test(n) && !/rebuild/.test(n)) {return 1;}
    if (/^dev$|develop/.test(n)) {return 2;}
    if (/^start$|run/.test(n)) {return 3;}
    return 4;
  };
  const setupCmds = [...setupRaw].sort((a, b) => setupRank(a[0]) - setupRank(b[0]) || a[0].localeCompare(b[0]));
  // Verify bar: tests first, then lint/typecheck (matches BETTER / agents-md-facts)
  const verifyCmds = [...testCmds, ...lintCmds];
  // Prose and checklists show the command alone — a note belongs in a comment.
  const buildEntry = setupCmds.find(([k]) => /build/i.test(k));
  const testCmd = testCmds[0] ? commandOnly(testCmds[0][1]) : undefined;
  const buildCmd = buildEntry ? commandOnly(buildEntry[1]) : undefined;

  push(fafMetaTag(data, { claim: factsRef }));
  push();
  push(`# AGENTS.md — ${data.project?.name ?? 'Project'}`);
  push();

  // §1 Orientation — one line: what it is · language · type · version
  const bits: string[] = [];
  if (data.project?.main_language && notSlotIgnored(data.project.main_language)) {bits.push(String(data.project.main_language));}
  if (present(data.project?.type)) {bits.push(`type: ${String(data.project?.type)}`);}
  if (present(data.project?.version)) {bits.push(`v${String(data.project?.version)}`);}
  let orientation = data.project?.goal ? String(data.project.goal).trim() : '';
  if (bits.length) {orientation += (orientation ? ' — ' : '') + bits.join(' · ');}
  if (orientation) {
    push(orientation);
    push();
  }
  // Never spell the marker tokens out in prose: any injector that searches for
  // them (ours until 7.12.0, and other tools') would take the quote for the block.
  push('> Authored by faf — do not edit the managed block; refresh with `faf export --agents`. Hand-written content outside the managed block is preserved.');
  push();

  // §2 Setup & build
  if (setupCmds.length) {
    push('## Setup & build');
    push();
    push('```bash');
    for (const [k, v] of setupCmds) {
      const { cmd, note } = splitCommandNote(v);
      push(`${cmd}    # ${note ?? k}`);
    }
    push('```');
    push();
  }

  // §3 Run the tests — verify bar (tests + lint/typecheck)
  if (verifyCmds.length) {
    push('## Run the tests');
    push();
    push('```bash');
    for (const [, v] of verifyCmds) {
      const { cmd, note } = splitCommandNote(v);
      push(note ? `${cmd}    # ${note}` : cmd);
    }
    push('```');
    push();
  }

  // §3b Before a release · §3c CI — what the repo declares (package.json
  // lifecycle scripts, .github/workflows/), as agents-md-facts writes them (#273).
  // Only when the repo was read (writeAgentsMd); a bare render has neither.
  if (repo) {
    for (const l of [...releaseSection(repo.release), ...ciSection(repo.ci, repo.isGitRepo)]) {push(l);}
  }

  // §4 Where things live — a `Path | Role` table when any entry carries a
  // " — role" annotation; a plain list when they're all bare paths.
  if (keyFiles && keyFiles.length) {
    push('## Where things live');
    push();
    const rows = keyFiles.map((f) => {
      const s = String(f);
      const at = s.indexOf(' — ');
      return at > 0 ? { path: s.slice(0, at), role: s.slice(at + 3) } : { path: s, role: '' };
    });
    if (rows.some((r) => r.role)) {
      push('| Path | Role |');
      push('|------|------|');
      for (const r of rows) {push(`| \`${r.path}\` | ${r.role} |`);}
    } else {
      for (const r of rows) {push(`- \`${r.path}\``);}
    }
    push();
  }

  // §5 Conventions — real repo constraints only (human↔assistant prefs excluded)
  const conventions = new Map<string, string>();
  const collect = (obj: Record<string, unknown> | undefined) => {
    if (!obj) {return;}
    for (const [k, v] of Object.entries(obj)) {
      if (HUMAN_PREF.has(k) || !present(v)) {continue;}
      const label = titleLabel(k);
      if (!conventions.has(label)) {conventions.set(label, fmtVal(v));}
    }
  };
  collect(ai?.working_style);
  collect(prefs);
  const detectedConv = (data.conventions as string[] | undefined) ?? [];
  if (conventions.size || detectedConv.length) {
    push('## Conventions');
    push();
    for (const [label, val] of conventions) {push(`- **${label}:** ${val}`);}
    for (const c of detectedConv) {if (present(c)) {push(`- ${c}`);}}
    push();
  }

  // §6 Guardrails — Always / Ask first / Never (three-tier BETTER)
  const warnings = (ai?.warnings ?? []).filter((w) => present(w));
  const always: string[] = ['read the tree'];
  if (testCmd) {always.push(`run the tests (\`${testCmd}\`)`);}
  if (buildCmd) {always.push('build the project');}
  for (const [, v] of lintCmds.slice(0, 1)) {always.push(`\`${commandOnly(v)}\``);}

  push('## Guardrails');
  push();
  for (const w of warnings) {push(`- ${w}`);}
  push(`- **Always OK:** ${[...new Set(always)].join(' · ')}.`);
  push('- **Ask first:** dependency installs, deletions, migrations, schema changes, publish/release.');
  // Enable-then-restrict: safe path first, then the landmine
  push(`- **Never:** force-push · push straight to \`${branch}\` (branch and open a PR) · commit secrets.`);
  push();

  // §7 Definition of Done
  const dod: string[] = [];
  for (const [, v] of lintCmds) {dod.push(`\`${commandOnly(v)}\` exits 0`);}
  for (const [, v] of testCmds) {dod.push(`\`${commandOnly(v)}\` passes`);}
  dod.push('changes committed with a conventional message');
  push('## Definition of Done');
  push();
  push(`Done when: ${[...new Set(dod)].join(' · ')}.`);
  push();

  // §8 When stuck — static BETTER default (cheap, high value)
  push('## When stuck');
  push();
  push(
    `Ask a clarifying question, propose a short plan, or open a draft PR with notes — do not push large speculative changes to \`${branch}\`.`,
  );
  push();

  // §9 Security & secrets — when detected (never the values)
  if (security && (present(security.secrets) || (security.never ?? []).length)) {
    push('## Security & secrets');
    push();
    if (present(security.secrets)) {
      const ex = present(security.example) ? ` (see \`${security.example}\`)` : '';
      push(`- Secrets live in \`${security.secrets}\`${ex}. Never read or commit them.`);
    }
    for (const n of security.never ?? []) {if (present(n)) {push(`- Never read or commit \`${n}\`.`);}}
    push();
  }

  // §10 Commit & PR — always (defaults + optional commit_style)
  push('## Commit & PR');
  push();
  if (prefs && present(prefs.commit_style)) {
    push(`- Commit style: ${fmtVal(prefs.commit_style)}`);
  } else {
    push('- Conventional Commits preferred (`feat:`, `fix:`, `chore:`, …).');
  }
  push(`- Branch off \`${branch}\` and open a PR — never commit to \`${branch}\` directly.`);
  push('- If build/test scripts or layout change, refresh this file in the **same PR** (`faf export --agents`).');
  push();

  // No Stack section: the stack is a fact, and facts live in project.faf, which
  // the Project facts line below points to. AGENTS.md instructs; it does not
  // restate the definitions (lanes rule). Before 8.12.0 it copied stack.*.

  // The FAF Block points to the facts; it does not copy them (AGENTS.md stays an
  // operations file). A visible line under its own heading, not only the claim=
  // comment, which agents skip. factsRef is the facts file's path relative to
  // this AGENTS.md. Evidence: https://github.com/Wolfe-Jam/context7-faf-receipt#round-4-what-agentsmd-carries-opencode-and-codex
  push('## Project facts');
  push();
  push(`The six W's (who, what, why, where, when, how) and the project's other facts are in \`${factsRef}\`.`);
  push();

  const gen = data.generated;
  if (present(gen)) {push(`*Context authored: ${String(gen)}*`);}

  return lines.join('\n');
}

/** Write AGENTS.md — non-destructive: injects/updates the faf block, preserves the rest.
 *  factsRef: the facts file's path relative to `dir` (default `project.faf`). */
export function writeAgentsMd(dir: string, data: FafData, factsRef = 'project.faf'): void {
  data = asWrittenData(data); // the command list as written, as the file prints it (#303)
  const listed = Object.values(declaredCommands(data)).filter((v) => present(v)).map((v) => commandOnly(v));
  const repo = readRepoInstructions(dir, listed);
  injectFafBlock(join(dir, FAF_CONTEXT_FILES.agents), renderAgentsMd(data, factsRef, repo));
}
