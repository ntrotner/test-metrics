import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type EntitySummary,
  type RunSummary,
  type ShardPosition,
} from '../../../comparison/comparison.interfaces';
import {
  groupShards,
  mergeRuns,
  mergedRunFile,
} from '.';

/**
 * Test entity of a run with the given key
 */
function entity(key: string): EntitySummary {
  return {
    key, kind: 'test', testId: key, testName: key, order: 0, duration: 1, metrics: {},
  };
}

/**
 * Shard record of a CI run with one entity per key
 */
function shardRun(shard: ShardPosition | undefined, keys: string[], fields: Partial<RunSummary> = {}): RunSummary {
  const name = shard === undefined ? 'unsharded' : `${shard.current}-of-${shard.total}`;
  return {
    id: `run-${name}`,
    file: `run-${name}.json`,
    startedAt: 1000 + (shard?.current ?? 0),
    metadata: {ciRunId: '42', commit: `commit-${name}`},
    shard,
    entities: Object.fromEntries(keys.map(key => [key, entity(key)])),
    ...fields,
  };
}

const settings = {id: 'merged', file: 'merged.json', allowPartial: false};

describe('Merge runs', () => {
  describe('mergeRuns', () => {
    it('should union the entities of disjoint shards into one run without a shard', () => {
      const first = shardRun({current: 1, total: 2}, ['a', 'c']);
      const second = shardRun({current: 2, total: 2}, ['b'], {startedAt: 900});

      expect(mergeRuns([second, first], settings)).toStrictEqual({
        run: {
          id: 'merged',
          file: 'merged.json',
          startedAt: 900,
          metadata: {ciRunId: '42', commit: 'commit-1-of-2'},
          entities: {a: entity('a'), c: entity('c'), b: entity('b')},
        },
      });
    });

    it('should carry the final metrics and long animation frame scripts of the entities through', () => {
      const detailed: EntitySummary = {
        ...entity('a'),
        finalMetrics: {lcp: [120, 130]},
        longAnimationFrameScripts: [{
          // eslint-disable-next-line @typescript-eslint/naming-convention -- field name of the Long Animation Frames API
          sourceURL: 'app.js', sourceFunctionName: 'render', invoker: 'click', invokerType: 'event-listener', duration: 80, forcedStyleAndLayoutDuration: 5, count: 2,
        }],
      };
      const result = mergeRuns([shardRun({current: 1, total: 1}, [], {entities: {a: detailed}})], settings);

      expect(result).toStrictEqual({
        run: {
          id: 'merged', file: 'merged.json', startedAt: 1001, metadata: {ciRunId: '42', commit: 'commit-1-of-1'}, entities: {a: detailed},
        },
      });
    });

    it('should merge a single shard of one into itself without its shard', () => {
      const {shard, ...run} = shardRun({current: 1, total: 1}, ['a'], {conditions: 'cpu 4x'});

      expect(mergeRuns([{...run, shard}], {...settings, id: run.id, file: run.file})).toStrictEqual({run});
    });

    it('should return no run and no problem without shards', () => {
      expect(mergeRuns([], settings)).toStrictEqual({problems: []});
    });

    it('should neither change its inputs nor depend on their order', () => {
      const shards = [
        shardRun({current: 3, total: 3}, ['c']),
        shardRun({current: 1, total: 3}, ['a']),
        shardRun({current: 2, total: 3}, ['b']),
      ];
      const copy = structuredClone(shards);

      const forward = mergeRuns(shards, settings);
      const backward = mergeRuns(shards.toReversed(), settings);

      expect({shards, backward}).toStrictEqual({shards: copy, backward: forward});
      expect(forward).not.toHaveProperty('problems');
    });

    it('should report a missing shard instead of merging', () => {
      const shards = [shardRun({current: 1, total: 3}, ['a']), shardRun({current: 3, total: 3}, ['c'])];

      expect(mergeRuns(shards, settings)).toStrictEqual({
        problems: [{
          kind: 'missing', message: 'Shard 2/3 of ciRunId 42 is missing', files: ['run-1-of-3.json', 'run-3-of-3.json'], shard: 2,
        }],
      });
    });

    it('should merge without the missing shards into a partial run with allowPartial', () => {
      const result = mergeRuns([shardRun({current: 2, total: 3}, ['b'])], {...settings, allowPartial: true});

      expect(result).toStrictEqual({
        run: {
          id: 'merged',
          file: 'merged.json',
          startedAt: 1002,
          metadata: {ciRunId: '42', commit: 'commit-2-of-3'},
          partial: true,
          entities: {b: entity('b')},
        },
      });
    });

    it('should report a duplicate shard even with allowPartial', () => {
      const shards = [
        shardRun({current: 1, total: 2}, ['a']),
        shardRun({current: 2, total: 2}, ['b']),
        shardRun({current: 2, total: 2}, ['b'], {file: 'rerun.json'}),
      ];

      expect(mergeRuns(shards, {...settings, allowPartial: true})).toStrictEqual({
        problems: [{
          kind: 'duplicate', message: 'Duplicate shard 2/2 of ciRunId 42', files: ['rerun.json', 'run-2-of-2.json'], shard: 2,
        }],
      });
    });

    it('should report shards that disagree on the amount of shards', () => {
      const shards = [shardRun({current: 1, total: 2}, ['a']), shardRun({current: 2, total: 3}, ['b'])];

      expect(mergeRuns(shards, {...settings, allowPartial: true})).toStrictEqual({
        problems: [{
          kind: 'total-mismatch', message: 'Shards of ciRunId 42 disagree on the amount of shards (2, 3)', files: ['run-1-of-2.json', 'run-2-of-3.json'],
        }],
      });
    });

    it('should report a record that was not measured with --shard', () => {
      const shards = [shardRun({current: 1, total: 1}, ['a']), shardRun(undefined, ['b'])];

      expect(mergeRuns(shards, {...settings, allowPartial: true})).toStrictEqual({
        problems: [{
          kind: 'not-sharded', message: 'run-unsharded.json was not measured with --shard', files: ['run-unsharded.json'],
        }],
      });
    });

    it('should report a test or step that is in more than one shard', () => {
      const shards = [shardRun({current: 1, total: 2}, ['a', 'shared']), shardRun({current: 2, total: 2}, ['shared', 'b'])];

      expect(mergeRuns(shards, {...settings, allowPartial: true})).toStrictEqual({
        problems: [{
          kind: 'key-collision', message: 'Test or step shared is in more than one shard of ciRunId 42', files: ['run-1-of-2.json', 'run-2-of-2.json'],
        }],
      });
    });

    it('should report shards measured under different conditions, where none counts as unthrottled', () => {
      const shards = [
        shardRun({current: 1, total: 3}, ['a'], {conditions: 'unthrottled'}),
        shardRun({current: 2, total: 3}, ['b']),
        shardRun({current: 3, total: 3}, ['c'], {conditions: 'cpu 4x'}),
      ];

      expect(mergeRuns(shards, {...settings, allowPartial: true})).toStrictEqual({
        problems: [{
          kind: 'conditions-mismatch',
          message: 'Shards of ciRunId 42 were measured under different conditions (unthrottled, cpu 4x)',
          files: ['run-1-of-3.json', 'run-2-of-3.json', 'run-3-of-3.json'],
        }],
      });
    });

    it('should report shards of different or missing CI runs', () => {
      const shards = [
        shardRun({current: 1, total: 3}, ['a']),
        shardRun({current: 2, total: 3}, ['b'], {metadata: {ciRunId: '43'}}),
        shardRun({current: 3, total: 3}, ['c'], {metadata: undefined}),
      ];

      expect(mergeRuns(shards, {...settings, allowPartial: true})).toStrictEqual({
        problems: [{
          kind: 'ciRunId-mismatch',
          message: 'Shards belong to different or missing ciRunIds (42, 43, none)',
          files: ['run-1-of-3.json', 'run-2-of-3.json', 'run-3-of-3.json'],
        }],
      });
    });
  });

  describe('groupShards', () => {
    it('should merge a complete group of shards into one run named after its CI run and pass other runs through', () => {
      const unsharded = shardRun(undefined, ['x'], {startedAt: 5000});
      const first = shardRun({current: 1, total: 2}, ['a']);
      const second = shardRun({current: 2, total: 2}, ['b']);

      const grouped = groupShards([unsharded, second, first]);

      expect(grouped).toStrictEqual({
        runs: [
          {
            id: 'performance-run-42-a1d0c6e8-shards-2',
            file: 'performance-run-42-a1d0c6e8-shards-2.json',
            startedAt: 1001,
            metadata: {ciRunId: '42', commit: 'commit-1-of-2'},
            entities: {a: entity('a'), b: entity('b')},
          },
          unsharded,
        ],
        excluded: [],
        members: new Map([['performance-run-42-a1d0c6e8-shards-2.json', ['run-1-of-2.json', 'run-2-of-2.json']]]),
      });
    });

    it('should exclude every record of an incomplete group with its own position', () => {
      const metadata = {ciRunId: '123'};
      const grouped = groupShards([
        shardRun({current: 1, total: 3}, ['a'], {metadata}),
        shardRun({current: 3, total: 3}, ['c'], {metadata}),
      ]);

      expect(grouped).toStrictEqual({
        runs: [],
        excluded: [
          {file: 'run-1-of-3.json', reason: 'Shard group 1/3 incomplete (ciRunId 123, 2 of 3 shards)'},
          {file: 'run-3-of-3.json', reason: 'Shard group 3/3 incomplete (ciRunId 123, 2 of 3 shards)'},
        ],
        members: new Map(),
      });
    });

    it('should exclude every record of a group with a duplicate shard', () => {
      const grouped = groupShards([
        shardRun({current: 1, total: 3}, ['a']),
        shardRun({current: 2, total: 3}, ['b']),
        shardRun({current: 2, total: 3}, ['b'], {file: 'rerun.json'}),
        shardRun({current: 3, total: 3}, ['c']),
      ]);

      expect(grouped.excluded).toStrictEqual(['rerun.json', 'run-1-of-3.json', 'run-2-of-3.json', 'run-3-of-3.json']
        .map(file => ({file, reason: 'Duplicate shard 2/3 of ciRunId 42'})));
      expect(grouped.runs).toStrictEqual([]);
    });

    it('should exclude a group measured under different conditions', () => {
      const grouped = groupShards([shardRun({current: 1, total: 2}, ['a'], {conditions: 'cpu 4x'}), shardRun({current: 2, total: 2}, ['b'])]);

      expect(grouped.excluded).toStrictEqual(['run-1-of-2.json', 'run-2-of-2.json']
        .map(file => ({file, reason: 'Shards of ciRunId 42 were measured under different conditions (cpu 4x, unthrottled)'})));
    });

    it('should exclude shard records without a ciRunId, which cannot be grouped', () => {
      const grouped = groupShards([
        shardRun({current: 1, total: 1}, ['a'], {metadata: {ciRunId: ''}}),
        shardRun({current: 1, total: 1}, ['a'], {file: 'other.json', metadata: undefined}),
      ]);

      expect(grouped).toStrictEqual({
        runs: [],
        excluded: [
          {file: 'other.json', reason: 'Shard record without ciRunId cannot be grouped'},
          {file: 'run-1-of-1.json', reason: 'Shard record without ciRunId cannot be grouped'},
        ],
        members: new Map(),
      });
    });

    it('should keep shards of a different ciRunId or amount of shards in their own group', () => {
      const grouped = groupShards([
        shardRun({current: 1, total: 1}, ['a']),
        shardRun({current: 1, total: 1}, ['a'], {file: 'next.json', startedAt: 3000, metadata: {ciRunId: '43'}}),
        shardRun({current: 1, total: 2}, ['a'], {file: 'split.json', startedAt: 2000}),
      ]);

      expect({files: grouped.runs.map(run => run.file), members: grouped.members, excluded: grouped.excluded}).toStrictEqual({
        files: ['performance-run-42-a1d0c6e8-shards-1.json', 'performance-run-43-17e62166-shards-1.json'],
        members: new Map([['performance-run-42-a1d0c6e8-shards-1.json', ['run-1-of-1.json']], ['performance-run-43-17e62166-shards-1.json', ['next.json']]]),
        excluded: [{file: 'split.json', reason: 'Shard group 1/2 incomplete (ciRunId 42, 1 of 2 shards)'}],
      });
    });
  });

  describe('mergedRunFile', () => {
    it('should replace characters of the ciRunId that could leave the history folder', () => {
      expect([mergedRunFile('42', 3), mergedRunFile('../a b/c', 2)]).toStrictEqual(['performance-run-42-a1d0c6e8-shards-3.json', 'performance-run-___a_b_c-7e6fd3cd-shards-2.json']);
    });

    it('should keep ciRunIds apart that sanitize to the same characters', () => {
      expect([mergedRunFile('a/b', 2), mergedRunFile('a_b', 2)]).toStrictEqual(['performance-run-a_b-a7e86136-shards-2.json', 'performance-run-a_b-dbf08e00-shards-2.json']);
    });
  });
});
