# Scoring & Tiers

> **Source of truth:** [`src/core/slots.ts`](../src/core/slots.ts) (the 33 slots and the app-type table) · [`src/core/tiers.ts`](../src/core/tiers.ts) (the tiers). The score is computed by the scoring kernel and is deterministic: the same file always gets the same score.
>
> **Updated 2026-09-25 (always-33).** The February 2026 version of this page (v4.2.1) said a typed `None` ignores a slot and gave the formula `(Filled + Ignored) / 21`. Both are superseded — see [What changed](#what-changed).

## Tier System — Trophy is the target

**✪ Trophy 100% — all or nothing.** From v6.6.0 onward, faf-cli recommends only Trophy. On **work** surfaces (CLI · docs · receipts) the glyph is **✪** (Proof Seal). Social still uses 🏆; brand pixels use the Trophy Mark. Same meaning: 100%. Sub-Trophy tiers below are honest interim states on the way to Trophy, not endpoints we recommend.

| Tier | Score | Status |
|------|-------|--------|
| ✪ **Trophy** | 100% | AI never has to guess |
| ★ **Gold** | 99% | One step from Trophy |
| ◆ **Silver** | 95–98% | Close; AI guesses on a little |
| ◇ **Bronze** | 85–94% | On the ladder; AI still guesses |
| ● **Green** | 70–84% | Halfway; AI guesses often |
| ● **Yellow** | 55–69% | AI flipping coins |
| ○ **Red** | 1–54% | AI working blind |
| ♡ **White** | 0% | No context at all |

**At 55%, AI is guessing half the time.** At 100%, AI never guesses.

Work surfaces use ✪ for Trophy (not the social emoji 🏆). Sub-Trophy tiers use geometric Unicode (★ ◆ ◇ ● ○ ♡) — source of truth: [`src/core/tiers.ts`](../src/core/tiers.ts).

---

## How the score works

1. **33 slots, always.** Every `.faf` uses the same Mk4 slot set: project (3), human context (6), frontend (4), backend (5), universal (3), and enterprise infra, app and ops (12). Every FAF app scores all 33 — faf-cli, the MCP servers, the SDKs — so a file gets the same score everywhere. faf-cli fills the base tier (slots 1–21); the 12 enterprise slots are written as `slotignored` unless your app-type uses them, and they stay visible in `faf score`.
2. **Your app-type decides which slots count.** `project.type` is your app-type. `faf init`, `faf auto` and `faf git` detect it and write `slotignored` into every slot your app-type doesn't use. These slots are not required and not scored.
3. **Every other slot is active.** An active slot is either filled or empty. Typing `None`, `N/A`, `null`, `unknown`, `TBD`, `TODO` or `not applicable` doesn't take a slot out of the score — it counts as empty. From faf-cli 7.13, `faf auto` fills such a tech slot when the repo has the fact, and writes `slotignored` over typed words in a slot your app-type leaves out; the 6Ws stay yours (`faf go` asks). See [SLOT-IGNORE.md](./SLOT-IGNORE.md#typed-words).
4. **Score = filled ÷ active**, as a whole percentage.

| App-type | Categories that count | Active slots |
|---|---|---|
| `jira` | project, human, less language | 8 |
| `documentation` · `intent` · `encyclopedia` | project, human | 9 |
| `skills` | project, human + framework | 10 |
| `agent-plugin` | project, human + framework, hosting | 11 |
| `cli` · `library` · `sdk` · `wasm` · `html` · `server-card` | project, human, universal | 12 |
| `skills-plugin` | project, human, universal + framework, runtime | 14 |
| `frontend` · `website` · `mobile` · `app` · `extension` | project, frontend, human, universal | 16 |
| `mcp-stateless` | project, backend, human, universal, less database and connection | 15 |
| `mcp` · `mcp-database` · `backend` · `data-science` | project, backend, human, universal | 17 |
| `fullstack` · `svelte` · `framework` | project, frontend, backend, universal, human | 21 |
| `monorepo-root` | project, human, enterprise infra, app, ops | 21 |
| `mcpaas` | project, backend, universal, human, enterprise app, ops | 24 |
| `saas` | project, frontend, backend, universal, human, enterprise app | 25 |
| `enterprise` | all categories | 33 |

An app-type that isn't in this table is read with `library`'s slots.

**MCP servers.** `faf init` and `faf auto` narrow `mcp` to its variant from the repo's facts: `mcp-database` when a manifest's runtime dependencies name a database driver, client or ORM (`pg`, `prisma`, `sqlalchemy`, `sqlx`, `Npgsql`, …), else `mcp-stateless`. The reason is in `# found:`. With no manifest faf reads, the type stays `mcp`. A variant you set is never moved back to `mcp-stateless`: set `mcp-database` yourself when your database is one no manifest names (`node:sqlite`, a cloud store).

**`slotignored` comes only from the app-type.** A `slotignored` you write into a slot your type counts is not an opt-out: `faf score` names it, and `faf auto` opens it (filled from the repo when there is a fact). `faf edit project.type <type>` sets the slots for the new type as it saves.

**When 100% is out of reach.** Words typed into a tech slot your type counts cap the score while they stay. `faf score` says so: `94% is the highest score possible while these stay: stack.database 'None'.`, then: fix it yourself, ask your AI, or report it to team@faf.one.

**A file without the 12 enterprise markers** counts them as empty: 21 filled with no markers is 21 ÷ 33 = 64%. `faf init`, `faf auto` and `faf git` write the markers for you.

**Example.** A `cli` project has 12 active slots: name, goal, language, the 6 Ws, hosting, build and CI/CD. All 12 filled is 100% ✪. With 10 filled and 2 empty, it's 10 ÷ 12 = 83% ●.

## Slot keys

Write the keys faf writes. Six slots also have a shorter Mk4 name, and the scoring kernel reads either. From faf-cli 7.13, when your file uses the short name, `faf auto` keeps the written key in step with it (the fact, or `slotignored`).

| Key faf writes | Mk4 short name |
|---|---|
| `stack.frontend` | `stack.framework` |
| `stack.css_framework` | `stack.css` |
| `stack.state_management` | `stack.state` |
| `stack.api_type` | `stack.api` |
| `stack.database` | `stack.db` |
| `stack.package_manager` | `stack.pkg_manager` |

## What changed

| February 2026 (v4.2.1) | Now |
|---|---|
| A typed `None` marks a slot as ignored | A typed `None` / `N/A` counts as **empty**; only the app-type decides `slotignored` |
| `Score = (Filled + Ignored) / 21` | `Score = filled ÷ active` |
| 21 slots, always constant | 33 slots, always; the app-type selects 8–33 of them |
| faf-cli scored slots 1–21 (to 7.16) | Every FAF app scores all 33 (always-33) |

More on `slotignored`: [SLOT-IGNORE.md](./SLOT-IGNORE.md). The February text is in git history.
