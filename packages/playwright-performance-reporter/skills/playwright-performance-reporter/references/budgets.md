# Budgets, conditions and the score

## Budgets

`budgets.rules` are checked at the end of the run against the final (`onStop`) values of every test and step, every retry included. A violation sets the run status to `failed`, so Playwright exits non-zero, even if every test passed. `onViolation: 'warn'` only logs.

```ts
budgets: {
  onViolation: 'fail',
  annotate: 'auto', // GitHub Actions annotations, false turns them off
  rules: [
    {metric: 'largestContentfulPaint', max: 2500},                         // static limit, every execution
    {metric: 'cumulativeLayoutShift', max: 0.1, namePattern: '*checkout*'}, // glob on the test or step name
    {metric: 'jsUnusedPercent', max: 60},                                  // needs the coverage observer
    {metric: 'largestContentfulPaint', max: 2500, aggregate: 'p75'},       // condense repeats first
    {metric: 'largestContentfulPaint', relative: {max: 0.1}},              // at most 10% above the baseline
    {metric: 'performanceScore', relative: {min: 0.05}, aggregate: 'median'},
  ],
},
```

| Field | Meaning |
|---|---|
| `metric` | Key as written in `stopMetrics[].metric`, in its native unit (ms, seconds for `allPerformanceMetrics` durations, bytes, count, score) |
| `max` / `min` | Static bounds. At least one |
| `relative: {max?, min?}` | Allowed fraction above / below the baseline of previous runs. Never in the same rule as `max`/`min` |
| `aggregate` | `each` (default) checks every execution. `median`, `mean`, `min`, `max`, `p0` to `p100` (e.g. `p75`, `p99.9`) condense all executions of the same test or step first, e.g. of `repeatEach` |
| `namePattern` | Glob (`*`, `?`), default `*`. A test is named by its title path, e.g. `" > chromium > profile.spec.ts > Profile"`, a step by its title, e.g. `"Open profile"`, nested steps joined by ` > ` |

- Invalid rules throw when the reporter is created. A metric no observer emits only logs a warning. Sampling values are never checked.
- With `deleteOnFailure: true` a violation deletes all reports like any other failure.

### Relative budgets

- Need `comparisonPresenter` in `presenters`; its compact history in `historyDir` provides the baseline.
- Baseline: median of the latest `baselineWindow` (20) earlier runs with a value under the same conditions. With fewer than `minBaselineRuns` (3) the rule, or with `aggregate: 'each'` just that test or step, is **skipped**: logged as `Budget rule skipped: ...`, listed under *Skipped budget rules* of the Markdown summary, never failing.
- Limit: `baseline × (1 + relative.max)` or `baseline × (1 − relative.min)`.
- `aggregate: 'each'`: each test or step has its own baseline, matched across runs by test and step name; repeats within a run are condensed to their median first. Other aggregates: one baseline for the whole rule.
- Every earlier run counts, including failed ones, so a regression that stays becomes the baseline over time. The current run is never part of its own baseline.
- A baseline of `0` gives a limit of `0`.
- Sharded runs (`--shard=i/n`, port mode): a shard's relative rules only see that shard's history. Evaluate them on the merged run with `mergeShards({dirs, historyDir, budgets})`, which logs and annotates them like the reporter (`annotate`), returns `budgets: {violations, skipped}` and does not fail by itself; static rules keep working in every shard. Partial merges and incomplete shard groups are never a baseline, and a run's own shard group is never part of its baseline.

### What a violation looks like

```text
Budget violation: metric "largestContentfulPaint" = 3120.5 > 2500 (ms) (test: "Open profile")
Budget violation: metric "largestContentfulPaint" = 2400 > 2200 (ms) (baseline 2000 + 10% allowed, change +20%, median of 20 run(s) under "unthrottled") (test: "Open profile")
Budget violation: metric "largestContentfulPaint" p75 of 5 execution(s) = 2710 > 2500 (ms) (test: "Open profile")
Budget rule skipped: metric "largestContentfulPaint" relative to the baseline has 2 of 3 required baseline run(s) under "unthrottled" (test: "Profile > Open profile")
Budget rule skipped: metric "largestContentfulPaint" p95 relative to the baseline has no baseline under "unthrottled": No presenter resolves baselines (tests: "*")
```

Presenters receive `BudgetViolation` (`metric`, `name`, `actual`, `limit`, `direction`, `unit`, `aggregate`, `executions`, `relative: {baseline, allowed, change, condition, baselineRuns}`) through `onBudgetViolations`, and `BudgetSkip` through `onBudgetSkipped`.

### Annotations on GitHub Actions

`annotate: 'auto'` (default) writes, when `GITHUB_ACTIONS` is exactly `'true'`, one workflow command per violation and skipped rule to stdout, after the log lines and without the log prefix. `annotate: false` never does. The run status, the log lines and the Markdown summary don't change.

| Event | Line |
|---|---|
| Violation, `onViolation: 'fail'` | `::error title=Budget violation::<message>` |
| Violation, `onViolation: 'warn'` | `::warning title=Budget violation::<message>` |
| Skipped rule | `::notice title=Budget skipped::<message>` |

- `<message>` is the log line (`Budget violation: ...`, `Budget rule skipped: ...`) with `%` → `%25`, CR → `%0D`, LF → `%0A` (`%` first), so a relative violation reads `50%25 allowed` in the raw log. The title also escapes `:` and `,`; a `:` in the message stays literal.
- GitHub shows at most 10 annotations per level per step and 50 per job and hides the rest silently (actions/toolkit docs). The log and the Markdown summary are the full record.
- Annotations belong to the run, not to a file or line: budgets are evaluated once after all tests.

## Conditions

```ts
browsers: {chromium: {conditions: {cpuSlowdown: 4, network: 'slow-4g', disableCache: true}, onTestStep: {...}}}
```

- `cpuSlowdown`: factor ≥ 1 (Lighthouse mobile uses 4). `network`: `slow-3g`, `fast-3g`, `slow-4g` (Lighthouse mobile), `fast-4g`, `offline`, or `{latencyInMilliseconds, downloadKilobitsPerSecond, uploadKilobitsPerSecond}`. `disableCache`: cold cache.
- Applied when the reporter connects to a target, at the first measurement of a test: a navigation before the first step may run unthrottled. Workers aren't throttled.
- Recorded in `conditions` of the test entry. The comparison and relative budgets only use runs under the same conditions (`unthrottled` without).

## Performance score

On by default (`scoring: {device: 'desktop'}`, `false` turns it off). Adds `performanceScore` (0 to 100) and `performanceScoreMissing` as an extra `stopMetrics` entry per page, from TBT (30 %, needs `longTasks`), LCP (25 %), CLS (25 %), FCP (10 %, these three need `webVitals`); Speed Index is never measured and its weight is redistributed. Needs LCP or FCP and at least two metrics. `device: 'mobile'` uses the slower curves, pair it with `conditions`. It is computed from the real page of the test, so it differs from a Lighthouse audit. A lower score counts as regression.

## Stable numbers

One execution is a noisy sample. Use Playwright's `repeatEach: 3` (or more) for the performance project, budgets with `aggregate: 'median'` or a percentile, and `statisticsPresenter` for the spread. Repeats are matched by test name and step name and occurrence; `comparisonPresenter` merges them into one entry with the median as value.
