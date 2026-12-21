import path from 'node:path';
import {
  md5,
  unthrottledDescription,
} from '@test-metrics/core';
import {
  type ExcludedRun,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  ciRunIdHashLength,
  ciRunIdMetadataKey,
  mergedRunFilePrefix,
  missingCiRunIdLabel,
  unsafeFileNameCharacters,
} from './merge-runs.consts';
import {
  type MergeProblem,
  type MergeRunsResult,
  type MergeRunsSettings,
  type ShardGroup,
  type ShardGroups,
  type ShardSet,
} from './merge-runs.interfaces';

/**
 * Shards in the order of their index, so the merge does not depend on the order they were read in
 *
 * @param shards shard records of a CI run
 */
function byShardIndex(shards: readonly RunSummary[]): RunSummary[] {
  return shards.toSorted((a, b) => (a.shard?.current ?? 0) - (b.shard?.current ?? 0) || a.file.localeCompare(b.file));
}

/**
 * CI run of a record, empty if the record has none
 *
 * @param run record of a run
 */
function ciRunIdOf(run: Pick<RunSummary, 'metadata'>): string {
  return run.metadata?.[ciRunIdMetadataKey] ?? '';
}

/**
 * Records that were not measured with `--shard`
 *
 * @param set shards of a CI run
 */
function notShardedProblems(set: ShardSet): MergeProblem[] {
  return set.shards
    .filter(run => run.shard === undefined)
    .map(run => ({kind: 'not-sharded', message: `${run.file} was not measured with --shard`, files: [run.file]}));
}

/**
 * Shards that disagree on the amount of shards
 *
 * @param set shards of a CI run
 */
function totalProblems(set: ShardSet): MergeProblem[] {
  const totals = [...new Set(set.shards.flatMap(run => run.shard === undefined ? [] : [run.shard.total]))];
  if (totals.length < 2) {
    return [];
  }

  return [{kind: 'total-mismatch', message: `Shards of ciRunId ${set.ciRunId} disagree on the amount of shards (${totals.join(', ')})`, files: set.files}];
}

/**
 * Shards of different CI runs, or without one, which cannot be told apart from other runs
 *
 * @param set shards of a CI run
 */
function ciRunIdProblems(set: ShardSet): MergeProblem[] {
  const ciRunIds = [...new Set(set.shards.map(run => ciRunIdOf(run)))];
  if (ciRunIds.length < 2 && !ciRunIds.includes('')) {
    return [];
  }

  const labels = ciRunIds.map(ciRunId => ciRunId === '' ? missingCiRunIdLabel : ciRunId);
  return [{kind: 'ciRunId-mismatch', message: `Shards belong to different or missing ciRunIds (${labels.join(', ')})`, files: set.files}];
}

/**
 * Shards measured under different throttling, which are not comparable as one run
 *
 * @param set shards of a CI run
 */
function conditionsProblems(set: ShardSet): MergeProblem[] {
  const conditions = [...new Set(set.shards.map(run => run.conditions ?? unthrottledDescription))];
  if (conditions.length < 2) {
    return [];
  }

  return [{
    kind: 'conditions-mismatch',
    message: `Shards of ciRunId ${set.ciRunId} were measured under different conditions (${conditions.join(', ')})`,
    files: set.files,
  }];
}

/**
 * Shard indexes that occur more than once, e.g. after a rerun of a single shard
 *
 * @param set shards of a CI run
 */
function duplicateProblems(set: ShardSet): MergeProblem[] {
  const indexes = [...new Set(set.shards.map(run => run.shard?.current))];
  return indexes.flatMap(index => {
    const files = set.shards.filter(run => run.shard?.current === index).map(run => run.file);
    if (index === undefined || files.length < 2) {
      return [];
    }

    return [{
      kind: 'duplicate', message: `Duplicate shard ${index}/${set.total} of ciRunId ${set.ciRunId}`, files, shard: index,
    }];
  });
}

/**
 * Tests or steps measured by more than one shard index, which a union would silently drop. A rerun of the same index is a duplicate instead.
 *
 * @param set shards of a CI run
 */
function keyCollisionProblems(set: ShardSet): MergeProblem[] {
  const keys = [...new Set(set.shards.flatMap(run => Object.keys(run.entities)))];
  return keys.flatMap(key => {
    const holders = set.shards.filter(run => Object.hasOwn(run.entities, key));
    const files = holders.map(run => run.file);
    if (new Set(holders.map(run => run.shard?.current)).size < 2) {
      return [];
    }

    return [{kind: 'key-collision', message: `Test or step ${key} is in more than one shard of ciRunId ${set.ciRunId}`, files}];
  });
}

/**
 * Shard indexes from 1 to the amount of shards the set lacks
 *
 * @param set shards of a CI run
 */
function missingProblems(set: ShardSet): MergeProblem[] {
  const present = new Set(set.shards.map(run => run.shard?.current));
  return Array.from({length: set.total}, (_, index) => index + 1)
    .filter(index => !present.has(index))
    .map(index => ({
      kind: 'missing', message: `Shard ${index}/${set.total} of ciRunId ${set.ciRunId} is missing`, files: set.files, shard: index,
    }));
}

/**
 * Union of the entities of the shards, in the order of the shard index
 *
 * @param set shards of a CI run
 * @param settings identity of the merged run
 * @param partial whether shards are missing
 */
function unionRun(set: ShardSet, settings: MergeRunsSettings, partial: boolean): RunSummary {
  const {shard, partial: lowestPartial, ...lowest} = set.lowest;
  return {
    ...lowest,
    id: settings.id,
    file: settings.file,
    startedAt: Math.min(...set.shards.map(run => run.startedAt)),
    ...(partial ? {partial: true} : {}),
    entities: Object.fromEntries(set.shards.flatMap(run => Object.entries(run.entities))),
  };
}

/**
 * Merge the shard records of one CI run into one run. The shards are condensed already, so their entities are only unioned
 * by key. The merged run takes the metadata of the lowest shard, the earliest start and no shard. Inputs are never changed.
 * Every problem is fatal, except missing shards with `allowPartial`, which give a `partial` run.
 *
 * @param shards shard records of the run, in any order
 * @param settings identity of the merged run and whether missing shards are allowed
 */
export function mergeRuns(shards: readonly RunSummary[], settings: MergeRunsSettings): MergeRunsResult {
  const ordered = byShardIndex(shards);
  const lowest = ordered.find(run => run.shard !== undefined) ?? ordered[0];
  if (lowest === undefined) {
    return {problems: []};
  }

  const set: ShardSet = {
    shards: ordered, lowest, ciRunId: ciRunIdOf(lowest), total: lowest.shard?.total ?? 1, files: ordered.map(run => run.file),
  };
  const problems = [notShardedProblems, totalProblems, ciRunIdProblems, conditionsProblems, duplicateProblems, keyCollisionProblems, missingProblems]
    .flatMap(check => check(set));
  if (problems.some(problem => problem.kind !== 'missing' || !settings.allowPartial)) {
    return {problems};
  }

  return {run: unionRun(set, settings, problems.length > 0)};
}

/**
 * File name of the merged shards of a CI run. It only depends on the CI run and the amount of shards,
 * so merging the same run again overwrites the record instead of adding one. The hash of the raw `ciRunId`
 * keeps runs apart whose ids only differ in characters the sanitized part replaces.
 *
 * @param ciRunId CI run the shards were measured in
 * @param total amount of shards of the run
 */
export function mergedRunFile(ciRunId: string, total: number): string {
  const readableId = ciRunId.replaceAll(unsafeFileNameCharacters, '_');
  return `${mergedRunFilePrefix}-${readableId}-${md5(ciRunId).slice(0, ciRunIdHashLength)}-shards-${total}.json`;
}

/**
 * File name of the merged shard group a run belongs to, so a shard is never compared against the other shards of its CI run.
 * Undefined for a run without a shard or without `ciRunId`, which belongs to no group.
 *
 * @param run metadata and shard of a run
 */
export function shardGroupFileOf(run: Pick<RunSummary, 'metadata' | 'shard'>): string | undefined {
  const ciRunId = ciRunIdOf(run);
  return run.shard === undefined || ciRunId === '' ? undefined : mergedRunFile(ciRunId, run.shard.total);
}

/**
 * Why a shard record of a group that cannot be merged is excluded. A fatal problem names the group, a missing shard
 * names the record's own position and how many shards the group has.
 *
 * @param run shard record of the group
 * @param shards every shard record of the group
 * @param problems problems of the group
 */
function exclusionReason(run: RunSummary, shards: RunSummary[], problems: MergeProblem[]): string {
  const fatal = problems.find(problem => problem.kind !== 'missing');
  if (fatal !== undefined) {
    return fatal.message;
  }

  const total = run.shard?.total ?? 1;
  const present = new Set(shards.map(shard => shard.shard?.current)).size;
  return `Shard group ${run.shard?.current ?? 0}/${total} incomplete (ciRunId ${ciRunIdOf(run)}, ${present} of ${total} shards)`;
}

/**
 * Merge one group of shard records, or exclude every record of it
 *
 * @param group CI run and amount of shards the records share, and the records
 */
function mergeGroup(group: ShardGroup): ShardGroups {
  const ordered = byShardIndex(group.shards);
  const file = mergedRunFile(group.ciRunId, group.total);
  const result = mergeRuns(ordered, {id: path.basename(file, '.json'), file, allowPartial: false});
  if ('run' in result) {
    return {runs: [result.run], excluded: [], members: new Map([[file, ordered.map(run => run.file)]])};
  }

  return {runs: [], excluded: ordered.map(run => ({file: run.file, reason: exclusionReason(run, ordered, result.problems)})), members: new Map()};
}

/**
 * Sort the records into runs without a shard, shard records without a CI run and groups of the same CI run and amount of shards
 *
 * @param runs records of the history
 */
function sortIntoGroups(runs: readonly RunSummary[]): {unsharded: RunSummary[]; ungroupable: ExcludedRun[]; groups: ShardGroup[]} {
  const unsharded: RunSummary[] = [];
  const ungroupable: ExcludedRun[] = [];
  const groups = new Map<string, ShardGroup>();
  for (const run of runs) {
    const ciRunId = ciRunIdOf(run);
    if (run.shard === undefined) {
      unsharded.push(run);
    } else if (ciRunId === '') {
      ungroupable.push({file: run.file, reason: 'Shard record without ciRunId cannot be grouped'});
    } else {
      const key = `${ciRunId}|${run.shard.total}`;
      const group = groups.get(key) ?? {ciRunId, total: run.shard.total, shards: []};
      groups.set(key, {...group, shards: [...group.shards, run]});
    }
  }

  return {unsharded, ungroupable, groups: [...groups.entries()].toSorted(([a], [b]) => a.localeCompare(b)).map(([, group]) => group)};
}

/**
 * Treat the shard records of one CI run (same `ciRunId` and amount of shards) as one run, merged by entity key.
 * Records without a shard pass through. A group that cannot be merged, e.g. with a missing or duplicate shard, and
 * a shard record without `ciRunId` are excluded, one entry per file, and never become a baseline.
 *
 * @param runs records of the history, in any order
 */
export function groupShards(runs: readonly RunSummary[]): ShardGroups {
  const {unsharded, ungroupable, groups} = sortIntoGroups(runs);
  const merged = groups.map(group => mergeGroup(group));
  return {
    runs: [...unsharded, ...merged.flatMap(result => result.runs)].toSorted((a, b) => a.startedAt - b.startedAt),
    excluded: [...ungroupable, ...merged.flatMap(result => result.excluded)].toSorted((a, b) => a.file.localeCompare(b.file)),
    members: new Map(merged.flatMap(result => [...result.members])),
  };
}
