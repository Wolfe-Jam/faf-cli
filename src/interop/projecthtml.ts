import { basename, isAbsolute, join } from 'path';
import { deprecate } from 'node:util';
import type { FafData, ScoreResult } from '../core/types.js';
import { FAF_HEX } from '../ui/colors.js';
import { writeRendered } from '../core/render-hash.js';
import { asWrittenData, factText, notSlotIgnored } from './labels.js';

/**
 * project.html — the visual render of project.faf.
 *
 * A "show-me" for .faf: rendered from the current project.faf, opens in any
 * browser, zero deps, self-contained. NOT a format, NOT a mime-type, NOT an
 * IANA application — a derived view that registers nothing and adds zero spec
 * surface. The inverse of style-source.html (that one is authored; this is
 * rendered). Deterministic on purpose: no timestamps, so a re-run only
 * diffs when project.faf actually changed (versioned like .fafb).
 *
 * Humans like visuals. We gave them one.
 */

// Tier glyph + accent. Glyphs = canonical tier symbols (core/tiers.ts).
// BRAND colors DERIVE from ui/colors.ts FAF_HEX (single source — change there,
// propagates to CLI + here). STATUS: warning/error hex for HTML (CLI has no
// status band colors). Two registers: brand (orange Trophy/Gold · cyan Silver ·
// deep-cyan Bronze)
// + status (HTML affords color the CLI can't). Green #00BF63 reserved for the
// GO/✅ all-pass state, never a tier band. Neutral = theme grey, not brand.
const ORANGE = FAF_HEX.orange; // brand — derived
const CYAN = FAF_HEX.cyan; // brand — derived (Silver)
const CYAN_DEEP = FAF_HEX.cyanDeep; // brand — derived (Bronze: same lane, one rung down)
const WARNING = '#FF9500'; // --faf-warning (status: caution)
const ERROR = '#FF3B30'; // --faf-error (status: danger)
const NEUTRAL_BRIGHT = '#E6EDF3'; // theme grey — "good, not done, no alarm"
const NEUTRAL_DIM = '#6E7681'; // theme grey — empty
const TIER_VIS: Record<string, { glyph: string; color: string }> = {
  TROPHY: { glyph: '✪', color: ORANGE },
  GOLD: { glyph: '★', color: ORANGE },
  SILVER: { glyph: '◆', color: CYAN },
  BRONZE: { glyph: '◇', color: CYAN_DEEP },
  GREEN: { glyph: '●', color: NEUTRAL_BRIGHT },
  YELLOW: { glyph: '●', color: WARNING },
  RED: { glyph: '○', color: ERROR },
  WHITE: { glyph: '♡', color: NEUTRAL_DIM },
};

/** HTML-escape — project.faf content is arbitrary; never inject raw. */
function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SIX_W = ['who', 'what', 'why', 'where', 'when', 'how'] as const;

/** A value as one line: a mapping as `key: value; …` (factText), as every
 *  other context file shows it (#307), where String() printed
 *  `[object Object]`. `legacy` keeps String(): the pages older releases wrote. */
function shown(v: unknown, legacy: boolean): unknown {
  if (legacy || v === null || typeof v !== 'object' || v instanceof Date) {return v;}
  // A list keeps String() (`a,b`, as pages have always shown it) unless it
  // holds a mapping, which String() would print as [object Object].
  if (Array.isArray(v) && !v.some((x) => x !== null && typeof x === 'object' && !(x instanceof Date))) {return v;}
  return factText(v) ?? '';
}

function rows(entries: [string, unknown][], legacy = false): string {
  return entries
    .map(([k, v]): [string, unknown] => [k, shown(v, legacy)])
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(
      ([k, v]) =>
        `<div class="row"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`,
    )
    .join('\n');
}

/** Render project.faf data + its score into a self-contained HTML string.
 *  `fafPath` is how the page names the facts file: `faf export` and `faf show`
 *  pass `factsRefFor(dir, fafPath)` (`project.faf`, `.faf`, `../project.faf`),
 *  the name every file faf writes uses. Pass a name, not this machine's path:
 *  the page is meant to be shared. */
export function renderProjectHtml(
  data: FafData,
  result: ScoreResult,
  fafPath = 'project.faf',
): string {
  // A path given as absolute is this machine's: only its file name reaches the page.
  const ref = isAbsolute(fafPath) ? basename(fafPath) : fafPath;
  // Numbers as written in the file (#303). Not in renderLegacyProjectHtml: the
  // releases it recognises printed the parsed number (2026.1), and it must
  // reproduce their bytes.
  return renderPage(asWrittenData(data), result, ref, ref);
}

/** The page faf wrote before #300 (every release up to 8.13.1): `project.faf`
 *  in the title, description and eyebrow, and the facts file's absolute path
 *  in the footer. Used only to recognise such a page as faf's. */
function renderLegacyProjectHtml(data: FafData, result: ScoreResult, absoluteFafPath: string): string {
  return renderPage(data, result, 'project.faf', absoluteFafPath, true);
}

function renderPage(
  data: FafData,
  result: ScoreResult,
  label: string,
  footer: string,
  legacy = false,
): string {
  const name = esc(data.project?.name ?? 'Project');
  const tierName = result.tier?.name ?? 'WHITE';
  const vis = TIER_VIS[tierName] ?? TIER_VIS.WHITE;
  const scoreText = result.inherited
    ? result.represents
      ? `inherited from ${esc(result.represents)}`
      : 'inherited'
    : `${result.score}%`;
  // Trophy = earned (not an About-repo inherited 100 — that one displays, doesn't earn).
  const isTrophy = tierName === 'TROPHY' && !result.inherited;

  // 6 W's first, in canonical order, then any other human_context keys.
  const hc = data.human_context ?? {};
  const sixW: [string, unknown][] = SIX_W.map((w) => [w, hc[w]]);
  const otherHc = Object.entries(hc).filter(
    ([k]) => !SIX_W.includes(k as (typeof SIX_W)[number]),
  );

  const projectMeta: [string, unknown][] = [
    ['goal', data.project?.goal],
    ['main_language', notSlotIgnored(data.project?.main_language) ? data.project?.main_language : undefined],
    ['type', data.project?.type],
    ['framework', (data.project as Record<string, unknown> | undefined)?.framework],
    ['faf_version', data.faf_version],
  ];

  const stackEntries = Object.entries(data.stack ?? {});
  const stackActive = stackEntries.filter(
    ([, v]) => v && v !== 'slotignored' && String(v).trim() !== '',
  );
  const stackIgnored = stackEntries.filter(([, v]) => v === 'slotignored').length;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${name} — ${esc(label)}</title>
<meta name="description" content="Visual render of ${esc(label)}. Authored by faf — humans like visuals, we gave them one.">
<meta name="robots" content="index,follow">
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e6edf3;line-height:1.55;padding:48px 20px}
.wrap{max-width:880px;margin:0 auto}
.bar{height:3px;border-radius:2px;background:linear-gradient(90deg,transparent,${vis.color},transparent);margin-bottom:40px}
header{display:flex;align-items:baseline;gap:16px;flex-wrap:wrap;margin-bottom:8px}
h1{font-size:2.2rem;font-weight:800;letter-spacing:-1px}
.badge{font-size:1.05rem;font-weight:800;color:${vis.color};white-space:nowrap}
.score{font-size:1.05rem;font-weight:700;color:#8b949e}
.eyebrow{font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#6e7681;margin-bottom:36px}
section{margin-bottom:34px}
h2{font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${vis.color};margin-bottom:14px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.07)}
.row{display:flex;gap:18px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04)}
.k{flex:0 0 150px;color:#8b949e;font-size:.9rem;text-transform:capitalize}
.v{flex:1;color:#e6edf3;font-size:.95rem;word-break:break-word}
.meter{height:8px;border-radius:4px;background:rgba(255,255,255,.06);overflow:hidden;margin:6px 0 10px}
.meter span{display:block;height:100%;background:${vis.color};width:${Math.max(0, Math.min(100, result.score))}%}
.award{font-size:.95rem}
.statline{margin-bottom:32px}
.awd-pre{color:#6E7681}
.awd-win{color:#FFFFFF;font-weight:700}
.muted{color:#6e7681;font-size:.85rem}
footer{margin-top:48px;padding-top:20px;border-top:1px solid rgba(255,255,255,.07);font-size:.82rem;color:#6e7681}
footer strong{color:#e6edf3}
@media(max-width:560px){.row{flex-direction:column;gap:2px}.k{flex:none}}
</style>
</head>
<body>
<div class="wrap">
<div class="bar"></div>
<div class="eyebrow">${esc(label)} · visual render</div>
<header>
<h1>${name}</h1>
<span class="badge">${vis.glyph} ${esc(tierName)}</span>
<span class="score">${scoreText}</span>
</header>
<div class="meter"><span></span></div>
${
  isTrophy
    ? '<p class="award statline"><span class="awd-pre">✅ All Required slots filled.</span> <span class="awd-win">100% Trophy ✪ Awarded</span></p>'
    : `<p class="muted statline">${result.populated}/${result.active} slots populated · ${result.total} total${stackIgnored ? ` · ${stackIgnored} slotignored` : ''}</p>`
}

<section>
<h2>The 6 W's</h2>
${rows(sixW, legacy) || '<p class="muted">No human_context yet.</p>'}
${otherHc.length ? rows(otherHc, legacy) : ''}
</section>

<section>
<h2>Project</h2>
${rows(projectMeta, legacy) || '<p class="muted">—</p>'}
</section>

<section>
<h2>Stack</h2>
${
  stackActive.length
    ? rows(stackActive, legacy)
    : '<p class="muted">No active stack slots.</p>'
}
</section>

<footer>
Rendered on-demand from your current <strong>${esc(footer)}</strong><br>
<strong>Humans like visuals. <span style="color:#00D4D4">We gave them one.</span></strong>
</footer>
</div>
</body>
</html>
`;
}

/** faf's mark in every project.html it renders: the description line,
 *  `<meta name="description" content="Visual render of <facts file>. Authored
 *  by faf — …">`. Before #300 the facts file was always `project.faf`; the
 *  pattern matches those pages and the new ones, and not a hand page that only
 *  starts the same way. */
const HTML_MARK = /^<meta name="description" content="Visual render of [^"]+\. (?:Authored|Generated) by faf — /;

/** True when `bytes` are a project.html faf rendered: a line that is faf's
 *  description meta (every faf release has written it: "Generated by faf"
 *  up to 7.1.0, "Authored by faf" since). */
export function hasProjectHtmlMark(bytes: Uint8Array): boolean {
  return new TextDecoder()
    .decode(bytes)
    .split(/\r?\n/)
    .some(line => HTML_MARK.test(line.trim()));
}

/** Options for {@link writeProjectHtml}. */
export interface ProjectHtmlWriteOptions {
  /** Replace a project.html faf cannot prove it wrote — no faf mark, edited
   *  since faf wrote it, or from before 7.13 — the explicit overwrite
   *  (`--force`). Default: it is refused and left as it is. */
  force?: boolean;
  /** The facts file's absolute path, as faf's commands found it: a page faf
   *  wrote before #300 named it in the footer, and is recognised by it (a page
   *  from before 7.13, with no render hash, that is exactly that render is
   *  faf's and is replaced). Never written to the page. */
  legacyFafPath?: string;
}

/** Write project.html beside project.faf (repo root) — atomically, and never
 *  through a link that leaves `dir` or dangles (SafePathError). The page
 *  carries faf's render hash (`<meta name="faf-render" content="sha256:…">`,
 *  the hash of the page without that line). A project.html already there is
 *  replaced only when it is byte for byte what faf last wrote (its hash still
 *  fits); a page edited since, a hand-written page, or a page from before 7.13
 *  that is not exactly faf's render of `data` is refused (SafePathError
 *  `not-owned`) and left byte for byte, unless `force`. */
export function writeProjectHtml(
  dir: string,
  data: FafData,
  result: ScoreResult,
  fafPath = 'project.faf',
  write: ProjectHtmlWriteOptions = {},
): void {
  writeRendered(join(dir, 'project.html'), renderProjectHtml(data, result, fafPath), {
    root: dir,
    format: 'html',
    hasMark: hasProjectHtmlMark,
    mark: "faf mark (the `Visual render of …` description line)",
    force: write.force,
    legacy: write.legacyFafPath ? [renderLegacyProjectHtml(data, result, write.legacyFafPath)] : undefined,
    legacyMask: maskOldPage,
  });
}

/** The tier colours and glyphs a release could have put on a page: today's,
 *  plus 🏆 (Trophy, 7.2.0 and earlier). Unchanged in ui/colors.ts since 6.7. */
const OLD_COLOURS = new Set(Object.values(TIER_VIS).map((v) => v.color.toUpperCase()));
const OLD_GLYPHS = [...new Set(Object.values(TIER_VIS).map((v) => v.glyph)), '🏆'];
const OLD_TIERS = Object.keys(TIER_VIS);
const reEsc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BADGE = new RegExp(`<span class="badge">(?:${OLD_GLYPHS.map(reEsc).join('|')}) (?:${OLD_TIERS.join('|')})</span>`);
const SCORE = /<span class="score">(?:\d{1,3}%|inherited(?: from [^<]*)?)<\/span>/;
const STATLINE = /^(?:<p class="muted statline">\d+\/\d+ slots populated · \d+ total(?: · \d+ (?:N\/A|slotignored))?<\/p>|<p class="award statline"><span class="awd-pre">✅ All Required slots filled\.<\/span> <span class="awd-win">100% Trophy (?:✪|🏆) Awarded<\/span><\/p>)$/;
/** The footer of a page from before #300: an absolute path to the facts file,
 *  which a moved, renamed or cloned folder no longer has. */
const FOOTER = /(current <strong>)(?:\/|[A-Za-z]:\\)[^<]*?[\\/](?:project\.faf|\.faf)(<\/strong>)/;

/** A page from before 7.13 and today's legacy render, each spot that differs
 *  for a reason other than an edit (#307) swapped for a token, but only when
 *  it holds what a release could have written there:
 *  - the score and all it sets (releases before always-33 scored on 21 slots):
 *    a tier colour or meter width in four CSS rules, `<glyph> <TIER>` in the
 *    badge, `NN%` or `inherited…` as the score, and the status line in its own
 *    form (`N/M slots populated · T total`, N/A or slotignored, or Trophy);
 *  - 🏆 for ✪ (7.2.0 and earlier) and "Generated by faf" (7.1.0 and earlier);
 *  - the footer's absolute path, so a moved or cloned folder still matches.
 *  Anything else in those spots, and every other line, must match: an edited
 *  old page is still refused. */
function maskOldPage(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (/^(?:\.bar|\.badge|h2|\.meter span)\{/.test(line)) {
        return line
          .replace(/#[0-9A-Fa-f]{6}\b/g, (hex) => (OLD_COLOURS.has(hex.toUpperCase()) ? '#tier' : hex))
          .replace(/width:\d{1,3}%\}$/, 'width:%}');
      }
      if (STATLINE.test(line)) {return '<p class="statline"></p>';}
      return line
        .replace(BADGE, '<span class="badge"></span>')
        .replace(SCORE, '<span class="score"></span>')
        .replace(FOOTER, '$1$2')
        .replace(/^(<meta name="description" content="Visual render of [^"]+\. )Generated by faf — /, '$1Authored by faf — ');
    })
    .join('\n');
}

/** @deprecated Use {@link renderProjectHtml}. Removed in the next major. */
export const generateProjectHtml = deprecate(
  renderProjectHtml,
  'faf-cli: generateProjectHtml is deprecated, use renderProjectHtml',
  'FAF0001',
);
