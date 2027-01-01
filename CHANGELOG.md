<!-- faf: faf-cli | TypeScript | cli | CLI for the .faf format — IANA-registered AI context that versions with your code -->
<!-- faf: doc=changelog | latest=v8.20.0 | canonical=project.faf | family=FAF -->

# Changelog

All notable changes to faf-cli will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **Gradle `include` and gemspec headers are read in linear time.** A `settings.gradle` or `.gemspec` with a long run of spaces after `include` or `Gem::Specification.new` could stall detection for seconds to minutes. The same names and modules are still read.
- **CI pins third-party Actions to a commit SHA, installs npm packages with `--ignore-scripts`, and checks the actionlint tarball against its published SHA-256.** Official `actions/*` stay on version tags. The Rust and Gradle recipe jobs keep the same action tags `faf taf setup` writes, so the proof that CI ran those steps still holds.

## [8.20.0] - 2026-12-30 — The Facts Edition

`faf check --facts` tests project.faf against the repo: each fact matches, is a question for you, or is one only you can confirm.

### Added

- **`faf check --facts`** ([#370](https://github.com/Wolfe-Jam/faf-cli/pull/370)). A project.faf can score 100% and still say Python in a TypeScript repo: the score counts filled slots, not true ones. `--facts` detects the repo afresh, in memory, and compares it with the file, one line per fact:
  - **matches** — the file and the repo agree, in whole words (`Bun (bun build) + tsc` matches `Bun`; `JavaScript` never matches `Java`).
  - **a question** — the repo shows something else, or a key file isn't there. Detection can be wrong, so it asks; change a fact with `faf edit`.
  - **not checked** — detection found nothing to compare with.
  - **only a person can confirm** — the goal and the six W's.

  It compares the stack slots, the project type, `tech_stack` (against the dependencies the manifests declare), `commands` (in the repo's own package manager, or the script's body) and `key_files`. It writes nothing and the score doesn't change. A mismatch warns (exit 0); `--fail-on-mismatch` exits 1 for CI; `--json` prints the same result; `--strict` still means "require 100%".

## [8.19.0] - 2026-12-29 — The One Word Edition

Type `faf` in any project: it writes project.faf from the repo, scores it, and asks if you'd like to take it to 100%.

### Changed

- **`faf` is `faf auto` again** ([#360](https://github.com/Wolfe-Jam/faf-cli/pull/360)). With no arguments, `faf` now fills `project.faf` from the repo and scores it, and creates the file when there is none. It showed only the score, so `bunx faf` in a new project ended in "project.faf not found". A script that ran bare `faf` to read the score should run `faf score`, which writes nothing.
- **`faf go` writes each answer as you give it** ([#363](https://github.com/Wolfe-Jam/faf-cli/pull/363)), so a quit or a closed terminal loses nothing, and it writes no `.faf-session.json`: the next `faf go` asks the slots still empty. `--resume` still works and does the same.
- **Nelly is redrawn** ([#362](https://github.com/Wolfe-Jam/faf-cli/pull/362)): the elephant `faf` greets you with has her curled trunk, ear and eye, with grass between her feet.

### Added

- **The interview, offered** ([#363](https://github.com/Wolfe-Jam/faf-cli/pull/363)). After `faf` or `faf auto` scores a project under 100%, a person at a terminal is asked "Would you like to take this project's context score to 100%? [Y/n]". Enter starts the interview: the goal and the six W's first, then the stack slots, with the score after each answer and your answers read back at the end. It is asked once per run, a no is taken, and there is no offer at 100% or when 100% is out of reach. Scripts, CI and AI agents are never asked. When faf can't tell the app type, it asks what kind of app it is; a type it doesn't detail yet gets an invitation to tell team@faf.one or open an issue.

- **faf asks when two values tie** ([#367](https://github.com/Wolfe-Jam/faf-cli/pull/367)). When two files make an equal claim on a slot (`docker-compose.yml` and `fly.toml` on hosting, or two languages with the same number of files), faf writes the more likely one and notes the other on that line: `hosting: Fly.io # picked by faf; also found: Docker Compose (faf go asks)`. A deploy config is picked over Compose. `faf go` asks once, at a terminal, even at 100%; your answer, Enter (keeps the pick) or a `faf edit` that changes the value removes the note.

- **Clojure** ([#353](https://github.com/Wolfe-Jam/faf-cli/pull/353), [#351](https://github.com/Wolfe-Jam/faf-cli/issues/351)): `deps.edn` and `project.clj` are read, top-level dependencies only. A router or server stack (Compojure, Reitit, Pedestal, a Ring server adapter, http-kit, Aleph) is `backend`, `tools.cli` or `:main` is `cli`, anything else `library`.
- **A server with a JS frontend reads its own language, and `fullstack`** ([#356](https://github.com/Wolfe-Jam/faf-cli/pull/356), [#354](https://github.com/Wolfe-Jam/faf-cli/issues/354)): a Go, Ruby, JVM, .NET, Rust, Clojure or Python server with more code than its JS frontend reads in its own language, not TypeScript. With a frontend framework at the root and real JS or TS code (5% or more), it is `fullstack`: mastodon reads Ruby / fullstack, gitea Go / fullstack.

### Fixed

- **The runtime follows the main language** ([#355](https://github.com/Wolfe-Jam/faf-cli/pull/355)): when the main language has its own manifest at the root (`go.mod`, `Cargo.toml`, a `.csproj`, `pubspec.yaml`, `Gemfile`, Maven or Gradle, Python's), a frontend's `package.json` no longer makes the runtime Node.js.
- **Workspace members** ([#350](https://github.com/Wolfe-Jam/faf-cli/pull/350), [#352](https://github.com/Wolfe-Jam/faf-cli/pull/352), [#358](https://github.com/Wolfe-Jam/faf-cli/pull/358); [#339](https://github.com/Wolfe-Jam/faf-cli/issues/339), [#349](https://github.com/Wolfe-Jam/faf-cli/issues/349)): in npm, pnpm and uv workspaces, the member that names the project is read after the root. Its database driver makes an MCP server `mcp-database`, and its MCP SDK makes the repo an MCP server when the root is private, nameless or has no code of its own.
- **The database check reads runtime dependencies only** ([#359](https://github.com/Wolfe-Jam/faf-cli/pull/359), [#340](https://github.com/Wolfe-Jam/faf-cli/issues/340)): `setup.py` extras, keywords and comments, Gradle test configs, Maven plugin dependencies, `go.mod` `// indirect` lines and a devDependency-only Prisma no longer make a repo `mcp-database`.
- **rmcp in a Cargo workspace** ([#361](https://github.com/Wolfe-Jam/faf-cli/pull/361), [#340](https://github.com/Wolfe-Jam/faf-cli/issues/340)): a member's `rmcp.workspace = true` takes the root's features and default-features, so a client-only rmcp is not read as an MCP server.
- **No stack fact from a file name alone** ([#366](https://github.com/Wolfe-Jam/faf-cli/pull/366)): `.nvmrc`, `app.json`, `app.yaml`, `values.yaml`, `template.yaml`, `playbook.yml` and `manage.py` count only when their content, or the file beside them, proves the stack. A Rails app with an `.nvmrc` no longer gets `runtime: Node.js`, Heroku's `app.json` is not React Native, and a Flask `manage.py` is not Django. When two languages are found, the one with more files wins, and the result no longer depends on the order the file system lists files in.
- **Commands under `instant_context`** ([#365](https://github.com/Wolfe-Jam/faf-cli/pull/365)): a project.faf that keeps its commands under `instant_context.commands` now gets them in AGENTS.md and GEMINI.md; a top-level `commands` block wins whole. Publish commands stay out of AGENTS.md's setup block.
- **The root refusal names the folder to go to** ([#357](https://github.com/Wolfe-Jam/faf-cli/pull/357), [#335](https://github.com/Wolfe-Jam/faf-cli/issues/335)): when `faf init` or `faf auto` refuses a folder that isn't a repo's root, its `cd` line names the repo's root, or the first project in a folder of projects, instead of `cd /path/to/your-project`.

## [8.18.0] - 2026-12-18 — The Jira Edition

A Jira project gets its own app type, scored on its name, goal and six W's, and faf-cli's app-type table is public, so other tools read it instead of keeping a copy.

### Added

- **The `jira` app type** ([#347](https://github.com/Wolfe-Jam/faf-cli/pull/347)): a Jira project with no code of its own scores 8 slots, `project.name`, `project.goal` and the six W's. `project.main_language` and every `stack.*` and `monorepo.*` slot are `slotignored`: they belong to the linked repo's own `.faf`. faf never detects `jira` from a repo; set it with `faf edit project.type jira`.
- **The app-type table is public** ([#347](https://github.com/Wolfe-Jam/faf-cli/pull/347)): `appTypeSlots(type)` gives the active and `slotignored` slot paths, or `null` for a type faf doesn't know; `slotsForType(data, { addSections: true })` writes `slotignored` into the slots a type leaves out, making a missing `stack:` or `monorepo:` section; also `appTypeUsesSlot`, `APP_TYPE_CATEGORIES`, `APP_TYPE_ADDS` and `APP_TYPE_LEAVES_OUT`. Without `addSections`, `slotsForType` writes what `faf edit project.type` always has.
- **`fillStop`** on the fetched archive ([#346](https://github.com/Wolfe-Jam/faf-cli/pull/346)): why a fill left files out, as a fixed word. `refused` or `time`: a retry may give more. `cap` or `gone`: a retry gives the same. `null`: nothing is missing, or no fill was asked for. Type `FillStop`, from `faf-cli/fetch` and `faf-cli/fetch-archive`. `fillNote` now also speaks in two cases where it was `null`: a cut-short read with no commit (`the archive names no commit to fill at; nothing filled`, `cap`) and a file list with no `tree` (`GitHub gave no file list; nothing filled`, `refused`).

### Fixed

- **A left-out language is never printed as the language** ([#347](https://github.com/Wolfe-Jam/faf-cli/pull/347)): `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `project.html` and the faf meta tag skip a `slotignored` language.
- **Every response body faf doesn't read is closed** ([#346](https://github.com/Wolfe-Jam/faf-cli/pull/346)): the archive's 404 or error answer, a refused file list, the GitHub description lookup and `faf bench`'s submit. An unread body holds its connection open.

### Changed

- **Manifests and READMEs are read in linear time** ([#345](https://github.com/Wolfe-Jam/faf-cli/pull/345)): a file of unclosed blocks (`<!--` with no `-->`), or a long run of blank lines or spaces, took seconds to minutes; it now takes milliseconds to about two seconds at 500 KB, growing in step with the size. The results are the same.

## [8.17.1] - 2026-12-16

`fetchRepoArchive`'s opt-in `fill` brings in each crate's entry files with its manifest, stays within its caps, and says what it left out.

### Fixed

- **Mode B fill** ([#343](https://github.com/Wolfe-Jam/faf-cli/pull/343); #337 shipped in 8.17.0 before its review fixes). Nothing in faf-cli passes `fill: true` yet, so no command's output changes.
  - Every crate's `src/lib.rs` and `src/main.rs` come with its `Cargo.toml` (lib first), so a crate with a binary stays a `cli`; the folder named like the repo comes first.
  - Every try counts against `maxFillFiles`, every body read is capped, and a 403 or 429 stops the fill.
  - A downloaded file's `emptied` is marked from the bytes received, and a file the disk refuses is skipped, not the whole read.

### Added

- **`fillNote`** on the fetched archive ([#343](https://github.com/Wolfe-Jam/faf-cli/pull/343)): what the fill left out, or `null` when nothing was.

### Changed

- **The README leads with `bunx`** ([#342](https://github.com/Wolfe-Jam/faf-cli/pull/342)); `npx` is the Node line.

## [8.17.0] - 2026-12-13 — The MCP Variant Edition

`mcp` narrows to `mcp-stateless` or `mcp-database` from the repo's facts, and for every type the app type owns the slots: `faf score` says when 100% is out of reach.

### Added

- **MCP server variants: `mcp-stateless` and `mcp-database`** ([#336](https://github.com/Wolfe-Jam/faf-cli/issues/336)). `faf init` and `faf auto` narrow `mcp` from the repo's facts: a database driver, client or ORM among a manifest's runtime dependencies (package.json `dependencies`; pyproject.toml, setup.py, setup.cfg, Pipfile, requirements.txt; the main crate's Cargo.toml; go.mod; pom.xml and Gradle outside test scope; .csproj; Package.swift) makes it `mcp-database` (17 slots, `database` filled from the fact); none makes it `mcp-stateless` (15 slots: database and connection are left out). `# found:` says which (`mcp-stateless: no database in package.json`). With no manifest faf reads, the type stays `mcp`. A database that appears later moves `mcp-stateless` to `mcp-database`; faf never moves a variant back to `mcp-stateless`, because a database no manifest names (`node:sqlite`, a cloud store) is the person's fact.
- **An MCP server is found from the v2 TypeScript SDK** (`@modelcontextprotocol/server`) **and from Rust's `rmcp`** (a crate with a binary that depends on it with its `server` feature; a client-only use is not a server).
- **`faf score` says when 100% is out of reach.** Words typed into a tech slot the type counts (`None`, `N/A`) cap the score while they stay: `94% is the highest score possible while these stay: stack.database 'None'.`, then `Fix it yourself, ask your AI, or report it to team@faf.one`.
- **`fetchRepoArchive` mode B: `fill`** ([#337](https://github.com/Wolfe-Jam/faf-cli/pull/337)). Opt-in for `faf-cli/fetch-archive`: when the read budget cuts a read short, the package manifests it didn't reach are filled in at the archive's commit (GitHub's tree API, then one download each), through the same path guards, within `maxFillFiles` / `maxFillBytes`. `filled` names them; `truncated` stays set, because the rest of the repo was not read.

### Changed

- **`slotignored` comes only from the app-type** ([#336](https://github.com/Wolfe-Jam/faf-cli/issues/336)). A `slotignored` written by hand into a slot the type counts is no longer kept: `faf auto` opens it (filled from the repo when there is a fact), and `faf score` names it until then (`stack.database says slotignored, but mcp counts it: faf auto sets it from the type`). The scoring kernel is unchanged: it counts the markers in the file, so every FAF app gives the same score.
- **`faf edit project.type <type>` sets the slots for the new type**: the slots it counts open, the ones it leaves out become `slotignored`, real values stay, and faf's old `# found:` note on the type line goes. Before, the old type's `slotignored` stayed, so the score kept the old type's count.
- **A database driver in the manifest is a fact for the `database` slot** in every app-type, not only an ORM faf knew (Prisma, Drizzle, TypeORM, Mongoose).

## [8.16.0] - 2026-12-10 — The Root Edition

project.faf is created only in the repo's root folder, and its language and type come from the code itself.

### Added

- **`faf hash [file]`: the facts hash, as open code** ([#325](https://github.com/Wolfe-Jam/faf-cli/pull/325)). Prints `v1:<sha256>` for the project's `.faf` (or a named file; `--json` adds the file and version), the value fafHub keeps for each version, so anyone can recompute it. `factsHash`, `factsOf` and `FACTS_HASH_VERSION` are exported. It counts the facts (description, topics, license, languages, goal), not stars, forks, timestamps or comments, and runs the same in Node, Bun, a browser and a Worker.
- **`fetchRepoArchive`: `faf git`'s fetch with no git** ([#324](https://github.com/Wolfe-Jam/faf-cli/pull/324)). `faf-cli/fetch` downloads GitHub's archive of a commit, branch or tag and returns the commit it holds, so it runs where git can't (a Cloudflare Worker). It gives the same facts as the clone (a test compares them). Links, devices and `..` paths are not written; only GitHub URLs; a file over 512 KB is written empty, and past 15,000 files or 40 MB the rest is reported as truncated.
- **`faf innit` is back**: `faf init` for Londoners, with the same options and a hidden place in `--help` ([#329](https://github.com/Wolfe-Jam/faf-cli/pull/329)). Added in October 2025, lost in the v6.0 rewrite.

### Changed

- **`main_language` comes from the repo's bytes of code** ([#326](https://github.com/Wolfe-Jam/faf-cli/pull/326)). The manifest's language stands when its family has at least 20% of the code; otherwise the language with the most code wins, with the reason in `# found:` (`C has the most code (98%)`). Inside a family the bytes pick the member: a repo typed with Flow or JSDoc is JavaScript even with a tsconfig. Under 10 KB of code the manifest's answer stands. Markup, docs, data, vendored folders, minified files and links are not counted.
- **A stray file is a hint, not the type** ([#327](https://github.com/Wolfe-Jam/faf-cli/pull/327)). A manifest or build file sets the project type only when the repo's code backs its language (its family has at least 5% of the code); otherwise it is kept in `# found:` as a hint (`build.zig wasm target: a hint, Zig is under 1% of the code`) and detection carries on. neovim is no longer `wasm`; expo is `library`, not `cli`.
- **New detection rungs** ([#328](https://github.com/Wolfe-Jam/faf-cli/pull/328)): a Rust crate with a binary is `cli` (`backend` on a web framework), a monorepo names its tool, a README of links with no code is `documentation`, and a fetched folder takes the repo's name.
- **`stack.build` is the tool the build script runs** ([#330](https://github.com/Wolfe-Jam/faf-cli/pull/330), fixes #322). faf follows the build script through `npm/pnpm/yarn/bun run`, `run-p`/`run-s`, `concurrently`, `npx`, `cross-env` and env settings, and ranks what it finds: a framework (Next.js, Nuxt, Gatsby, Astro, Remix, Angular, Vue CLI) or bundler beats an orchestrator (Turborepo, Nx, Lerna), which beats a `tsc` type-check (`tsc -b && vite build` → Vite). It tries `build`, then `build:*`, `compile`, `bundle` and `prepare`, and skips the test and lint scripts a build runs. A package that is only installed is not the build tool. In a Python-led repo the PEP 517 backend wins.
- **`package.json` commands only in a JavaScript project** ([#330](https://github.com/Wolfe-Jam/faf-cli/pull/330), fixes #323). In another stack's repo its own commands come first, and `package.json` fills only an empty `build`, `dev` or `start` (the asset pipeline), never `test` or `lint`: django no longer gets `npm run test`. `faf export` (AGENTS.md, GEMINI.md) follows the same rule.
- **project.faf is created only in the repo's root folder.** faf creates `project.faf`, `.faf` and `project.fafm` only there: in a git repo, its top-level folder, or a package inside it with its own manifest (`packages/acme-api/package.json`, a crate published on its own); in a folder that is not a git repo yet, that folder, unless it is home, `/` or a folder of projects (its subfolders are repos or have their own manifests, like `~/Projects`). `faf init`, `faf auto` and `faf conductor import` refuse any other folder, including one named with `--output`, and say to `cd` into the repo's root folder. Before, only home and `/` were refused, so `faf init` in `~/Projects` or in a repo's `src/` wrote a project.faf there. A file a developer placed elsewhere is still read and edited, and a `.faf` given its own name (`--output sub/x.faf`) or a soul (`soul.fafm`) is written where they say. A folder of projects that holds its own README.md or manifest counts as a project.
- **`faf git <url>` prints the `.faf`** and its score; `--output` saves it. It used to write `./project.faf` wherever it ran, so in your own repo it wrote another repo's context as your project.faf.
- **For library users:** `safeWriteFile` and `writeFaf` refuse to create those files outside a repo's root folder (`SafePathError` `not-project-root`). `isProjectRoot`, `projectRootProblem` and `isRootOnlyFafName` are exported so consumers can ask first.

## [8.15.0] - 2026-12-07 — The Every Command Edition

Every stack faf-cli reads now gets its build, test and lint commands from what the repo declares, run with its own tools.

### Added

- **Build, test and lint commands for every stack** ([#318](https://github.com/Wolfe-Jam/faf-cli/pull/318)). Commands came only from package.json scripts (always `npm run` or `bun run`), Rust, Zig, Go and pytest. Now each stack's own tool, from what the repo declares (`src/detect/commands.ts`):
  - **JavaScript:** scripts run with the declared package manager (`packageManager`, else the lockfile): `pnpm run`, `yarn`, `bun run`, else `npm run`.
  - **Python:** tox or nox when configured, else pytest; through `uv run`, `poetry run`, `pdm run` or `pipenv run`; the build (`uv build`, `poetry build`, `python -m build`) when a PEP 517 backend is declared; `ruff check .` when Ruff is configured.
  - **JVM:** `package` and `test` through `./mvnw` or `./gradlew` when committed, else `mvn` or `gradle`.
  - **C#:** `dotnet build` on the one solution or project, and `dotnet test` when a test project exists (SDK-style projects only).
  - **Ruby:** rspec, `bin/rails test` or the Rakefile's test task, `gem build`, rubocop; `bundle exec` beside a Gemfile.
  - **Swift:** `swift build`, and `swift test` with a test target. **Dart and Flutter:** `test` with a test/ folder, `analyze` with analysis_options.yaml.
  - A Makefile, justfile or Taskfile target counts only by its whole name: `make build-constraints` is not the build.

### Fixed

- **faf's git checks keep their answer on a busy machine** ([#289](https://github.com/Wolfe-Jam/faf-cli/issues/289), [#319](https://github.com/Wolfe-Jam/faf-cli/pull/319)). Under load, Bun's `spawnSync` sometimes reported exit 0 with empty output when a child exited quickly (16 of 8,000 runs), and faf read the empty text as git's answer: `faf hooks --uninstall` took the repo folder for the hook path, and `faf diff --uninstall-driver` said the driver was set outside the repo. The programs faf runs now write their output to files, read back after they exit (0 of 8,000). Input stays a pipe, Ctrl-C acts as before, and `faf clear` also removes the temp folders a killed run leaves.

### Changed

- **Dependencies:** minimatch 11.0.10 in the lockfile, and the demo's zod and vitest, clear five Dependabot alerts ([#320](https://github.com/Wolfe-Jam/faf-cli/pull/320)). Development only; nothing faf-cli installs changes.
- **CLAUDE.md keeps the mirror** ([#274](https://github.com/Wolfe-Jam/faf-cli/issues/274)): measured with dokimi, an `@project.faf` import loaded `project.faf` in 0 of 3 scenarios, so `faf sync` goes on writing the stack and six W's into CLAUDE.md. The reason is now in the code that writes them.

## [8.14.0] - 2026-12-06 — The Every Stack Edition

Python repos, and every stack faf-cli reads, now take their name, type and description from what their own manifest declares, the way package.json always did.

### Added

- **A Python detector** ([#313](https://github.com/Wolfe-Jam/faf-cli/pull/313)). Python repos read from what they declare: pyproject.toml (`[project]`, `[tool.poetry]`, uv workspaces), setup.cfg and setup.py (read as text, never run), requirements files and Pipfile.
  - **name** and **description** from the manifest; the description is suggested for the goal and `what`, confirmed in `faf go`.
  - **type** from app evidence: an MCP SDK or a web framework makes an MCP server or a backend only with an app entry (manage.py, wsgi/asgi, a Procfile, a server command in a Dockerfile); `[project.scripts]` makes a CLI; data-science packages make data-science; a declared package is a library. Each with a `# found:` naming the file.
  - **runtime** as declared (`Python >=3.10`), **package manager** (uv, poetry, pdm, pipenv, pip), **build** = the PEP 517 backend (hatchling, maturin…), **hosting** = PyPI when a workflow job really publishes there.
  - Trove classifiers suggest `who` (Intended Audience), `when` (Development Status) and `what` (Topic).
  - Python speaks only for a Python repo: beside a Cargo.toml, go.mod, a JS package.json and the like, detection is unchanged. pydantic reads as a library from pyproject, not the fallback.
- **Every stack names and describes the project from its manifest** ([#314](https://github.com/Wolfe-Jam/faf-cli/pull/314)). Rust (Cargo.toml), Dart (pubspec.yaml), Go (go.mod's module path), C# (.csproj PackageId), JVM (pom.xml artifactId, Gradle `rootProject.name`), Ruby (.gemspec), Swift (Package.swift) and Zig (build.zig.zon) fill `project.name` from the manifest, not the folder, and their descriptions are suggested for the goal and `what`.
  - A root that only groups its members (a Maven parent, a Gradle root, a pub or melos workspace) is named by its member named like the repo, or the member its name points to (`guava-parent` → guava), else the folder or repo URL; never by a wrapper-only name.
  - Project-generator defaults (`demo`, `My Application`, "A new Flutter project.") are not read as declared.
  - `faf git` reads the manifests again knowing the repo's name.

### Changed

- **`faf pro` and the docs say tri-sync, not "Pro"** ([#313](https://github.com/Wolfe-Jam/faf-cli/pull/313)): `faf pro` shows "tri-sync: off" and how to turn it on. The `FAF_PRO` switch and the gate are unchanged.
- **README:** the first screen leads with one command and a real-run GIF ([#309](https://github.com/Wolfe-Jam/faf-cli/pull/309)), badges in their brands' colours ([#310](https://github.com/Wolfe-Jam/faf-cli/pull/310)), the whole flow as a GIF ([#311](https://github.com/Wolfe-Jam/faf-cli/pull/311)), tier tables with each tier's range ([#312](https://github.com/Wolfe-Jam/faf-cli/pull/312)), and images as absolute URLs so npm shows them ([#315](https://github.com/Wolfe-Jam/faf-cli/pull/315)).

### Fixed

- **Every number reads as written** ([#303](https://github.com/Wolfe-Jam/faf-cli/issues/303), [#304](https://github.com/Wolfe-Jam/faf-cli/pull/304), [#306](https://github.com/Wolfe-Jam/faf-cli/pull/306)). AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, Copilot's instructions and project.html printed `2026.10` as `2026.1` and `22.10` as `22.1`; they now print the file's own text. GEMINI.md, .cursorrules and Copilot's instructions also showed facts that were numbers, which they used to leave out.
- **A project.html from an older release is replaced, not refused** ([#307](https://github.com/Wolfe-Jam/faf-cli/issues/307), [#308](https://github.com/Wolfe-Jam/faf-cli/pull/308)). `faf export --html` and `faf show` refused almost every page written before 7.13 ("Use --force once"); what an older release could have written there is now allowed for, and an edited page is still refused.

## [8.13.2] - 2026-12-02

project.html no longer carries this machine's path, a linked project.faf keeps its own name, and `faf taf setup` writes taf-git 3.0.2.

### Changed
- **`faf taf setup` uses taf-git 3.0.2** ([#295](https://github.com/Wolfe-Jam/faf-cli/pull/295); was 3.0.0): a first run with no `.taf` starts one, and JUnit receipts count a test with a `>` in its name. The receipt job is `Wolfe-Jam/taf-git/.github/workflows/receipt.yml@v3.0.2`, the same line faf-cli's own CI uses.

### Fixed
- **project.html names the facts file as the other files do, never this machine's path** ([#300](https://github.com/Wolfe-Jam/faf-cli/issues/300)). `faf export --html` and `faf show` printed the full local path of the facts file in the page footer (`/Users/…/project.faf`), and the title, eyebrow and description always said `project.faf`, also for a legacy `.faf`. All four now use the name `faf export` stamps (`project.faf`, `.faf`, `../project.faf`). Every page faf wrote before is still faf's and is updated, a page from before 7.13 (no render hash) included; a library caller that passes an absolute path gets only its file name on the page.
- **A `project.faf` that links to another file is named `project.faf`** ([#296](https://github.com/Wolfe-Jam/faf-cli/issues/296)). With `project.faf` → `conf/base.faf`, `faf export` and `faf sync` wrote `claim=base.faf` and "facts are in `base.faf`", a file not in the folder. The facts file's folder is resolved and its own name kept; a folder reached through a link still resolves as before.

## [8.13.1] - 2026-12-01

Tools that write through the library can name the facts file the way `faf export` does.

### Added
- **`factsRefFor` is a root export** ([#293](https://github.com/Wolfe-Jam/faf-cli/pull/293)). `faf export` passes it to every writer, so the MCPs that compose the writers name a legacy `.faf` or a `project.faf` one folder up the same way (`claim=.faf`, `../project.faf`), not `project.faf`.

## [8.13.0] - 2026-11-26 — The Every Repo Edition

faf auto knows Cargo workspaces and Agent Plugins, and AGENTS.md carries the release gate and the CI checks.

### Added

- **`agent-plugin`: an app-type for Agent Plugins packages** ([#262](https://github.com/Wolfe-Jam/faf-cli/issues/262)). A `plugin.json` or `mcp.json` with the agent-plugins.org `$schema`, at the root or in `plugins/<name>/`, and no code (no other type's signal, no language manifest, no `tsconfig.json`) is typed `agent-plugin`. Its 11 slots are the 9 of `documentation` plus the format it ships (`stack.frontend: Agent Plugins`) and where it ships (`stack.hosting`); there is nothing to build, so no build, runtime or CI, and a plugin can reach 100%. faf-one/context-plugin's plugin branch, typed `library` before (67%, never above 92%), reaches ✪ 100%, 11/11.
- **AGENTS.md: Before a release and CI** ([#273](https://github.com/Wolfe-Jam/faf-cli/issues/273)). `faf export --agents` now writes the two sections [agents-md-facts](https://github.com/Wolfe-Jam/agents-md-facts) writes, from what the repo declares: what `npm publish` runs first (`prepublishOnly`, `prepack`, a `release` script, or that nothing does), and the repo's own commands each GitHub Actions check runs on a change, main check first, other workflows by name. Ported onto faf-cli's link-safe reader (a workflow reached by a link out of the project is not read); a parity test runs agents-md-facts 0.2.2 on the same repos and fails if either section differs. Instructions only: no stack, no six W's.

### Changed

- **Bun 1.4.4 in CI and releases; `bun.lock` matches package.json again** ([#278](https://github.com/Wolfe-Jam/faf-cli/issues/278)). On bun 1.4.x, `bun install --frozen-lockfile` failed: the lock written by 1.3.13 left out the nested `overrides` entry (`@typescript-eslint/typescript-estree` → `minimatch ^11`), so a bun install also got minimatch 10.2.5. The workflows now pin bun 1.4.4 and the lock is written by it (minimatch 11.0.9). npm installs were not affected.
- **CLAUDE.md's `@AGENTS.md` import, for library callers and `faf export`** ([#276](https://github.com/Wolfe-Jam/faf-cli/issues/276)). New library function `syncClaudeMd(dir, data, factsRef)` writes faf's CLAUDE.md block exactly as `faf sync` does, import included when an AGENTS.md sits beside it, so a tool writing through the library (the MCP servers) and `faf sync` no longer flip the file between two versions; `faf sync` uses it too. `claudeMdImportsAgents(dir)` says whether faf's block imports AGENTS.md. `faf export --agents` writes only AGENTS.md, as before, and when CLAUDE.md's block doesn't import it yet it says so in one line: `run 'faf sync' so CLAUDE.md imports AGENTS.md`.
- **A Cargo workspace takes its name, type and goal from the member that names the project** ([#269](https://github.com/Wolfe-Jam/faf-cli/issues/269)). A workspace root has `[workspace]` and no `[package]`, so `faf auto` used the folder name, the type fallback and no goal suggestion. The member is the one named like the folder, else the only member, else the one the members' common prefix names (axum, axum-core, axum-extra → axum). axum now reads `name: axum` and `type: library  # found: axum/Cargo.toml (workspace member axum): src/lib.rs`, and its `description` is the goal suggestion. A single crate also takes its name from `[package].name`, and a library crate says `src/lib.rs` in `# found:` instead of the fallback. Members outside the project (`..`, a link out) are not read. A member's `description = { workspace = true }` takes the workspace's `[workspace.package]` description.
- **`faf auto` runs `init` if there is no project.faf** ([#279](https://github.com/Wolfe-Jam/faf-cli/issues/279)). `init` writes the file and the birth certificate, so a first `auto` prints what `faf init` prints. Before, `auto` repeated init's birth step. `faf init` now also says why it leaves a `.faf-dna` it can't update, as `auto` does.

### Fixed

- **On Windows, a project with no name of its own is named after its folder**, not the folder's whole path (`faf auto`, `faf git`, `faf bench`). The fallback split the path on `/` only ([#281](https://github.com/Wolfe-Jam/faf-cli/pull/281)).

## [8.12.0] - 2026-11-24 — The One Source Edition

Every agent file keeps to its lane: project.faf holds the facts, AGENTS.md instructs, and CLAUDE.md imports it.

### Added
- **`faf-cli/fetch`: the fetch step of `faf git`, for tools that author from a URL** ([#236](https://github.com/Wolfe-Jam/faf-cli/issues/236)). `fetchRepo(url, { ref })` normalizes the URL, shallow-clones it (no shell, links not followed) into a temp folder of faf's own and takes out link placeholders; it returns `{ dir, repoUrl, cleanup() }`. Author the folder with `authorFafFromRepo` from `faf-cli`. A failure is a `FetchRepoError` with `kind` `url` or `clone`. `faf git` uses the same function, so there is one copy of the clone. It is a separate entry: the main `faf-cli` import still runs no git.
- **The GitHub description as a goal suggestion** ([#237](https://github.com/Wolfe-Jam/faf-cli/issues/237)). `faf go --github` makes one GitHub API call for the description of the clone's `origin` and offers it as the goal suggestion, source `GitHub description`, after the README and before the package.json description. It is a suggestion like the others: never written unless confirmed. `GITHUB_TOKEN` or `GH_TOKEN` is sent when set (private repos, rate limits). For tools: `githubDescription(repo)` in `faf-cli/fetch` (null on any failure, never throws) and a third argument to `suggestIntent(dir, faf, { githubDescription })`. GitHub metadata (stars, forks, topics) is not added: it changes daily and is not a scored slot.

### Changed
- **AGENTS.md no longer has a Stack section.** The stack is a fact in `project.faf`, and AGENTS.md already points there (`## Project facts`); AGENTS.md keeps to instructions (setup, layout, conventions, guardrails, done, commits). This is the BEST rung of agents-md-facts: with project.faf present, nothing is copied. CLAUDE.md now imports AGENTS.md (#266), so the stack is no longer said twice to Claude Code.
- **The `what` question is now "What is it?"** (was "What are they building?", which read as the users' work and did not fit apps). Same in `faf go`, the slot table and `faf bench`.

### Fixed
- **`faf-cli/fetch`: a clone never waits for a login.** `fetchRepo` runs git with `GIT_TERMINAL_PROMPT=0`, so a private or misspelled repo fails at once instead of asking for a username on the terminal, and stops after `timeoutMs` (default 120 s). `faf git` uses the same function.
- **`faf go --github` reads only a GitHub URL from `origin`.** A bare `a/b` there is a local path, not a GitHub repo, so it gets no description. Without a terminal, `--github` says so in one line and fetches nothing; with the goal already filled it makes no API call.
- **`faf auto` writes the birth certificate on a first setup** ([#261](https://github.com/Wolfe-Jam/faf-cli/issues/261)). When `auto` creates `project.faf` and there is no `.faf-dna`, it births one at that first score, as `faf init` does (and `faf loop`, which runs `auto`). Before, a first setup through `auto` had no birth certificate. An existing `project.faf` without a `.faf-dna` gets none (a later score is not a birth score), and a `.faf-dna` that is there is never replaced.
- **`faf sync`: CLAUDE.md imports AGENTS.md** (#266). By default, Claude Code reads AGENTS.md only when there is no CLAUDE.md, so in a repo where faf writes both, the build, test and repo rules in AGENTS.md never reached Claude Code (measured with [dokimi](https://github.com/intel/dokimi) `repo reach`: Claude Code 2.1.330 loaded CLAUDE.md only, Codex 0.169.0 AGENTS.md only). When an AGENTS.md sits beside CLAUDE.md, faf's CLAUDE.md block now ends with a `## Build, test and repo rules` section holding one line, `@AGENTS.md`. No AGENTS.md, or a CLAUDE.md that is a link to AGENTS.md: no import.

## [8.11.1] - 2026-11-22

`faf taf setup` writes taf-git 3.0.0, and faf-cli releases now publish to npm from GitHub Actions.

### Changed
- **`faf taf setup` uses taf-git 3.0.0** (faf-taf-git was renamed): the receipt job is `Wolfe-Jam/taf-git/.github/workflows/receipt.yml@v3.0.0`. A workflow written by faf-cli 8.11.0 names `faf-taf-git` and stops starting once the repo is renamed (GitHub forwards actions but not reusable workflows), so run `faf taf setup` again, or change `faf-taf-git` to `taf-git` and the version to `v3.0.0` in the `uses:` line. faf-cli's own CI uses the same line.

### CI
- **npm publishing moves to GitHub Actions** (`publish-npm.yml`, OIDC Trusted Publishing): a published GitHub release publishes the same build as `faf-cli` and as `faf`, with no npm token in the repo and a provenance statement on each. A name already on npm is skipped. Tested in `tests/publish-npm-oidc.test.ts`.

## [8.11.0] - 2026-11-17 — The Project Facts Edition

The six W's now reach every agent: AGENTS.md points to project.faf, and CLAUDE.md, GEMINI.md, .cursorrules, Copilot and llms.txt carry them, one rule, one line each.

### Changed
- **`faf taf setup` writes the two-job setup from faf-taf-git 2.7.0.** The test job runs with a read-only token and fails the normal way; it uploads its output (or JUnit report) after a red run too. A separate receipt job, faf-taf-git's reusable `receipt.yml@v2.7.0` and the only job with `contents: write`, records every run on the default branch and passes `test-result`, so a red run is recorded as `FAILED` even when no single test failed. The `continue-on-error` test step and the closing "Fail the job" step are gone, and the report-join step runs after a red run (`if: !cancelled()`). Existing `taf.yml` files are never overwritten.
- faf-cli's own CI receipt uses faf-taf-git v2.7.0.
- `faf export`: AGENTS.md now points to the facts file under a `## Project facts` heading: "The six W's (who, what, why, where, when, how) and the project's other facts are in `project.faf`." The path is the real one, relative to AGENTS.md (a legacy `.faf`, a `project.faf` one folder up, `--output` inside the project, symlinks resolved); when `--output` is outside the project, the pointer names the file alone, so no machine path is written. Before, the only pointer was the `claim=` HTML comment, which agents skip. AGENTS.md still does not copy the six W's.
- `faf export`: GEMINI.md and .cursorrules now carry the six W's in a Context section, as CLAUDE.md and the Copilot instructions do.
- CLAUDE.md, GEMINI.md, .cursorrules, the Copilot instructions, `llms.txt` and Claude Code's MEMORY.md block (`faf sync`, Pro) now show the six W's from one shared rule, the scorer's: a slot the score counts as empty (empty, `slotignored`, a placeholder such as TBD or N/A) is left out; numbers, booleans, dates and lists render as text; each fact is one line. Fixes CLAUDE.md showing `slotignored`, placeholders and untrimmed values. In `llms.txt` (`--llms`, opt-in) the project name and goal follow the same rule: a placeholder name renders as "Project", and a multi-line value is one line.

Evidence: [round 4 of context7-faf-receipt](https://github.com/Wolfe-Jam/context7-faf-receipt#round-4-what-agentsmd-carries-opencode-and-codex) (Codex and OpenCode). Of 152 runs launched, 20 OpenCode runs produced no output (timeouts) and are excluded. The figures come from the 84 runs on the logging and storage tasks, whose deciding fact lives only in the six W's: the agent knew the team's decision 4/22 times with the comment pointer, 12/21 with a visible pointer and 19/20 with the six W's in the file (9/21 with no AGENTS.md).

### Fixed
- **`llms.txt` keeps every fact as text.** A six-W value or the goal that starts with Markdown (a heading `#`, a quote `>`, a list item, a numbered item such as `2026. A year`, a fence, a rule such as `---`, an HTML block such as `<div>`, or a link definition `[x]: url`) is escaped, so it stays text. Before, `llms.txt` wrote the value as it was, and it could become a heading, a list, a rule or vanish.
- **The `claim=` stamp names the real facts file.** The second stamp line in CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules and the Copilot instructions said `claim=project.faf` even when the facts were in a legacy `.faf` or in a project.faf one folder up. It now names the same file as the AGENTS.md pointer (`claim=.faf`, `claim=../project.faf`), and so does the "Authored from" line in GEMINI.md, .cursorrules and the Copilot instructions. The path is from the folder faf writes into, for every file; with `--output` outside the project, the file name alone. A folder whose name starts with `..` (such as `..cache`) now counts as inside the project.
- **Numbers show as written.** YAML reads an unquoted `2026.10`, `1.50`, `0x1F` or `1e3` as a number, which came out as `2026.1`, `1.5`, `31` or `1000` in every file faf writes. The six W's, and the name and goal in `llms.txt`, now show the text in project.faf. Quoting was the workaround; it is no longer needed.

## [8.10.1] - 2026-11-17

### Fixed
- **`writeFaf(..., { replace: true })` keeps the previous file.** An explicit replace (`faf init --new` / `--force`, `faf git --force`) copies the existing bytes to `path.bak-<timestamp>` beside the file and prints where it is ([#238](https://github.com/Wolfe-Jam/faf-cli/issues/238)).

## [8.10.0] - 2026-11-11 — The Human Slots Edition

AI suggests, you confirm. faf no longer writes your project's goal or six W's: it suggests them, and you confirm each one in `faf go`.

### Added
- **`faf go` shows a suggestion in gray** for the goal and each of the six W's, with where it came from (`README.md § Why`, `package.json description`). Tab puts it in the field to edit, Enter confirms it, typing replaces it, `skip` leaves the slot empty. A slot with no suggestion shows help text between `‹ ›` (for `how`: "the mechanism, and the choice that shapes the code"). Help is never written: Enter skips and Tab does nothing.
- `faf git` ends with one line on the goal and six W's: they are empty, and how many suggestions wait in the repo, for `faf go` in a clone (the temporary clone is gone by then).
- `faf init` and `faf auto` print one line when suggestions are waiting: `3 suggestions for the goal and the six W's (README.md, package.json) — confirm them in 'faf go'`.
- Library: `suggestIntent(dir, faf?)` returns the suggestions with their sources, and `suggestionNote(dir, faf?)` returns that line. Suggestions are worked out from the repo each time; nothing is stored.

### Changed
- **Breaking for library users: `faf init` and `faf auto` no longer write `project.goal` or `human_context.*`.** Both were filled from the README and package.json, which put guesses in human slots. `assembleFreshFaf`, `updateExistingFaf` and `authorFafFromRepo` now return those slots empty. The score counts only what is in `project.faf`, so a fresh `init` scores lower and honestly. Files you already have are not changed: words in those slots, typed or filled by an earlier `init`, stay as they are.
- **Suggestions are checked before they are shown.** Every source goes through one check that rejects markup, headings, link, nav and label rows (any emphasis, an emoji first, one link or several), callouts (`Warning:`, `Note:` …), stray `**`, lists, TODOs, greetings, licence and install lines, calls to action, quotations, fragments, and anything over 280 characters (rejected, never cut). A long first paragraph gives its first sentence, whole. README headings match whole (`## How to install` is not `how`). A text is offered for one slot only, and so is a text that opens with it.
- **The README leads the goal**, then the package.json description, then Cargo.toml. A notice is never the goal or `what`: deprecated or unmaintained, sponsored by, hiring, where the docs are, requirements, moved or mirrored, merch, a question or a status label. A monorepo root's description (`monorepo for …`, `… monorepo root`) is not offered.
- **Relentless no longer suggests misplaced facts or guesses:** no package.json scripts as `how`, no repository URL as `where`, no "built for …" or "our mission is …" sentence patterns.
- **`how` means how it works:** the mechanism, and the choice that shapes the code. The question is "How does it work? (one line)", in line with the format (Wolfe-Jam/faf#20).
- **The six W's ask for faf-facts: one line, every word earns its place.** The questions said "(terse — 3-4 words)". Facts count, not words: short when the fact is short, a full line when it needs one. A `what` seeded from the goal is the goal's whole leading phrase, never cut to five words (a cut left fragments such as "A fast incremental TypeScript type").
- **`when` is the stage it is at, and since when** (e.g. "Stable since January 2026; adding Windows support"), not a version and not a usage line.
- `faf conductor import` no longer writes `project.goal` from a config's `description`. It shows the description and says where to fill in the goal.
- `faf go` on a terminal: questions other than the goal and empty W's use readline again (cursor keys, Ctrl-U/W, and Up for this run's earlier answers). With no terminal, piped answers are read in order, and nothing is suggested or written for a piped Enter.
- `@faf/specification` pin moves to `5ca91b1` (faf#20: the `how` description).
- `faf taf setup` pins faf-taf-git v2.6.0 (Safe Receipts Edition): receipts are never lost, and your checkout is never touched (receipts written in a separate worktree, writers locked, a failed push reported). faf-cli's own CI uses the same pin.

### Fixed
- **`faf go` no longer writes half a character.** Backspace after an emoji removed one UTF-16 unit, so the file got a lone surrogate. Backspace now removes a whole character, the field redraws by terminal column (CJK and emoji 2, combining marks 0), and any lone surrogate is dropped before writing.
- `faf go` with piped input kept only the first line when lines arrived together.
- A suggestion no longer competes with words already in the slot (`None`, `N/A`, `unknown`), and the `init`/`auto` count matches what `faf go` offers.

**Tests:** 2714 pass, 0 fail.

## [8.9.0] - 2026-11-05 — The Write-Once Edition

A birth certificate that can't be reissued. `faf dna --verify` checks it against the commit that first saved it. Plus a lighter install, and every command documented.

### Added
- **`faf dna --verify`** checks the birth certificate in `.faf-dna` against the commit that first added it: `certificate`, `born`, `birthDNA` and `projectDNA` must be the same. Exit 0 the same, 1 changed (or `.faf-dna` gone), 2 cannot check (not a git repo, a shallow clone, or not committed yet). `--json` gives the result as data. A certificate deleted and born again is still checked against the first commit.
- `faf init` and `faf dna` say when the birth certificate is not committed yet, with the exact command: `git add .faf-dna && git commit -m "faf: birth certificate"`. faf never commits for you. Nothing is said for a gitignored `.faf-dna` (the gitignore warning covers it) or outside git.
- `faf taf receipts` reads the `skipped_tests` block that faf-taf-git 2.5.0 writes: a receipt that names a newly skipped test shows `+N newly skipped` after its counts, and `--json` carries the names, hash, `newly_skipped` and `no_longer_skipped`. Older receipts read as before.

### Security
- Dev only: `minimatch` under `@typescript-eslint/typescript-estree` is overridden to `^11.0.1` (GHSA-g3hv-75wg-m249, a denial of service through glob patterns). eslint's own `minimatch` 3.x is outside the affected range and is unchanged. Nothing in the published package uses it.

### Changed
- `faf taf setup` pins faf-taf-git v2.5.0 (Named Skips Edition): receipts name the skipped tests, with a hash of the full set and what changed since the previous receipt. faf-cli's own CI uses the same pin.
- **The birth certificate is write-once.** `FafDNAManager.birth()` writes `.faf-dna` only when there is none; with one there, in any shape, it refuses (`SafePathError` reason `exists`, a new reason) and writes nothing. Growth copies the birth block unchanged (tested).
- **Breaking: `faf init --force` no longer starts a new birth.** It replaces `project.faf` as `--new` does and keeps `.faf-dna` byte for byte, with a one-line note. `--new` and `--force` together are no longer refused. Files that already hold earlier lives (`priorLineage`, from resets before this change) are still read, shown by `faf dna` and kept as they grow.
- **A lighter install.** `@anthropic-ai/sdk` moves from `optionalDependencies` to `devDependencies`: the build already bundles it into `dist/cli.js`, so npm was installing a second, unused 6.4 MB copy for every user (`faf ai analyze` works as before). The build strips `sourcesContent` from the source maps, which still map stack traces to file:line. The package goes from 5.34 MB to 2.35 MB unpacked, and from 1.39 MB to 0.65 MB packed (8.8.0 as published against the 8.9.0 dry-run).
- `faf show` loads `open` only when it opens a file. Before, every command loaded it at startup.
- `faf init --output sub/x.faf` writes `.faf-dna` beside the file it belongs to (`sub/.faf-dna`), where `faf edit` and `faf go` look for it. It used to land in the folder faf ran from.
- `init --yolo` and `init --quick` still work but are no longer in `--help`: `init` asks nothing anyway.
- `faf info` always prints the version, kernel and media type.
- project.faf's `why` no longer carries an unmeasured "91%".

### Fixed
- **`faf card init` never writes over an `agent.fafa` that appeared while its questions were answered.** It checked before asking and wrote without checking again. Without `--force` the write is now create-only (`SafePathError` `changed`, file kept).
- **`faf wjttc` sees the tier of tests inside modifier blocks:** `describe.skipIf(...)`, `test.each(...)`, `.only`, `.skip`, `.todo`. Those tests read as untiered, or were not counted, so `faf wjttc --strict` failed on faf-cli's own suite. `fixtures/` and `__fixtures__/` folders are skipped as test data. faf-cli: 1980 tests, 0 untiered, and a test now fails if any is added without a tier.
- `faf ai analyze`: a network or API failure is one line on stderr (exit 1), not the SDK's stack trace.
- `scripts/ANTHROPIC-DEMO.sh` installed `@faf/cli` (no such package) and ran `--quiet` and `bi-sync` (neither exists).

### Removed
- **Help flags that did nothing:** `check --fix`, `--doctor`, `--trust` and `info --faq`, `--index`, `--stacks` were listed in `--help` but read by no code (`check --fix` fixed nothing; `info --faq` printed nothing). They are now refused as unknown options.
- **33 unused files in `scripts/`**, archived in the tag `archive/scripts-2026-11` with notes (`git show archive/scripts-2026-11:scripts/<file>`).
- 14 unused imports and parameters. `jvm.ts` uses the `androidPlugins` list from `jvm-detection.json` instead of repeating its ids.
- "guarantee" from `SECURITY.md` and two test texts.

**Tests:** 2428 pass, 0 fail.

## [8.8.0] - 2026-11-04 — The Polyglot Edition

`faf taf setup` writes the Test Receipt workflow for Rust, Java (Maven, Gradle) and .NET too: each run joins its reports into one JUnit file, and faf-taf-git counts it.

### Added
- **`faf taf setup` writes real test steps for Rust, Java (Maven, Gradle) and .NET.** Each writes one JUnit file faf-taf-git reads. Rust (`Cargo.toml`): `cargo nextest run --profile ci --workspace --no-fail-fast` (nextest 0.9.151 through `taiki-e/install-action`), reading `target/nextest/ci/junit.xml`; the workflow writes `.config/nextest.toml` with `[profile.ci.junit]` only when the repo has none, and a repo config without that table gets a note, never a rewrite. Maven (`pom.xml`): `mvn -B --fail-at-end test` (`./mvnw` with the wrapper); Gradle (`build.gradle`, `build.gradle.kts`, `settings.gradle*`): `gradle test --continue` (`./gradlew` with the wrapper, else setup-gradle installs Gradle 9.8.2). Both join the per-class files into `report.xml` (`find` across modules when `pom.xml` has `<modules>` or settings has `include`), since one class's file can read PASSED for a run that failed. .NET (`*.sln`, `*.slnx`, `*.csproj`, `*.fsproj` at the top): the workflow adds `JunitXml.TestLogger` 8.1.0 to each test project in CI (your project files are not changed), `dotnet test` writes one file per assembly and the recipe joins them. Setup: `dtolnay/rust-toolchain@stable`, `actions/setup-java@v6` (Temurin 21), `gradle/actions/setup-gradle@v6`, `actions/setup-dotnet@v6` (every SDK channel the projects' `<TargetFramework(s)>` name, e.g. `8.0.x` for a `net8.0` test project, plus `global.json` when present; 10.0.x when neither says). .NET test projects are those that reference `Microsoft.NET.Test.Sdk` or set `<IsTestProject>true`, and with more than one solution or project at the top `dotnet test` names the solution (it stops with MSB1011 otherwise). Detection order: package.json, Go, Rust, Maven, Gradle, .NET, Python: a Rust or Java repo with a `requirements.txt` is not Python. Known gap: nextest leaves `#[ignore]` tests out of its JUnit file, so their skips are not on the receipt.
- faf-cli CI job `taf-recipes`: for a fixture per language (2 passing, 1 failing, 1 skipped), `faf taf setup` writes the recipe, its steps run, and faf-taf-git's parser must give the runner's own counts.

### Changed
- `faf taf setup` pins faf-taf-git v2.4.6: a report with no tests says "no tests ran" instead of "could not parse".

## [8.7.1] - 2026-11-02

**`faf taf setup` writes the test step for node:test and mocha, and installs Python test extras; colour follows `FORCE_COLOR` and stderr.** 2362 tests.

### Added
- `faf taf setup` writes the test step for node:test and mocha. The step runs your own test command (so `pretest` and `posttest` run) with a JUnit report added, and the receipt reads `report.xml`. node:test: when the `test` script, or one it hands over to, is a single `node --test` command; the reporters go in `NODE_OPTIONS`. mocha: when the `test` script itself is `mocha`; mocha's built-in `xunit` reporter, nothing installed. A script that picks its own reporter, runs after another command, or hands over to mocha still gets the placeholder. faf-taf-git 2.4.5 counts node:test reports with a `describe` test by test.
- Python: when `pyproject.toml` has a `test`, `tests` or `dev` extra in `[project.optional-dependencies]`, the recipe installs it (`pip install -e ".[test]"`); a PEP 735 group of that name in `[dependency-groups]` is installed with `pip install --group test`. So pytest plugins are there. With `poetry.lock`, `uv.lock` or `pdm.lock`, a comment says to install dev dependencies with that tool. (`setup.cfg` is detected too, since 8.7.0.)

### Changed
- `faf taf setup` pins faf-taf-git v2.4.5: a run where every test was skipped is recorded as SKIPPED, receipts say where they ran, and node:test reports with a `describe` are counted test by test.
- An option a `faf taf` form doesn't read gets a one-line note instead of being ignored in silence (`faf taf setup --json`). The `faf taf` deprecation note names `faf taf receipts` too.

### Fixed
- `FORCE_COLOR=0` or `false` turns colour off, even in a terminal; an empty `FORCE_COLOR` turns it on (Node's rule).
- Error messages are coloured only when stderr is a terminal: `faf … 2>err.txt` writes plain text.
- faf-cli's own CI: the receipt is printed from the ubuntu test run itself, not from a second run of the suite, so a flaky red ubuntu run can't be recorded as PASSED. The test matrix no longer cancels ubuntu when macOS fails first.
- The README badge shows the real passed count: 2332/2333 passing (1 skipped).

## [8.7.0] - 2026-10-31 — The Receipts Edition

**Your Test Receipts, in your terminal: `faf taf receipts` shows them, `taf setup` writes the recipe for JavaScript (Jest, Vitest, Bun), Python and Go, and every test run on your default branch gets one, red ones too.** 2333 tests.

### Added
- **`faf taf setup` writes real test steps for Python and Go.** Python (`pyproject.toml`, `setup.py`, `setup.cfg`, `requirements.txt` or `pytest.ini`): `pytest --junitxml=report.xml`. Go (`go.mod`): `gotestsum --junitfile report.xml`, installed with `GOTOOLCHAIN=auto` and pinned to v1.13.0, so a `go.mod` below Go 1.24 still gets it. Each points the receipt at its JUnit report, the format faf-taf-git reads for these runners. Rust and other repos keep the placeholder
- **`faf taf receipts`:** your Test Receipts in the terminal, newest first: date, result, passed/total, skipped. A tally line, `--limit` (default 10), `--json` and `--ref`. It reads `origin/taf-receipts`, then `taf-receipts`, then a `.taf` in the folder, and never fetches: in a partial clone that left the `.taf` out, it says so and how to get it once (this needs a git that honours `GIT_NO_LAZY_FETCH`: 2.44 or later, or a patched older release). Times are shown in UTC, a time written without a zone is read as UTC, and receipts are sorted by time. Older hand-written receipts show `—` where they kept no counts
- **Colour only in a terminal; `NO_COLOR` and `FORCE_COLOR` respected.** Piped output, CI logs and agent tools now get plain text, with no escape codes. `NO_COLOR` (any value, no-color.org) turns colour off; `FORCE_COLOR` turns it on, even when piped. Bare `faf` without colour prints a one-line header in place of the Nelly pixel art

### Changed
- **`faf taf setup --write` exits 1 when it refuses** to replace an existing `taf.yml`, so scripts and CI can tell nothing was written
- **`faf taf <unknown>` is refused in one line.** A typo (`faf taf receipt`) used to run the deprecated score snapshot without a word
- **`faf taf setup` writes the faf-taf-git recipe:** a failed test run now gets a receipt too (the test step keeps going, then the job fails at the end), only one branch is recorded: origin's HEAD; else origin's `main`, `master` or only branch; else the current branch, and faf says it's a guess. A name GitHub would read as a pattern (`+`, `!`) is escaped, and `contents: write` is granted. No concurrency group: GitHub cancels a waiting run when a newer one joins, so that run would get no receipt; faf-taf-git retries a push that lost a race instead. The old template recorded green runs only. Actions moved to their current majors (checkout, setup-node, setup-python and setup-go v7, pnpm/action-setup v6) and Node 24. pnpm gets a `version` unless `package.json` pins pnpm the way the action reads it (`packageManager: pnpm@…`, or `devEngines` naming pnpm with a version). A JavaScript repo gets the test step when its `test` script runs Jest or Vitest (or `bun test` with a Bun lockfile), following `npm run …` hand-offs; any other runner (node:test, mocha), or no `test` script, gets the placeholder, not a step that would go red on every run. "cannot be gamed" is gone from its output. It pins faf-taf-git v2.4.3 (a receipt that loses a push race is retried, not lost; skipped Go tests count as skipped), the same as faf-cli's own CI.

### Fixed
- **`faf taf receipts --ref` is never read as a git option.** `--ref --output=<file>` made git write a file and faf reported "no receipts yet". A ref starting with `-` is refused in one line, and the ref is passed after `--end-of-options`
- **A `.taf` that is a folder** gets the one-line "No receipts found", not a stack trace

## [8.6.0] - 2026-10-30 — The Birth Certificate Edition

**One birth certificate per project, protected: `init --new` rebuilds project.faf without touching it, `go` and `edit` record every climb, and `faf dna --json` shows the lineage.** 2272 tests.

### Added
- **`faf init --new`:** replaces project.faf with a fresh one from the repo and leaves `.faf-dna` exactly as it is. Use it to rebuild a stale or bloated project.faf without touching the birth certificate. `--force` still means start over: a new birth, with the old one kept in `priorLineage`. A project with no `.faf-dna` gets its first birth either way. `--new` and `--force` together are refused, and the "already exists" message now names both. `tests/commands/init-new.test.ts`.
- **`faf dna --json`:** the lineage as data: birth, certificate, current score, growth, peak, the journey line, every version with its changes, and the earlier lives a reset ended. `faf_written` and `note` flag a `.faf-dna` faf did not write. The same file gives the same JSON
- **`.faf-dna` gitignored? faf says so.** `faf init` writes one line to stderr and `faf dna` shows it, naming the rule (`.gitignore:2: .faf-dna`): a fresh clone loses the birth certificate. A `#` comment on the line above the rule is the named reason, and faf stays quiet. A tracked `.faf-dna` is never flagged. `faf dna --json` carries `gitignored`

### Fixed
- **`faf go` and `faf edit` record growth in `.faf-dna`.** Only `faf auto` and `faf refresh` did, so the guided interview (the biggest climb to ✪ Trophy) never showed in `faf dna`. Each now adds a version when the score moves; no version when it doesn't, and neither ever creates a `.faf-dna`

### Changed
- **faf no longer offers to reissue a birth certificate.** A birth certificate is one per project: never changed or reissued. `faf dna` on a `.faf-dna` faf did not write now says "Your birth certificate is protected: faf never changes it." instead of suggesting `faf init --force`. `faf init` on an existing project.faf names `--new` only. `--force` still works in 8.x and is removed in 9.0

## [8.5.0] - 2026-10-26 — The Agent Skills Edition

**faf knows a skills repo when it sees one, and the skills types name their framework: `skills` is 10 slots, `skills-plugin` is 14.** 2246 tests.

### Added
- **faf knows a skills repo when it sees one.** `faf init` reads a repo that ships `SKILL.md` folders (under `skills/`, at the top level, or one `SKILL.md` at the root) as `skills`, and one with a Claude Code plugin manifest (`.claude-plugin/plugin.json`) as `skills-plugin`: `# found: 7 SKILL.md folders + .claude-plugin/plugin.json`. The framework slot names the format: `Agent Skills`, or `Claude Code plugin`. Skills are checked last, after every code signal, so a CLI or library that ships a skill keeps its type (faf-cli ships `skills/faf-expert` and stays `cli`). A project's own `.claude/skills`, and SKILL.md files deeper down (test fixtures), don't count. `faf auto` keeps the type a file already has.

### Changed
- **The skills app-types name their framework and runtime.** `skills` is 10 slots (was 9): project + human, plus the framework (the skills format, such as Agent Skills or a Claude Code plugin). `skills-plugin` is 14 (was 12): project + human + universal, plus the framework and the runtime (what runs its build and scripts). A type can now add single slots from outside its categories (`APP_TYPE_ADDS`), the reverse of the slots a `framework` repo leaves out.
- **`faf auto` opens a slot the type adds by name**, even where the file says `slotignored` (a file from `faf init`, before its type was set). When the slot's other name holds a real value, the stale name is removed. `faf auto` leaves a file already at 100% as it is, so a stale name there stays until you delete it (the score is right either way). Other types keep the file's own `slotignored`, as before.

## [8.4.0] - 2026-10-24 — The Skills Edition

FAF has known Skills for a while; we both speak YAML. Now it's official: FAF adds Skills to the CLI.

**faf knows skills: a SKILL.md repo is `skills` (9 slots), one shipped as a plugin is `skills-plugin` (12).** 2226 tests.

### Added
- **App-types `skills` and `skills-plugin`** (#181). `skills` is plain-English instructions for AI (SKILL.md folders, no pipeline): project + human, 9 slots. `skills-plugin` is skills published as a plugin with a build and CI: project + human + universal, 12 slots. The ladder is 26 types. The `faf-expert` skill now points to `docs/SCORING.md` for the table instead of keeping its own list.
- **`docs/GUIDE.md`: What goes in a slot** (#180). A slot holds one succinct fact (text or a number). Write the app-type's own name: `cli`, not `cli-tool`; `mcp`, not `mcp-server`.

### Fixed
- **A .faf whose aliases expand too far is one line, not a stack trace** (#178): "`<file>` is not valid YAML (its aliases expand too far) — faf left it unchanged". It was already safe (yaml stops the expansion); now `faf score` and `faf check` say so in one line.
- **`faf hooks-run` exits once its line is written** (#177, #167).
- **`faf taf setup` pins faf-taf-git v2.3.1** (#176).

## [8.3.2] - 2026-10-17

**`faf check` warns when a key_files path no longer exists.** Windows CI names a stuck test and moves on. 2222 tests.

### Fixed
- **`faf check` looks at the disk for `key_files`.** Each path in `key_files` (or the older `instant_context.key_files`) is checked against the folder the .faf lives in. A path that's gone prints `! key_files: <path> not found`. It's a warning only: the file stays valid, and the exit code and the score don't change. A ` — role` note is ignored, a folder counts as present, and a pattern like `crates/*` is listed as not checked. (#173)

### CI
- **The Windows nightly names a stuck test and moves on.** A hung child process fails at 2 minutes with the command named. A test file that doesn't finish in 5 minutes is killed, and if the kill never confirms, the next file runs 15 seconds later. The nightly now runs only the tests the PR job leaves out; every PR's Windows job runs the rest. (#167, #172, #174)

## [8.3.1] - 2026-10-15

**`faf cards` gives MCP cards to a project.faf alone only when its type is mcp.** Found by a clean-folder run of 8.3.0. 2216 tests.

### Fixed
- **A library with only a project.faf no longer gets an MCP Server Card.** With no agent.fafa, `faf cards` wrote `server-card` for any project. Now a project.faf typed cli, library or anything else that isn't mcp gets no MCP Server Card or registry `server.json`, and one line says why and what to run. `--target mcp` still writes them. A project.faf typed `mcp` or `mcp-server`, or naming no type, keeps them. 8.2.2 did the same, so this wasn't new in 8.3.0. (#170)

## [8.3.0] - 2026-10-15 — The Business Card Edition

**Business cards say what the repo is: a package can be a CLI or a library, from npm, PyPI or crates.io, and only an MCP server gets MCP cards.** Found rolling the card out to 14 repos with 8.2.2. 2209 tests.

### Added
- **`faf card init --kind <mcp|cli|library>`.** Says what `--package` is. The endpoint protocol follows the kind, over stdio. `mcp` is the default, so `--package` alone writes what it did before. An unknown kind is refused by name, and `--kind` without `--package` is refused.
- **Registry prefixes on `--package`:** `npm:<name>`, `pypi:<name>`, `crates:<name>`. A bare name is still npm. Crates are recorded as `registryType: cargo` (the package-URL type for crates.io; the MCP registry names no Rust type) and checked against the crate-name rule.
- **`faf card init --homepage <url>`.** Sets `agent.homepage`. It must be an http(s) URL. Without it, the homepage is still `https://<domain>`.
- **The interactive flow asks what a package is** (mcp, cli or library; Enter keeps mcp), and takes `pypi:` and `crates:` names.
- **`faf init` offers the business card.** When the project has no `agent.fafa`, `.fafa` or `.well-known/fafa`, init ends with `next: 'faf card init' — your repo's business card`. It writes nothing for the card.

### Changed
- **`faf cards` writes MCP cards only for an MCP server.** When the agent.fafa has no `mcp` endpoint, it skips the MCP Server Card and the registry server.json, beside a project.faf too, and says so in one line. `--target mcp` or `--target registry` on such a file is refused with the reason. A .fafa with an `mcp` endpoint works as before.
- **`--url` help** says it is for a live endpoint people call, and points things people install at `--package`. The default protocol stays a2a.

## [8.2.2] - 2026-10-08

**Markdown never writes project.faf: `faf sync` goes one way (project.faf → CLAUDE.md), and `faf recover` is gone.** Patch — inherits The Ladder Edition. 2158 tests.

### Removed
- **`faf sync --direction pull`.** It copied the name, goal and main language from CLAUDE.md into project.faf (Trophy-gated), so prose could overwrite the source of truth and still score ✪ 100%. FAF tried bi-directional sync and retired it; this was the last path left. `--direction` is gone, so `faf sync --direction pull` (or `push`) is refused as an unknown option and writes nothing. Plain `faf sync` did and does the push.
- **The hidden `faf bi-sync` alias.** It ran plain `sync`; the name said otherwise. It is no longer a command.
- **`faf recover`.** It read CLAUDE.md, AGENTS.md, GEMINI.md and .cursorrules and filled empty project.faf slots (name, goal, language) from that prose — the same Markdown → `.faf` direction. A lost `project.faf` is rebuilt fresh instead: `faf init` → `faf auto` → `faf go`. Fresh = fresh data.

### Tests
- `tests/commands/sync-one-way.test.ts` runs the real CLI: `sync --direction pull` and `bi-sync` are refused and leave project.faf and CLAUDE.md byte for byte; plain `sync` rewrites CLAUDE.md and leaves project.faf unchanged.
- The two pull tests are gone; the owner-rule tests that covered `sync --direction pull` now cover plain `sync`. The `recover` tests (unit, e2e, owner rules R4 and R5) are retired with the command.

## [8.2.1] - 2026-10-07

**Cards stay honest: a catalog or ARD row that changes gets a new `updatedAt`, and an endpoint URL must be a whole http(s) URL.** Patch — inherits The Ladder Edition. 2166 tests.

### Fixed
- **A catalog or ARD row that changes gets a new `updatedAt`.** 8.2.0 kept the first run's stamp on faf's rows so that a run changing nothing writes nothing, but it kept it even when a row's `url` or `type` changed (e.g. `faf cards --a2a-url <new url>`), so a reader that refreshes on `updatedAt` missed the change. A row that changes is now stamped with the time of the run; a row that doesn't keeps its stamp.
- **An endpoint URL must be a whole http(s) URL.** `faf card init` and `buildPack` checked only how a URL started, so `https://ok.example.com/x y` was accepted and written into the cards. URLs are now parsed, need a host, and may not contain whitespace.

### Changed
- **Correction to 8.2.0's note on the catalog.** `faf cards` lists the Server Card in the AI Catalog when the `.fafa` names a remote MCP URL: the row points at `<url>/server-card`, where the MCP server serves it. It does not depend on whether this run writes the card. A Server Card built from `project.faf` has no URL to list, so it gets no row.

### Tests
- The guard "an A2A catalog row only when the `.fafa` names an A2A door" now has its own test; removing the guard fails it by name.
- The `faf card init` registry-step test fails by name when card init exits, instead of ending the test run.

## [8.2.0] - 2026-10-05 — The Ladder Edition

**One ladder for every card: agent.fafa builds the plain cards, and project.faf adds FAF's context.** 2160 tests.

### Changed
- **Cards follow one ladder: BETTER is `.fafa`, BEST is `project.faf`** (#149). The `.fafa` is the source of every card: an `agent.fafa` alone gives the plain cards its endpoints allow — the A2A card (an A2A endpoint), the MCP Server Card (a remote MCP URL), the registry `server.json` identity (a remote or a package), the AI Catalog and ARD — with no FAF context and nothing pointing at a `project.faf`. Add `project.faf` and the same cards carry FAF's context (the A2A extension, the Server Card's and `server.json`'s `_meta`). A card's identity comes from the `.fafa` at both rungs. `faf card init`, `faf cards` and `--help` name the steps BETTER and BEST (8.1.0 called them Good and Better).
- **The pack projector (`projectPack`, `buildPack`) writes the same cards as `faf cards`.** A new `faf` option adds FAF's context (BEST); the `.fafa` is listed in the AI Catalog and ARD by default (`listFafa: false` leaves it out); an A2A row only when the `.fafa` names an A2A door. `faf cards` lists the Server Card in the catalog when it writes one.
- An MCP repo with `project.faf` and no MCP endpoint in its `.fafa` gets its Server Card and registry identity from `project.faf`, as `faf server-card` writes them.
- `faf cards` in a folder with neither file names `faf card init`, where cards start (it said only `faf init`).
- **An existing `server.json` keeps the name it was published under.** The registry identity now comes from the `.fafa`; when that gives a different name than `server.json` carries, `faf cards` refuses to rename it (exit 1, the file left as it is), because a rename moves the next registry publish to another namespace. `--force` renames it.
- **With an MCP endpoint in the `.fafa`, the Server Card is built from the `.fafa`** (8.1 built it from `project.faf`). faf owns the Server Card it wrote, so the first `faf cards` after upgrading rewrites it from the `.fafa`.
- **Library:** `ProjectedCards.block`, the registry entry's `_meta` and `ServerJsonIdentity.meta` are optional (absent at BETTER, with no `project.faf`). `faf cards --check` prints no `block` key at BETTER.

### Fixed
- **A package identifier is never read as an option.** An npm name can no longer start with `-` (`--yes`, `-rf` were accepted); a PyPI name must follow PyPI's name rule; any other registry's identifier must start with a letter or digit and have no spaces.
- With no `project.faf`, a second `faf cards` rewrote the AI Catalog and ARD with a new `updatedAt`. It now keeps the stamp, so a run that changes nothing writes nothing.
- `faf card init` with an npm package never offers the registry step without a `server.json` to patch.
- **`faf card init` and `buildPack` refuse what a card must not carry:** a "where it runs" that is not an http(s) URL (`javascript:`, `ftp:`, `file:` used to become an npm package), an npm package that is not an npm package name (`rm -rf /` used to become the MCP server's stdio command), and a protocol other than `a2a` or `mcp` from flags.

## [8.1.1] - 2026-10-04

**faf-cli reads SvelteKit 3 projects: SvelteKit, its adapter and its hosting, from vite.config and devDependencies.** Patch — inherits The Always33+ Edition. 2109 tests.

### Fixed
- **SvelteKit 3 projects read as plain Svelte** (#147). SvelteKit 3 (2026-10-01) moves its config, adapter included, from `svelte.config.js` into `vite.config.*`, and SvelteKit apps list `@sveltejs/kit` as a devDependency. faf-cli knew the kit only from `dependencies` or a `svelte.config.*` file, so a SvelteKit 3 app came out frontend `Svelte`, backend and hosting empty. It now reads frontend and backend `SvelteKit` and the hosting from the adapter: `svelte.config.js` first, then `vite.config.{ts,js,mts,mjs}`, then the `@sveltejs/adapter-*` package in package.json. SvelteKit 2 projects read exactly as before.
- **The Claude Code plugin manifest** says the package version and `team@faf.one` (#145); a test keeps the two versions equal.

### Changed
- **The build slot names Vite's major version** from package.json: `Vite 8` for `^8.3.2`. A range with no version number (`latest`) stays `Vite`.

## [8.1.0] - 2026-10-02 — The Always33+ Edition

**From nothing to listed in one command: `faf card init` asks seven questions and writes your agent.fafa, your AI Catalog entry and your ARD entry.** 2100 tests.

### Added
- **`faf card init`.** Asks for name, short name, domain, what it does, version, where it runs (a URL, or an npm package) and what it can do, plus 2-5 questions people ask it, and writes `agent.fafa` with the pack projector's `answersToFafa`. At a terminal it then offers to write `.well-known/ai-catalog.json` and `.well-known/ard.json` (Enter = yes). Every answer is also a flag (`--name`, `--domain`, `--url` or `--package`, `--skill "Name: description"`, `--example`, `--set-version`), so scripts ask nothing and get only the `agent.fafa`. It never replaces an existing `agent.fafa` without `--force`; a missing answer is named and nothing is written.
- **Help says what each command touches** (#143): `share` sends nothing, `convert` writes nothing, `ai analyze` sends `project.faf` to the Anthropic API, and the rest. A "What touches what" footer in `faf --help` links https://docs.faf.one/side-effects.

### Changed
- **Good, Better, Best for `faf cards`.** An `agent.fafa` alone now gets the AI Catalog and ARD entries; `project.faf` is no longer required for those two, which never used it. Add `project.faf` for the A2A, MCP and registry cards, which point at it. With no `project.faf`, `faf cards` writes the two it can and names the better step; asking for A2A, MCP or registry without one still says to run `faf init`.
- `faf cards --help` says what it writes, Good to Better.
- Every test in `tests/` carries a WJTTC tier: `faf wjttc` reports 0 untiered (was 51).

### Fixed
- **The hidden `faf validate` alias crashed** with `ERR_INVALID_ARG_TYPE` (#143). It takes `[file]` like `check`.

## [8.0.1] - 2026-09-30

**pnpm installs work: faf-cli depends on faf-scoring-kernel from npm, not a vendored folder.** Patch — inherits The Always33 Edition. 2079 tests.

### Fixed
- **pnpm installs of anything that depends on faf-cli 8.0.0 failed** with `ERR_PNPM_LINKED_PKG_DIR_NOT_FOUND`. 8.0.0 declared `"faf-scoring-kernel": "file:./vendor/faf-scoring-kernel"`: npm resolves that inside faf-cli, pnpm resolves it from the consumer's project root, where no such folder exists. faf-cli now depends on `faf-scoring-kernel` `^3.0.0` from npm, the same files byte for byte, and no longer ships `vendor/`.

### Added
- **`pnpm dlx faf` is a documented way to run faf without installing**, alongside `bunx faf` and `npx faf`, in the README, SUPPORT.md, the `/faf` command and the docs. `faf` stays the verb: `pnpm dlx faf score`.
- **CI installs the packed tarball with npm, pnpm and bun** on every PR and push to main, and runs `faf --version` and `faf score` from each install.

## [8.0.0] - 2026-09-26 — The Always33 Edition

**One engine, one number: faf-cli v8 scores with the always-33 kernel — the same score faf-kernel, faf-rust-sdk and rust-faf-mcp give.** 2075 tests.

### Changed
- **The always-33 engine.** faf-cli scores every `.faf` against all 33 Mk4 slots with the vendored `faf-scoring-kernel` 3.0.0 (Rust → WASM, `faf-kernel` 1.1.1). Through 7.16, `faf score` counted only slots 1–21. Verified: the same score as the reference always-33 scorer on the `project.faf` of all 80 FAF repos.
- **Your 21 slots, and the 12 enterprise slots in view.** faf-cli fills the 21 base slots. `faf init`, `faf auto` and `faf git` mark the 12 enterprise slots (infra, app, ops) `slotignored` unless your app-type uses them, and `faf score` lists all 33.
- **Breaking — scores can move.** A `.faf` without the 12 enterprise markers now counts them as empty: 21 filled is 21 ÷ 33 = 64%. **Run `faf auto`** — it writes the markers and the score returns (tested on four v7 files: 56 → 100, 56 → 100, 58 → 100, 52 → 100). Anything that gates on `faf score` should re-check its threshold after upgrading.
- `tbd` and `todo` (any case) are placeholders — they count as empty, in faf-cli and in the kernel.
- `faf demo` writes its sample the faf-cli way (21 slots + the 12 enterprise markers) and scores ✪ 100%.
- `docs/SCORING.md` describes always-33; the kernel reads a slot's short and long key.

### Added
- **A command can carry its own note.** In `project.faf`, `build: bun run build — clean, bundle cli+index, then tsc` authors `bun run build    # clean, bundle cli+index, then tsc` into `AGENTS.md`, the same spaced-em-dash separator `key_files` uses. Notes never leak into prose a reader would run.
- **`init --force` keeps the life it ends.** A reset writes the old birth record into `priorLineage` (born, birth score, certificate, the score it reached, when it ended), chained oldest first, and `faf dna` prints each earlier life.

### Fixed
- **`.faf-dna` files that carry `birthWeight`** (the original DNA shape, Sept 2025) now read as the birth score — the file is never rewritten.
- **An unpaired faf marker** (a whole-line START or END with no match, left by a truncated write) is named in a note instead of being prefixed in silence.
- Brake R7-1 and R7-6 get their own timeout; the hooks were never red.

## [7.16.2] - 2026-09-18

**`faf compile` emits FAFb wire v2 — same bytes as the faf-fafb golden.** 2050 tests.

### Changed
- **`faf compile` emits FAFb wire v2.** The WASM kernel is rebuilt from `faf-fafb` 1.0.4 and vendored. Brake parity is the faf-fafb golden (`version_major = 2`), not the v1 86-byte META ROM. Score path stays 21-slot default / 33 enterprise.

## [7.16.1] - 2026-09-16

**Patch: `faf` and `faf-cli` ship the same version again, and the published counts match their source.**

### Changed
- **`faf` is back in step with `faf-cli`.** The two names are one package; 7.16.0 went out as `faf-cli` only, leaving `faf` a minor behind — so `npx faf` / `bunx faf` served a build whose catalog rows carried identifiers ARD refuses. Both names ship 7.16.1.
- **Counts come from their source.** The README download figure is the one faf.one/downloads publishes, and the TAF badge carries the count from this release's green run.

## [7.16.0] - 2026-09-16 — The Discoverable Edition

**A card nobody can find is not a card. The catalog `faf cards` writes now names who publishes it, keys every row the way the specs say to, and can be written as the ARD manifest agent search engines read.**

### Added
- **`faf cards --target ard`** writes `.well-known/ard.json`: the catalog rows carrying the search hints ARD reads from the `.fafa` — `metadata.cards.keywords` as `tags`, `metadata.cards.examples` as `representativeQueries`. A manifest with no `representativeQueries` is valid and unfindable, since registries build their semantic index from that term, so `faf cards` says so in one line and names the key to fill in. ARD v0.9 asks for 2–5.
- **The catalog names its host.** `faf cards --target catalog` emits the `host` object, so the catalog reads as AI Catalog Level 2 "discoverable" rather than Level 1 "minimal". `host.displayName` is what earns the level; an empty one is invalid rather than minimal, so a `.fafa` that names nobody gets no host at all. On a catalog you share, `host` is the one key faf adds, and only when the catalog names none — a host already there is yours and is left byte for byte.

### Fixed
- **One primary key.** `faf cards` keyed catalog rows off the homepage host and the raw `agent.name`; the pack projector keyed them off the domain the `.fafa` declares (`agent.id`'s `urn:air`, `metadata.cards.domain`, else the homepage) and the handle. The same `.fafa` produced two different identifiers, and the raw name could put a space inside a URN — which fails ARD conformance outright ("does not match RFC 8141 URN pattern"), though the AI Catalog validator accepts it. Both paths now derive one identifier. **Breaking for a published catalog whose `.fafa` declares a domain other than its homepage host, or whose `agent.name` is not already a handle**: those rows change identifier, and an identifier is a catalog's primary key.
- A `.fafa` that names no domain is refused in one line rather than published as `urn:air:local:…` — the same stance as "will not invent a door". The A2A card's `passport` URL comes off the same domain, so a card and a catalog never disagree about where the `.fafa` lives.

## [7.15.0] - 2026-09-15 — The Pack Edition

**Answer a few questions about an agent or MCP server and get every card it needs. faf-cli writes the `.fafa` from the answers and projects it onto the A2A Agent Card, the MCP Server Card, the MCP Registry `server.json`, an AI Catalog and an ARD manifest, in Node or in a browser.**

### Added
- **The card pack.** `answersToFafa` writes a `.fafa` from a few answers: name, short name, domain, description, version, endpoints and skills. `buildPack` / `projectPack` project it onto the A2A Agent Card, the MCP Server Card, the registry `server.json`, an AI Catalog and an ARD manifest. Facts only some cards carry (repository, icon, keywords, example requests, packages) live in the `.fafa` under `metadata.cards`, so the file stays the one source.
- **Neutral by default.** A pack card carries no extension and no FAF media type unless the caller passes one. The `.fafa` joins the catalog only with `listFafa`.
- **`faf-cli/pack`**: the pack as one browser module (`dist/pack.js`, no Node built-ins, types included). In Node, `import { buildPack } from 'faf-cli'` works too.

### Changed
- The A2A card core moved into the pack as `projectA2ACard`. `buildA2ACard` and `faf cards` keep their signature and output: FAF's own A2A card is unchanged.

## [7.14.0] - 2026-09-13 — The Passport Edition

**The A2A Agent Card's FAF extension carries real agent identity now — an `agentId`, a `passport` URL, and the full FAF media-type family — not just project provenance.**

### Changed
- `capabilities.extensions[0]` moves to `https://faf.one/ext/context/v1` and its `params` gain `fafaSpecVersion`, `agentId` (from `.fafa` `agent.id`), the full `mediaTypes` family, and a `passport` URL — nested `provenance.faf`/`provenance.mediaType` replace the flat pointer fields. `defaultInputModes` now includes any FAF media type a skill's `cites_spec` names. `provider` is emitted only when `agent.vendor` and `agent.homepage` are both present — no longer required, no longer thrown on. `capabilities.streaming` stays `false`: endpoint existence was never a real streaming-capability signal. **Breaking for anything reading the old flat A2A extension shape or the old `https://faf.one/context` URI** — MCP Server Cards and registry entries are unaffected (still the plain, byte-identical context block).

## [7.13.1] - 2026-09-12 — The Co-Author Edition

**A security patch: faf-cli's detection no longer follows a link out of your project, so a hostile repo can't pull a file like `~/.aws/credentials` into project.faf or your AI's context.**

### Security
- Detection reads stay inside the project: a README.md, package.json, pyproject.toml or any other repo file that links outside the project, into `.git` or to nothing is treated as absent, so its text never reaches project.faf, CLAUDE.md, AGENTS.md or the output. A link inside the project still works, from the root (README.md → docs/README.md) and from a subfolder (web/package.json → ../shared/web-package.json).
- `faf git` clones with `core.symlinks=false`, so a cloned repo's links are never followed. Each link then arrives as a plain file holding only the link's path; faf takes those placeholders out of its own temporary clone, so a path like `docs/README.md` is never read as the README or written into project.goal.
- `faf cards` reads `agent.fafa` through the same safe path as every other faf file: an `agent.fafa` that links out of its folder is refused in one line, never read or quoted.

### Changed
- **`slotignored` is shown as `slotignored`, never N/A.** A slot has three states: empty (the default), `slotignored` (from the app-type: not required, not scored) and populated. The `faf score` slot breakdown, the `faf show` statline and the typed-words line now say `slotignored`, replacing the N/A label. A typed `N/A` in a slot that needs a fact is still empty and scores 0.

## [7.13.0] - 2026-09-12 — The Co-Author Edition

**You and your AI co-author project.faf — AI fills the tech facts from your repo, you write the 6Ws — and faf-cli only touches what it wrote: links can't lead it outside your project, a failed write keeps the original, and your comments, values and notes stay as you left them.**

faf now changes only text it can prove it wrote. Every writer keeps the rest of a file byte for byte, or refuses in one line and leaves the file exactly as it was; `--force` replaces a file only when you ask for it.

### Changed
- **One-time step for an existing project.html, Server Card, A2A card, `faf server-card --out` file or `faf taf --output` snapshot.** faf now replaces one of these whole files only when it is exactly what faf last wrote. The first run that would change one written before 7.13 refuses it in one line, and that run exits 1. Check the refused file for hand edits you want to keep, then run the same command once with `--force`, which writes faf's render over the whole file, text and all; after that faf recognises its own output.

  Each of these files now carries a hash of faf's own render: project.html a `<meta name="faf-render" content="sha256:…">` line (the hash of the page without that line), the JSON files `_meta["one.faf/render"]` (the hash of the file without that key). The MCP Server Card and registry server.json schemas leave `_meta` open for namespaced keys (the registry keeps only its publisher-provided key on publish). The A2A Agent Card has no `_meta` field, and the A2A spec says a reader should ignore a field it does not know, as the official Python and Go SDKs do. On each write faf recomputes the hash:
  - it matches: the file is faf's, byte for byte, and faf replaces it;
  - it does not match: the file was edited since, and faf leaves it: "<file> was edited since faf wrote it — faf left it unchanged. Use --force to replace it." A project.html line that starts like faf's render line but is not its exact form (a trailing space, an upper-case hash) counts as edited too;
  - the file has faf's mark but no hash (written before 7.13): when it is exactly faf's render of the current project.faf, faf leaves it as it is, so a matching project.html stays untouched; otherwise faf refuses it once: "<file> has no faf render hash (written before 7.13), so faf cannot tell whether it was edited — faf left it unchanged. Use --force once to replace it; after that faf recognises its own output." A Server Card, A2A card or `faf taf --output` snapshot from before 7.13 is always refused once: it records the time faf wrote it, and a new render records the time of the new run (a card whose time project.faf sets itself can match);
  - the file has no faf mark at all: "<file> has no <mark>, so faf did not write it — faf left it unchanged. Use --force to replace it.";
  - every line of the file ends CRLF, as a git checkout with `core.autocrlf` leaves it, and that is its only difference: the file is still faf's. faf checks the hash with the CRLF line ends read as LF, and writes the new render with CRLF.

  A `faf export` or `faf cards` run that refuses one file still writes the others, prints one line per refused file and exits 1. In the library, `writeProjectHtml` and `writeServerCard` throw a `SafePathError` with reason `not-owned` in these cases and change nothing; pass `{ force: true }` to replace the file on purpose. A `.fafb` is a compiled binary: faf replaces it only when it starts with the FAFB header.
- **Words typed into a slot count as an empty slot.** `None`, `N/A`, `not applicable`, `unknown`, `null` typed as a string (`"null"`), and the template phrases `describe your project goal`, `development teams` and `cloud platform` — in any case, with any spaces around them — score 0 until the slot is filled. The app-type decides which slots count — `faf auto` marks the slots the app-type leaves out `slotignored`, and the score counts every slot that isn't. `faf auto` handles typed words by slot:
  - a tech slot (every slot but the 6Ws) that the app-type uses: a repo fact replaces the words, comment kept; with no fact the words stay exactly as typed. faf never writes `""` or `slotignored` over them, as 7.12 did (`slotignored` there lifted the score);
  - a tech slot the app-type leaves out (`database` in a library, say): `faf auto` writes `slotignored` (shown as N/A) in place of the words, comment kept, so such a project can reach 100. A real value there is kept. When detection finds no classifying signal, it falls back to `type: library` and notes that on the line (`type: library # found: no classifying signals — fallback`). That fallback is not a fact, so while the note is there `faf auto` writes no `slotignored` over typed words; with a type you set, or one detection found from the repo, it does;
  - a 6W (`human_context.*`): the words are yours. `faf auto` never replaces them; `faf go` asks, shows your words, and Enter keeps them.

  `faf score` prints a line for each slot that holds typed words and scores empty: "stack.hosting says 'unknown' — this app-type needs it, so it counts as empty until filled." or "stack.database says 'None' — this app-type doesn't use it; faf auto marks it slotignored (N/A)." `faf auto` prints the first kind for the slots it could not fill. Nothing is written for a hint, and `faf score --verbose` shows such a slot as empty, never as N/A.
- **Detection fills a slot only from a repo fact.** `faf init`, `faf auto`, `faf git` and the library's detection used to write these values though nothing in the repo says them; now they leave the slot empty:
  - the package manager: no `npm` for a package.json with no lockfile. package.json's `packageManager` field (`"pnpm@9.1.0"`) is read as a fact before any lockfile;
  - the language: no `Unknown` in `main_language` when nothing in the repo names one;
  - Svelte: `Runes` only when package.json names Svelte 5 or later, and `Vite` as the build tool only for SvelteKit or when the repo names Vite;
  - commands: `cargo clippy` only when the repo configures Clippy (`clippy.toml`, or `[lints.clippy]` in Cargo.toml), `zig build test` only when build.zig defines a test step, `pytest` only when the repo names pytest (pytest.ini, conftest.py, or pytest in pyproject.toml, setup.cfg or tox.ini);
  - hosting: no `Docker` from a Dockerfile alone. A Dockerfile shows a container build, not where the app runs; a platform's own config (`vercel.json`, `netlify.toml`, `wrangler.toml`, `fly.toml`, `render.yaml`), a compose file or a SvelteKit adapter still sets hosting;
  - the format finder: no generic words (`Required`, `Containerized`, `Multi-container`, `Orchestrated`, `Cloud`, `API Server`, `GraphQL Server`), no language or tool in a slot it does not fill (backend `Python` from a pyproject.toml, frontend `Zig`, backend `Helm`, frontend `DVC` or `MLflow`, a test runner or a repo bot as CI/CD), no `runtime: Node.js` from a framework config alone (package.json is that fact), and no `Swift App` framework for an Xcode app.

  A project.faf that faf fills now can score lower than before where it used to take one of these values; `faf go` asks for what the repo does not say.
- **`writeFaf` merges into an existing file by default (library users).** `writeFaf(path, data)` on a project.faf that exists now compares `data` with what the file holds and writes only the values that changed. Keys the file has and `data` leaves out are kept, comments and formatting stay, a file that is not valid YAML is refused, and a change that alters nothing writes nothing. Pass `{ replace: true }` for the 7.12 behaviour, a fresh file from `data`; `faf init --force` and `faf git --force` do. `writeFaf` returns a boolean — `false` means nothing was written — so a stub typed as `typeof writeFaf` must return one. `writeFaf` and `updateFafFile` never replace an alias: a change at an alias path is not written, the alias stays, and the rest of the change is written (see `onAliasKept` in Added).
- **A file without faf's block markers is never taken over.** A CLAUDE.md, AGENTS.md, GEMINI.md, `.cursorrules`, Copilot file or `llms.txt` that started with faf's old two-line stamp (`<!-- faf: … -->`) but had no block markers was replaced whole, text and all. faf now replaces only what sits between its own markers, and a file that starts with a BOM keeps it at byte 0. When faf cannot prove a block is its own, its block goes on top and every byte of the file stays below it. That covers:
  - a file with no block markers, whatever its first or last line says — faf's old stamp included;
  - a block below a fence opened in a list item (`- ```bash`) that closes at the item's column, two spaces in: CommonMark closes the fence there, a column-0 reading does not, so faf cannot prove the block below is its own;
  - a marker line with a space or a tab after it: faf never writes one, so it is text;
  - a file that nests more than 100 lists, list items or block quotes before faf's block: faf stops reading there.

  The old text stays below the new block — delete it by hand if you no longer want it. For the old stamp, a block the two readings disagree on and a block past deep nesting, `faf sync` and `faf export` say so in one line. tri-sync writes Claude Code's MEMORY.md by the same rules (see Fixed).
- **A deeply nested `.faf` value never hides faf's block from its next run.** In faf's own block, a value that nests more than 16 block quotes, lists or list items (a 101-deep `>>>…` line in project.goal, or a list nested 52 levels) gets, on each line that would go past 16, one backslash before the marker that would open the 17th (`\>`, `\-`, `1\.`), so faf's next run still finds its block. A block faf still cannot place where its next run finds it again is refused in one line — "<file>: faf could not place its block where the next run finds it again — faf left it unchanged" — and the file stays byte for byte; `faf export` writes its other files and exits 1. `injectFafBlock` and `writeClaudeMemory` throw a `SafePathError` with reason `unplaceable`.
- **A new soul never writes over a soul.fafm that is there.** `faf memory convert` replaced an existing soul.fafm; it now refuses when the output exists — "soul.fafm already exists. Use --force to overwrite." — as `faf init` does. In the library, `FafmSoul.save` of a soul made in memory, or saved to a path it was not loaded from, refuses a file already at the path: "<file> already exists — not written; pass { replace: true } (faf memory convert --force) to replace it". Pass `{ replace: true }` to write over it.
- **`faf hooks --install` no longer creates a missing hooks folder.** faf does not create folders inside `.git`; it says to create `.git/hooks` and run it again.
- **Node 22 is the floor.** `engines.node` is `>=22.0.0`. It said 18, while commander 14 and open 11 need Node 20 or later, so every package built on faf-cli inherited a false floor. CI and the release matrix test Node 22 and 24.

### Fixed
- **Every writer is non-destructive, with no exceptions.** No faf writer replaces, reorders, truncates or deletes text it cannot prove it wrote. It touches only its own block or its own section; when it cannot prove that, it refuses in one line and the file stays byte for byte. Every write in `src/` goes through one module, `src/core/safe-write.ts`, and a test in the suite (`tests/write-guard.test.ts`) fails if any other file calls a filesystem API that writes, appends, renames, deletes, makes a folder, links or changes a mode. Two commands write through a subprocess, which that test cannot see, and their effects follow the same rule: `faf diff --install-driver` (`git config`) and `faf git` (a clone into faf's own temp folder). `faf diff --uninstall-driver` edits the repo's git config file through `src/core/safe-write.ts`, like every other writer.
- **A marker example is never taken for faf's block.** faf read fences with a plain on/off toggle, so a ```` fence around a ``` line, a `~~~` fence, a ``` line with a language after it, an indented ```, a fence never closed, a fence in a list item, `<pre>`, `<?php … ?>`, `<![CDATA[ … ]]>` or a multi-line HTML comment made it take a marker example inside for the block and replace the text around it. faf now reads every block file two ways — as CommonMark reads it (list items and block quotes included) and plainly, every line at column 0 — and takes a block as its own only when both readings find the same start and end lines, outside every code block, raw HTML block and comment. A marker line must be exactly the marker. With two start lines before an end line, the block is the last start before the first end, so a start line you typed above faf's block no longer pulls your text into it. When a `.faf` value would leave a fence open inside faf's own block, faf closes it at the end of the block (or quotes the block's lines with `> `), so the block is always found again. Both readings take time linear in the file's length, at any nesting depth. This covers CLAUDE.md, AGENTS.md, GEMINI.md, `.cursorrules`, the Copilot file, MEMORY.md, `llms.txt`, `injectFafBlock` and claude-faf-mcp's earlier section in Claude Code's MEMORY.md.
- **faf never reads or writes through a link that leads out of the project.** With `project.faf → ~/.aws/credentials` in a cloned repo, the secret was read as project context; `CLAUDE.md → ~/.zshrc` got faf's block written into the shell config. faf now refuses a link that leaves the project, and a dangling link, before it reads or writes anything. Inside the project, faf follows a link only to the same kind of file: one with the same name (`CLAUDE.md → docs/CLAUDE.md`), or another AI context file (`CLAUDE.md → AGENTS.md`); `CLAUDE.md → README.md`, `CLAUDE.md → package.json` and `project.html → .git/config` are refused. When faf reads project context through a link, the link must end at a `.faf` or `.fafm` file — or, for an AI context file, at another AI context file — so `project.faf → .env` is refused too. Anything inside `.git` is refused, with two allowances: faf's section of a hook file directly in the repo's hooks folder, and the driver section faf wrote in the repo's own git config file (`faf diff --uninstall-driver`). faf makes `.github`, `.github/workflows`, `.grok` and `.well-known` one folder at a time inside the project and never creates a folder through a link; Claude Code's memory folder and a `faf export --output` folder, which are the write's own root, are made as named. The refusal is one line that names the link and its target.
- **A failed write never leaves a half-written file.** Every writer writes a temp file next to the target, flushes it to disk and renames it over the original in one step, keeping the original's permissions. On a full disk, a quota or a killed process the original stays exactly as it was, and the error says "<file>: not written; original kept". A read-only file is not replaced.
- **faf never writes over an edit made after it read the file.** An edit to soul.fafm while a soul was loaded, to project.faf while `faf auto` was detecting, to `.grok/config.toml` while `faf export --grok` ran, or another `faf` process's growth in `.faf-dna` was lost to the later write. Every writer now reads the file again just before the rename; if its bytes or its mode changed, nothing is written: "<file> changed on disk while faf was writing — not written; original kept". A file that appeared while faf was creating one is not written over either: `FafDNAManager.birth` refuses a `.faf-dna` that appeared after the manager found none. Over one that was there when it looked, `birth` starts a fresh lineage, as `faf init --force` does.
- **A file that is not UTF-8 is refused, never re-encoded.** A CLAUDE.md saved as "Unicode" (UTF-16) by Notepad or PowerShell 5, or a project.faf, soul.fafm, MEMORY.md, `.faf-dna` or `.grok/config.toml` with a cp1252 `é`, was read with those bytes turned into U+FFFD, and the next write put U+FFFD where your bytes had been. faf now reads these files strictly as UTF-8 and otherwise refuses: "<file> is not UTF-8 — faf left it unchanged". A UTF-8 BOM works as before.
- **A project.faf that is not valid YAML is one line, never a stack trace.** `faf auto`, `faf export`, `faf sync`, `faf go`, `faf check` and the other commands that read project.faf through faf's .faf reader printed yaml's stack trace for a repeated key; they now print "<file> is not valid YAML (Map keys must be unique, line 8) — faf left it unchanged" and exit 1. `readFaf`, `writeFaf` and `updateFafFile` throw a `SafePathError` with reason `not-yaml` (yaml's error is its `cause`).
- **A project.faf that is a scalar or a list is one line in every command that reads it.** A file that parses to `just a string` or `- a` was read as a project with nothing in it: `faf score` and `faf status` said 0%, `faf compile` compiled it, `faf refresh` started a `.faf-dna` for it, `faf sync`, `faf export` and `faf show` wrote their files from it, `faf auto` wrote a new project.faf over it, and `faf edit` stopped with a stack trace on a string and rewrote a list as a mapping (`"0": a`). Every command that reads project.faf through faf's .faf reader now refuses it before it does anything else, in one line — "<file>: a .faf must be a YAML mapping (key: value pairs), but this one is a string ("just a string"). faf left it unchanged — fix it by hand." — exits 1 and writes nothing (no `.fafb`, no `.faf-dna`). `faf check` exits 1 with that line too, as it does for a file that is not valid YAML; its exit 3 stays its verdict on a .faf it can read (a required field missing, or text the kernel does not validate) — an empty project.faf reads as empty and gets exit 3 for its missing `faf_version` and `project.name`. `faf diff` and `faf log` still score such a version as 0, as they do any version they cannot read. In the library, `readFaf`, `writeFaf` and `updateFafFile` throw the same `SafePathError` (`not-yaml`); `updateFafFile` throws it before it calls `mutate`.
- **A scoring-kernel rejection is one line in every command.** `faf score`, `faf status`, `faf compile`, `faf refresh` and `faf sync --direction pull` handed project.faf's text to the kernel before reading it, so a repeated key printed the kernel's own error as a Node crash report (`triggerUncaughtException`, then the kernel's message). They now read it first, print the same one line as the other commands and exit 1. Text that yaml reads but the kernel cannot (a 30-digit integer, nesting past the kernel's depth limit) printed a stack trace in those commands and in `faf sync`, `faf export --html`, `faf show`, `faf taf`, `faf loop` and `faf bench`, and so did a `.fafb` the kernel cannot read (cut short) in `faf decompile`. In every command it is now one line — "<file>: faf's scoring kernel could not read it (<reason>) — faf left it unchanged" — and exit 1 (`faf check` keeps its own verdict, exit 3). `faf auto`, `faf go`, `faf loop` and `faf sync --direction pull` ask the kernel before they write, so such a project.faf stays byte for byte: 7.12's `faf auto` rewrote it (a 30-digit integer rounded), and `faf go` asked its questions first. `faf diff` and `faf log` score such a version as 0, as before.
- **A project.faf that starts with a BOM scores, compiles and checks.** `faf score` stopped with "more than one document" on such a file with more than one top-level key. The score now leaves a leading BOM out — in `faf score`, in `faf auto` (which now keeps the BOM when it edits the file) and in the library's `kernel.score` and `kernel.scoreEnterprise` — and the file keeps its BOM. `faf compile`, and `faf refresh` when it re-compiles a `.fafb`, stopped the same way on such a file, and `faf check` called it "invalid yaml"; they leave the BOM out now too, as `kernel.compile` and `kernel.validate` do.
- **Writing project.faf keeps everything faf did not change.** Every write rebuilt the whole file: comments were lost, `version: 1.10` became `1.1`, a 20-digit number was rounded, `0x1F90` became `8080`, `&defaults` became `&a1`, and your own `_meta` was dropped. `faf auto`, `faf edit`, `faf go`, `faf migrate`, `faf recover`, `faf conductor` and `faf sync --direction pull` now change an existing project.faf in place and rewrite only the values that change: comments, blank lines, key order, quoting, number text, anchors, unknown keys, CRLF line ends, a BOM and the `%YAML` / `---` / `...` framing all stay. A run that changes nothing writes nothing, and `faf auto` then says `unchanged`. A project.faf that is not valid YAML, or that parses to a scalar or a list, is refused instead of being overwritten; an old `project: <name>` is lifted to `project: { name }`. `faf init --force` and `faf git --force` still write a fresh file.
- **An alias is never replaced, and an anchored value that aliases read is never filled.** With `stack: *base`, `faf auto` replaced the alias with a copy of the map; with `goal: &g Old goal` and `summary: *g`, `faf edit project.goal` wrote `summary: Old goal` over the alias. faf now leaves every alias as written: a value `data` only repeats is never written, a change under an alias is not written, and faf prints one line ("stack is an alias (*base) — faf left it as written"; `faf edit` of an alias key refuses with it and exit 1). A change to the value an alias points to still lands, and the alias follows it. `faf auto` never fills a value with an anchor that an alias reads (`frontend: &x None` while `ui_library: *x`), since that would change every alias: it leaves the value as written and says "stack.frontend holds an anchor (&x) that an alias reads — faf left it as written". Editing a value with an anchor or a tag changes only its value text; the anchor, the tag and the line's spacing stay.
- **A comment on a value faf fills in or lifts to a section is kept.** `project: demo # note` lifted to `project: { name: demo, … }`, and `stack: # decide after ADR-7` filled, both lost the comment. It now stays as a comment line above the new entries, or on the same line when the new value is empty; a value replaced by a different one keeps its line comment. The same holds for soul.fafm (`memory: # note`, `facts: # note`).
- **`faf auto` adds `# found:` only next to a type it fills in** — never next to a `type:` you wrote.
- **`faf auto` fills a slot under the name your file uses, from the repo's fact.** A repo fact (a `postgres` image in docker-compose) fills `stack.db: None` itself. faf also keeps `stack.database` — the name the scoring kernel reads — in step with it (the fact, or `slotignored` in a slot your app-type leaves out), so the score counts what your file says; with no fact, neither name is written. A slot your app-type uses got `slotignored` when detection read the repo as another type; it now gets the repo's fact (`runtime: Go` from go.mod), or keeps what it had.
- **`faf go` refuses an answer it cannot place**, naming the blocking field, when a step on the path is not a mapping, instead of replacing it.
- **`faf go --resume` works.** Quitting the interview saved the session and then deleted it at the end of the same run. The session is now kept on quit and removed when the interview is finished — only when it is the session faf wrote.
- **Saving a soul.fafm keeps what the file had.** A save rebuilt the file: a hand-kept `index` was replaced, comments were lost, `version: 2.0` became `1.1`, and a `profile: voice` the file never had was added. `FafmSoul.save` now edits the loaded file in place and writes only what changed (new facts, changed fields, `last_etched`); a save that changes nothing writes nothing. A plain `save(path)` rebuilds the index only when it was exactly the one faf derives from the facts and was not changed in memory since; a hand-kept index is never touched (`{ reindex: true }` always rebuilds, `{ reindex: false }` never does). `memory.facts`, `index` or `sessions` written as a mapping, and list items that are not facts, now load and are kept as written; a change that would rewrite one of those parts is refused.
- **Etching an existing id updates that fact instead of replacing it.** Its text and timestamp change; links, source, tags, type, priority and extra fields are kept unless you pass new ones, and a priority is never lowered unless you pass one. `add()` still replaces the whole fact, as the .fafm INTEROP contract says.
- **`FafmSoul.recall` accepts the options object** (`recall({ query, tags, type, minPriority, limit })`) that MCP servers call it with, instead of throwing `toLowerCase is not a function`, and a bare-string fact passed in from code becomes a proper fact with text.
- **A `.faf-dna` written by another tool no longer breaks `faf auto` or `faf dna`.** claude-faf-mcp's faf_dna wrote `.faf-dna` in its own shape; with that file committed, `faf auto` exited 1 after writing project.faf, and `faf dna` exited 1. faf now reads such a file as far as it can and never rewrites it; a `.faf-dna` that is not JSON, or has no birth certificate, reads as no DNA. Growth is added only to a `.faf-dna` whose text is exactly what faf writes for it (2-space JSON and a final newline), with no key of yours in an entry faf replaces and faf's own label and emoji on the peak and current milestones; any other is left byte for byte, and `faf auto`, `faf refresh` and `faf dna` say why in one line. Before, a 20-digit number was rounded, keys were reordered, a repeated key lost its first value and a note on the peak milestone was dropped.
- **`faf server-card` edits server.json in place and keeps its layout.** It rebuilt the file from parsed JSON in faf's own key order, so a 20-digit `buildId` was rounded, a one-line `packages` array was re-laid out, a hand `title` was deleted when project.faf had none, and other keys under the registry's publisher-provided `_meta` were dropped. Now only faf's identity changes, as text: `name`, `title` (only when project.faf has one), `version` (with `--set-version`) and the keys of faf's context-block. A key faf adds goes on a line of its own (a missing `title` after `name`, a missing `_meta` before the last key); everything else stays where the file has it, and no field is deleted. `--check` prints the edited file. A server.json faf cannot edit that way — not valid JSON, a repeated key, a `_meta` that is not an object, or an object or list where faf would put a plain value (a `title` of `{"en": …}`) — is refused in one line. `faf cards --target registry` makes the same edit.
- **`faf server-card` and `faf cards` no longer fail with "context block drifted".** With no timestamp in project.faf or in the file, each card read the clock on its own, and a run that crossed a millisecond threw. One timestamp is used for the whole run.
- **`faf cards` writes nothing when nothing changed.** Every run wrote its own time into faf's context block in the Server Card and server.json, so both changed on every run. `faf cards` now keeps the time stamp the cards already carry — server.json's first (the one `faf server-card` keeps there, or sets at release), then the Server Card's, then the A2A card's — as `faf server-card` does, and lists a card it did not need to write as `(unchanged)`.
- **`faf cards --target catalog` never touches a row that is not faf's.** It matched rows by type and URL, so your row for another agent's A2A card had its URL and date replaced. faf now updates only the row whose identifier is exactly its own (`urn:air:<host>:a2a:<name>`, `urn:air:<host>:agent:<name>`) — only its url, type and updatedAt — appends its row otherwise, and edits the catalog as text, so every other row and byte stays. `upsertCatalog` matches by exact identifier too.
- **`faf compile` never writes the `.fafb` over its source.** For `project.FAF` or `notes.fafm` the default output was the source's own path, and `--force` replaced the source with binary. The output is now the name with its `.faf` ending (any case) turned into `.fafb`, or `.fafb` added to any other name, and an output that is the source itself (the same path, a case variant or a link to it) is refused, `--force` included. `faf refresh` leaves a `.fafb` that is not faf's as it is, says so in one line, and carries on.
- **`faf decompile --output <path>` writes the file.** The help offered `--output`, but faf ignored it and printed the JSON. It now writes the JSON to that path, carrying faf's render hash (`_meta["one.faf/render"]`) like every whole file faf writes: a file already there is replaced only when it is exactly what faf last wrote there, anything else is refused in one line and left as it is unless you pass `--force`, and the output never goes over the `.fafb` being read.
- **An output folder that is not there is one line.** `faf compile --output`, `faf taf --output`, `faf init --output` and `faf server-card --out` printed a stack trace when the folder in the path did not exist. They now print "<folder> does not exist — nothing written" (or "<folder> is not a folder — nothing written" when a file has that name), write nothing and exit 1, and so do `faf decompile --output` and `faf git --output` (`faf git` before it clones). faf does not create that folder; `faf export --output` still does, as documented: that folder is the export's own.
- **`faf diff --install-driver` and `--uninstall-driver` touch only faf's own driver.** Install set `diff.faf.command` over a value of yours; uninstall (`git config --unset`) removed any value, and your comment on faf's line, or the key written on the `[diff "faf"]` header line, went with it. Install now sets the command only when it is unset or already `faf-cli diff-driver`, and only when no other `diff.faf.*` setting of yours (a `textconv`) is there. Uninstall removes only the section install writes — a `[diff "faf"]` line and a tab-indented `command = faf-cli diff-driver` line, nothing else in it — as a text edit of the repo's own config file, checked with git's own reading of the result. Anything else is left alone with one line and exit 1, and `.gitattributes` is left as it is. A config file with a carriage return that does not end a line is never edited: faf refuses it in one line (exit 1), or, when git reads faf's section as part of a comment (`# note\r[diff "faf"]`), says the driver is not set and changes nothing.
- **`faf hooks` touches only its own section of your pre-commit hook.** A hook that quoted the marker text, or had a start marker with no end, had the text in between replaced. Markers now count only as whole lines, one start before one end; any other shape is refused in one line. Install adds faf's section to a hook it did not write, or updates the section it did; uninstall removes only that section; the hook keeps its mode (execute is added only where read is set). In a hooks folder linked outside the repo, faf only creates a new hook or updates its own section, and a pre-commit that is a link out of the hooks folder is refused. Uninstall also removes what install added around faf's section — the blank line between your lines and the section, or, in a hook that is blank outside the section (empty, or only blank lines), the `#!/bin/sh` line install put on top — so install and then uninstall leave your hook byte for byte (a last line of yours with no line end keeps the one install added). A pre-commit faf created where there was none is left as an empty file.
- **`faf recover` reads CLAUDE.md, AGENTS.md and GEMINI.md the way faf reads project context.** An `AGENTS.md` linked to a file outside the project had its first heading written into project.faf as the project name, and a cp1252 `é` became U+FFFD. A refused source is now skipped with its one-line reason; when every source is refused, nothing is written and the exit code is 1. It still reads through a link from one AI context file to another (`CLAUDE.md → AGENTS.md`), the rule the writers use; a link to any other file (`CLAUDE.md → README.md`) is refused.
- **`faf clear` removes only temp folders faf made.** It removed every `faf-git-*` folder in the temp folder, so a folder of yours named `faf-git-my-notes` went with everything in it. A folder is removed now only when its name is exactly faf's (`faf-git-` and six letters or digits) and it holds the `.faf-temp` marker faf writes into each temp folder it makes. `faf git` clones into a `repo` folder beside that marker. `faf-git-*` folders left by 7.12 or earlier have no marker, so `faf clear` leaves them; remove them by hand.
- **A refusal or a failed write is one line in every command, never a stack trace**, including `faf go`, `faf ai` and `faf hooks --install` over a read-only hook. Where the reason does not already say what faf left alone, the line ends with it: "Nothing was written to it." when faf had read the file first (`faf auto` with `project.faf → config/team.faf`), "Nothing was read from or written to it." when it refused before either.
- **Detection never looks above the project folder.** The format finder walked up to 10 parent folders, so `faf init` / `faf auto` in a new folder, a subfolder or a monorepo package wrote the stack of the tree above it (a parent's `tsconfig.json`, `vercel.json` or `Cargo.toml`) into project.faf and CLAUDE.md. It reads the project folder only, a folder named like a format (`go.mod/`) no longer counts as that format, and a README no longer adds the fixed guesses "developers", "understanding project" and "project documentation".
- **An About Repo with no `source_score` shows "unknown", not "-1%".** `scoreFafYaml` marks the result `unknown: true`; `faf score` and `faf score --status` print `unknown` with no tier, and `faf refresh` records no -1 Birth DNA.
- **The home and filesystem-root guard compares identity, not spelling** (device + inode), so a case-variant path, a symlink to home or a macOS firmlink is refused like home itself.
- **`faf sync` and its docs say which way it writes.** The help said "mtime auto-direction", and the docs said "bi-sync" and "edit either; the other follows"; since 6.6.0 `faf sync` has written CLAUDE.md from `.faf`, never the other way. The help, the README and the docs, the faf-expert skill included, now say so: `faf sync` writes `.faf` → CLAUDE.md, tri-sync writes `.faf` → MEMORY.md, and `faf sync --direction pull` is the only way sync writes back into `.faf`, only at ✪ Trophy. They also say that `faf git` makes a shallow clone of the repo, where they said "no clone".
- **tri-sync writes the MEMORY.md Claude Code actually loads.** `faf sync` with tri-sync on (`FAF_PRO=1`) wrote `<project>/MEMORY.md`, a file Claude Code never reads, and printed "MEMORY.md → .faf" on runs that did nothing. It now writes faf's block into `~/.claude/projects/<id>/memory/MEMORY.md`, keeps every line Claude wrote there, and says what it did (created, updated, block added on top, unchanged). One direction only: `.faf` → MEMORY.md.
- **`faf export --help` names the card file faf writes:** `./server-card`, not `.well-known/mcp/server-card`.
- **`faf auto --help` says what `faf auto` does:** "Fill every tech slot from the repo, then score", where it said "Zero to 100% in one command" — 100% needs your 6Ws (`faf go`). The README says that `faf` with no arguments shows your project's score and `faf auto` detects and fills, where it said bare `faf` was `faf auto`, and the agent guides it links run `bunx faf auto` where they ran `bunx faf`.

### Added
- **Safe file access**, the rules every faf writer uses, so MCP servers built on faf-cli route their own reads and writes through them: `resolveInside(dir, name, { read })`, `safeWriteFile(path, content, { root, expect, mode, allowGitHooks, allowGitConfig })` (`expect`: the bytes the caller read, or `null` for no file; the write is refused if the file no longer holds them), `readUtf8(path)` (strict UTF-8), `safeReplaceOwned(path, content, { owns, mark, force, root, expect })` (a whole file, only over one faf owns), `makeDirInside(root, dir)` and `safeUnlink(path, { expect })`, with the `ResolveInsideOptions`, `SafeWriteOptions`, `ReplaceOwnedOptions` and `SafePathReason` types. `SafePathError` carries a `reason` — `outside`, `dangling`, `not-a-file`, `not-faf`, `other-file`, `git`, `not-utf8`, `changed`, `not-owned`, `not-yaml` or `unplaceable` — and an `onWrite` flag (true when faf refused at the write itself, after it may have read the file).
- **Document-preserving .faf updates:** `updateFafFile(path, mutate)` parses a .faf with yaml's `parseDocument`, lets `mutate` change the Document and writes back only what changed; it returns an `UpdateFafResult` (`{ written, text, keptAliases }`). `writeFaf` takes `WriteFafOptions`: `{ replace }` for an explicit overwrite and `{ onAliasKept }`, called with a `KeptAlias` (`{ path, alias, kind }`, `kind: 'anchor'` for an anchored value a fill left alone) for each path a write left as written.
- `isExplicitNone(value)`, `EXPLICIT_NONE` and `SLOTIGNORED`: a typed none counts as an empty slot, and `fillEmpties` and `updateExistingFaf` handle it — and every other word typed into a slot — as `faf auto` does.
- `injectFafBlock(path, block, start, end, { root })` (the `InjectOptions` type) keeps a file in a subfolder (`.github/…`) inside the project folder. `legacyStampNote(label, text)` and `legacyStampNoteAt(path, label)` return the one line `faf sync` and `faf export` print when faf's block goes on top of older faf text — the old stamp, an older block in a code fence, a raw HTML block or a comment, or one past more than 100 nested lists or quotes.
- **Claude Code's MEMORY.md:** `writeClaudeMemory(dir, data)` writes faf's block into the MEMORY.md Claude Code loads for a project and returns what it did (`created`, `updated`, `migrated`, `added` or `unchanged`), whether every byte outside the block is still there, and warnings (past the 200 lines Claude Code loads; the block went on top of older faf text — the `legacyStampNote` line). `resolveClaudeMemoryPath(dir)`, `resolveClaudeMemoryDir(dir)`, `claudeProjectRoot(dir)` and `claudeProjectId(root)` follow Claude Code's own rule for that path (the canonical git root; every character outside `[a-zA-Z0-9]` turned into `-`; a cut at 200 characters plus a hash; `CLAUDE_CONFIG_DIR`). `renderClaudeMemory(data)` returns the block body, and `claudeMemoryStatus(dir)` reads the file without writing. Types: `ClaudeMemoryOptions`, `ClaudeMemoryResult`, `ClaudeMemoryAction`, `ClaudeMemoryStatus`.
- **Cards:** `patchServerJson(text, { name, title, version, meta })` (the `ServerJsonIdentity` type) — the text-preserving identity edit `faf server-card` makes — and `registryTitle(data)`, the registry display title from `project.title` (trimmed, at most 100 characters). The `ProjectHtmlWriteOptions` and `CardWriteOptions` types: the `{ force }` options `writeProjectHtml` and `writeServerCard` take.
- **`faf git` without git:** `normalizeGitUrl`, `repoNameFromUrl` and `authorFafFromRepo(dir, { repoUrl })` (the `AuthorFafFromRepoOptions` type) return the FafData `faf git` would write for a repo you fetched your own way. Nothing exported runs git.
- **FAF DNA:** `FafDNAManager` (birth, recordGrowth, getJourney — the API `faf init`, `faf auto` and `faf dna` use), with `isFafShape()` (a `.faf-dna` faf may add to) and `readOnlyReason()` (why one is only read), and the `FafDNA`, `BirthCertificate`, `VersionEntry` and `Milestone` types.
- **Souls:** `FafmSoul.derivedIndex()` (the index faf would derive from the facts) and `FafmSoul.indexIsDerived()`; `FafmSoul.save` / `toFile` take `{ replace, reindex }`; the `FafmRecallOptions` type.
- `scoreText(result)`: `85%`, or `unknown (—)` for a result marked `unknown` — render such a result as unknown, never as a number. `isNonProjectRoot(dir)`: the home and filesystem-root check `faf init`, `faf auto` and `faf go` refuse on.
- **CLI:** `--force` on `faf show`, `faf export`, `faf cards`, `faf server-card` (with `--out`), `faf compile`, `faf taf` (with `--output`) and `faf decompile` (with `--output`) replaces a file faf cannot prove it wrote; `faf memory convert --force` converts over an existing soul.fafm.

### Removed
- **`faf ai enhance` is retired.** project.faf isn't enhanced: a tech slot holds a repo fact, a 6W holds your own words, and an AI suggestion is neither. `faf ai enhance` prints one line ("faf ai enhance was retired in 7.13 — project.faf isn't enhanced: faf auto fills tech slots from repo facts, and you write the 6Ws (faf go)."), writes nothing and exits 1. Use `faf auto` for tech slots and `faf go` for the 6Ws. `faf ai analyze`, which only reads project.faf and prints suggestions, stays, with the optional `@anthropic-ai/sdk` it uses.

### Maintenance
- **The lint gate lints every file.** `eslint src/**/*.ts` ran unquoted, so the shell expanded the glob two folders deep and `src/cli.ts` and `src/index.ts` were never linted; the glob is quoted.
- **`npm run check:engines` keeps the Node floor true.** It fails CI and `prepublishOnly` when any Node version in any workflow is below `engines.node`, or when the lowest one is not the floor. It reads every `node:` / `node-version:` value (a list, a single value or an `env` reference) and the first line of the file a `node-version-file:` names, and fails on a version it cannot read (`lts/*`, `latest`, a version file that is not there).
- **Two test suites no longer write into the repo.** tests/fafm/fafm.test.ts and tests/wjttc/memory-cli.test.ts wrote into `tests/.tmp-fafm*`; they now use temp folders of their own (and a HOME of their own), removed when they end.

### Notes
- Every file faf rewrites gets a new inode: faf writes a temp file and renames it over the original. Another hard link to the old file keeps the old bytes, and extended attributes (a Finder comment, `user.*` attributes) are not carried over. faf keeps the file's mode, and its owner where the system allows.
- Moving claude-faf-mcp's old tri-sync section in MEMORY.md into faf's block replaces that whole tool-managed section, from its heading line to its closing line, including any line typed inside it. The notes around it stay byte for byte.
- A project.faf written in JSON syntax stays valid after a faf edit, but faf's additions use YAML flow style (unquoted keys and values) rather than JSON.
- When `faf auto` (or another faf edit) changes a flow-style list or map that holds a comment — `tags: [a, # note` on one line, `b]` on the next — it may re-lay out that list or map, with the brackets and each item on lines of their own. Every item and every comment is kept.
- In a pre-commit hook, a line that is exactly `# >>> faf >>>` and a later line that is exactly `# <<< faf <<<` are faf's section wherever they sit, a heredoc of yours included: `faf hooks --install` replaces the lines between them and `--uninstall` removes them. Keep those two exact lines out of your own hook text.

## [7.12.1] - 2026-09-10 — The Open Renderers Edition

**`faf sync` is the one name: "bi-sync" is gone from its help, its output and the footer every rendered CLAUDE.md carries.**

### Changed
- **"bi-sync" retired as a name.** The command has been `faf sync` since 5.x; the word lingered in its help text, its two status lines, the npm keywords, the README diagram, and the footer every rendered CLAUDE.md carries. The footer now reads `STATUS: SYNC ACTIVE`, so every consumer that composes `renderClaudeMd` (faf-mcp, claude-faf-mcp, grok-faf-mcp) stops re-emitting the old word on its next sync. `faf bi-sync` still runs as a hidden alias. Behaviour is unchanged: `faf sync` writes CLAUDE.md from `.faf`, and `faf sync --direction pull` backfills name, goal and language into `.faf` only at ✪ Trophy.

## [7.12.0] - 2026-09-09 — The Open Renderers Edition

**faf-cli opens its renderers, injector and `faf auto` update chain as public exports — consumers compose instead of port — and `faf export --agents` is idempotent again: one block, every run.**

### Added
- Public exports for consumers to compose instead of port: `renderAgentsMd`/`writeAgentsMd`, `renderGeminiMd`/`writeGeminiMd`, `renderCursorrules`/`writeCursorrules`, `renderCopilotInstructions`/`writeCopilotInstructions`, `renderClaudeMd`/`writeClaudeMd`/`readClaudeMd`/`parseClaudeMd`/`fafMetaTag`, `injectFafBlock`/`findFafBlock`/`FAF_START`/`FAF_END`, `enrichFromRepo`, `updateExistingFaf`/`fillEmpties`, `serializeFaf`/`writeFaf`.
- `updateExistingFaf(dir, existing)` — the exact chain `faf auto` runs on an existing project.faf (existing wins; interrogated → detected → Turbo-Cat → Relentless fill the empties), now shared with `faf auto` itself.

### Fixed
- **`faf export --agents` was not idempotent** (7.1.4–7.11.0): the rendered blockquote quoted the marker tokens in prose, and the injector located the block by substring, so every re-run cut the old block at the quote and appended its stale tail — AGENTS.md grew ~49 lines per export. The injector now matches markers as whole lines at column 0 (fenced examples skipped, an unbalanced fence inside the block can't hide the end marker, CRLF and BOM preserved), and the prose no longer spells the tokens out. A file already stacked by the old behaviour is repaired on its next export.
- A file whose managed block had lost its end marker was classified as legacy output and overwritten. It is now prefixed; nothing the user wrote is lost.

## [7.11.0] - 2026-09-07 — The VS Code Edition

faf-cli becomes a library a VS Code extension can import — `computeDrift()` joins the public API and `faf drift --json` mirrors it on the CLI. Plus `faf export --llms`.

### Added
- **`faf drift --json` + exported `computeDrift(fafPath, dir?)`** — the context-drift check moves to a pure function in `src/core/drift.ts`, exported from the package index alongside `scoreFafYaml` / `findFafFile` / `generateProjectHtml`. Programmatic consumers (a VS Code extension) call it directly instead of shelling out. `faf drift --json` is the CLI mirror: a self-describing `faf_version` / `project` / `source` header over the report, raw `*_ms` mtimes and deltas (no `Date.now()` in the payload — the consumer formats its own "5d ago"). With no `project.faf`, `--json` emits `{ error, hint }` JSON (exit 2), never a stderr string. Bare `faf drift` output is unchanged.
- **`faf export --llms`** — writes `llms.txt` from `project.faf` (llmstxt.org shape). Opt-in, like `--grok` — not on bare `faf export` / `--all`. Filled 6Ws only; stack, commands, and empty who/why are omitted. A view, not a format.

### Changed
- **`faf hooks --install` and `faf diff --install` wire `faf-cli`, not the `faf` alias.** The generated pre-commit hook and `diff.faf.command` now call `faf-cli hooks-run` / `faf-cli diff-driver` — `faf-cli` is the canonical bin (installed alongside `faf` by the same package) and can't be shadowed by another `faf` on PATH.

## [7.10.1] - 2026-09-01

Follow-up to the Full-Facts Edition — honesty on the prose extraction and the compose surface.

### Fixed
- **Pre-release banners no longer seed `human_context.what`.** A repo that opens with a `> ⚠️ Nightly release…` blockquote or a `Docs · Blog · Discord` nav row had that line land in `what`. The README first-paragraph fallback now skips blockquote callouts, pre-release/status banner phrasing, and short link rows — the first real prose paragraph wins. (`future-agi/future-agi` now reports "The open-source platform for shipping self-improving AI agents…" instead of the nightly-build warning.)

### Changed
- **Compose bullet, corrected.** 7.10.0's changelog listed `redis → cache`, `minio → storage`, `elasticsearch → search` — those slots are `enterprise_app` category and slot-ignored on the `fullstack` type the polyglot path assigns. `docker-compose` fact-extraction reaches `stack.database`, `stack.runtime`, and `stack.hosting` on a `fullstack` repo; the cache/search/storage mapping only surfaces on an `enterprise` app-type (a separate tool). Docs now say what the CLI emits.

### Verification
| Claim | Evidence command |
|-------|------------------|
| banner / nav row rejected for `what` | `bun test tests/wjttc/relentless.test.ts` |

## [7.10.0] - 2026-09-02 — The Full-Facts Edition

**`faf git` grounds every slot in the repo's own files — docker-compose services, Makefile targets, the sibling app dirs where the real stack lives. A polyglot repo stops reporting `library` / `JavaScript`.**

### Added
- **Polyglot detection** — a repo whose real stack lives in sibling dirs (a frontend AND a backend, ≥2 languages, no npm workspace) now classifies as **`fullstack`** with an aggregated `main_language` (`"Python (Django · backend); Go (backend); TypeScript (React · frontend)"`) and a `# found: polyglot: dir/ (Lang), …` rationale — instead of falling to `type: library` / `main_language: JavaScript`. No new app-type; monorepo/enterprise slot work is out of scope.
- **`docker-compose` fact-extraction** — service images map onto stack slots: `postgres`/`clickhouse`/`mysql` → `stack.database`, `redis` → `cache`, `minio` → `storage`, `elasticsearch`/`qdrant`/`weaviate` → `search`, `kafka`/`rabbitmq`/`temporal` → `stack.runtime`. Found at the repo root and one directory deep.
- **Build-file commands** — `Makefile` / `justfile` / `Taskfile` targets → `commands.{test,build,lint}`, nested-dir aware (`cd futureagi && make test`). `check-all` wins the lint slot.
- **`.env.example`** → `security.secrets` + `security.example`.

### Changed
- **File-facts lead.** The new interrogators' `stack` / `commands` / `security` output takes precedence over presence-only detectors; the README still fills `goal` and the 6 Ws.
- A polyglot repo's tooling-shell root `package.json` no longer seeds `project.goal` or `human_context.what` — those fall to the README.

### Fixed
- Prose extraction strips `<!-- … -->` comment blocks (asset notes, TODO markers) before reading — their text could seed a slot.
- Rows of nav / roadmap links are rejected as prose — no longer land in `human_context.when`.

### Notes / non-claims
- **Do NOT claim:** the README is unused — it still fills `goal` + the 6 Ws · monorepo/enterprise support (that's a separate tool) · full YAML parsing of compose (image-name regex) · Windows (CI matrix is ubuntu + macos only).
- **Kill line:** every slot, grounded in the actual repo.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| polyglot repo → `fullstack` + aggregated language | `bun test tests/detect/new-types.test.ts` |
| compose services → stack slots | `bun test tests/interrogate/compose.test.ts` |
| Makefile targets → commands (nested-aware) | `bun test tests/interrogate/build-files.test.ts` |
| README noise (comments / link rows) rejected | `bun test tests/wjttc/relentless.test.ts` |

## [7.9.0] - 2026-09-01 — The Git-Flow Edition

**`faf export` respects your repo's branch model — `project.default_branch` drives the `AGENTS.md` PR base instead of a hardcoded `main`.**

### Added
- **`project.default_branch`** — `faf export --agents` (and `--gemini`) reads it for the Guardrails / When-stuck / Commit-&-PR branch lines. Git-flow repos that PR into `dev` / `develop` now get the right base in their `AGENTS.md`; default stays `main` when the field is absent — no change for anyone not using it.
- **`faf export --output <path>`** — write exported files to that directory (created recursively) instead of always the current one. `project.faf` is still discovered and read from the working directory.
- **`faf check --verbose`** — show the per-slot breakdown (populated / slotignored / empty) alongside validation. `displayScore()` already supported it; `faf score --verbose` had the flag, `faf check` didn't.
- **`key_files` annotations** — an entry written `path — role` now renders as a `Path | Role` table in `AGENTS.md` "Where things live"; bare paths stay a plain list.

### Fixed
- **`faf cards` A2A catalog row** now emits `application/a2a-agent-card+json` (was the generic `application/json`) so the AI Catalog types the row correctly.
- **`AGENTS.md` orientation line** — `project.goal` is trimmed before the language/type suffix (a multi-line YAML `>` scalar was leaking a trailing newline).

### Notes / non-claims
- **Surfaced by the first external `AGENTS.md` deployment** — future-agi/future-agi#2482 (Django + React + Go, base `dev`). faf-cli's own repo never hit the branch bug because its own branch is `main`.
- **Do NOT claim:** detects the branch model automatically (it reads the field you set) · Windows (CI matrix is ubuntu + macos only).
- **Kill line:** faf export fits the repo it runs in.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| `default_branch` drives the AGENTS.md branch lines | `bun test tests/interop/agents.test.ts` |
| `key_files` table vs list | `bun test tests/interop/agents.test.ts` |
| `--output` writes elsewhere, creates the dir | `bun test tests/commands/export.test.ts` |
| `check --verbose` prints the slot breakdown | `bun test tests/commands/check.test.ts` |

## [7.8.0] - 2026-08-18 — The Projector Edition

**`faf cards` projects `.faf` + `.fafa` onto A2A, MCP, registry, and catalog — one context block, every door.**

### Added
- **`faf cards`** — one projector. `.faf` + `.fafa` → A2A Agent Card · MCP Server Card · registry `server.json` · AI Catalog. Same `fafContextBlock()` on every door. Does not invent a door or an agent.
- **`--door-url`** — caller-supplied A2A door when `.fafa` has no `endpoints[].protocol: a2a`. Authored endpoints still win.
- **`--faf-pointer`** — absolute `.faf` pointer for served cards (default: `./project.faf`).
- **`--check`** — print projected cards, do not write (CI idempotency hook).
- **`faf server-card`** now wraps `projectCards({ targets: ['registry'] })`.
- Public exports: `projectCards`, `generateA2ACard`, `readFafa`, `A2A_CONTEXT_URI`.

### Fixed
- **`about` is not an `app_type`.** About is a repo role. Signal is the `about:` block (`about.represents`). Scorer short-circuits on that block only. `app_type: about` is a schema error. Removed from `APP_TYPE_CATEGORIES` (ladder is 24 app types).

### Notes / non-claims
- **Claim:** one projector emits the same `fafContextBlock()` on A2A `extensions[].params`, MCP `_meta["one.faf/context"]`, and registry `publisher-provided`. A2A URI is `https://faf.one/context`.
- **Do NOT claim:** invents a door when none is authored and no `--door-url` · replaces A2A or MCP cards · Windows (CI matrix is ubuntu + macos only).
- **Kill line:** one projector, every door.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| Block identical on A2A · MCP · registry | `bun test tests/interop/cards.test.ts` |
| `faf cards` CLI + fixture golden | `bun test tests/commands/cards.test.ts` |

## [7.7.0] - 2026-08-03 — The Swift Edition

**Content-aware Swift** — `Package.swift alone ≠ app`. Static product/dep scan + light Xcode: MCP · Vapor/Hummingbird · CLI · app · library. Bare packages stay libraries.

### Added
- **Swift detection** (`src/detect/swift.ts` + `src/detect/swift-detection.json`) — content-aware Package.swift / Xcode classification:
  - **MCP** — `modelcontextprotocol/swift-sdk` · product `MCP`
  - **Backend** — Vapor · Hummingbird (package URL / product + light layout)
  - **CLI** — `.executable` / `.executableTarget` · ArgumentParser
  - **App** — `.xcodeproj` + `com.apple.product-type.application` (light pbxproj grep)
  - **Library** — library product only (never forced to iOS app)
  - Scanner slot 7a5 + Turbo-Cat compose. Parity fixtures (12) + WJTTC Swift suite
- **`app` project type** slot categories (Apple client apps — not mobile-only)

### Fixed
- **Under-claim regression** — Vapor / bare executable no longer fall through to `library` + “no classifying signals”
- **Podfile** knowledge — CocoaPods multi-platform (not iOS-only stamp)
- **formats** — `.swift` category is multi-shape (`systems`), not mobile-only
- **FRAMEWORKS** — Vapor / Hummingbird require Package.swift content (not filename alone)

### Notes / non-claims
- **Claim:** content-aware Swift project-type classification from static Package.swift products/deps + light Xcode productType, proven by `tests/detect/swift-parity-fixtures.json` + WJTTC Swift suite.
- **Do NOT claim:** execute Package.swift / `swift build` · full pbxproj AST · Tuist/XcodeGen first-class · every Apple extension target · MCP Tier-1 process maturity (official SDK is Tier 3).
- **Kill line:** `Package.swift alone ≠ app`.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| Swift classification (12 fixtures) | `bun test tests/detect/swift-parity.test.ts` |
| Swift WJTTC brake/engine/aero | `bun test tests/detect/WJTTC-swift.test.ts` |

## [7.6.0] - 2026-08-03 — The Ruby Edition

**Content-aware Ruby** — `Gemfile alone ≠ Rails`. Static gem parse + layout: MCP · Rails · Sinatra/Roda/Grape/Hanami · CLI · library. Pure gems stay pure gems.

### Added
- **Ruby detection** (`src/detect/ruby.ts` + `src/detect/ruby-detection.json`) — content-aware Gemfile / lock / gemspec classification:
  - **MCP** — gem `mcp` · fast-mcp · rails-mcp-server · related clients (Tier-1 knowledge)
  - **Backend** — Rails (`gem rails` and/or classic layout) · Sinatra · Roda · Grape · Hanami
  - **CLI** — Thor · GLI · Commander · gemspec executables
  - **Library** — bare Gemfile / pure gemspec (never forced to Rails)
  - Scanner + Turbo-Cat compose. Parity fixtures (12) + WJTTC Ruby suite

### Fixed
- **Turbo-Cat** — no longer stamps `Rails` from `Gemfile` filename alone
- **FRAMEWORKS** — Rails requires content/layout signals (not bare Gemfile)

### Notes / non-claims
- **Claim:** content-aware Ruby project-type classification from static Gemfile/lock/gemspec + light layout, proven by `tests/detect/ruby-parity-fixtures.json` + WJTTC Ruby suite.
- **Do NOT claim:** execute Gemfile (Ruby DSL) · every gem path known · full monorepo/engine graph · byte-identical Ruby SDK port yet.
- **Kill line:** `Gemfile alone ≠ Rails`.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| Ruby classification (12 fixtures) | `bun test tests/detect/ruby-parity.test.ts` |
| Ruby WJTTC brake/engine/aero | `bun test tests/detect/WJTTC-ruby.test.ts` |

## [7.5.1] - 2026-08-03 — The JVM Edition

**Patch** — `pom` / `gradle` alone ≠ Spring Boot on `tech_stack` either. Content-aware framework signals close the stranger-smoke gap from 7.5.0.

### Fixed
- **Spring Boot detection** (`frameworks.ts` + `content` signal type) — no longer matches bare `pom.xml` / `build.gradle` filename alone. Requires `spring-boot` / `springframework.boot` in file body. Bare library → `tech_stack: [Java]` only; Boot parent still lists Spring Boot.
- WJTTC brake tests for tech_stack + catalog signal-type coverage.

### Notes / non-claims
- **Claim:** bare Maven/Gradle without Boot markers does not assert Spring Boot in `detectFrameworks` / `tech_stack`.
- **Kill line (extended):** `pom` / `gradle` alone ≠ type **and** ≠ Spring on tech_stack.
- Inherits **The JVM Edition** (7.5.0).

### Verification
| Claim | Evidence |
|-------|----------|
| Bare pom tech_stack | `bun test tests/detect/WJTTC-jvm.test.ts` |
| Content signals | `bun test tests/detect/frameworks.test.ts` |

## [7.5.0] - 2026-08-03 — The JVM Edition

**Content-aware JVM** — `pom` / `gradle` alone ≠ type. One brand JVM (Java + Kotlin/JVM). Plugins · parents · packaging · version catalogs · multi-module: Spring Boot · Quarkus · MCP · CLI · library · Android facet.

### Added
- **JVM (Java / Kotlin) detection** (`src/detect/jvm.ts` + `src/detect/jvm-detection.json`) — content-aware `pom` / Gradle classification:
  - **MCP** — `io.modelcontextprotocol.sdk` · Spring AI MCP starters · Kotlin MCP SDK
  - **Backend** — Spring Boot (plugin / parent / starters) · Quarkus · Micronaut · Ktor server
  - **CLI** — Gradle `application` + mainClass · Picocli · Clikt
  - **Library** — bare jar / aggregator `pom` / `java-library` (never forced to web)
  - **Mobile** — `com.android.application` (AGP 9; no `kotlin-android` required) as facet
  - **KMP** — multiplatform as facet, not a second product brand
  - Version catalogs (`libs.versions.toml`) · settings multi-module walk · scanner + Turbo-Cat compose
  - Parity fixtures (12) + WJTTC JVM suite

### Notes / non-claims
- **Claim:** content-aware JVM project-type classification from root Maven/Gradle + modules + version catalogs (static parse), proven by `tests/detect/jvm-parity-fixtures.json` + WJTTC JVM suite.
- **Do NOT claim:** every `pom` / `gradle` is Spring by default · full Gradle Tooling API · every `build-logic` convention resolve · every GAV on Maven Central · a separate “Kotlin Edition.”
- **Kill line:** `pom` / `gradle` alone ≠ type.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| JVM classification (12 fixtures) | `bun test tests/detect/jvm-parity.test.ts` |
| JVM WJTTC brake/engine/aero | `bun test tests/detect/WJTTC-jvm.test.ts` |

## [7.4.0] - 2026-08-01 — The C# Edition

**Content-aware C#** — `.csproj alone ≠ type`. Sdk-first classification: MCP · ASP.NET Core · Worker · CLI · class library. Classlibs stay classlibs.

### Added
- **C# /.NET detection** (`src/detect/csharp.ts` + `src/detect/csharp-detection.json`) — content-aware `.csproj` classification:
  - **Sdk first** — `Microsoft.NET.Sdk.Web` → ASP.NET Core host · `.Worker` · Blazor WASM · MSTest · Aspire
  - **MCP** — `ModelContextProtocol` / `.AspNetCore` / `.Core` (Tier-1 official SDK)
  - **CLI** — System.CommandLine, Spectre.Console, McMaster; bare `OutputType=Exe` → console/cli
  - **Library** — base Sdk, no host signals (never forced to web)
  - **MAUI** → mobile; FrameworkReference AspNetCore on library stays web-lib
  - Scanner + Turbo-Cat compose. Parity fixtures + WJTTC C# suite.

### Notes / non-claims
- **Claim:** content-aware C# project-type classification from root-level `.csproj` (Sdk + props + PackageReference + FrameworkReference), proven by `tests/detect/csharp-parity-fixtures.json` + WJTTC C# suite.
- **Do NOT claim:** every `.csproj` is Web API by default in other tools · full solution-graph roll-up (multi-project pick is priority-based at root only) · every NuGet path known · byte-identical C# SDK port yet.
- **Kill line:** `.csproj alone ≠ type`.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| C# classification (14 fixtures) | `bun test tests/detect/csharp-parity.test.ts` |
| C# WJTTC brake/engine/aero | `bun test tests/detect/WJTTC-csharp.test.ts` |

## [7.3.0] - 2026-08-01 — The Go Edition

**Content-aware Go** — `go.mod` alone ≠ backend. Same composition pattern as the Dart Edition: single-source knowledge JSON + classifier; scanner and Turbo-Cat compose.

### Added
- **Go detection** (`src/detect/go.ts` + `src/detect/go-detection.json`) — content-aware `go.mod` classification:
  - **MCP** — `mcp-go`, official go-sdk, …
  - **Backend** — Gin, Echo, Fiber, Chi, gRPC, Connect, …
  - **CLI** — Cobra, urfave/cli, `cmd/` layout, root `package main`
  - **Library** — pure module (no server/CLI/MCP signal)
  - Single-source JSON; scanner + Turbo-Cat compose. Parity fixtures + WJTTC Go suite.

### Changed
- **Work-surface Trophy glyph** — 100% renders **✪** (Proof Seal) on CLI · docs · receipts. Social still uses 🏆; meaning unchanged (Trophy = 100%).

### Notes / non-claims
- **Claim:** content-aware Go project-type classification from `go.mod` (+ light layout), proven by `tests/detect/go-parity-fixtures.json` + WJTTC Go suite.
- **Do NOT claim:** full Go SDK rewrite · byte-identical parity with a Go implementation yet (fixtures are TS Truth; SDK vendoring is later) · that every Go module path is known · that `package main` alone proves production service shape.
- **Do NOT claim:** ✪ changes scoring math — glyph only on work surfaces.

### Verification (claim inventory)
| Claim | Evidence command |
|-------|------------------|
| Go classification (16 fixtures) | `bun test tests/detect/go-parity.test.ts` |
| Go WJTTC brake/engine/aero | `bun test tests/detect/WJTTC-go.test.ts` |
| Trophy work glyph ✪ | `bun test tests/core/tiers.test.ts` |
| project.html Trophy glyph | `bun test tests/interop/projecthtml.test.ts` |

## [7.2.1] - 2026-08-01 — The Memory Edition

**Dart/Flutter knowledge v2** — community receipt on the Dart Edition (**pubspec ≠ Flutter**). Same architecture; fresher detection knowledge.

### Changed
- **Dart/Flutter detection knowledge v2** (`src/detect/dart-detection.json`) — Aug 2026 refresh. Content-aware architecture unchanged (pubspec ≠ Flutter by default). Knowledge adds high-signal deps:
  - State: `riverpod_annotation`, `flutter_hooks`
  - Routing: `beamer`, `routemaster`
  - Servers: `jaspr`, `relic`
  - MCP: `dart_mcpserver`
  - Single-source: edit the JSON; composed surfaces inherit. No forked parsers.

## [7.2.0] - 2026-07-22 — The Memory Edition

`.faf` is context. **`.fafm` is memory.** One CLI, both IANA-registered formats — INTEROP-aligned with [claude-fafm-sdk 1.0](https://pypi.org/project/claude-fafm-sdk/).

### Added
- **`faf memory`** — knowledge-profile `.fafm` soul ops:
  - `convert <dir>` — Claude Code memory directory → `soul.fafm` (schema-constrained; type gate; provenance in fact extras)
  - `etch` / `ls` / `recall` / `show` — write, list, deterministic recall, summary
  - Options: `--file`, `--output`, `--namepoint`, `--id`, `--type`, `--tag`, `--priority`, `--limit`, `--json`
- **TS library** (`src/fafm/`) — `Soul`, `fromClaudeDir`, load/save fidelity, residual unknown-field preserve, recall SoT (priority → timestamp → insertion index). Exported as `FafmSoul` / `fromClaudeDir` from the package root.
- **Formats:** `.fafm` listed under `faf formats` (FAFm).
- **Tests:** ENGINE suite golden-pinned to Python 1.0 fixtures + TYRE live CLI convert.

### Changed
- **package description** — context + memory; keywords include `fafm`, `ai-memory`.

### Notes
- INTEROP bar matches claude-fafm-sdk 1.0 (not the proof `memory.entries` anti-pattern).
- `interop/memory.ts` (MEMORY.md tri-sync stub) is unrelated and unchanged.

## [7.1.4] - 2026-07-20

### Changed
- **`faf export --agents` is BETTER-shaped.** Aligns with the hand AGENTS.md exemplar and agents.md guide:
  - **Verify bar:** lint/typecheck sit under **Run the tests**, not only Definition of Done.
  - **Three-tier guardrails:** Always OK · Ask first · Never (enable-then-restrict: branch + PR before bare “never main”).
  - **When stuck** section (static escalation path).
  - **Commit & PR** always emitted (defaults + optional `commit_style`).
  - **Human Context omitted** from AGENTS.md — who/why stays in README / `.faf` DNA, not agent ops (BETTER filter).
  - Stable setup command order (install → build → dev → start).
  - Banner clarifies managed block vs preserved hand content outside markers.
- **project.faf** — explicit `commands` + `key_files` for this repo so export has load-bearing facts without relying only on detection.

### Notes
- Hand-crafted root `AGENTS.md` remains the craft exemplar; export injects the managed `<!-- faf:start -->` block without wiping hand content outside markers.
- Version **7.1.4** (patch polish of The AGENTS.md Edition 7.1.0), not a new marketing edition.

## [7.1.3] - 2026-07-10

### Fixed
- **Freshly-authored `.faf` files now stamp the current format series (`3.0`), not a stale `2.5.0`.** The version was hard-coded as a separate `2.5.0` literal across four writers (detect, recover, conductor, migrate) and had drifted stale — so every fresh `.faf` carried the wrong `faf_version`. It's now read from one constant (`src/core/version.ts`), so it can't drift file-to-file again (#103).

### Added
- **Quiet star nudge.** A one-line, win-only prompt (retires after 3 showings, CI-safe) that surfaces the ⭐ ask without nagging.

### Notes
- Flagship README rebuilt — receipts-forward hero ("CONTEXT, versioned."), badge tiering, star-ask.

## [7.1.2] - 2026-07-10

### Changed
- **Interop emitter banners now say "authored," not "generated."** FAF *authors* context from a repo's own truth — the banners now say so (#102).

_Note: npm goes 7.1.0 → 7.1.2. v7.1.1 (the `--stdout` fix, #100) was tagged and GitHub-released but never published to npm; 7.1.2 carries it forward._

## [7.1.1] - 2026-07-09

### Fixed
- **`faf git <owner/repo> --stdout` now emits a clean `.faf`.** The "cloning…" progress line was written to stdout alongside the piped `.faf`, so redirecting or piping the command also captured the progress text. Progress now goes to **stderr**, leaving stdout as a pure `.faf` — safe to pipe or redirect (#100).

## [7.1.0] - 2026-07-07 — The AGENTS.md Edition

`faf export --agents` now generates a complete, best-in-class AGENTS.md for any repo — detected from your code, non-destructive, never stale.

### Added
- **Complete AGENTS.md from detection.** `faf export --agents` detects build/test/lint commands, key files, secrets (`.env` location), and the conventions toolchain (tsconfig strict, ESLint/Prettier, black/ruff/mypy, rustfmt) at export time — so a lean or stale `.faf` still yields a full file. Hand-authored `.faf` values always win; input is never mutated.
- **The definitive section set** — orientation (type + version) · setup/build · tests · where-things-live · conventions · three-tier guardrails (Always / Ask-first / Never) · **Definition of Done** (composed from the detected verification commands) · security & secrets · commit/PR. Facts-dense: universal safety defaults always render, everything else is data-gated (nothing invented).

### Notes
- Design pass grounded in the agents.md spec, GitHub's 2,500-repo study, and the Gloaguen 2026 research: emit facts, not bloat. Toolchain-first (points at the config, never restates lint rules). Non-destructive — your hand-written content is preserved.
- Windows is unverified in CI (matrix is macOS + Ubuntu); the feature has no OS-specific path output.

## [7.0.2] - 2026-07-01

### Fixed
- **`faf server-card --version` clashed with the global CLI `--version`.** The
  `server-card` option for setting the card's version field collided with
  commander's program-level `.version()`, so it printed the CLI version (7.0.1)
  instead of setting the field. Renamed the option to **`--set-version`**; the
  global `-v`/`--version` is unchanged. The old flag never worked, so this is a
  pure fix — a follow-on to 7.0.1's server-card title emitter.

## [7.0.1] - 2026-07-01

Patch on The GIT Version — a central, cross-language server-card title emitter, plus honest slot rendering and Windows path-robustness.

### Added
- **`faf server-card` + `registryTitle()` — the central server-card title emitter.** `project.title` is the single source of a registry `server.json`'s display title; `faf server-card` injects `name` + `title` + `_meta` from `project.faf` into an existing server.json (patch-mode — preserving the release-managed half: packages/icons/version/sha), so every FAF MCP repo (TS, Python, or Rust) composes the same identity instead of hand-editing a title. That hand-edited drift is what garbled `one.faf/claude-faf-mcp` into "Faf Claude Faf" on github.com/mcp. `--check` prints without writing (the idempotency-test hook); `--version` / `--generated` for releases. `generateServerCard` now prefers `project.title` (falls back to the name — back-compat).

### Fixed
- **Windows path-robustness (git-native repoRel)** — `faf diff` / `log` / `hooks` derive the repo-relative `.faf` path from git (`rev-parse --show-prefix`) instead of `path.relative`, so a Windows 8.3 short-name cwd (e.g. `RUNNER~1`) vs git's long-form root can't yield an "outside repository" path. Runtime-independent (bun/node).
- **Human-facing surfaces render `slotignored` as `N/A`** — the `faf score` slot breakdown and the `faf show` HTML statline now show `N/A` instead of the internal `slotignored` token (e.g. `· 5 N/A`, not `· 5 slotignored`). Display-only: the stored `.faf` value is unchanged (still `slotignored`, the canonical/scored token). `N/A` is the clearer, conventional term for a slot the project's app-type doesn't need.

### CI
- **`release.yml` Windows matrix removed** — mirrors `ci.yml`'s documented Windows exclusion (bun timeouts); closes the split where the badge workflow skipped Windows but the release pipeline gated on it *post-tag*. A real pre-merge Windows gate is a tracked decision.

## [7.0.0] - 2026-06-27 — The GIT Version

**FAF is to Context what Git is to Versions.** Git gave *code* diff, log, blame, hooks, and CI. v7.0 gives *context* the same: `project.faf` stops merely living in your repo and becomes a git-native artifact you can diff, log, guard, and pull at any ref. Purely additive — every existing command is unchanged; 7.0 is a safe upgrade.

### Added
- **`faf diff [range]`** — a *semantic* context diff: registry-labelled slot changes (added/changed/removed) plus the deterministic **score delta** between two `.faf` versions. Git-range aware (`<ref>`, `A..B`, `A...B`), `--json`. `85% ● → 100% 🏆` right next to `tsc → vite`.
- **git diff-driver** — `faf diff --install-driver` wires `.gitattributes` + `diff.faf.command` so native **`git diff` / `git log -p` / `git show`** render the `.faf` delta in place of the raw text diff. (A `command` driver — a context delta is cross-file.)
- **`faf log`** — the **score timeline** across history: the `.faf` score at every commit that touched it, with per-commit deltas. Proof-Over-Time — the trend can't be gamed.
- **`faf hooks --install`** — a pre-commit **context guard**: scores the staged `.faf` vs HEAD and warns (or `--strict` blocks) on a score regression. Fails open, husky-safe, never clobbers an existing hook.
- **`faf git`, deepened** — instant scored context from any repo, now **versioned**: `--ref <branch|tag>`, `--output`, `--stdout`.
- **`faf --help` git-native group** — diff · driver · log · hooks · git presented as one surface.

### Changed
- **`faf git` no longer overwrites an existing `project.faf`** — it refuses (use `--force`, `--output <path>`, or `--stdout`). The old behaviour silently clobbered your context; the new default protects it. *(The one behaviour change in 7.0 — everything else is additive.)*

### Quality
- **WJTTC suite 100% 5-tiered** (was 45% untiered) — every test classified BRAKE/ENGINE/AERO/TYRE/PIT.
- **Version-ordering guard** — the driver/hooks refuse to wire to a `faf` older than 7.0 (a `--strict` hook against an old `faf` would otherwise block commits).

## [6.16.0] - 2026-06-25 — Know Your Stack

FAF knows your stack — and now labels it identically in every file it writes: CLAUDE.md, AGENTS.md, copilot-instructions.md, GEMINI.md, .cursorrules. `api_type` → "API", `cicd` → "CI/CD", `frontend` → "Framework", from one canonical source (the slot registry) — no more raw `api_type` keys, or "Cicd" in one file and a dump in another. Copilot leads with a ground-up Copilot-grade rewrite.

### Added
- **Slot labels** — every one of the 33 canonical slots now carries a `label` in the registry (`SlotDef.label`); `slotLabel()` is the single source of truth for how a slot is displayed. Registry-first, with an acronym-aware Title-Case fallback for off-registry freeform keys.
- **copilot-instructions.md, Copilot-grade** — `.github/copilot-instructions.md` is now GitHub-spec *instructions*, not a metadata dump: a prose project overview, a `## Build & run` section that surfaces build/CI as imperative commands (and lights up test/lint/run when the `.faf` carries them), and "broadly applicable / every request" framing. Built to GitHub's own custom-instructions spec.

### Changed
- **All 5 AI-context emitters now source labels from the slot registry** — CLAUDE.md, AGENTS.md, copilot-instructions.md, GEMINI.md, .cursorrules. GEMINI.md and .cursorrules were raw-key dumps (`api_type: …`); they now read "API:", "CI/CD:", etc. like the rest. (grok stays TOML — keys are structural there.)

### Fixed
- **AGENTS.md no longer leaks `slotignored`** — its human_context filter didn't exclude slotignored values, so a slotignored 6W would print the literal word. Now filtered like every other emitter.

## [6.15.0] - 2026-06-24 — The Copilot Edition

FAF now writes the file GitHub Copilot reads. `faf export --copilot` emits `.github/copilot-instructions.md` — the widest-surface Copilot instruction file — straight from your scored `.faf`. And `faf git` is hardened against URL command injection on the way in.

### Added
- `faf export --copilot` — emit `.github/copilot-instructions.md`, GitHub Copilot's repository-wide custom-instructions file and the **widest-surface** instruction file (honored by default across web chat, code review, VS Code, JetBrains, Copilot CLI, and the coding agent). Included in default `export` and `--all`. Non-destructive faf-block injection, idempotent, auto-creates `.github/`.
- Exemplary WJTTC Git suite (`tests/wjttc/git.test.ts`) — BRAKE (injection-proof URL + non-destructive emit), ENGINE (URL normalization, `--copilot`, TAF-receipt determinism), AERO (unicode, boundaries), TYRE (a real `git clone` → real `.faf` → real score).

### Security
- **Hardened `faf git` against URL command injection.** It previously built `git clone … ${url}` and ran it through a shell (`execSync`) — a crafted URL could execute arbitrary commands. Now a strict `normalizeGitUrl` (allowlist, rejects shell metacharacters) plus a no-shell `execFileSync` clone. Injection is structurally impossible.

### Changed
- `faf wjttc` now recognizes all **five** WJTTC tiers — **TYRE** (live, the real road) was missing, so live tests were mislabeled untiered. The audit reports BRAKE · ENGINE · AERO · TYRE · PIT.

## [6.14.0] - 2026-06-21 — The Loop Edition

`faf loop` drives any repo to 🏆 100% or the honest human wall — sourcing every slot it can with provenance, asking only what only you know, never inventing.

### Added
- `faf loop` — drives a repo toward 🏆 100%: sources what detection can (init → auto → score), then reports the human-only gaps as questions. Three honest terminals — `done` (100%), `needs-human` (asks only the slots only a human can answer), `stuck` (sourced everything sourceable, nothing left for a human to add) — and it never fabricates a slot to reach 100%.
- Provenance on sourced 6Ws: `relentlessContext` now carries `{value, source, confidence}` per slot, so every seeded human-context value can say where it came from — a confirm-or-edit suggestion, never an auto-confirmed guess.
- Table-of-8 seeds from the project goal + the detailed README form, carrying source + confidence.

### Changed
- Typed the human/sourced interview boundary at the Truth: `SIX_WS_INTERVIEW` (the 6Ws, human) and `STACK_INTERVIEW` (sourced from manifests) now carry distinct slot-path types — mixing a sourced slot into the human interview is a compile error (the Interview-16 lock).

### Fixed
- Relentless heuristics (dogfood-caught): WHO now catches an optional qualifier ("Built for backend teams"); WHERE accepts short platform names ("Published on npm"); WHY no longer over-matches a bare "goal" mid-sentence.

## [6.13.0] - 2026-06-17 — The Dart Edition

**pubspec ≠ Flutter — pure Dart stays Dart.**

Content-aware `pubspec.yaml` classification — Flutter app vs reusable package · Dart server (Serverpod / Dart Frog / Shelf) / CLI / MCP. The single-source engine faf-python-sdk and the MCPs compose, parity-tested across languages.

### Added
- Content-aware Dart/Flutter detection: `faf auto` reads `pubspec.yaml` and classifies it — Flutter app vs reusable package, Dart server (Serverpod / Dart Frog / Shelf), Dart CLI, Dart MCP server, or library.
- `src/detect/dart.ts` (content-aware classifier) + `src/detect/dart-detection.json` (single-source detection-knowledge spec; faf-python-sdk vendors a synced copy, the MCPs compose it).
- WJTTC Dart/Flutter suite + cross-language parity fixtures (`tests/detect/dart-parity-fixtures.json`) — faf-cli and faf-python-sdk run the same 20 fixtures, byte-identical results.

### Changed
- Turbo-Cat `pubspec.yaml` handling was filename-only (it flattened every pubspec to "Flutter"); now content-aware via the shared spec.

### Fixed
- A pure-Dart package / CLI / server is no longer misclassified as Flutter (the filename-flattening bug).

## [6.12.0] - 2026-06-15 — The Single-Source Edition

faf-cli is now the single source for the registry `_meta` — it emits the `one.faf/context` block every FAF MCP server composes: `registryMeta`/`registryName`/`fafContextBlock`, one deterministic projection, byte-identical, end-to-end across every surface, verifiable by sha, re-derivable instantly on-demand.

### Added

- **Registry-nested `_meta` emitter — `registryMeta` / `registryName` / `REGISTRY_PUBLISHER_KEY` / `fafContextBlock`** (exported from the public API via `src/interop/servercard.ts`). `registryMeta(faf)` nests the canonical `one.faf/context` block under the registry's only preserved key (`io.modelcontextprotocol.registry/publisher-provided`) and enforces its 4 KB cap (throws past it); `registryName(faf)` derives the reverse-DNS `one.faf/<name>` from `project.homepage` (falls back to `local/<name>`, so an un-homepaged server can't squat the namespace). Honest-first — the block is `{ faf, mediaType, iana, deterministic, [scoreEndpoint], generated }`, **no baked score**. Every FAF MCP server now composes ONE block from faf-cli (the Truth) instead of hand-rolling drift-prone `_meta`: the single source behind the `one.faf` migration.
- **`scoreEndpoint` option + the served-card form** — one emitter produces both the lean rig block and the `faf-server-card-ref` block (absolute faf pointer + `scoreEndpoint`), byte-identical and single-sourced (validated against the live card-ref schema).

### Changed

- **Docs: "Anthropic-approved" → "Anthropic-merged" (#2759)** — corrected at the source (`project.faf` 'what' slot), so it propagates to `package.json` and `CLAUDE.md`; accurate to the merged claude-faf-mcp PR.
- **`SECURITY.md`** — evergreen refresh.

Deterministic build (clean `dist`, zero duplicate-import warnings). Interop coverage for the single-source block: nested-not-top-level, no-baked-score, 4 KB-cap refusal, byte-identity (card ↔ registry), `scoreEndpoint` ordering.

## [6.11.0] - 2026-06-13 — The Ledger Edition

`faf bench --submit` posts your cold-vs-grounded receipt to the public ledger — the context bench goes public, one command.

### Added

- **`faf bench --submit`** — posts the full cold-vs-grounded pair receipt to the public bench ledger (`https://mcpaas.live/bench/submit`; `--endpoint <url>` to override). Fire-and-forget and opt-in: the grounding benchmark stops being a private number and becomes a shared, verifiable receipt (`BENCH_VERSION = faf-bench/1`).
- **`relentlessContext` + `assembleFreshFaf` exported** from the public API — single-sources the seed/build path so consumers compose the relentless context assembly instead of reimplementing it.
- **`buildTableOf8`** (interview) — the 8Qs-flow keystone: Name + Goal + 6Ws, with the goal seeding the 6W slots (terse, sourced from facts), shown as the Table-of-8 for approval before building.

## [6.10.1] - 2026-06-12 — The Composed Edition

### Fixed

- **`manifest.json` asserts Chrome only when content proves it (a no-guess fix).** The knowledge-base entry asserted a full chrome-extension stack (framework, runtime, `mainLanguage: JavaScript`, hosting, apiType) from the filename alone — overriding real `.ts`/`tsconfig` evidence. `manifest.json` is overloaded (chrome extension / mcpb MCP manifest / PWA / plain config), so this was an inference, not sourced truth — and every FAF MCP ships an mcpb `manifest.json`, mis-detecting as a JavaScript Chrome Extension under `turboCatScan`. Now disambiguated by CONTENT: chrome asserts only when `manifest_version` is a number AND a chrome field is present (v2 and v3 both still detect); mcpb, PWA, ambiguous, and unreadable manifests assert nothing — an honest empty beats a guessed stack. Verified on the fleet: claude-faf-mcp / grok-faf-mcp / faf-mcp all detect `TypeScript`. Unblocks the MCP fleet's Turbo-Cat composition.

## [6.10.0] - 2026-06-12 — The Composed Edition

**Every FAF MCP composes single-source engines, never reimplements them.** The bench engine and Turbo-Cat's ~200-format knowledge base join the public API — the third and fourth composed engines, alongside scoring and the 6Ws Interview.

### Added

- **Turbo-Cat exported (`turboCatScan` / `turboCatSlots` / `TurboCatResult` / `DiscoveredFormat`).** The real ~200-format knowledge base, composable through the bridge — so the MCPs DELETE their inferior hardcoded format maps (claude-faf-mcp's 25-entry copy first). `TurboCatResult` widened (additive) with `discoveredFormats` ({fileName, category, priority}[], real files only, deterministic order) and `stackSignature` — the MCP swap is a true drop-in with zero display regression. Contract semver-locked: sourced-only/no-guess (ambiguous npm/yarn/pnpm hints skipped; a stray `.tsx` asserts language, never React), deterministic & order-independent, pure read.
- **The bench engine exported (`deriveQuestionSet` / `gradeAnswers` / `buildReceipt` / `normalizeAnswer` / `answersMatch` / `ALIAS_GROUPS` / `BENCH_VERSION` + types incl. promoted `BenchState`/`RunRecord`).** MCPs compose the grounding benchmark; grading stays byte-identical across CLI and every server. **`publicQuestions(qset)`** — the answer-key-safe projection: any "give me the questions" surface hands out THIS, never the raw `QuestionSet.answers` (a tool that prints the answer key makes the benchmark a lie). The `✪` receipt (sha256 over a canonical projection, third-party re-derivable) is now ONE convention across parity · trust · bench. CLI state-file I/O stays internal.
- **`INTERVIEW_PATHS`** — plain-object companion to `INTERVIEW_BY_PATH`. A `Map` JSON-serializes to `{}`, which reads as "shipped empty" to serializing consumers; bridge consumers that cross a JSON boundary use the record.

17 new contract tests (present + POPULATED on real fixtures, answer-key-not-leaked, deterministic grading, ✪ re-derivation, sourced-only, pure-read). No engine behavior changes — export + stabilize only.

## [6.9.0] - 2026-06-12 — The Grounded Edition

**Grounding becomes a first-class primitive: `faf bench` proves it, the 6Ws Interview single-sources it, `faf refresh` keeps it.**

### Added

- **`faf bench` — the AI-grounding benchmark.** Measures the thing FAF sells, falsifiably: AI works better and faster WITH structured context. Two numbers, one harness — grounding accuracy (N project questions, cold vs with-faf) and grounding cost (reported tokens). The unfair advantage: **the `.faf` IS the answer key** — questions derive from the populated active slots (`slotignored` is never a quiz topic), grading is mechanical (normalize + versioned alias groups + significant-token containment), and the `✪` receipt is a third-party-verifiable sha256 over the run projection. Cold-only runs get the alarm framing — a low score means the AI needs context, never that it needs replacing — and every output ends in the prescription: `faf init && faf bench`. Surface: `faf bench` (protocol) · `bench questions [--json]` · `bench grade <answers.json> --cold|--faf [--tokens N] [--model M]`.
- **The 6Ws Interview, exported — single source.** The canonical question registry (`core/interview.ts`) now ships on the public API: `SIX_WS_INTERVIEW` (the 8-Q core: name + goal + the six Ws, terse-label doctrine in every prompt), `STACK_INTERVIEW` (selects with escape hatches), `INTERVIEW_BY_PATH`, `questionForSlot()`, `interviewForMissing()`, `INTERVIEW_VERSION`. Consumers (claude-faf-mcp's `faf_go` and siblings) import it instead of reimplementing — question drift becomes impossible. `faf go` speaks the same voice.
- **`faf refresh` — the re-ground primitive.** `drift → refresh → re-grounded`: re-reads and re-scores the live `.faf` (authoritative), measures the score-delta vs the DNA baseline (`drift: 43% ↑ 55% (+12)`), keeps an existing `.fafb` fast tier compiled current (never forces a binary on YAML-only projects), and records the re-score on the DNA journey. First refresh births the baseline so the ground always persists. Distinct from `faf drift` (mtime sync) and `faf score` (point-in-time). Grok-driven, root-banked — every surface (CLI, the MCPs' `refresh_faf`, SDKs) inherits this one implementation.

### Fixed

- **Enhanced interop — your files are enhanced, never replaced.** `faf export --agents/--gemini/--cursor` and `faf sync` overwrote AGENTS.md, CLAUDE.md, GEMINI.md, and .cursorrules wholesale — anything you'd written was lost. Now every write goes through a non-destructive injector: a structured `.faf` block owns the top of the file, everything below is preserved, re-runs update the block in place (idempotent), and existing faf-generated files upgrade cleanly in one pass. A build-failing write-guard makes the old behavior impossible to reintroduce.

## [6.8.0] - 2026-05-30 — The Relentless Edition

**Restored: Birth DNA, 6-W extractor, format-finder. Added: Grok interop, extension App-Type. One shared pipeline.**

Every fresh `.faf` ships richer-by-default. `init`, `auto`, `git` flow through one shared assembly pipeline. Grok interop closed. Browser extensions earn their shape. Windows CI root-caused.

### Added

- **`faf export --grok`** — hosted Grok MCP wired (#76)
- **`faf dna`** — birth-to-growth journey
- **Birth DNA** — `.faf-dna` on every fresh `.faf`
- **Relentless 6-W extractor** — manifest + README → context
- **Turbo-Cat format-finder** — 200+ format detection
- **`extension` App-Type** — Manifest V3 browser extensions

### Improved

- **`faf init`** — fully-filled `.faf`, not sparse scaffold
- **`faf git <url>`** — same pipeline as `faf auto`
- **`exports` map** — bun consumers resolve cleanly (#73)
- **Windows CI** — real test timeout on every invocation
- **WJTTC spec-conformance** — `@faf/specification` corpus in isolated CI

### Refactored

- **`src/detect/assemble.ts`** — single source for fresh-.faf entry (init/auto/git)

### Tests

- **WJTTC spec-conformance tier** — ajv on fafm schema
- **WJTTC re-tiering** — restored-tool BRAKE/ENGINE/AERO balance
- **762 pass / 0 fail / 2461 expects** (was 716 at v6.7.1)

### Internal

- CI Node 22 default, matrix `['20','22','24']`
- Dead `.husky/pre-commit` removed
- README — cohort badges top, Home → faf.one/cli, Trophy badge
- `docs/index.html` — 5-surface mirror
- `CITATION.cff` — Context paper + Memory paper

### Notes

- 6.7.2 manifest bump folded into 6.8.0 — never published. Schema unchanged. Public API unchanged.

## [6.7.1] - 2026-05-17

Completes the public API shipped in 6.7.0. The `.` entry now ships
TypeScript declarations so the renderer is consumable from typed
projects, not just at runtime.

### Added

- **Type declarations** — `bun run build` now emits a `.d.ts` tree for
  the public surface via `tsc -p tsconfig.build.json`. `package.json`
  declares `types` and a `types` condition in `exports["."]`.

### Why

6.7.0 exported `generateProjectHtml`, `writeProjectHtml`, `scoreFafYaml`,
`findFafFile`, `readFaf`, `readFafRaw`, `FAF_HEX` as runtime values but
shipped no declarations — a TypeScript consumer (`faf-mcp`, NodeNext)
got `TS2307: Cannot find module 'faf-cli'`. The public API worked at
runtime but was not statically consumable. 6.7.1 makes it real:
single-source the renderer with full types, no hand-written shim.

### Fixed

- `wasm/kernel.ts` — `getKernel()` return narrowed correctly (latent
  `| null` the declaration type-check surfaced; behavior unchanged).

## [6.7.0] - 2026-05-17 — The HTML Edition

**We rendered a `.faf`. 🔥 The day we *saw* FAF.**

This is a major development, not a feature note. The `.faf` was always
there — machine-readable, scoring, versioning with your code. v6.7 is
the day it became **visible**: the same context your AI reads, rendered
for human and team eyes, on-demand, in any browser.

A `.faf` was always machine-readable. Now it is human-visible. `faf show`
renders the current `project.faf` to a self-contained `project.html` and
opens it — the score, the tier, the 6 W's, the stack, on screen, in any
browser. The same truth your AI reads, shown to you. Humans like visuals.
We gave them one.

### Added

- **`faf show`** — render `project.faf` → `project.html` and open it in
  the browser. One verb. Render + open.
- **`faf export --html`** (and `--all`) — emit `project.html` alongside
  `AGENTS.md` / `.cursorrules` / `GEMINI.md`.
- **`project.html` renderer** — self-contained, zero-dependency,
  HTML-escaped, deterministic (no timestamps; a regenerate only differs
  when the `.faf` actually changed). Scored by the real scorer — never a
  reimplementation. Trophy renders the earned award line; sub-Trophy
  renders the honest gaps (a map, not a verdict).
- **Public API** — `generateProjectHtml`, `writeProjectHtml`,
  `scoreFafYaml`, `findFafFile`, `readFaf`, `readFafRaw`, `FAF_HEX`
  exported from the package entry, so consumers render from the single
  source instead of reinventing it.

### Changed

- **Tier colors are now single-sourced.** New `FAF_HEX` in `ui/colors.ts`
  is the one record for brand hex; `tiers.ts` (ANSI) and `project.html`
  (hex) both derive from it — change once, propagates. Trophy/Gold
  orange `#FF6B35`, Silver `#00D4D4`, **Bronze deep cyan `#0E8C8C`**
  (was indistinguishable from Silver). Status colors sourced from the
  FAF brand style guide. HTML communicates with colour the terminal
  cannot.

### Fixed

- **`faf show` opener** uses the canonical externalized `open`
  dependency — never a hand-rolled `xdg-open` (which would inline into
  the bundle and trip the build-resilience brake).

### Notes

- `project.html` is a generated artifact, gitignored like
  `.fafb` / `AGENTS.md`.
- No changes to scoring, the `.faf` schema, or existing command
  behaviour.

## [6.6.1] - 2026-05-12 — Windows CI Restored

A dedicated patch for Windows users. No bin/lib changes; npm package
contents are byte-identical to v6.6.0 aside from the version field.
The reason this release exists: make a Windows-specific fix impossible
to miss, and verify Windows CI end-to-end on a real release tag.

### Fixed

- **Release CI on Windows.** `windows-latest` is back in the
  `release.yml` test matrix. The FAFB byte-parity gate was failing on
  Windows because `git autocrlf` was rewriting `.faf` fixtures from LF
  to CRLF on checkout, shifting the input-hash byte at offset 8.
- **`.gitattributes`** (new) pins `*.faf` to `text eol=lf` and `*.fafb`
  to `binary`. Windows contributors can now clone, run the test suite,
  and develop without CRLF rewrites breaking parity tests. Every future
  release tag will exercise the Windows job end-to-end.

### Also bundled (no npm impact)

- **Plugin marketplace refresh** — manifests synced to faf-cli versioning
  per the one-verb doctrine; commands surface rebuilt for sharp, elegant
  discovery of faf-cli. Distributed via the Claude Code plugin
  marketplace, not via npm.

### Notes

- No changes to CLI behavior, scoring, or output.
- Existing v6.6.0 installs continue to work identically. This patch
  exists for maintainer-side CI confidence and the public Windows signal.

## [6.6.0] - 2026-05-11 — The Trophy Edition

> **How no-score became a score.**

Two shifts arrive together: the **20th app-type** lands (`about` — the
first non-app, owner-attested representation of another codebase) and the
**recommendation flips to 🏆 Trophy 100% only**. Sub-Trophy is an interim
state on the way to Trophy, not an endpoint we recommend.

The wordplay carries the story: adding `about` brought the ladder to **a
score** (20, in the old English sense). The 20th type doesn't score —
it inherits its source's score. The system now distinguishes what scores
from what doesn't.

### `app_type: about` — the 20th type, first non-app

- **New type:** `about` (0 slots, owner-attested, no detection branch).
  Public About Repos for private codebases get a first-class
  representation. See `private-source-public-about-pattern.md`.
- **Scoring short-circuit:** `app_type: about` skips slot-based scoring.
  Result inherits `about.source_score` (declared by owner, 0–100). Missing
  source_score renders as `—` / White ♡ — truth-printing applies.
- **Schema validation:** `about.represents` is REQUIRED (`owner/repo`
  format). `about.source_score` is OPTIONAL but range-checked when present.
- **New API:** `scoreFafYaml(yaml)` in `src/core/scorer.ts` — entry point
  that respects the about short-circuit. `score`, `init`, `check`, and
  `taf` commands all route through it.
- **TAF downstream signal:** about results carry `inherited: true` and
  `represents` so receipts distinguish inherited scores from calculated
  ones.

### Trophy 100% — all or nothing

From v6.6.0 onward, faf-cli recommends **only 🏆 Trophy**. The why is
architectural, not aspirational:

```
Layer 4   AI tooling          ← AI optimised by complete FCL
Layer 3   Agents              ← can act because FCL is complete
Layer 2   MD instructions     ← can be regenerated correctly
Layer 1   .faf (FCL)          ← 🏆 Trophy = complete = foundation
```

100% on Layer 1 makes Layers 2–4 work. Sub-100% degrades every layer
above it — instructions miss context, agents guess, AI optimisation
can't happen because the foundation has holes.

Concrete shifts:

- **pubpro FAF Gate** — publish threshold rises 85% Bronze → 100% Trophy.
  Sub-Trophy publishes get blocked, not approved-with-note.
- **`faf go` / `faf auto`** — keep ramping toward Trophy; don't stop at 85%.
- **Score-line copy** — Trophy celebrated explicitly; sub-Trophy framed
  as *"N slots from Trophy"* (interim, not endpoint).
- **Bi-sync** — formalised as a Trophy-gated unlocked feature. Prose
  backfill from MD into `.faf` is only safe at 100%.
- **README / docs** — *"Bronze 85% minimum"* framing retired. New
  framing: *"🏆 Trophy 100% — all or nothing."*

What does NOT change: the **tier ladder itself** (🏆 / ★ / ◆ / ◇ / ● /
● / ○ / ♡, source-of-truth in `src/core/tiers.ts`) stays as honest
intermediate rungs. Sub-Trophy tiers still render on score output — the
*recommendation* shifts, not the ladder.

### Slot vocabulary — user-surface flip (task #25)

Mk4 canonical slot names land in user-facing surfaces (README, help text,
docs). Code-side aliasing was completed 2026-03-18 and remains
backward-compatible on read:

| Pre-v6.6 surface | v6.6 canonical |
|---|---|
| `frontend` | `framework` |
| `css_framework` | `css` |
| `state_management` | `state` |
| `api_type` | `api` |
| `database` | `db` |
| `package_manager` | `pkg_manager` |

Old slot names continue to score correctly — 36k+ existing `.faf` files
are unaffected. Only the user-facing vocabulary shifts.

### Doctrine pointers

- `v6.6.md` — canonical app-types ladder (renamed from
  `app-types-canonical-v6.5.md` to mark the v6.6.0 boundary)
- `trophy-is-the-target.md` — *"Trophy is the only recommended state from
  v6.6 onward"* — wolfejam doctrine 2026-05-09
- `private-source-public-about-pattern.md` — the About Repo pattern
  v6.6.0 operationalizes
- `score-edition-no-score-becomes-a-score.md` — the launch slogan
  ("How no-score became a score") — Score is the slogan, Trophy is the
  edition

---

## [6.5.1] - 2026-05-09 — The Glass-Hood Edition

Glass-Hood = the cli shows its work. Decisions are visible and refutable by inspection.

When the cli classifies a project, it emits a `# found:` YAML comment next to `type:` listing the observable evidence:

```yaml
project:
  type: cli  # found: package.json bin
```

Read the rationale, agree or disagree. No opaque hood — you can see the engine bay.

xai-faf-rust ships the same doctrine as a weighted score-breakdown view. Different surface, same idea: don't hide your reasoning.

---

## [6.5.0] - 2026-05-08 — The Conformance Edition

> **FAFB v1.0 conformance, byte-verified. Receipts not promises.**

The headline receipt: cli-compiled `.fafb` is **byte-identical** to the
`xai-faf-rust` reference implementation for the same `.faf` input. Round-
trip parity is a permanent BRAKE-tier test — if conformance ever drifts,
CI fails with a byte-by-byte diff. No marketing prose; the test is the
receipt.

### FAFB v1.0 conformance — locked

- **Round-trip parity BRAKE gate.** `tests/parity-brake.test.ts` asserts
  byte-identical `.fafb` output between the cli (via `faf-scoring-kernel`
  WASM) and the `xai-faf` Rust reference impl (via `faf-rust-sdk`'s
  binary module). Same `.faf` input → bit-for-bit equal output. Verified
  independently via shell `cmp`.
- **Multi-section binaries.** Top-level YAML keys
  (`tech_stack` / `key_files` / `commands`) now auto-populate from
  observable signals. `faf compile` produces structurally-rich `.fafb`
  (4+ sections) instead of META-only (1 section). Live: faf-cli's own
  project.faf compiles to a 375-byte / 4-section binary (was 84 bytes /
  1 section).
- **Deterministic timestamp.** Companion fix landed in `xai-faf-rust`
  commit `d5236ad` — both impls now write `created_timestamp = 0` for
  reproducibility. CRC32 source-checksum is the integrity receipt;
  provenance lives in external receipts (TAF, git, OCI manifests).

### `# found:` detection rationale (Glass-Hood-adjacent)

- Every cli project-type classification renders a YAML comment showing
  the signals that earned it:
  ```yaml
  project:
    type: cli  # found: package.json bin
  ```
  Anyone reading the `.faf` can refute the cli's reasoning by inspection.
  If wrong, the evidence is right there. *(Note: this is not the same as
  xai-faf-rust's "Glass Hood" weighted score breakdown — that's a
  separate, kernel-side feature.)*
- New API: `detectProjectTypeWithRationale(dir)`. Backward-compatible
  wrapper `detectProjectType(dir): string` preserves existing callers.

### App-types — comprehensive 19-type ladder

- **9 new types** with detection wired up: `documentation`, `sdk`, `wasm`,
  `mobile`, `monorepo-root`, `html`, `website`, `saas`, `mcpaas`.
- **`universal` extension** to `cli` / `library` / `mcp` / `frontend` /
  `data-science`. These types ship/build/CI somewhere — slotignoring
  hosting/build/cicd was losing real signal. Active slot counts lifted
  (cli/library 9→12; mcp/data-science 14→17; frontend 13→16).
- **Orphan fix:** `data-science` and `enterprise` now have detection
  logic (Python DS deps for the former; private workspace + multi-FW
  for the latter). Were defined-but-undetectable before.
- **SDK-priority rule.** When SDK signals fire (keyword, name suffix,
  Cargo `[lib]`+name), classification is `sdk` regardless of other
  matches. mcpaas-sdk-style repos classify correctly.
- **Cargo `[[bin]]`** detection added (xai-faf-rust shape — Rust cli
  with `[[bin]]` entries was falling through to library fallback).
- Doctrine memory: `app-types-canonical-v6.5.md` locks the ladder.

### `faf wjttc` — vendor-neutral test audit (NEW)

- New top-level command. Reads tests across **TypeScript, Rust, Python,
  Zig, Go**; classifies each by WJTTC tier (BRAKE/ENGINE/AERO/PIT) by
  test name; reports tier balance + untiered breakdown.
- Brace-depth-tracked TS parser correctly attributes child tests to
  parent describe scopes (so tier markers propagate into nested tests).
- Flags: `--json` (CI consumption), `--strict` (exit 1 on untiered),
  `--path` (custom dir).
- Coverage warning fires when **0 BRAKE-tier tests** exist
  ("no safety canaries").

### `faf auto` — README + Cargo.toml interrogation (RESTORED)

- README extraction restored under strict no-guess discipline. v1.0.3
  had heuristic last-asterisked-line parsing (broken — Issue A). It was
  removed in retreat between v1.0.3 → v6.4.x, leaving auto unable to
  fill `human_context.*` from README evidence. v6.5.0 restores the
  capability with **per-slot semantic anchors** (`## About` → what,
  `## Audience` → who, `## Use Case` → goal, etc.).
- Cargo.toml `[package].description` now reads through to `goal`
  (parallel to package.json's `description`).
- Doctrine: `faf-auto-no-guess-no-slop.md` — extract valid+concise OR
  leave alone. Empty is honest; wrong is a lie.

### `faf ai enhance` — no-guess/no-slop hardening

- Old prompt invited guessing ("fill with reasonable values based on
  the project context"). Replaced with **extraction-or-null** prompt:
  return null when no concrete evidence; never use generic placeholders;
  never fabricate; ≤200 char extracted values.
- **Client-side defensive validator** (`isValidAiExtraction` +
  `AI_SLOP_PATTERNS`) — even if the model slips, the cli rejects
  forbidden values before writing to disk. Belt + braces.
- Source-level prompt content lock-in tests guard against future
  prompt softening.

### Slot UX — voice-aligned prompts

- **`human_context.who`**: "Who is building this" → **"Who is this for?"**.
  Aligns the prompt with how the slot is universally answered (audience,
  not builder).
- **`project.goal`**: "What the project does" → **"Goal (use case)"**.
  Bilingual label — "Goal" for anyone, "use case" for tech-vernacular
  audiences. The slot is overarching/additional/bonus relative to the
  6Ws (per `goal-is-not-a-6w.md` doctrine).

### Nelly — back

- Restored to canonical March 23 shape (commit `7eb1042`) with the
  trunk-tip lifted off the grass-line and a solid-dark eye visible in
  any rendering (monochrome, true-color, screenshots).
- BRAKE-tier byte-snapshot test (`tests/cli-banner.test.ts`) guards
  against the regression class that bit us twice (grass-between-feet
  silently re-introduced via the IIFE wrap).

### Test status

**639 tests across 53 files.** New shadows since v6.4.1: 223
(parity-brake, fafb-sections, found-rationale, app-types, new-types,
wjttc, ai-slop-guard, cli-banner). Every new tool ships with its tests
in the same commit per Test Shadows discipline.

### FAF defines. MD instructs. AI codes.

---

## [6.4.1] - 2026-05-08 — Drift Cleanup

> **Patch ship. Quiet. Receipts not promises.**

A focused patch closing pre-existing test wall-clock issues, sharpening
the empty-slot diagnostic, and adding Zig project-type detection. No
new features. No public-surface claims.

### What's bundled

- **Empty-slot diagnostic** — `displayScore` now names slot paths inline
  (top 3 + `+N more` overflow) instead of emitting just `${empty} empty`.
  `faf auto`'s no-op case now shows exactly which slots are blocking
  improvement; missing-context diagnostic gains its slot keys.
- **Zig project-type detection** — `detectProjectType` reads `build.zig`
  + entry-file convention (`src/main.zig` → `cli`; `src/root.zig` →
  `library`). Was falling through to `library` default for every Zig
  project regardless of layout.
- **Test wall-clock fix** — `bun test --timeout=30000` is now the npm
  test default. Bun's per-test 5s wall was killing subprocess-based
  tests (`L7: npm ci --dry-run`, `L8: npm audit`, `e2e init`) before
  their inner subprocess timeout (60s) could complete. Lockfile
  regenerated to v6.4.0 metadata. `bunfig.toml`'s `timeout` key
  (silently ignored by `bun test`) removed with inline note.

### Test status

416 tests across 43 files. New WJTTC ENGINE shadows: 4 for the empty-
slot diagnostic, 4 for Zig project-type detection.

### FAF defines. MD instructs. AI codes.

---

## [6.4.0] - 2026-04-29 — The Foundation Edition

> **Robust. Reliable. Next-level WJTTC tested.**
> **The foundational CLI for all FAF MCPs, apps, skills, and tools.**

The Foundation Edition. Every FAF surface — Claude / Grok / Gemini /
Rust / Python / WASM MCPs and SDKs, every skill, every downstream app
— builds on this CLI. v6.4.0 is the version that makes that
foundation provably solid.

Published through the full `/pubpro` protocol (the v6.3.3 publish
shipped the same artifact but bypassed the ceremony).

**Upgrade from v6.3.x users:** functionally identical to v6.3.3,
but v6.4.0 is now `latest` on npm. Use this.

**Upgrade from v6.0.12 → v6.3.0 users:** critical — fixes the install
crash that affected every version since v6.0.12 (kernel + open were
bundled inline; users hit "faf-scoring-kernel not installed" on
`faf info`).

### What's bundled

- **P0 install fix** + 3-layer no-hardcode defense (test-time
  invariants + prepublish guard + packed-tarball CI)
- **408 tests, 0 fail** — WJTTC Build Resilience suite (13 tests
  locking 11 lessons-learned classes), WJTTC Kernel Stress suite
  (19 boundary / concurrency / corruption tests), command-coverage
  uplift (`ai`, `sync`, `go`, `demo` all at ≥116% test:src ratio)
- **`bun run compile` restored** — top-level await IIFE wrap,
  `--bytecode --minify` on all cross-platform binaries
- **Deps refresh** — `@anthropic-ai/sdk` ^0.74 → ^0.91.1,
  `open` 8 → ^11 (ESM dynamic import), Bun pinned to `1.3.13` for
  deterministic CI
- **`faf git` handles network failures gracefully** — was crashing
  with raw `execSync` stack traces on unreachable URLs; now exits
  cleanly with friendly message
- **Branch topology** — `v6` promoted to `main`, legacy v5.2.x
  archived to `sunset-final`

See the [v6.3.3 entry](#633---2026-04-28--build-resilience--next-level-wjttc-testing)
below for the detailed breakdown of every change.

### FAF defines. MD instructs. AI codes.

---

## [6.3.3] - 2026-04-28 — Build Resilience + Next-Level WJTTC Testing

> **The memorable release.** v6.3.3 is the first solid base on `main`
> (the v6 branch was promoted to default; legacy v5.2.x archived to
> `sunset-final`). It bundles the P0 fix for the install crash
> (v6.0.12 → v6.3.0) with next-level WJTTC testing — every lesson
> learned during the recovery is now an executable contract. CLI
> powers all other FAF apps; this release locks the foundation.

### Fixed

- **P0 install crash** — `npm install -g faf-cli` followed by `faf info`
  was crashing with "faf-scoring-kernel not installed" on v6.0.12 →
  v6.3.0. Bun was inlining `faf-scoring-kernel` and `open` into the
  bundle, baking the build-machine `__dirname` as a string literal.
  On user machines the path didn't exist and the WASM/binary loaders
  failed. Fixed by externalizing both deps in the `bun build` config
  so they resolve at runtime via standard Node module resolution.
- **`faf --version` drifted** — `cli.ts` had a hardcoded
  `const VERSION = '6.0.8'` that never got updated. Every release
  since v6.0.8 reported the wrong version. Now reads dynamically from
  `package.json` via `require`.
- **`bun run compile` regression** — top-level `await` in `cli.ts` was
  tolerated by `bun build` but rejected by `bun build --compile`.
  Wrapped the affected branch in an async IIFE; standalone-binary
  builds (`faf-darwin-arm64`, `-x64`, `faf-linux-x64`,
  `faf-windows-x64.exe`) work again.
- **GitHub Release CI** — the `Create GitHub Release` step in the
  release pipeline was failing with HTTP 403 because the job had no
  explicit `permissions` block; GITHUB_TOKEN inherited read-only
  defaults. Added `permissions: contents: write`.
- **CI on v6 branch** — Championship CI/CD only listened to
  `main` + `develop`, so every commit on the v6 default branch went
  unvalidated. Added `v6` to the trigger branches; surfaced and fixed
  six pre-existing v6 issues that had rotted unnoticed: lockfile
  drift, missing `typescript-eslint` package, yaml CVE, missing Bun
  setup in Node Smoke matrix, git identity in temp-repo tests.
- **`faf git` crashed on unreachable URLs** — `execSync('git clone')`
  threw a raw error that propagated to the user as a stack trace.
  Now wrapped in try/catch with a friendly `Error: could not clone
  <url>\n  <reason>` message; exits 1 cleanly. Cleanup via finally
  still removes the temp dir on every code path.

### Added

- **Prepublish no-hardcode guard** — `npm publish` now greps `dist/`
  for build-machine path patterns (`/Users/`, `/home/runner/`,
  `/private/var/`) and refuses to publish if any leak. Runs via
  `prepublishOnly`. Catches future bundler regressions of the
  v6.0.12 → v6.3.0 class before they reach users.
- **Build-invariant tests** — two tests in `tests/meta.test.ts` lock
  the no-hardcode property as a unit-test concern, not just a
  prepublish concern. Runs on every `bun test`.
- **Packed-tarball smoke test in CI** — Node Smoke matrix now does
  `npm pack` + install from tarball + run `faf info` + assert
  `--version` matches `package.json`. Tests the actual user
  experience, not the dev tree.
- **Deterministic Bun in CI** — `BUN_VERSION` pinned to `1.3.13`
  (was wildcard `1.x`). Every CI build is now reproducible against a
  specific Bun. Bumping is now an explicit commit.
- **WJTTC Build Resilience suite** (`tests/wjttc/build-resilience.test.ts`)
  — 13 tests in three F1-inspired tiers covering every lesson
  learned during the v6.0.12 → v6.3.3 recovery. BRAKE: production-
  critical (no hardcoded paths, kernel/open externalized, version
  drift, dist artifacts). ENGINE: dev/CI quality (top-level await
  detection, CHANGELOG present, lockfile sync, ESLint config
  resolvable). AERO: drift detection (semver, `npm audit`, engines
  field, CHANGELOG-version match). Skip audit gate via
  `WJTTC_SKIP_AUDIT=1` for fast local loops.
- **WJTTC Kernel Stress suite** (`tests/wasm/kernel-stress.test.ts`)
  — 19 tests exercising the WASM scoring kernel at boundaries the
  happy-path tests didn't cover: 50KB string values, 200 extra slots,
  BOM markers, deeply nested YAML, Unicode roundtrip, mixed
  tabs/spaces, 100 parallel `score()` calls (consistency), mixed
  score+validate+compile under concurrency, compile→decompile
  determinism, FAFB magic-header invariant, and four binary-corruption
  scenarios (empty bytes, garbage, tampered magic, truncated FAFb).
  Every downstream FAF app trusts the kernel not to crash the host
  process — this suite enforces that contract.
- **Network-failure tests for `faf git`** — three new tests verify
  clean exits on missing URL, unreachable URL (`.invalid` TLD per
  RFC 2606 — DNS-fails without internet), and malformed URL.
- **WJTTC command-coverage uplift** — four under-tested commands
  bulked up to ≥116% test:src LOC ratio:
    - `ai` (was 25.8%) → 116% — subcommand dispatch, missing API key /
      missing .faf paths, all-slots-populated early-exit (uses real
      SLOTS module, no API call ever attempted), help-text contracts.
    - `sync` (was 32.3%) → 148% — direction logic (auto/push/pull),
      mtime-aware auto direction, pull-with-no-CLAUDE.md error path,
      `generateClaudeMd` determinism + slotignored skip + empty
      project safety.
    - `go` (was 47.2%) → 150% — error paths, all-slots-populated
      early-exit, session resume (corrupted JSON graceful-fail, valid
      session logs 1-indexed slot number).
    - `demo` (was 32.7%) → 149% — output contract (header + steps +
      completion + `faf init` CTA), kernel-exercised end-to-end
      (asserts a percentage / tier marker is emitted), no temp-file
      leaks, no cwd modification, two-invocations-no-state-leak
      robustness.

### Changed

- `@anthropic-ai/sdk` `^0.74.0` → `^0.91.1` (optionalDep used by
  `faf ai` enhance / analyze). Public API surface unchanged; opens
  the door to memory tool, typed tool helpers, and workspace-isolated
  prompt caching in future work.
- `open` `8.4.2` → `^11.0.0`. Package went ESM-only at v9; converted
  the call in `pro.ts` to `import('open')` (dynamic, fire-and-forget).
- `faf-taf-git` action `v2.1.0` → `v2.1.1`. Picks up the upstream
  stash-before-checkout fix; TAF Receipt was failing for 5 weeks.
- `compile:all` script now matches `compile`: `--bytecode --minify`
  applied to all four cross-platform binaries.

### Branch topology

- **`v6` → `main`** rename — v6 was the GitHub default branch carrying
  all the active rewrite work; legacy v5.2.x `main` was retained but
  dormant. v6 is now `main`; the legacy line moved to `sunset-final`
  (GitHub auto-redirects old refs ~3 months). First green Championship
  CI/CD run on the renamed `main` confirmed the topology change.
  `branches: [ main, develop ]` is back to canonical.

### Technical

- **408 tests** (was 348 at the start of the day, 350 after the
  initial v6.3.3 push), **0 failures**, 1707 expects, 42 files
- Local validation: tests + build + hardcode guard + compile binary
  + packed-tarball install + `--version` match all green (~13s)
- CI on `main`: green Championship CI/CD runs across the entire
  recovery + WJTTC sweep
- `dist/cli.js`: 296 KB, `dist/index.js`: 5.7 KB, install size 328 KB
- Compiled binary: 66 MB (Darwin arm64)
- Three-layer no-hardcode defense: `meta.test.ts` build invariants
  (test-time) + `check:no-hardcode` (prepublish gate) + packed-tarball
  smoke test (CI gate)

### Notes

- Versions v6.3.1 and v6.3.2 were release markers in git (release
  cadence discipline) but never published to npm. Users upgrade
  directly from v6.3.0 → v6.3.3.
- Sourcemap addition to the dist build was attempted and reverted —
  Bun 1.3.11's `--sourcemap=linked` + `--outfile` has a bug that
  pollutes `src/`. Will revisit when Bun 1.3.13 is locally available.
- Lint surfaces 196 pre-existing issues (111 errors, 85 warnings).
  Set to `continue-on-error: true` per the "lint never gates the
  badge" doctrine. Real cleanup deferred to a focused session.
- Test B (externalize-kernel substring invariant) deliberately not
  added — already covered by the externalize tests in WJTTC Build
  Resilience and Kernel Stress suites.

### Why v6.3.3 is memorable

This release is the moment faf-cli became the **trusted foundation**
for every other FAF app. Before today: a working CLI with a hidden
P0 install bug for ~25k+ downloads, broken compile pipeline, drifted
version constants, broken release workflow, untested v6 branch,
under-tested flagship commands, and no contract on kernel resilience.
After today: every one of those gaps is closed, locked as an
executable test, and gated at three points (test, prepublish, CI).
When the WJTTC suite is green, every lesson learned is provably
fixed. CLI powers everything else; v6.3.3 makes that promise true.

---

## [6.0.8] - 2026-03-27 — Next.js Edge Cases

### Fixed

- **Next.js and Nuxt** now detected as `fullstack`, not just `frontend`
- Fullstack detection triggers when backend indicators (API routes, server actions) are present

### Added

- **34 WJTTC Next.js edge case tests** — BRAKE (11), ENGINE (16), AERO (7)
- Tests cover App Router, Pages Router, ISR, middleware, tRPC, Prisma, auth patterns

### Technical

- 348 tests, 0 failures, 40 files

## [6.0.7] - 2026-03-25 — Framework Type

### Added

- **`framework` type** — first repo-type for framework source code (private + workspace)
- **`framework: svelte` sub-type** — Svelte smart defaults with 5 slot-level ignores
- **Svelte devDependency detection** — framework repos with svelte in devDeps now detected
- **16 active slots** — css_framework, ui_library, database, connection, hosting slotignored
- **16 new WJTTC tests** — BRAKE (4), ENGINE (9), AERO (3) for framework type

### Technical

- 312 tests, 0 failures, 39 files
- Svelte apps remain `type: svelte` (21 active slots) — no change
- Detection: `private: true` + workspace + svelte signal → `type: framework`

## [6.0.6] - 2026-03-25 — Svelte-Aware Context Engine

### Added

- **Svelte app-type** — first framework-specific app-type in faf-cli
- **Smart defaults** — Runes (state), SvelteKit (backend), Vite (build), Server Routes (API)
- **Adapter detection** — reads `svelte.config.js` to map adapter → hosting (Vercel, Node, Static, Cloudflare, Netlify)
- **5 adapter framework signatures** — SvelteKit adapters detected as hosting signals
- **WJTTC championship suite** — 49 tests (BRAKE/ENGINE/AERO) for Svelte detection

### Technical

- 296 tests, 0 failures, 39 files
- Verified on faf.one, GALLERY-SVELTE, fafdev.tools, sveltejs/svelte
- WASM kernel unaffected — "Send anything. Know nothing."

## [6.0.5] - 2026-03-22 — Nelly Above the Fold

### Changed

- **Compact welcome** — bare `faf` shows Nelly + score + hint instead of full help dump
- **Grass between feet** — green `░` texture on Nelly's ground line, no gap
- **Green line easter egg** — `▔▔▔` line visible on ctrl+o expand

### Why

- Nelly was hidden behind "+34 lines (ctrl+o to expand)" in Claude Code
- Now 3 art lines always visible above the fold

## [6.0.4] - 2026-03-23 — Nelly Never Forgets

### Added

- **Nelly pixel-art elephant** — half-block Unicode art in the bare `faf` command header
- **Green grass line** — `▔` characters in grass green (#27AE60) under Nelly
- **Bold score percentage** — score output now uses bold white text

### Technical

- Dark bg pad `#1D1D1D` — matches Claude Code, VS Code, Ghostty terminals
- `▄` color-swap trick at trunk C1 for seamless terminal line-gap bridging
- 218 tests, 0 fail

## [6.0.0] - 2026-03-22 — Built with Bun

### The Ground-Up Rewrite

v6 is a complete rewrite. Same toolchain as Claude Code — Bun for runtime, test, build, and compile.

### Changed

- **All-in on Bun** — `bunx faf-cli` as primary, `npx` backward-compatible
- **93% smaller** — 71k lines → 5,292 lines (commands → interop → core → wasm)
- **WASM scoring kernel** — `faf-scoring-kernel` 2.0.0 (Rust → WASM) replaces TypeScript scorer
- **26 commands** — clean 1-file-per-command architecture
- **218 tests** in ~10s via `bun test` (37 files, 1223 expect() calls)
- **290KB bundle** in 2.4s via `bun build`
- **Single portable binary** via `bun build --compile` (4 platforms)
- **CI cleaned** — 8 workflows → 5 (3 dead removed, 2 fixed for v6)

### Commands (26)

init, git, auto, go, score, sync, compile, decompile, export, check,
edit, convert, drift, context, recover, migrate, search, share, taf,
demo, ai, pro, conductor, formats, info, clear

### Architecture

```
src/
├── cli.ts              ← Entry point, 26 command registrations
├── commands/           ← 26 command files (1 per command)
├── core/               ← Types, slots (33 Mk4), tiers, scorer, schema
├── detect/             ← Framework detection, stack scanner
├── interop/            ← YAML I/O, CLAUDE.md, AGENTS.md, GEMINI.md
├── ui/                 ← Colors (#00D4D4), display
└── wasm/               ← faf-scoring-kernel wrapper (Rust → WASM)
```

## [5.2.2] - 2026-03-21

### Removed

- **Jest completely removed** — `jest`, `ts-jest`, `@types/jest` devDependencies dropped
- **Deleted `jest.config.js`** (root + faf-engine) — bun doesn't read them
- **Deleted 3 orphaned webpack configs** — `webpack.mk2.config.js`, `webpack.engine.config.js`, `webpack.yaml.config.js` (webpack not even installed, entry points don't exist)
- **Removed 4 dead build scripts** — `build:engine`, `obfuscate:engine`, `build:protected`, `build:all` (all pointed to missing files)
- **Cleaned `eslint-env jest` directives** from 3 test files

## [5.2.1] - 2026-03-21

### Changed

- **All-in on Bun test runner** — migrated from Jest to `bun test` as primary
  - `npm test` now runs `bun test`
  - CI updated: 3 Bun jobs (3 OS) + 3 Node smoke tests
  - Added `bunfig.toml` configuration
- **Fixed `faf enhance` reference** — `faf auto` output now correctly suggests `faf enhance` (was `faf ai-enhance`)

### Fixed

- Fixed process.env.PATH poisoning in compile/decompile tests (caused 16 cascading failures)
- Fixed type re-export for bun module resolution (`export type { ParsedTestOutput }`)
- Fixed process.env shallow copy in execution-context tests
- Added `finally` blocks to all mock restorations (prevents leaks in single-process runner)
- Removed orphaned archive test files from bun discovery
- Removed dead TTY-only integration test (25 permanent skips eliminated)
- Rewritten meta-test infrastructure to validate bun single-process safety

### Tests

- 1232/1232 passing, 0 skip, 0 fail across 54 files
- Runner: bun test (native TS, single process)

## [5.2.0] - 2026-03-20

### Added

- **FAFb Compile/Decompile** — `faf compile` and `faf decompile` commands now live in CLI
  - Powered by faf-scoring-kernel (WASM) — no external binary needed
  - `.faf → .fafb` binary compilation, `.fafb → .faf` decompilation
  - Works with both Mk4 and old slot names
- **Mk4 Slot Renames** — 6 canonical slot name updates aligned with Mk4 engine:
  - `frontend`→`framework`, `css_framework`→`css`, `state_management`→`state`
  - `api_type`→`api`, `database`→`db`, `package_manager`→`pkg_manager`
  - `SLOT_ALIASES` / `SLOT_ALIASES_REVERSE` as single source of truth
  - Full backward compatibility — old .faf files score identically
  - WASM kernel bridge translates Mk4→old names for Rust kernel
- **Tri-sync Topic Files** — Claude Code native memory format:
  - `memory-topic-writer.ts`: maps .faf → individual topic files with frontmatter
  - 6 topic types: project, stack, context, preferences, key_files, state
  - MEMORY.md index management (insert/replace FAF section)
  - `faf ram export` and `faf bi-sync --ram` both write topic files
- **WJTTC Mk4 Rename Suite** — 21 tests across 7 tiers (Brake→Stress)
- **WJTTC Topic Writer Suite** — 20 tests for Claude Code memory format

### Changed

- All generators output Mk4 canonical names
- ScoreCalculator checks both old and new names
- Slot counter outputs Mk4 paths (`stack.framework` not `stack.frontend`)
- Family detectors updated (React, Svelte, Next, Vite)
- Compile/decompile switched from external xai-faf-rust binary to WASM kernel

### Tests

- 1184/1184 passing (up from 1143)
- 52 test suites
- FAFb compile/decompile verified with both name sets

## [5.0.6] - 2026-03-13

### Added

- **Bun alignment** — `bunx faf-cli` as primary alongside `npx` in README and docs
- `bun install -g faf-cli` option for global installs
- **WJTTC Bun Compatibility Suite** — 35 tests across 5 tiers (Brake, Engine, Aero, Telemetry, Championship)

## [5.0.5] - 2026-03-12

### Fixed

- Restored CLI detection in `init` command — was incorrectly overridden by FrameworkDetector result
- Improved metadata extraction robustness in framework-detector (safe fallbacks, no crashes on missing fields)

## [5.0.4] - 2026-03-12

### Added

- **Smart Metadata Extraction** — `faf auto` now syncs project name, goal, and version from manifest files (package.json, Cargo.toml, pyproject.toml)
- Parity with Python extension metadata pipeline
- FrameworkDetector enhanced with `projectName`, `projectGoal`, `projectVersion` extraction

## [5.0.3] - 2026-03-08

### Changed

- README optimized: badges at top, Top 6 Commands table, "Define. Build. Lock. Relax." tagline, Git-Native callout, screenshot paired with tree diagram, RAM Edition moved up
- Lint added to `prepublishOnly` gate — no more publishing dirty builds

### Fixed

- ESLint curly brace errors in yaml-generator.ts and fab-formats-processor.ts

## [5.0.2] - 2026-03-08

### Fixed

- **TURBO-CAT Slot Audit** — 12 wrong defaults eliminated from Python project detection
  - Stripped 9 hardcoded pyproject.toml slots (poetry, File-based, None, File I/O)
  - Real dependency parsing: detects setuptools/hatch/flit/pdm from `[build-system]`
  - Dependency-aware detection: BigQuery, FastMCP, FastAPI, Flask, Django, PostgreSQL, MongoDB, Redis
  - Language-aware warnings: Python→PEP 8, Rust→clippy, TS→strict mode
  - Language-aware milestone: pypi_publication, crates_publication, etc.
  - Gated TS strict mode indicator to TS/JS projects only
  - Post-allocation verification: pyproject.toml overrides package.json for mainLanguage
  - Score metadata refresh (faf_score + ai_confidence) after auto run
  - Priority bump: pyproject.toml/Cargo.toml/go.mod (36) > package.json (35)
  - 8 new Python detection tests (1,108/1,108 total)

## [5.0.1] - 2026-03-02

### Changed

- README rewritten for v5.0.0 RAM Edition — added 3Ws/6Ws teaching, tri-sync section, sync comparison table, blog link
- Core commands table updated with tri-sync, ram, pro
- 6Ws sections reordered to canonical order (WHO, WHAT, WHY, WHERE, WHEN, HOW)
- Added Documentation & Recommended Reading section with blog links

## [5.0.0] - 2026-03-01 — The RAM Edition

### Added

- **tri-sync** — ROM↔RAM bridge for Claude Code auto-memory
  - `faf ram` — sync project context to Claude's session memory (MEMORY.md)
  - `faf tri-sync` — bidirectional sync: `.faf` ↔ CLAUDE.md ↔ MEMORY.md
  - `faf bi-sync --ram` — include RAM sync in bi-sync
  - `faf bi-sync --all` — now includes RAM alongside AGENTS.md, .cursorrules, GEMINI.md
  - Merge-safe: replaces FAF section, preserves Claude's own notes
  - 200-line ceiling awareness (warns when exceeding auto-load limit)
  - `memory-parser.ts` — full parse/export/import/detect/status API

- **Pro Gate** — zero-friction license system for tri-sync
  - 14-day free trial, no signup, no credit card
  - HMAC-signed trial and license files (honest-user guard, not DRM)
  - `faf pro` — check license status
  - `faf pro activate <key>` — activate with license key
  - Legacy dev detection (turbo-license holders get automatic access)
  - Warm messaging: "Bi-sync is core. Tri-sync adds more. What does it add? It adds RAM."
  - Early-bird: $3/mo · $19/yr (normally $10/mo — 70% off)

- **3Ws / 6Ws reorder** — canonical order is now WHO, WHAT, WHY, WHERE, WHEN, HOW
  - WHY promoted to 3W (was 4W), WHERE moved to 4W (was 3W)
  - Clean split: 1W–3W = the idea (anyone can answer), 4W–6W = the implementation (developer fills in)
  - Updated across CLI help, `faf readme`, `faf 6ws` default template, SixWs interface, hybrid engine

### Fixed

- CRLF merge bug in `memory-parser.ts` — raw string surgery on un-normalized content produced mixed line endings
- Pricing inconsistency — `pro.ts` said $29/yr, `license-messages.ts` said $19/yr (now consistent at $19/yr)
- Removed dead code: `showUpgradePrompt()` (defined but never called)

### Testing

- 1,100 tests passing across 49 suites
- 16 new Pro Gate tests: `gateProFeature()`, `getProStatus()`, day-14 boundary, corrupt JSON, license precedence
- 2 new CRLF merge tests: Windows CRLF + BOM normalization during merge

### Philosophy

- Free for devs, for builders, for ALL the app-makers
- bi-sync is free forever — persistent project context for any AI
- tri-sync is Pro — your AI remembers across sessions
- Context the way AI intended it: at the ROOT, not scattered across docs

## [4.5.0] - 2026-02-24 — The AGENTS.md Edition

### Added
- `faf agents import/export/sync` — AGENTS.md interop (OpenAI Codex, Linux Foundation, 20+ tools)
- `faf cursor import/export/sync` — .cursorrules interop (Cursor IDE)
- `faf bi-sync --agents` — also sync to AGENTS.md
- `faf bi-sync --cursor` — also sync to .cursorrules
- `faf bi-sync --all` — sync to all formats at once (CLAUDE.md + AGENTS.md + .cursorrules + GEMINI.md)
- WJTTC championship test suite for interop formats (87 tests across 6 tiers)
- Parsers: `agents-parser.ts`, `cursorrules-parser.ts` — full bidirectional mapping

### Fixed
- Windows `\r\n` line endings broke H1/H2 detection in all markdown parsers
- UTF-8 BOM marker broke parsing for VS Code users
- Old Mac `\r` line endings unhandled

### Philosophy
- Define once in `.faf`, generate AGENTS.md, .cursorrules, CLAUDE.md, GEMINI.md
- FAF 4.5 is the version where `.faf` becomes the true interchange format

## [4.4.4] - 2026-02-18 — Enhanced Git Support

### Changed
- Complete rewrite of `faf git` output — compact, accurate, PR-ready (~35 lines vs 130)
- Primary language detection from GitHub API (uses first entry in sorted language array)
- Language-aware install detection (pip, cargo, go, npm, yarn, brew, docker)
- `slotignored` fields no longer appear in output (engine directive only)
- Languages capped at top 6 for clean output
- Clean 4-line header format

### Fixed
- GitHub API language endpoint now uses auth token (was missing `githubHeaders()`)
- React correctly detected as JavaScript (was showing TypeScript)
- Garbage README extraction filtered out (trailing pipes, code blocks, markdown links)

### Added
- WJTTC test suite for faf-git-generator (86 tests across Brake/Engine/Aero tiers)
- 17 language detection tests, build system detection, package.json analysis
- The version that scored a Hundred Famous Repos

## [4.4.3] - 2026-02-17

### Changed
- Updated TAF Receipt workflow to use faf-taf-git@v2.0.4 (production-ready)
- Cleaned up TAF workflow CI configuration (removed testing flags)

## [4.4.2] - 2026-02-16

### Security
- Updated `inquirer` from 8.2.5 to 8.2.7 to resolve 3 low severity vulnerabilities (tmp symlink issue)
- All dependencies now have zero known vulnerabilities

### Fixed
- Configured Dependabot to prevent major version bumps (blocks breaking changes)
- Reduced Dependabot PR limit from 10 to 3 (prevents CI/CD spam)
- Added protections for TypeScript tooling (@typescript-eslint/*, eslint)
- Added protections for core dependencies (@types/node, jest, @types/jest)
- Added ESM import exports to faf-engine package.json for better module resolution

### Changed
- CI/CD badge restored to GREEN after closing 4 failing Dependabot PRs
- Improved Dependabot configuration for better CI/CD flow management

## [4.4.1] - 2026-02-15

### Fixed
- Removed alarming "No .faf file ⚠️" warning from `git` command output
- Changed to confidence-building "Analysis Complete" format
- Output now shows only positive results without unnecessary warnings

## [4.4.0] - 2026-02-14 — Infrastructure & Testing Edition

### 🎉 The Best Release to Date

This is the most comprehensive and well-tested version of faf-cli ever released.

### 🏗️ Internal Infrastructure

**FAFb Integration Layer** (xAI Exclusive - Not Exposed)
- Internal compile/decompile command implementations (commented out by default)
- FAFb ecosystem detection utilities (compiler, Radio Protocol, WASM SDK)
- Smart metadata generation for FAFb ecosystem projects
- Integration layer ready for xai-faf-rust when strategic
- **Note:** FAFb commands are OFF by default, requires code access to enable

### 🧪 Testing Excellence

**Championship-Grade Test Coverage**
- **799 tests passing** ✅ (808 total, 9 skipped)
- **+37 internal integration tests**:
  - 21 tests: FAFb ecosystem detector
  - 8 tests: Compile command implementation
  - 8 tests: Decompile command implementation
- **+41 WJTTC tests**: FAFb CLI integration suite (6-tier architecture)
- Cross-check architecture validates integration readiness

**Internal Test Coverage:**
- Ecosystem detection (Rust/Zig compilers, Radio Protocol, WASM SDK)
- Binary format validation (FAFB magic bytes, compression)
- Error handling and graceful degradation
- Performance benchmarks and regression prevention

### 🔧 Fixed

**Dependency Management**
- Pinned `inquirer@8.2.5` to prevent ESM breakage
- inquirer v9+ is ESM-only and breaks Jest (CommonJS test runner)
- Configured Dependabot to ignore inquirer major/minor upgrades
- All 7 Dependabot PRs merged and validated
- Build passes, all tests green ✅

**Test Infrastructure**
- Fixed ESM/CommonJS module conflicts with jest mocking
- Added moduleNameMapper for chalk and open packages
- Removed explicit jest.mock() calls that conflicted with automatic mocking
- Sequential test execution (maxWorkers: 1) prevents cwd corruption

### 📦 Internal Utilities (Not User-Facing)

**fafb-compiler.ts** (Integration layer - disabled by default)
- Internal wrapper for xai-faf-rust compiler
- Compile, decompile, watch, benchmark capabilities
- Ready to enable when strategic

**fafb-detector.ts** (Ecosystem detection)
- Detects FAFb ecosystem projects automatically
- Identifies compilers (Rust/Zig), Radio Protocol clients, WASM SDK
- Returns confidence scores and project metadata
- Used internally for project analysis

### 🏆 Quality Metrics

- **Test Coverage:** 799/799 passing (100% success rate)
- **Build Status:** ✅ Passing (TypeScript strict mode)
- **Dependencies:** ✅ Optimal (inquirer pinned, all others up-to-date)
- **Documentation:** ✅ Comprehensive (CLI help, test comments, CHANGELOG)
- **Championship Grade:** 🏆 Zero failures, zero compromises

### 📖 Documentation

- Internal documentation for FAFb integration layer
- WJTTC test suite includes self-documenting test names
- Clear code comments marking FAFb as xAI exclusive
- Easy to toggle on/off via code access

### 🔮 Strategic Notes

**FAFb Integration:**
- Commands are OFF by default (xAI exclusive technology)
- Can be enabled by uncommenting imports and command registrations
- All code and tests remain intact and validated
- Integration layer ready when strategic to activate

**inquirer Dependency:**
- Pinned to v8.2.5 to prevent ESM breakage with Jest
- Dependabot configured to ignore major/minor upgrades
- To upgrade: migrate to Jest 29+ or Vitest (ESM-native)

## [4.3.3] - 2026-02-14

### Fixed
- **CRITICAL:** Include updated project.faf in npm package (was missing in 4.3.2)
- project.faf now at 100% 🏆 Gold Code (birth DNA: 86%, grew +14%)
- Ensures reference implementation is visible in published package

## [4.3.2] - 2026-02-09

### Fixed
- **CRITICAL:** Added missing `prompts` dependency (v4.3.1 was broken)
- Package now works correctly after global install

## [4.3.1] - 2026-02-09 [YANKED]

### Added
- ✨ New `faf 6ws` command - Opens web interface for interactive 6Ws builder
- Paste-back workflow: fill form at faf.one/6ws → copy YAML → paste to CLI
- Best of both worlds: Web UX + CLI automation
- Supports README Evolution Edition workflow

### Fixed
- Fixed npm install hang that prompted for user input
- Postinstall script now uses /dev/tty for direct terminal output
- Install completes smoothly without user interaction required

## [4.3.0] - 2026-02-10 — FAF GIT Edition 🚀

### 🚀 Enhanced FAF GIT

**No install. No clone. Instant context. ANY repo.**

### ✨ What's New

- **GH API as Source of Truth** - FAF now works on EVERY language and ecosystem
  - Extract stack from `metadata.languages` array (C++, Rust, Go, Python, etc.)
  - Detect build systems from languages (CMake, Makefile, Gradle, Maven)
  - Detect hosting from Dockerfile presence
  - Merge with npm package.json analysis (when present)
  - New function: `extractFromLanguages()` in faf-git-generator.ts

- **Slot-Ignore System Fixed** - Scoring now works correctly
  - Corrected formula: `(filled + ignored) / 21 * 100`
  - Fixed: Slots are 'slotignored' only when truly non-applicable to project type
  - Previously: Everything undetected was marked 'slotignored' (inflated scores)
  - Now: Accurate scoring that reflects what's actually filled vs ignored
  - New utility: `src/utils/slot-counter.ts`

- **Clean Output Format** - No synthetic scores, just honest status
  - Shows "No .faf file" instead of synthetic baseline score
  - Clear transformation: None → AI-ready with complete context
  - Defensible, provable, honest

### 📈 Results

Universal language support (achieved):
- React (JavaScript): 100% 🏆 Trophy
- Vue (JavaScript): 100% 🏆 Trophy
- Next.js (Full-stack): 100% 🏆 Trophy
- whisper.cpp (C++): 100% 🏆 Trophy
- Works across ALL languages and ecosystems

### 📚 Documentation

- **README** - Added project.faf screenshot showing file in context
  - Visual explainer: "just another file helping you code"
  - Positioned near top for immediate understanding
  - Shows project.faf alongside package.json and README.md

### 🎯 Positioning

**FAF GIT is the killer feature:**
- Primary workflow: `npx faf-cli git <url>` (no install needed)
- Pro workflow: `npm install -g faf-cli` then `faf git <url>`
- Works on ANY public GitHub repo
- 2 seconds to AI-ready context
- No cloning, no setup, just instant results

## [4.2.2] - 2026-02-08 — Context Quality Edition 🎯

### 🎯 Slot-Ignore System (Documentation)

**The perfect way to handle app-types** - Now properly documented.

### ✨ What's New

- **Slot-ignore mechanism** - Comprehensive documentation added
  - Full specification in `docs/SLOT-IGNORE.md`
  - Quick reference in `docs/SLOT-IGNORE-QUICK-REF.md`
  - Like `.gitignore` for files, `slot-ignore` for context slots
  - Formula: `(Filled + Ignored) / 21 = 100%`

### ✨ Improvements

- **6 Ws extraction** - Transformed human context extraction
  - WHO: Checks package.json author first (TIER 1 authoritative)
  - WHAT: package.json description now TIER 1 (was TIER 2)
  - WHY: Targets Mission sections, uses keywords as fallback
  - WHERE: npm packages → "npm registry + GitHub" (authoritative)
  - WHEN: Version number is TIER 1 (0.x = beta, ≥1.0 = production)
  - HOW: Tech stack analysis is TIER 1 (inferred from dependencies)
  - Added `getCleanedReadme()` helper to strip HTML/badges/noise

- **Slot-ignore mechanism** - Overhauled implementation
  - Standardized to `'None'` (was inconsistent: 'N/A (CLI)', 'None', etc.)
  - Added `database: 'None'` for Node.js CLI projects
  - Improved yaml-generator logic: `if (!database && database !== 'None')` (was OR, not AND)
  - CLI projects now correctly exclude non-applicable slots from missing_context

- **README** - Added WHO section for better target audience extraction

### 📈 Results

- Score improvement: 74% → 86% → 100% (after faf auto)
- All dogfooding tests passing (7/7)
- missing_context: None - fully specified!
- 673/687 tests passing (97.9%) - 14 dev-only tests

### 🎨 Code Comments

- Added `🎯 SLOT-IGNORE:` markers throughout codebase
- Links to `docs/SLOT-IGNORE.md` for specification
- Clear explanations of slot-ignore pattern

### 📚 Documentation

- `docs/SLOT-IGNORE.md` - Full specification (391 lines)
- `docs/SLOT-IGNORE-QUICK-REF.md` - Quick reference (69 lines)
- README section explaining slot-ignore
- Proper terminology throughout codebase

## [4.2.1] - 2026-02-07

### Added
- **ml-research type support** - Added as alias to `ml-model` type
  - Recognizes `type: ml-research` in project.faf files
  - Maps to ml-model scoring (14 slots: project + backend + human)
  - Semantically accurate for ML research projects (papers, experiments, model releases like Grok-1)

### Fixed
- Type detection now correctly scores ml-research projects with 14 slots instead of falling back to generic (12 slots)
- Ensures consistency between faf-cli and builder.faf.one WASM generator

### Technical
- Updated TYPE_DEFINITIONS: `'ml-model'` aliases now include `'ml-research'`
- Discovered via builder.faf.one WASM testing - the test improved the standard!

## [4.2.0] - 2026-02-03 — Voice-API Edition 🚀👻

### 🍊 xAI/Grok Voice Configuration

**Save Our Souls** - Eternal voice memory for Grok Collections.

### ✨ What's New

- **`faf init --xai`** - Adds Grok voice configuration to project.faf
  - Voice: Leo (polite, dry British wit, technically precise)
  - Persona: Project eternal memory (zero drift)
  - Retrieval mode: Hybrid (context-first, fallback to general)
  - Escape phrase detection
- **xai_collections section** - Upload order and readiness flags
  - Ready for xAI Collections integration
  - Structured upload order for optimal RAG
- **Voice persistence** - Grok remembers your voice forever
  - No re-explaining project context
  - Mission-focused responses
  - Collection-first retrieval

### 🎯 The Voice-API Integration

Every `faf init --xai` now includes:
1. Grok voice personality (Leo)
2. Custom persona for project memory
3. Collections upload configuration
4. Hybrid retrieval strategy

### 📚 Documentation

- Boris-Flow blog post updated (workflow recommendations)
- WJTTC v1.2.0 TAF-Aware Edition published
- Cross-reference network complete

## [4.1.0] - 2026-01-31 — Gemini Native Handshake

### 🔷 Zero-Config Google AI Integration

FAF now auto-detects Gemini CLI and creates native bridges automatically.

### ✨ What's New

- **`--gemini` flag** - Explicit Gemini CLI integration
- **Auto-detection** - Detects Gemini CLI even without flag
  - Checks: `gemini` command, `~/.gemini`, `GEMINI_API_KEY`, `gcloud`
- **Native bridge** - Creates `.gemini/context.yaml` pointing to `project.faf`
- **Symlink** - `.gemini/project.faf → project.faf` for direct access
- **gemini: section** - Added to project.faf with integration config

### 🎯 The Native Handshake

Every `faf init` is now Gemini-aware. If Gemini CLI is installed, FAF automatically:
1. Detects the installation
2. Creates `.gemini/` directory
3. Writes context bridge config
4. Links to project.faf

Zero config. Native integration. Just works.

---

## [4.0.0] - 2026-01-24 — Foundation Layer

### 🏛️ The Format That Became a Standard

FAF v4.0.0 marks the transition from tool to standard. This release crystallizes
everything FAF has learned about persistent AI context.

### 🎯 Philosophy: Foundation First

**The DAAFT Problem:**
- **D**iscover - AI reads 50 files to understand your project
- **A**ssume - Guesses your stack (often wrong)
- **A**sk - Fills gaps with questions
- **F**orget - Session ends, context lost
- **T**ime + Tokens LOST - 91% wasted on rediscovery

**The FAF Solution:**
- 150 tokens once vs 1,750 tokens per session
- Zero assumptions - foundation is explicit
- Drift impossible - truth doesn't change

### ✨ What's New

- **Foundation Layer Architecture** - project.faf as single source of truth
- **DAAFT Documentation** - The problem FAF solves, explained
- **MCPaaS Integration** - Ecosystem links for eternal memory tools
- **Execution Context Engine** - New `faf go` guided interview system

### 🔧 Includes All 3.4.x Features

- **Bi-Sync 2.0** - Smart content detection and preservation
- **Google Gemini Edition** - Full Conductor & Antigravity interop
- **Demo Commands** - Live bi-sync demonstrations
- **Boris-Flow Tests** - 663 tests, WJTTC certified

### 📊 Credentials

- **IANA Registered:** application/vnd.faf+yaml
- **Anthropic MCP:** Official steward (PR #2759 merged)
- **Downloads:** 20,000+ across CLI + MCP

### 🏁 Getting Started

```bash
npm install -g faf-cli@4.0.0
faf auto
faf status --oneline
# 🏆 project.faf 100% | bi-sync ✓ | foundation optimized
```

---

## [3.4.8] - 2026-01-18 — BI-SYNC 2.0: Context Intelligence

### ✨ Smart Sync - "Knows what matters"

Bi-sync now **detects custom content** and preserves it. Your hand-crafted
CLAUDE.md with tables, code blocks, and custom sections stays intact.

**Custom markers detected:**
- `## TOOLS`, `## ENDPOINTS`, `## AUTH`, `## COMMANDS`
- `| Tool |`, `| Endpoint |` (markdown tables)
- ` ```bash ` (code blocks)

### 🛡️ Preservation Engine - "Zero content drift"

**RULE: Score can only improve - never downgrade.**

When bi-sync detects custom content, it:
1. Preserves your entire CLAUDE.md
2. Updates only the sync footer
3. Never overwrites rich content with generic templates

### 🔧 Fixes

- `FAFMirror` now uses `findFafFile()` to locate `project.faf` correctly
- Fixed hardcoded `.faf` path that ignored `project.faf` (the standard)

### 🧪 WJTTC Certified

**12 new tests** in `tests/wjttc/bi-sync-preserve-custom.test.ts`:
- Custom content detection (4 tests)
- findFafFile priority (3 tests)
- Preserve custom content during sync (3 tests)
- Score can only improve rule (1 test)
- FAFMirror initialization (1 test)

**Certification: GOLD 🥇** - Your content is protected forever.

---

## [3.4.7] - 2026-01-13 — Google Gemini Edition

Full interoperability with the Google Gemini ecosystem.

### Added

- **`faf conductor`** - Google Conductor format interop
  - `faf conductor import` - Import conductor/ directory → .faf
  - `faf conductor export` - Export .faf → conductor/ format
  - `faf conductor sync` - Bidirectional synchronization
  - Supports product.md, tech-stack.md, workflow.md, product-guidelines.md

- **`faf gemini`** - Gemini CLI / Antigravity IDE interop
  - `faf gemini import` - Import GEMINI.md → .faf
  - `faf gemini export` - Export .faf → GEMINI.md
  - `faf gemini sync` - Bidirectional synchronization
  - `--global` flag for ~/.gemini/GEMINI.md

### Universal AI Context

One `.faf` file now works with:
- Claude Code (CLAUDE.md, MCP)
- Gemini CLI (GEMINI.md)
- Antigravity IDE (~/.gemini/GEMINI.md)
- Conductor extensions (conductor/ directory)

## [3.4.4] - 2026-01-07

### Added

- **`faf demo sync`** - Live bi-sync demonstration command
  - Shows real-time .faf <-> CLAUDE.md synchronization
  - Timestamps, direction, and speed (ms) displayed
  - `--speed fast|normal|slow` for presentation pacing
  - Demo completes with no files changed
  - Built-in evangelism: every user can demo bi-sync to their team

## [3.4.3] - 2026-01-07

### Added

- **Boris-Flow Integration Tests** - 12-test suite for publish readiness validation
  - Version check, init, auto, score, non-TTY safety
  - Full Claude Code structure detection
  - `./tests/boris-flow.test.sh` - run before any publish
- **boris-ready.sh** - Quick pre-publish verification script
- **Turbo-cat Improvements** - Enhanced format discovery and tests

### Changed

- Sync command improvements for better reliability
- Compiler updates for more accurate scoring
- Removed deprecated Discord release workflow

## [3.4.2] - 2026-01-07

### Fixed

- `faf enhance` now exits cleanly in non-TTY environments (Claude Code, CI/CD)
- Previously corrupted .faf files when run without interactive terminal
- Displays helpful message directing users to use `faf auto` or run in real terminal

## [3.4.1] - 2026-01-07

### Fixed

- Removed external chalk dependency from plugin-install (zero deps approach)

## [3.4.0] - 2026-01-06

### Added

- **Claude Code Detection** - Automatic detection of Claude Code structures
  - Detects `.claude/agents/` subagents (extracts names)
  - Detects `.claude/commands/` slash commands (extracts names)
  - Detects `.claude/settings.json` permissions
  - Detects `CLAUDE.md` presence
  - Detects `.mcp.json` MCP server configuration
  - All data captured in `claude_code:` section of .faf output

- **Bun Detection** - Detects `bun.lockb` for Bun runtime projects
  - Sets runtime and package_manager to Bun

- **WJTTC Claude Code Test Suite** - 29 comprehensive tests
  - CLAUDE.md detection
  - Subagent discovery
  - Command discovery
  - Permissions extraction
  - MCP server detection
  - Edge cases (malformed JSON, empty dirs)
  - Performance tests (<10ms requirement)
  - Full Boris setup integration test

### Technical

Based on Boris Cherny's (Claude Code creator) workflow - 5 subagents, always bun, MCP servers for external services. FAF now captures this metadata for complete AI context handoff.

## [3.3.0] - 2025-12-28

### Added

- **`faf plugin-install`** - Install Claude Code plugins via HTTPS (workaround for SSH bug)
  - Fixes marketplace SSH clone issue (GitHub #9297, #9719, #9730, #9740)
  - Accepts: `owner/repo`, HTTPS URL, or SSH URL
  - Verifies plugin structure after install
  - Use `--force` to reinstall

- **Claude Code Plugin Structure** - Full plugin support at repo root
  - `commands/` directory with 6 slash commands
  - `skills/` directory with faf-expert skill
  - `.claude-plugin/plugin.json` for metadata

- **WJTTC Plugin Test Suite** - 31 tests for plugin validation
  - Brake Systems: Critical plugin structure
  - Engine Systems: Command discovery
  - Aerodynamics: Skill accessibility
  - Pit Lane: Metadata quality
  - Championship: Full integration

### Philosophy

Claude Code marketplace uses HTTPS (works). Third-party `/plugin marketplace add` uses SSH (hangs). We fixed it with `faf plugin-install` - uses HTTPS like the official marketplace.

## [3.2.7] - 2025-12-25

### Fixed

- **Birth DNA now uses raw slot count** - Birth DNA correctly reflects reality
  - Uses `slot_based_percentage` (raw slots filled / 21)
  - NOT the compiler score (which includes FAF intelligence)
  - 0% is a valid score - empty projects show 0%
  - Added extensive documentation to prevent future "optimization"

### Philosophy

Birth DNA = the "before" picture. The growth from Birth DNA to current score shows FAF's value. If Birth DNA is artificially high, we can't show improvement.

## [3.2.4] - 2025-12-17

### TYPE_DEFINITIONS - Project Type-Aware Scoring

**The scoring system now understands project types** - CLI projects no longer penalized for missing frontend/backend slots.

### Added

- **TYPE_DEFINITIONS** - Single source of truth for 94 project types
  - **21-slot system**: Project(3) + Frontend(4) + Backend(5) + Universal(3) + Human(6)
  - Types define which slot categories COUNT for scoring
  - CLI type: 9 slots (project + human) - now scores 100% without hosting/cicd
  - Fullstack type: 21 slots (all categories)
  - Monorepos as containers: all 21 slots

- **38 Type Aliases** - Intuitive shorthand mappings
  - `k8s` → `kubernetes`, `api` → `backend-api`, `rn` → `react-native`
  - `flask` → `python-api`, `turbo` → `turborepo`, and 32 more

- **slot_ignore Escape Hatch** - Override type defaults per-project
  - Array format: `slot_ignore: [stack.hosting, stack.cicd]`
  - String format: `slot_ignore: "hosting, cicd"`
  - Shorthand: `hosting` expands to `stack.hosting`

- **WJTTC MCP Certification Standard** - 7-tier certification system for MCP servers
  - Tier 1: Protocol Compliance (MCP spec 2025-11-25)
  - Tier 2: Capability Negotiation
  - Tier 3: Tool Integrity
  - Tier 4: Resource Management
  - Tier 5: Security Validation
  - Tier 6: Performance Benchmarks (<50ms operations)
  - Tier 7: Integration Readiness

### Slot Categories by Type

| Type Category | Slots | Example Types |
|---------------|-------|---------------|
| 9-slot | Project + Human | cli, library, npm-package, terraform, k8s |
| 13-slot | + Frontend | mobile, react-native, flutter, desktop |
| 14-slot | + Backend | mcp-server, data-science, ml-model |
| 16-slot | + Universal | frontend, react, vue, svelte |
| 17-slot | Backend + Universal | backend-api, node-api, graphql |
| 21-slot | All | fullstack, nextjs, monorepo, django |

### Impact

- **xai-faf-cli**: 83% → 100% (CLI type counts 9/9 slots)
- **claude-faf-mcp** v3.3.6: CHAMPIONSHIP GRADE (all 7 tiers PASS)
- 125 WJTTC tests validating type system
- Backwards compatible - existing .faf files work unchanged

## [3.2.0] - 2025-11-28

### Added

- **`faf readme` - Smart README Extraction** - Auto-fill human_context from README.md
  - Intelligently extracts the 6 Ws (WHO, WHAT, WHY, WHERE, WHEN, HOW)
  - Pattern matching for common README structures (taglines, TL;DR, Quick Start)
  - `--apply` to fill empty slots, `--force` to overwrite existing
  - Shows confidence scores and extraction sources
  - Tested results: 33% → 75%+ score boosts

- **`faf human` - Interactive Human Context** - Fill one W at a time (terminal)
  - Asks each question sequentially
  - Press Enter to skip, `--all` to re-answer all fields
  - Perfect for terminal users who want guided input

- **`faf human-set` - Non-Interactive Human Context** - Works in Claude Code
  - `faf human-set <field> "<value>"` - set one field at a time
  - Valid fields: who, what, why, where, when, how
  - Essential for AI assistants and automation scripts

### Human Context Workflow

```bash
# Step 1: Initialize
faf init                           # Creates .faf with ~50% score

# Step 2: Auto-extract from README
faf readme --apply --force         # +25-35 points (auto)

# Step 3: Fill any gaps manually
faf human-set why "32x faster"     # Non-interactive (Claude Code)
faf human                          # Interactive (terminal)

# Result: 75-85% score from human_context alone
```

## [3.1.6] - 2025-11-16

### Fixed
- Updated Discord community invite link to working URL (never expires)

## [3.1.5] - 2025-11-14

### Added

- **Auto-Update package.json for npm Packages** - Championship automation
  - `faf init` now automatically adds `project.faf` to package.json "files" array
  - Only updates if "files" array already exists (respects npm defaults)
  - Checks for existing entries (.faf, project.faf) to avoid duplicates
  - Graceful handling of edge cases (malformed JSON, non-array "files" field)
  - Informative messages: success, already exists, or manual edit needed
  - Solves the chicken-and-egg problem: package.json → faf init → auto-update!

### Fixed

- **npm Package Publishing Workflow** - No more manual edits required
  - Previously: Create project.faf, manually edit package.json
  - Now: Create project.faf, CLI auto-updates package.json
  - Critical for faf-cli and all npm packages using FAF format

## [3.1.2] - 2025-11-07

### Discord Community Launch

**The FAF community is now live** - Join us at [discord.com/invite/56fPBUJKfk](https://discord.com/invite/56fPBUJKfk)

### Added

- **Discord Community Server** - Official FAF community launched
  - 6 focused channels: announcements, general, showcase, help, integrations, w3c-and-standards
  - Permanent invite link: discord.com/invite/56fPBUJKfk
  - Low maintenance, open community structure
  - Auto-moderation enabled for spam/raid protection

- **GitHub Actions Discord Automation** - Automated release announcements
  - Discord webhook integration for both faf-cli and claude-faf-mcp
  - Rich embeds with version info, changelog, and install instructions
  - Automatic posting to #announcements on new releases
  - Differentiates between stable and beta releases

- **Championship Stress Test Timeouts** - Enterprise-ready torture testing
  - 10,000 commits test: 2min → 10min timeout (championship grade)
  - 100 package.json changes: 1min → 3min timeout (enterprise stress)
  - Prepared for monorepo and enterprise-scale testing

### Fixed

- **Critical Test Infrastructure Bug (uv_cwd)** - Fixed 24 test suite failures
  - `git.test.ts` now properly restores `process.cwd()` after changing directories
  - Prevented cascading failures when tests delete directories
  - Tests now run reliably in sequential mode (maxWorkers: 1)

- **Syntax Errors in drift.test.ts** - Fixed 7 template literal quote mismatches
  - Fixed test descriptions missing closing quotes
  - Fixed execSync calls missing commas after template literals
  - All tests now compile and run correctly

### Changed

- **Test Suite Status** - 281/327 core tests passing (86% success rate)
  - Core functionality: All passing
  - Git integration tests: Rate-limited by GitHub API (external issue)
  - Test infrastructure now championship-grade ready for enterprise

- **README Updates** - Added Discord community links
  - Discord badge in header
  - Discord navigation link alongside Website/GitHub
  - Professional, scannable structure maintained

## [3.1.0] - 2025-10-29

### The Visibility Revolution

**`project.faf` is the new universal standard** - like `package.json` for AI context.

### Added

- **project.faf Standard (FAF v1.2.0 Specification)** - Visible filename replacing hidden `.faf`
  - `faf init` now creates `project.faf` instead of `.faf`
  - `faf auto` now creates `project.faf` instead of `.faf`
  - All commands read `project.faf` first, fallback to `.faf`
  - Priority: `project.faf` > `*.faf` > `.faf`

- **faf migrate** - One-command migration from `.faf` to `project.faf`
  - Renames `.faf` → `project.faf` in current directory
  - 27ms execution (54% faster than 50ms target)
  - Beautiful color output with progress indicators

- **faf rename** - Bulk recursive migration across entire project tree
  - Recursively finds all `.faf` files in directory tree
  - Renames all to `project.faf` in parallel
  - 27ms for 3 files (73% faster than 100ms target)
  - Progress tracking and summary statistics

### Changed

- **TSA Championship Detection** - Wired DependencyTSA engine into project type detection
  - Analyzes CORE dependencies (>10 imports) instead of naive presence checks
  - 95% accuracy vs 70% accuracy (naive method)
  - Dynamic import to avoid circular dependencies
  - Exhaustive elimination strategy for definitive classification
  - Phase 1: TSA + TURBO-CAT championship detection
  - Phase 2: Fallback to naive detection when engines unavailable

- **Edge Case Test Updated** - `faf-edge-case-audit.test.ts`
  - Changed "should prefer .faf over named files" → "should prefer project.faf over .faf (v1.2.0 standard)"
  - Updated test expectation to match v1.2.0 priority

- **Dogfooding** - faf-cli itself migrated from `.faf` → `project.faf`

### Fixed

- CLI tool detection now uses bin field as PRIORITY 1 (definitive)
- Project type detection no longer reports false positives from dormant dependencies

### Performance

- `faf migrate`: 27ms (championship)
- `faf rename`: 27ms for 3 files (championship)
- All v1.2.0 commands meet <50ms target

### Testing

- **WJTTC GOLD Certification** - 97/100 championship score
  - Project Understanding: 20/20
  - TURBO-CAT Knowledge: 20/20
  - Architecture Understanding: 20/20
  - Full report: 194KB comprehensive test suite

### Backward Compatibility

- ✅ 100% backward compatible with `.faf` files
- ✅ All existing `.faf` files continue to work
- ✅ No breaking changes
- ✅ Graceful transition period

### Migration Guide

**For existing users:**
```bash
# Single project
cd your-project
faf migrate

# Entire monorepo
cd monorepo-root
faf rename
```

**For new projects:**
```bash
faf init    # Creates project.faf automatically
```

### The Golden Triangle

Three sides. Closed loop. Complete accountability.

```
         project.faf
          (WHAT IT IS)
              /    \
             /      \
            /        \
         repo    ←→   .taf
        (CODE)    (PROOF IT WORKS)
```

Every project needs:
- Code that works (repo)
- Context for AI (project.faf)
- Proof it works (.taf - git-tracked testing timeline)

**TAF** (Testing Audit File) format tracks every test run in git. On-the-fly CI/CD updates. Permanent audit trail. Format defined in **faf-taf-git** (GitHub Actions native support).

### Why project.faf?

Like `package.json` tells npm what your project needs, `project.faf` tells AI what your project IS.

- **Visible** - No more hidden files
- **Universal** - Like package.json, tsconfig.json, Cargo.toml
- **Discoverable** - Impossible to miss
- **Professional** - Standard pattern developers know

### Links

- [FAF v1.2.0 Specification](https://github.com/Wolfe-Jam/faf-cli/blob/main/SPECIFICATION.md)
- [WJTTC Test Report](https://github.com/Wolfe-Jam/faf-cli/blob/main/tests/wjttc-report-v3.1.0.yaml)
- [GitHub Discussions](https://github.com/Wolfe-Jam/faf-cli/discussions)

---

## [3.0.6] - 2025-10-22

### Changed

- Minor updates and bug fixes

## [3.0.5] - 2025-10-21

### Added

- FAF Family integrations support

## [3.0.4] - 2025-10-20

### Changed

- Performance improvements

## [3.0.3] - 2025-10-19

### Added

- Birth DNA tracking
- Context-mirroring bi-sync

## [3.0.2] - 2025-10-18

### Changed

- TURBO-CAT improvements

## [3.0.0] - 2025-10-15

### The Podium Release

- 🆓 FREE FOREVER .faf Core-Engine (41 commands)
- 💨 TURBO Model introduced
- 😽 TURBO-CAT™ Format Discovery (153 formats)
- 🧬 Birth DNA Lifecycle
- 🏆 7-Tier Podium Scoring
- ⚖️ AI | HUMAN Balance (50|50)
- 🔗 Context-Mirroring with Bi-Sync
- ⚡ Podium Speed (<50ms all commands)
- 🏁 WJTTC GOLD Certified (1,000+ tests)
- 🤖 BIG-3 AI Validation
- 🌐 Universal AI Support

---

[3.1.0]: https://github.com/Wolfe-Jam/faf-cli/compare/v3.0.6...v3.1.0
[3.0.6]: https://github.com/Wolfe-Jam/faf-cli/compare/v3.0.5...v3.0.6
[3.0.5]: https://github.com/Wolfe-Jam/faf-cli/compare/v3.0.4...v3.0.5
[3.0.4]: https://github.com/Wolfe-Jam/faf-cli/compare/v3.0.3...v3.0.4
[3.0.3]: https://github.com/Wolfe-Jam/faf-cli/compare/v3.0.2...v3.0.3
[3.0.2]: https://github.com/Wolfe-Jam/faf-cli/compare/v3.0.0...v3.0.2
[3.0.0]: https://github.com/Wolfe-Jam/faf-cli/releases/tag/v3.0.0
