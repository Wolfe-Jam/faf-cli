<!-- faf: faf-cli | TypeScript | cli | CLI for the .faf and .fafm IANA-registered formats — AI context + memory that versions with your code -->
<!-- faf: doc=readme | canonical=project.faf | score=100 | family=FAF -->

<div align="center">

<h1>
<img src="https://www.faf.one/orange-smiley.svg" alt="FAF" width="72" /><br>
faf-cli
</h1>

**FAF defines. AGENTS.md instructs. AI codes.**

[![npm](https://img.shields.io/npm/v/faf-cli?color=CB3837)](https://www.npmjs.com/package/faf-cli)
[![IANA vnd.faf+yaml](https://img.shields.io/badge/IANA-vnd.faf%2Byaml-008B8B)](https://www.iana.org/assignments/media-types/application/vnd.faf+yaml)
[![Anthropic MCP #2759](https://img.shields.io/badge/Anthropic_MCP-merged_%232759-D97757)](https://github.com/modelcontextprotocol/servers/pull/2759)

The context every AI coding agent reads — authored from your repo's real stack, never guessed.

One IANA-registered `.faf` file ([`application/vnd.faf+yaml`](https://www.iana.org/assignments/media-types/application/vnd.faf+yaml)) becomes `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` and `.cursorrules`. Detected, scored and versioned with your code.

![npx faf-cli auto writes project.faf on a fresh repo, npx faf-cli export --agents writes AGENTS.md, and the top of that AGENTS.md is shown](https://raw.githubusercontent.com/Wolfe-Jam/faf-cli/main/demos/faf-hero.gif)

<sub>A real run on a fresh repo: <code>npx faf-cli auto</code>, then <code>npx faf-cli export --agents</code>, then the AGENTS.md it wrote (<a href="./demos/faf-hero.tape">tape</a>, recorded with <a href="https://github.com/charmbracelet/vhs">VHS</a>).</sub>

</div>

```bash
npx faf-cli auto
```

Then `npx faf-cli export` writes `AGENTS.md` and the rest ([How it works](#how-it-works)).

Node 22+ · also `bunx faf-cli auto` · [faf.one](https://faf.one) · [docs.faf.one](https://docs.faf.one)

- **From your real stack:** `npx faf-cli auto` fills `project.faf` from the repo and scores how ready it is for AI.
- **One file, every agent:** `npx faf-cli export` and `npx faf-cli sync` write `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules` and GitHub Copilot's instructions from it.
- **Git-native:** the context travels with every clone, fork and checkout.

⭐ [Star faf-cli on GitHub](https://github.com/Wolfe-Jam/faf-cli) if it saves you re-explaining your project to an agent.

---

## How it works

| Step | Run | You get |
|------|-----|---------|
| **1. Detect** | `npx faf-cli auto` | `project.faf` with your stack detected and scored, plus suggestions for the goal and six W's |
| **2. Confirm** | `npx faf-cli go` | each suggestion in gray: Tab to edit, Enter to confirm. Only what you confirm is written |
| **3. Write** | `npx faf-cli export` · `npx faf-cli sync` | `AGENTS.md`, `GEMINI.md`, `.cursorrules` and Copilot's instructions · `CLAUDE.md`, importing `AGENTS.md` |

<div align="center">

![The whole flow on a fresh repo: npx faf-cli auto at 35%, npx faf-cli go to Trophy 100%, export and sync, then tree shows AGENTS.md, CLAUDE.md and project.faf beside package.json](https://raw.githubusercontent.com/Wolfe-Jam/faf-cli/main/demos/faf-flow.gif)

<sub>The whole flow, a real run at 2× speed: <code>auto</code>, then <code>go</code> with answers typed for a made-up repo (✪ 100%), then <code>export</code> and <code>sync</code>, then <code>tree</code> (<a href="./demos/faf-flow.tape">tape</a>).</sub>

</div>

```
project/
├── AGENTS.md        ← agents follow this
├── CLAUDE.md        ← Claude reads this
├── package.json     ← npm reads this
├── project.faf      ← AI reads this
├── README.md        ← humans read this
└── src/
```

> **Every building requires a foundation. FAF is AI's foundational layer.**
>
> You have a `package.json` for dependencies.<br>
> AI needs a `project.faf` for project facts.<br>
> `AGENTS.md` for instructions, written from `project.faf`.
>
> [Context7](https://context7.com) for your libraries. FAF for your project.

**Git-Native.** `project.faf` versions with your code — every clone, every fork, every checkout gets full AI context.<br>
No setup, no drift, no re-explaining.

---

## Install

```bash
bunx faf auto                 # Bun — zero install, fastest path
npx faf auto                  # npm — works everywhere
pnpm dlx faf auto             # pnpm — zero install
brew install wolfe-jam/faf/faf-cli && faf auto   # Homebrew (auto-taps)
```

> `faf` with no arguments shows your project's score. `faf auto` fills what it detects in the repo, and suggests the goal and six W's for you to confirm in `faf go`.

---

## Quick Start

```bash
# Any public GitHub repo — one shallow clone, no install: prints its .faf and score
bunx faf-cli git https://github.com/facebook/react

# Your own project
bunx faf-cli init              # Create project.faf
bunx faf-cli auto              # Fill the tech slots from the repo, then score
bunx faf-cli go                # Confirm the goal and six W's, suggested in gray
```

---

## Nelly Never Forgets

Run `faf` with no arguments:

![faf](https://raw.githubusercontent.com/Wolfe-Jam/faf-cli/main/nelly.png)

> **faf-cli dogfoods itself** — [project.faf](./project.faf) is source DNA; [CLAUDE.md](./CLAUDE.md), [GEMINI.md](./GEMINI.md) and [AGENTS.md](./AGENTS.md) are authored from it (`faf export`, and `faf sync` for CLAUDE.md); AGENTS.md keeps a hand-written section below faf's block.

---

## Commands

| Command | What it does |
|---------|--------------|
| `faf init` | Create `project.faf` in your repo's root folder; suggest the goal and six W's |
| `faf git <url>` | The `.faf` for any public GitHub repo, from one shallow clone (printed; `--output` saves it) |
| `faf auto` | Detect the stack, fill the slots it detects, score; suggest the goal and six W's (runs `faf init` first if there is no `project.faf`) |
| `faf go` | Fill the human slots: each suggestion in gray, Tab to edit, Enter to confirm (`--github`: also the repo's GitHub description) |
| `faf score` | Check AI-readiness (0–100%) |
| `faf export` | Author `AGENTS.md` (with the release gate and CI checks), `GEMINI.md`, `.cursorrules` and the Copilot instructions |
| `faf sync` | `.faf` → `CLAUDE.md`, one way (faf's block only); imports `AGENTS.md` when one sits beside it |
| `faf memory` | `.fafm` soul ops — convert Claude memory, etch, recall, ls, show |
| `faf diff` / `log` | Semantic context diff + score timeline across git history |
| `faf hooks --install` | Pre-commit guard against context regression |
| `faf taf setup` | Show the CI workflow that gives every run a Test Receipt (`--write` creates it): a test job with a read-only token, then a receipt job (JavaScript with Jest, Vitest or Bun; Python; Go; Rust; Java with Maven or Gradle; .NET) |
| `faf taf receipts` | Your Test Receipts in the terminal, newest first |
| `faf compile` / `decompile` | `.faf` → `.fafb` **v2** sealed brick; `decompile` shows sections as JSON |
| `faf check` | Validate a `.faf` file |
| `faf hash` | The facts hash of a `.faf`: `v1:<sha256>`, recomputable by anyone |
| `faf show` | Render `project.faf` to a browsable HTML page |
| `faf formats` | List supported stacks and formats |

Run `faf --help` for the full command set and options.

### Memory (`.fafm`)

Portable agent memory in the IANA-registered [`.fafm`](https://www.iana.org/assignments/media-types/application/vnd.fafm+yaml) format. Same INTEROP as [claude-fafm-sdk 1.0](https://pypi.org/project/claude-fafm-sdk/).

```bash
# Claude Code memory dir → soul.fafm
faf memory convert ~/.claude/projects/.../memory -o soul.fafm

faf memory ls                    # ranked facts
faf memory recall "your query"   # deterministic filter + rank
faf memory etch "a durable fact" --id my-fact
faf memory show
```

### What's New in v8.16.0 — The Root Edition

**project.faf is created only in the repo's root folder, and its language and type come from the code itself.**

- **project.faf lives in the repo's root folder** ([#331](https://github.com/Wolfe-Jam/faf-cli/pull/331)): in a git repo, its top-level folder (or a package inside it with its own manifest); otherwise the folder you're in, never home, `/` or a folder of projects like `~/Projects`. `faf init`, `faf auto` and `faf conductor import` refuse anywhere else and say where the root is.
- **`faf git <url>` prints the `.faf`** and its score; `--output` saves it, so another repo's context is never written as yours.
- **Language from the bytes of code** ([#326](https://github.com/Wolfe-Jam/faf-cli/pull/326)): the manifest's language stands when the code backs it; otherwise the language with the most code wins, with the reason in `# found:`.
- **A stray file is a hint, not the type** ([#327](https://github.com/Wolfe-Jam/faf-cli/pull/327), [#328](https://github.com/Wolfe-Jam/faf-cli/pull/328)): a manifest sets the type only when the code backs it; a Rust crate with a binary is `cli`, a README of links is `documentation`.
- **The build tool the build script runs** ([#330](https://github.com/Wolfe-Jam/faf-cli/pull/330)): `tsc -b && vite build` is Vite, a framework beats an orchestrator, and `package.json` fills `test` and `lint` only in a JavaScript project (django no longer gets `npm run test`).
- **`faf hash`** ([#325](https://github.com/Wolfe-Jam/faf-cli/pull/325)): the facts hash as open code, `v1:<sha256>`, the value fafHub keeps for each version. And `fetchRepoArchive` ([#324](https://github.com/Wolfe-Jam/faf-cli/pull/324)): `faf git`'s fetch with no git, for a Worker.

#### v8.15.0 — The Every Command Edition

**Every stack faf-cli reads now gets its build, test and lint commands from what the repo declares, run with its own tools** ([#318](https://github.com/Wolfe-Jam/faf-cli/pull/318)): `pnpm run`, `uv run pytest`, `./mvnw test`, `dotnet test`, `bundle exec rspec`, `swift test`, `dart test`.

Earlier editions: [CHANGELOG.md](./CHANGELOG.md) · [Releases](https://github.com/Wolfe-Jam/faf-cli/releases)

---

## Custom instructions

Your own rules for the AI — *"use full words in identifiers," "use bun, not npm"* — go in `project.faf` under `ai_instructions.warnings`. They lead the Guardrails section of every `AGENTS.md` faf writes, verbatim and non-destructive.

**→ [How to add custom rules](https://docs.faf.one/custom-rules)** · [docs.faf.one](https://docs.faf.one)

---

## Scoring

**✪ Trophy 100% — all or nothing.** From v6.6.0 onward, faf-cli recommends only Trophy. 100% on the FCL is what makes the layers above (MD instructions, Agents, AI tooling) work — sub-Trophy leaves gaps that AI guesses on. Sub-Trophy tiers (including Bronze 85) remain on the ladder as honest interim states — they are not deleted; we just no longer *aim* for 85 as the goal.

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

**Always-33.** The score is filled ÷ active across all 33 Mk4 slots. Your app-type decides which slots are active; the rest are `slotignored` and stay visible. Same file, same engine, same number — see [docs/SCORING.md](./docs/SCORING.md).

**One score, three glyphs:** ✪ work (CLI · docs · receipts) · 🏆 social (X · blogs) · Trophy Mark PNG (brand). Source of truth: `src/core/tiers.ts`.

---

## Sync

```
sync:      .faf  ───→  CLAUDE.md   (one way: faf's block only; @AGENTS.md when it exists)
tri-sync:  .faf  ───→  CLAUDE.md + Claude Code's MEMORY.md   (Advanced: faf's block only; Claude's notes kept)
```

The MEMORY.md step is part of Advanced: see [docs/PRO.md](./docs/PRO.md).

---

## Docs

The full manual lives at **[docs.faf.one](https://docs.faf.one)** — facts for devs, faf-cli first. One-page overview: **[faf-cli.vercel.app](https://faf-cli.vercel.app)**.

- [Getting started](https://docs.faf.one/getting-started) — install · run · use
- [Cards](https://docs.faf.one/cards) — one `.fafa` → A2A · Server Card · registry · AI Catalog · ARD
- [Custom rules](https://docs.faf.one/custom-rules) — pin instructions your AI must follow
- [Every command](docs/COMMANDS.md) — one section per command, with real output

For a specific agent: [Grok, xAI & Cursor 👀](docs/faf-cli-for-agents.md) · [Claude Code 👀](docs/faf-cli-for-claude.md) · [Bun 👀](docs/faf-cli-for-bun.md)

---

## Recent editions

Pivotal releases — full history in [CHANGELOG.md](./CHANGELOG.md):

- **v8.16 — Root** — project.faf only in the repo's root folder; language and type from the code itself.
- **v8.15 — Every Command** — build, test and lint commands for every stack, from what the repo declares, run with its own tools.
- **v8.14 — Every Stack** — Python and every stack read from what the manifest declares: name, type, description.
- **v8.13 — Every Repo** — Cargo workspaces and Agent Plugins; AGENTS.md carries the release gate and the CI checks.
- **v8.12 — One Source** — every agent file keeps to its lane; CLAUDE.md imports AGENTS.md.
- **v8.11 — Project Facts** — the six W's reach every agent file; AGENTS.md points to project.faf.
- **v8.10 — Human Slots** — AI suggests the goal and six W's; you confirm each one in `faf go`.
- **v8.9 — Write-Once** — a birth certificate that can't be reissued, checked against its birth commit.
- **v8.0 — Always33** — one engine, one number: the same score everywhere.
- **v7.1 — AGENTS.md** — `faf export --agents` authors a complete, non-destructive `AGENTS.md`.
- **v7.0 — GIT** — context goes git-native: `faf diff` / `log` / `hooks`.
- **v6.16 — Know Your Stack** — every emitted file labels your stack identically.
- **v6.15 — Copilot** — `faf export --copilot` writes the file GitHub Copilot reads.
- **v6.14 — Loop** — `faf loop` drives any repo to ✪ 100% or the honest human wall.
- **v6.7 — HTML** — `faf show` renders a `.faf` to a browsable page. *(FAF defines. AGENTS.md instructs. AI codes. HTML shows.)*
- **v6.6 — Trophy** — 100% or nothing.
- **v6.0 — Bun** — ground-up rewrite; single portable binary, four platforms.

---

## Compiled Binaries

Bun's single-file compiler produces standalone binaries — no runtime needed.

```bash
bun run compile                # Current platform
bun run compile:all            # darwin-arm64, darwin-x64, linux-x64, windows-x64
```

Ship `faf` as a single binary for CI/CD, Docker, or air-gapped environments.

---

## Architecture

```
src/
├── cli.ts              ← Entry point (Commander registrations)
├── commands/           ← one file per faf subcommand
├── core/               ← Types, slots (Mk4), tiers, scorer, schema
├── detect/             ← Framework detection, stack scanner
├── interop/            ← YAML I/O, CLAUDE.md, AGENTS.md, GEMINI.md
├── ui/                 ← Colors (#00D4D4), display
└── wasm/               ← faf-scoring-kernel wrapper (Rust → WASM)
```

**Toolchain:** Bun (test, build, compile) · TypeScript (strict) · WASM (scoring kernel)

---

## Testing

```bash
bun run test                   # the full suite: WJTTC tiers + e2e
```

3,139 tests run on every pull request and push to main, on Ubuntu and macOS; Windows runs them too, and Node 22 / 24 jobs smoke-test the build and the packed CLI.

- **WJTTC Build Resilience** — regression classes locked.
- **WJTTC Kernel Stress** — WASM kernel boundary tests.
- **e2e lifecycle** — commands in sequence.

---

## Recognition

<div align="center">

[![IANA vnd.fafm+yaml](https://img.shields.io/badge/IANA-vnd.fafm%2Byaml-008B8B)](https://www.iana.org/assignments/media-types/application/vnd.fafm+yaml)
[![IANA vnd.fafa+yaml](https://img.shields.io/badge/IANA-vnd.fafa%2Byaml-008B8B)](https://www.iana.org/assignments/media-types/application/vnd.fafa+yaml)
[![Mentioned in Awesome Claude Code](https://awesome.re/mentioned-badge.svg)](https://github.com/hesreallyhim/awesome-claude-code)
[![downloads](https://img.shields.io/npm/dt/faf-cli?color=008B8B&label=downloads)](https://www.npmjs.com/package/faf-cli)
[![Business card · Get yours →](https://wolfe-jam.github.io/agent-business-card/badge.svg)](https://wolfe-jam.github.io/agent-business-card/?repo=Wolfe-Jam/faf-cli)

[![FAF downloads](https://img.shields.io/endpoint?url=https://faf.one/api/downloads.json)](https://faf.one/downloads) · across npm, PyPI and crates.io · **IANA-registered · Anthropic-merged (#2759)**

[![DOI: Context paper](https://img.shields.io/badge/DOI-Context%20paper-FF6B35)](https://doi.org/10.5281/zenodo.18251362)
[![DOI: Memory paper](https://img.shields.io/badge/DOI-Memory%20paper-FF6B35)](https://doi.org/10.5281/zenodo.20348942)
[![project.faf → faf](https://img.shields.io/badge/project.faf-inside-008B8B)](https://github.com/Wolfe-Jam/faf)
[![TAF](https://raw.githubusercontent.com/Wolfe-Jam/faf-cli/main/badge.svg)](https://github.com/Wolfe-Jam/taf-git)
[![CI](https://github.com/Wolfe-Jam/faf-cli/actions/workflows/ci.yml/badge.svg)](https://github.com/Wolfe-Jam/faf-cli/actions/workflows/ci.yml)
[![FAF Trophy 100%](https://img.shields.io/badge/FAF-%E2%9C%AA%20100%25-000000?labelColor=FF6B35)](https://faf.one)

</div>

---

## Support

- **[GitHub Discussions](https://github.com/Wolfe-Jam/faf-cli/discussions)** — Questions, ideas, community
- **Email:** team@faf.one

If `faf-cli` has been useful, consider starring the repo — it helps others find it.

---

## Citation

If you use `faf-cli` or the `.faf` / `.fafm` / `.fafa` formats in research or production, please cite the format papers:

> Wolfe, J. (2025). *Format-Driven AI Context Architecture: The .faf Standard for Persistent Project Understanding*. Zenodo. https://doi.org/10.5281/zenodo.18251362

> Wolfe, J. (2026). *Permanent Memory and Instant Recall: The .fafm Standard for Multi-Profile AI Agent Memory*. Zenodo. https://doi.org/10.5281/zenodo.20348942

> Wolfe, J. (2026). *Why Agents Need a Passport: .fafa — Portable Identity for the Agentic Era*. Zenodo. https://doi.org/10.5281/zenodo.21951641

### BibTeX

```bibtex
@article{wolfe2025faf,
  title     = {Format-Driven AI Context Architecture: The .faf Standard for Persistent Project Understanding},
  author    = {Wolfe, James},
  year      = {2025},
  month     = {nov},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.18251362},
  url       = {https://doi.org/10.5281/zenodo.18251362}
}

@article{wolfe2026fafm,
  title     = {Permanent Memory and Instant Recall: The .fafm Standard for Multi-Profile AI Agent Memory},
  author    = {Wolfe, James},
  year      = {2026},
  month     = {may},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.20348942},
  url       = {https://doi.org/10.5281/zenodo.20348942}
}

@article{wolfe2026fafa,
  title     = {Why Agents Need a Passport: .fafa — Portable Identity for the Agentic Era},
  author    = {Wolfe, James},
  year      = {2026},
  month     = {aug},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.21951641},
  url       = {https://doi.org/10.5281/zenodo.21951641}
}
```

## License

MIT — Free and open source

**IANA-registered:** [`application/vnd.faf+yaml`](https://www.iana.org/assignments/media-types/application/vnd.faf+yaml) (Context Layer) · [`application/vnd.fafm+yaml`](https://www.iana.org/assignments/media-types/application/vnd.fafm+yaml) (Memory Layer) · [`application/vnd.fafa+yaml`](https://www.iana.org/assignments/media-types/application/vnd.fafa+yaml) (Agent Layer)

*format | driven 🏎️⚡️ [wolfejam.dev](https://wolfejam.dev) · [faf.one/cli](https://faf.one/cli)*

<div align="center">

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Homebrew](https://img.shields.io/badge/Homebrew-faf--cli-orange)](https://github.com/Wolfe-Jam/homebrew-faf)

</div>
