# AGENTS.md

This is **test-metrics** ([github.com/ntrotner/test-metrics](https://github.com/ntrotner/test-metrics)), a pnpm workspace (`pnpm-workspace.yaml`: `packages/*` and `example`, one root `pnpm-lock.yaml`, tasks run through Turborepo's `turbo.json`) that publishes one package: **playwright-performance-reporter**, a Playwright reporter that measures performance metrics via the Chrome DevTools Protocol (CDP) while tests run, e.g. JS heap, Web Vitals, long tasks, network activity and CPU profiles, and writes them as JSON, Markdown and HTML reports. The other packages are private and inlined into its build.

[`README.md`](README.md) is the documentation for users and contributors; the npm page of the reporter is the shorter [`packages/playwright-performance-reporter/README.md`](packages/playwright-performance-reporter/README.md), which links to it:

- **Packages**: what each package of the workspace does.
- **playwright-performance-reporter**: the user documentation (install, configuration, observers, presenters, output format, extending, limitations, FAQ).
- **Development**: repository layout, commands, conventions and the release.

## Packages

- **`packages/core/`** (`@test-metrics/core`): Shared types (`src/types/`) and helpers (`src/helpers/{performance,network,platform}/`). Imports neither Playwright nor the DevTools protocol.
- **`packages/metrics-engine/`** (`@test-metrics/metrics-engine`): Browser clients (`<browser>.client.ts`, their contract `BrowserClient` in `src/browsers/browser.interfaces.ts`), metric observers (`<browser>/observers/<name>/<name>.observer.ts`) and plugins (`<browser>/plugins/<name>/<name>.plugin.ts`) in `src/browsers/`, each in its own folder, helpers (`src/helpers/{performance,network}/`: `heap-snapshot`, `page-evaluation`, `request-source`), the metrics engine (`src/engines/metrics.engine.ts`), its types and constants (`src/types/`: `Options` in `options.interfaces.ts`, `defaultOptions` in `options.consts.ts`).
- **`packages/presenters/`** (`@test-metrics/presenters`): Presenters that write the collected metrics (JSON, Markdown, HTML charts, comparison), one folder each with its `<name>.presenter.ts` (`src/chart/chart.presenter.ts`, `src/comparison/comparison.presenter.ts`, ...), HTML templates in `<name>.template.ts`, and helpers (`src/helpers/{performance,platform}/`: `summarize-run`, `compare-runs`, `run-history`, ...).
- **`packages/playwright-performance-reporter/`**: The published package: the Playwright reporter (`src/reporter/playwright.reporter.ts`), its helpers (`src/helpers/{performance,platform}/`: `budget-ledger`, `hook-measurement`, `sampling-timers`, `hook-queue`, `presenter-calls`, ...), which hold what doesn't touch Playwright, the in-worker measurement (`src/collectors/<name>/<name>.collector.ts`: `performance`, `request`), the worker entry point (`src/worker/index.ts`, `playwright-performance-reporter/worker`, of the extensions in `src/worker/<name>/<name>.extension.ts`: `per-worker-debugging-port`, `with-performance`; `./fixture` is a deprecated alias of it) and the public exports (`src/index.ts`). `pnpm run build` bundles it with tsdown into `lib/` (`index`, `worker/` and the shared `chunks/`, without hashes), inlining the private packages. Its own `README.md` (the npm page: install, `playwright.config.ts` usage, options, links to the root README), a `LICENSE` copy and the agent skill (`skills/playwright-performance-reporter/`: `SKILL.md` and `references/`) are committed next to `package.json` and published with `lib/`.

`metrics-engine` and `presenters` depend on `core`, the reporter on all three. Only the reporter imports Playwright; `metrics-engine` imports `presenters` in specs only.

Other folders:

- **`scripts/`**: Plain Node scripts: `check-version.mjs` of the manual release and `e2e.mjs`, the e2e suite. `scripts/tsconfig.json` (`allowJs`) only gives xo's type-aware rules a TypeScript program for them; `pnpm run typecheck` does not check them.
- **`example/`**: Runnable Playwright projects that use the built reporter, see [below](#the-example-simulation).
- **`docs/images/`**: Screenshots of the README.
- **`.github/workflows/`**: `pr.yml` (Node 22.x and 24.x, the required checks `build (22.x)` and `build (24.x)` of `main`: pnpm install from the frozen lockfile, build, lint with oxlint and xo in check mode, a non-blocking pilot of oxlint's type-aware rules, typecheck, unit tests with coverage; plus a separate `Fallow` job, a required check of `main`, once on Node 22.x with `contents: read`, that runs the unit tests for their coverage, then every analysis of Fallow with `pnpm exec fallow --config .fallowrc.json` and the health score gate `pnpm exec fallow health --config .fallowrc.json --min-score 95`, and annotates exit 1 as findings and any other failure as a tool or configuration error), `e2e.yml` (the e2e matrix on pull requests, pushes to `main` and weekly; its status is the Playwright badge of the README), `release.yml` (manual release), `audit.yml` (weekly `pnpm audit --prod --audit-level=high`, fails on high or critical), `codeql-analysis.yml` (weekly and on pull requests). `.github/dependabot.yml` opens weekly grouped updates for npm and GitHub Actions.
- **`.fallowrc.json`**: The configuration of Fallow, plain JSON without comments, see below.
- **`package.json`**: The private root of the workspace with the tooling (pnpm via `packageManager`, `pnpm.overrides`, Turborepo, Vitest, oxlint, xo, Fallow, TypeScript, husky). Its `build`, `lint`, `typecheck`, `test:unit` and `test:e2e` scripts call `turbo run`; the `*:root` scripts hold the commands, `turbo.json` their cache inputs.

## Code conventions

- Specs sit next to the file they test (`foo.ts` / `foo.spec.ts`) and run on Vitest; they import `describe`, `it`, `expect`, `vi`, ... from `vitest` (no globals).
- Shared test doubles are `*.fixture.ts`, next to the file they fake and re-exported by the package's `src/fixtures.ts` (`@test-metrics/<package>/fixtures`, source condition only). Fixtures only serve specs, so the build never contains one and production code is never named after one.
- Specs don't assert types (`as`), and there is no generic cast helper. A partial double is a fixture class with `vi.fn()` members (like `BrowserClientFixture` in `packages/metrics-engine/src/browsers/browser.interfaces.fixture.ts`) and a typed accessor that hands it out as the real type (`new ChromiumCDPFixture().client`); that accessor holds the only assertion, which `.oxlintrc.json` allows in `*.fixture.ts`. Asymmetric matchers become direct assertions (`toBeCloseTo`, `toBeTypeOf`, `toMatch`, `toMatchObject`), invalid inputs a `// @ts-expect-error -- reason`, parsed JSON `unknown` (or a production type guard such as `isResultAccumulator` in `result-accumulator.guards.ts`), and private members are read or called by bracket access (`reporter['options']`) and replaced with `Object.assign`. Production code narrows with type guards instead. oxlint's type-aware pilot reports both, and an inline `oxlint-disable` of a type-aware rule fails the plain oxlint run as unused.
- Every helper has its own folder `src/helpers/<group>/<helper>/` (`<helper>.helpers.ts`, its type guards in `<helper>.guards.ts`, its constants in `<helper>.consts.ts`, its types in `<helper>.interfaces.ts`, a spec next to the file it tests, an `index.ts` that never exports a fixture), grouped into `performance`, `network` and `platform`.
- Every class member (fields, methods, accessors, parameter properties) states its accessibility, `public`, `protected` or `private`; only constructors stay without one. xo enforces it with `@typescript-eslint/explicit-member-accessibility`, which only suggests the modifier instead of fixing it.
- Types and constants live in descriptive `<topic>.interfaces.ts` / `<topic>.consts.ts` files, never in `types.ts`, `constants.ts` or `options.ts`.
- Packages import each other by name, never by a relative path. Inside the repository the names resolve to the sources through the `@test-metrics/source` export condition.
- Relative imports in TypeScript have no extension, and a folder is imported by its path, not by `/index` (`from './helpers'`, `from '.'`). tsdown, Vitest and `moduleResolution: bundler` resolve them. xo rejects a `.js`/`.ts` ending and a `/index` segment. The `scripts/*.mjs` run on Node and keep their `.mjs` endings.
- New observers and presenters need an entry in their registry map (`observers.consts.ts`, `plugins.consts.ts`, `presenters.consts.ts`), a spec, and a row in the tables of the README.
- Commits follow Conventional Commits, scoped by package or area, e.g. `feat(observers): ...`, `refactor(metrics-engine): ...`.

### File roles

Every file under `packages/*/src` has one role, named by its suffix. The list is closed: no `.service`, `.utils`, `.helper` or `.manager`, and no `utils.ts`, `types.ts`, `constants.ts`, `options.ts`, `common.ts`, `misc.ts` or `shared.ts`.

| Suffix | Contains exactly | Folder |
|---|---|---|
| `.observer.ts` | One class implementing a `*MetricObserver`, name ending `Observer` | `browsers/<browser>/observers/<name>/` |
| `.plugin.ts` | One `*MeasurePlugin` value or a factory returning one, no class | `browsers/<browser>/plugins/<name>/` |
| `.presenter.ts` | One `PresenterWriter` class, name ending `Presenter` | `src/<presenter>/` |
| `.client.ts` | One `BrowserClient` implementation, name ending `Client` | `browsers/<browser>/` |
| `.engine.ts` | The orchestrator class, name ending `Engine` | `engines/` |
| `.reporter.ts` | The Playwright `Reporter` class, name ending `Reporter` | `reporter/` |
| `.collector.ts` | An in-worker recording class, name ending `Collector` | `collectors/<name>/` |
| `.extension.ts` | A Playwright `test.extend` wrapper, no class | `worker/<name>/` |
| `.helpers.ts` | The functions (or the one class) of a helper, no re-exports, named after its folder (`conditions.helpers.ts`) | `helpers/<group>/<helper>/` |
| `.guards.ts` | Only `is*` functions with a type-predicate return | any |
| `.template.ts` | Only functions returning HTML or Markdown strings, no class | `src/<presenter>/` |
| `.interfaces.ts` | Only types and interfaces (and type re-exports) | any |
| `.consts.ts` | Only `const`s and enums (`new` allowed, no functions, classes, `let` or `var`) | any |
| `.spec.ts`, `.fixture.ts` | Specs and test doubles, named after the file they test or fake (`heap-diff.observer.spec.ts`), class names of a fixture end in `Fixture` | next to that file |

Other allowed files: `index.ts` (only `export ... from` and `export * from`) and `fixtures.ts`; every other file has a role suffix. A helper folder `helpers/<group>/<helper>/` (`<group>` is `performance`, `network` or `platform`) holds `<helper>.helpers.ts`, and its other files all start with `<helper>.`; likewise an observer folder `observers/<name>/` holds `<name>.observer.ts`, a plugin folder `plugins/<name>/` `<name>.plugin.ts`, a collector folder `collectors/<name>/` `<name>.collector.ts` and an extension folder `worker/<name>/` `<name>.extension.ts`, each with its own `<name>.interfaces.ts`, `<name>.consts.ts`, specs and fixtures, while the registry map (`observers.consts.ts`, `plugins.consts.ts`) and `index.ts` (`worker/index.ts`, the entry point of `./worker`) stay one level up. Outside specs and fixtures a file has at most one class, and types are declared only in `.interfaces.ts`. No class anywhere ends in `Manager`, `Helper`, `Util`, `Utils` or `Handler`.

xo enforces the table (`xo.config.ts`): `eslint-plugin-check-file` the names, folders and blocklist, `@typescript-eslint/naming-convention` the class suffixes (each override repeats xo's own entries, as an override replaces the whole list), `max-classes-per-file` the one class, and one composed `no-restricted-syntax` per role what a file may contain. A new role is a new row here and in `xo.config.ts` (`roleSuffixes`, `classSuffixes`, `restrictedSyntax`), never an inline disable.

### Coding patterns

Apply them when you touch code; don't rewrite modules to apply them. Each names the rules that fail on it, or says it is not enforced; "production" means `packages/*/src` without specs and fixtures.

#### Data and errors

1. Untrusted input (parsed JSON, CDP and HAR payloads, files) is `unknown` until an `is*` guard in a `.guards.ts` narrows it, e.g. `isResultAccumulator` in `result-accumulator.guards.ts`, which checks every step it lets through; production code never asserts a type, and doesn't check again what the guard or the types already rule out. Enforced by: `@typescript-eslint/no-unnecessary-condition` (production), `@typescript-eslint/consistent-type-assertions`, `@typescript-eslint/no-non-null-assertion`, `@typescript-eslint/no-unsafe-assignment`, `@typescript-eslint/no-unsafe-argument`, `@typescript-eslint/no-unsafe-return`.
2. A caught error is logged through `Logger` with context, its `catch` says why it is harmless, or the `try` goes; throw `Error`s with a message, and print only through `Logger`. Enforced by: `no-empty`, `@typescript-eslint/only-throw-error`, `unicorn/error-message`, `@typescript-eslint/prefer-promise-reject-errors`, `no-console`.
3. Every promise is awaited or returned, with `async`/`await` instead of `.then` chains, and no promise where a callback expects `void`. Enforced by: `@typescript-eslint/no-floating-promises`, `@typescript-eslint/no-misused-promises`, `promise/prefer-await-to-then`, `@typescript-eslint/return-await`.
4. "Not set" is an optional property or `undefined`, read with `??` and `?.`; an optional property that may also hold `undefined` says so (`testName?: string | undefined`), and an index read may be `undefined` until it is checked. Zero, `NaN`, a missing map entry and an untyped value are checked explicitly, not by truthiness. Enforced by: `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess` and `noPropertyAccessFromIndexSignature` in `tsconfig.json`, `@typescript-eslint/strict-boolean-expressions` (production), `@typescript-eslint/prefer-nullish-coalescing`, `@typescript-eslint/prefer-optional-chain`.

#### Structure

5. A file has one role from [File roles](#file-roles); a new kind of file is a new row there, not a `utils.ts`. Enforced by: `check-file/filename-naming-convention`, `check-file/folder-match-with-fex`, `check-file/filename-blocklist`, `max-classes-per-file`, `no-restricted-syntax`.
6. Pure computation and I/O live apart: pure helpers (`summarize-run`, `merge-repeats`) are tested without mocks, file access sits in `platform` helpers (`run-history`), and classes orchestrate both. Not enforced.
7. Units stay small: more than 3 arguments become one object, a block deeper than 3 becomes a function, a file over 500 lines of code splits at its seams, a complex function splits. Enforced by: `max-params`, `max-depth`, `max-lines` (production), `complexity-cyclomatic`, `complexity-cognitive`, `complexity-crap`, `fallow health --min-score 95`.
8. Reuse the helper that exists instead of copying it, and delete what nothing uses instead of keeping it "just in case". Enforced by: `duplicates.threshold`, `unused-files`, `unused-exports`, `unused-types`, `unused-class-members`.

#### Values and flow

9. A number other than -1 to 2 gets a name in a `.consts.ts`, which says what it is (`shortCommitLength`, not `7`). Enforced by: `@typescript-eslint/no-magic-numbers` (production).
10. Fields set only in the constructor are `readonly`, and functions return new values instead of mutating their arguments. Enforced by: `@typescript-eslint/prefer-readonly`. Not enforced for arguments: `@typescript-eslint/prefer-readonly-parameter-types` stays off, as it rejects the mutable Playwright and CDP types every observer takes.
11. Flow stays flat: return early, no `else` after a `return`, no nested ternaries, and a `switch` over a union handles every member. Enforced by: `no-else-return`, `no-lonely-if`, `unicorn/no-nested-ternary`, `@typescript-eslint/switch-exhaustiveness-check`.
12. Contracts are explicit: exported functions and public methods state their return type, class members their accessibility, a type parameter relates at least two types, and packages import each other by name. Enforced by: `@typescript-eslint/explicit-module-boundary-types` (production), `@typescript-eslint/no-unnecessary-type-parameters` (production), `@typescript-eslint/explicit-member-accessibility`, `import-x/no-relative-packages`.

#### Naming, comments and tests

13. A name says what the value is, not that it is one (`summary`, `record`, not `data`, `item` or `tmp`), without abbreviations, and a class ends in its role, never in `Manager`, `Helper`, `Util` or `Handler`. Enforced by: `id-denylist` (production), `unicorn/prevent-abbreviations`, `@typescript-eslint/naming-convention`.
14. A comment says why, the code says what; every exported function and class has a JSDoc that adds what the signature does not (not `@param metricName name of the metric`), starts with a capital letter, names the real parameters and leaves the types to TypeScript, and a suppression carries its reason (`// fallow-ignore-next-line <rule> -- reason`, `// oxlint-disable-next-line <rule> -- reason`, `// eslint-disable-next-line <rule> -- reason`). Enforced by: `local/no-narrating-comment`, `jsdoc/informative-docs`, `jsdoc/match-description`, `jsdoc/require-jsdoc` (exports), `jsdoc/check-param-names`, `jsdoc/no-types` (xo, production), `jsdoc/require-param-description`, `jsdoc/no-blank-blocks` (oxlint), `@eslint-community/eslint-comments/require-description` (xo, the reason of an `eslint-disable`), Fallow's `require-suppression-reason` and `stale-suppressions` (the reason and the match of a `fallow-ignore` only), oxlint's `reportUnusedDisableDirectives` (an unused `oxlint-disable`). Not enforced: the reason of an `oxlint-disable`.
15. A spec tests what a caller observes, through the public API or bracket access, in one top-level `describe` with unique titles, and pure helper specs without mocks. Every test asserts, without branches (a double that branches is a helper outside the test), with `toStrictEqual` and at most 5 `expect`s, which several checks of one result share as one object. Don't restructure existing specs to improve a metric; they are in Fallow's `health.ignore`. Enforced by: `vitest/require-top-level-describe`, `vitest/no-identical-title`, `vitest/require-to-throw-message`, `vitest/prefer-importing-vitest-globals`, `vitest/expect-expect`, `vitest/no-conditional-expect`, `vitest/no-conditional-in-test`, `vitest/prefer-strict-equal`, `vitest/max-expects`.
16. A spec asserts no types: a partial double is a fixture class with a typed accessor in a `*.fixture.ts`, an invalid input a `// @ts-expect-error -- reason`. Enforced by: `@typescript-eslint/ban-ts-comment`, `@typescript-eslint/naming-convention` (the class suffix of a fixture). Not enforced: `as` in specs, which only the non-blocking type-aware oxlint pilot reports.

## Commands

Run them from the repository root with pnpm; the full table is in the README under Development. Turbo replays unchanged tasks from its local cache (`.turbo/`).

- `pnpm run build`: bundle the reporter into `packages/playwright-performance-reporter/lib/`.
- `pnpm run typecheck`, `pnpm run lint` (oxlint, then xo, which applies fixes), `pnpm run test:unit`. The typecheck covers the specs too, with `strict` and `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature` (keys of an index signature are read with brackets, `metric['JSHeapUsedSize']`), `noImplicitOverride`, `noFallthroughCasesInSwitch` and `verbatimModuleSyntax`. Specs may use `!` on an index read where the test built the value; production code checks it.
- Linting is split: oxlint (`.oxlintrc.json`) owns the `correctness` (error) and `suspicious` (warn) rules, xo (`xo.config.ts`) the style and type-aware `@typescript-eslint` rules; `eslint-plugin-oxlint` turns the oxlint-owned rules off in xo. A rule oxlint owns is disabled inline with `// oxlint-disable-next-line <plugin>/<rule> -- reason`; oxlint ignores `eslint-disable` comments and fails on an unused `oxlint-disable` directive. xo also checks the [file roles](#file-roles) of `packages/*/src`; a role probe (e.g. a function in a `.consts.ts`, a `utils.ts` in a helper folder) must fail `CI=true pnpm exec xo ./packages/ ./scripts/`. xo rejects empty `catch` blocks (log the error with context, say in a comment why it is harmless, or drop the `try`) and comments that narrate the code (the local rule `local/no-narrating-comment` in `xo.config.ts`); in `packages/*/src` also `console` outside `logger.helpers.ts` and blocks nested deeper than 3. Production code, i.e. `packages/*/src` without specs and fixtures, further has no type or non-null assertions, no condition or optional chain its types already decide, no type parameter used only once, a return type on every exported function and public method, boolean conditions for numbers, objects and untyped values, its numbers other than -1 to 2 named in a `.consts.ts`, no generic names (`data`, `item`, `tmp`, ...), at most 3 parameters and at most 500 lines of code per file; specs keep xo's defaults, up to 1500 lines. oxlint checks the JSDoc tags in `packages/*/src` (a `@param` needs a description), xo with `eslint-plugin-jsdoc` that production JSDoc exists on every export and doesn't restate the name (`jsdoc/informative-docs`, which oxlint lacks) and the vitest rules of the specs (one top-level `describe`, unique titles, a message for `toThrow`, no conditionals in a test, `toStrictEqual`, at most 5 `expect`s, ...). The pre-commit hook (`.husky/pre-commit`) runs oxlint, then Fallow on the staged `.ts` and `.mjs` files, both from `node_modules/.bin` to stay below a second.
- `pnpm exec fallow --config .fallowrc.json` (CI, after `pnpm run test:unit`) / `pnpm exec fallow dead-code --fail-on-issues` (pre-commit): Fallow, the correctness checks of the module graph. It fails on unresolved imports, unlisted and unused dependencies and binaries, unused files, exports, types and members, import cycles, and suppressions without a reason or a match; CI also on complex functions (cyclomatic 20, cognitive 15 or CRAP 30 and above, the CRAP score from the unit test coverage in `coverage/coverage-final.json`, without which Fallow exits 2): split them, and test those with a high CRAP score; and in a separate step on a health score below 95 (`fallow health --min-score 95`, mostly penalizing functions over 60 lines), the specs left out of complexity and score by `health.ignore`; its other dead-code checks are off, as `--fail-on-issues` fails on warnings too. CI also fails on duplication above `duplicates.threshold` (3.2% of the lines, just above the 3.17% measured when it was set): remove the clone instead of raising the threshold. Exit 1 means findings, exit 2 a tool or configuration failure. Remove what it reports, after `--trace <file>:<export>`, `--trace-file` or `--trace-dependency` where code may be loaded dynamically or used outside the repository; review `fallow fix --dry-run` instead of applying it. A false positive of the whole repository goes into `.fallowrc.json` narrowly; a single intentional exception gets `// fallow-ignore-next-line <rule> -- <reason>`. No baseline, and no ignore of whole source, test or example folders, except the specs in `health.ignore`. The `Fallow` job of `pr.yml` is a required check of `main`, so a pull request with a finding cannot merge.
- `pnpm run test:e2e` / `pnpm run test:matrix`: the e2e suite, see below.

## The example simulation

`example/` shows how the reporter integrates with a Playwright project, and it is the best way to see how the options in a config affect the output.

- **`example/playwright.config.ts`**: The main config. It registers the reporter with nine presenters (JSON chunk, JSON aggregate, chart, comparison, Markdown summary, waterfall, JUnit, CSV, OTLP file), a budget, observers for `onTest`, `onTestStep` and sampling, and launches Chromium with `--remote-debugging-port=9222`, which the port mode needs for CDP.
- **`example/playwright.multi-worker.config.ts`**: Parallel workers, each on its own debugging port (`tests-multi-worker/`).
- **`example/playwright.fixture-mode.config.ts`**: `mode: 'fixture'`, measured inside the workers (`tests-fixture-mode/`, options in `performance-options.fixture-mode.ts`).
- **`example/playwright.budget-failure.config.ts`**: Budgets that can never be met, so the run always fails although its test passes (`tests-budget-failure/`, options in `performance-options.budget-failure.ts`, `pnpm run test:budget-failure`). It is the expected failure of the e2e suite and uses the fixture mode, as the port mode occasionally misses every measurement of a test this short.
  - A static rule fails on `JSHeapUsedSize` above 1 byte.
  - A relative rule fails on `JSHeapUsedSize` more than 50% above the median of the three past runs committed in `tests-budget-failure/performance-baseline/`, recorded without the seeded regression of the test (it retains about 4 MB of JS heap). The `globalSetup` (`tests-budget-failure/global-setup.ts`) resets the gitignored `performance-history-budget-failure/` to these runs before every run, so a failing run never becomes the baseline.
  - `RECORD_BASELINE=1` (`pnpm run record:budget-failure`, run it three times) records new baseline runs into the committed folder without the regression and the budgets, keeping the latest three. Record them again when the format of the compact records changes, or the relative rule is skipped and the e2e suite fails; delete records of the old version yourself.
- **`example/playwright.history-store.config.ts`**: A `historyStore` of `comparisonPresenter` that copies the records between `performance-history-store/` and `performance-history-store-remote/`, the stand-in for a remote store (`tests-history-store/`, the store and options in `history-store.ts`, `pnpm run test:history-store`).
- **`example/tests/example.spec.ts`**: The test suite of the main config, with metrics per `test.step()`.

Run it after `pnpm install` at the repository root:

```bash
cd example
pnpm run test         # or test:multi-worker, test:fixture-mode, test:budget-failure (always exits with 1)
```

The example is a member of the workspace and depends on the reporter via `workspace:*`. The script builds the reporter (`packages/playwright-performance-reporter/lib/`) and runs `playwright test`. The main config writes into `example/`:

- `example-json-writer.json`: The raw chunks (`jsonChunkPresenter`).
- `example-json-aggregate.json`: The same data merged into one object per test case and step.
- `example-chart-presenter.html`: The HTML charts.
- `example-comparison.json` / `example-comparison.html`: The latest run compared against the previous runs in `performance-history/`. Run the example at least twice to get a baseline, and four times to separate noise from real changes.
- `example-summary.md`: The Markdown summary with the verdicts of the comparison.
- `example-junit.xml`: The JUnit XML report, a testcase per test and step with its metrics and the budget violations as failures.
- `example-csv.csv`: The CSV of the same tests and steps, a row per metric in its native unit.
- `example-waterfall.html`: The network waterfalls of the HAR files in `har/`, one per step (`networkActivity({har})` in `onTestStep`).
- `example-otlp.json`: The final metrics of every test and step as an OTLP/HTTP JSON request (`otlpPresenter` with `file`).
- `traces/`: The Chrome traces of `traceCapture`.

The same projects are the e2e suite: `node scripts/e2e.mjs [--playwright-version=<version>|latest] [--with-deps]` packs the reporter, installs the tarball and that Playwright version into `example/.e2e/playwright-<version>/`, runs the five configs and fails on a failing test or a report file a config declares but does not write. The history store config runs twice (`historyStoreRuns` in `scripts/e2e.mjs`) with its local history removed before each run, and passes only if the comparison report of the second run has a baseline run, which only the store can have restored. The budget failure config is inverted (`expectedFailures` in `scripts/e2e.mjs`): it passes only if Playwright exits non-zero, the output logs the static and the relative `Budget violation` (the latter against `median of 3 run(s)`), its JUnit report (`example-budget-failure-junit.xml`) holds a `<failure type="BudgetViolation">` and the results of Playwright's JSON reporter (`example-budget-failure-results.json`) show every test passed. The script runs this config alone with `GITHUB_ACTIONS=true` and also checks the `::error title=Budget violation::` annotation lines of both violations, the relative one with its `%` escaped as `%25`. `pnpm run test:e2e` runs it once against the reporter's installed Playwright, `pnpm run test:matrix` against 1.50.0, 1.58.2 and the latest 1.x, like the `e2e` workflow.

## Keeping the documentation in sync

- A change to the public API, options, observers, presenters or output format updates the **playwright-performance-reporter** section of the README and the agent skill (`packages/playwright-performance-reporter/skills/playwright-performance-reporter/`: what is possible in `SKILL.md`, the details in `references/`); a change to install, requirements, `playwright.config.ts` usage or `Options` updates the package README as well.
- A change to the packages, layout, commands or release updates the README sections **Packages** and **Development** and this file.
- A change to the Playwright versions of the matrix in `e2e.yml` updates the label of the Playwright badge and the requirements in the README.
- A change to the Node versions of the workflows or `engines` updates the requirements in both READMEs; a change to the matrix of `pr.yml` or the name of its `Fallow` job updates the required status checks of the `main protect` ruleset as well, or every pull request waits for a check that never runs.
- `example/` stays runnable with the documented options; a new presenter or mode gets a place in a config there.
