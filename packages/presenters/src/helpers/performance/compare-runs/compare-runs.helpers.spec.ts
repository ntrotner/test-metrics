/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the metric names of the store actions observer */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  buildStepComparisons,
  collectEntities,
  compareRuns,
  compareSignatures,
} from './compare-runs.helpers';

const settings = {
  minBaselineRuns: 3, relativeThreshold: 0.1, zScoreThreshold: 2, comparedMetrics: undefined,
};

const stepKey = 'case|Load|0';

/**
 * Run with one step whose duration is constant and whose store actions are given
 *
 * @param id identifier of the run
 * @param signatures signature metrics of the step, none if undefined
 */
function run(id: string, signatures?: Record<string, string>): RunSummary {
  return {
    id,
    file: `${id}.json`,
    startedAt: 0,
    entities: {
      [stepKey]: {
        key: stepKey,
        kind: 'step',
        testId: 'case',
        testName: 'Profile',
        stepName: 'Load',
        order: 1,
        duration: 10,
        metrics: {
          entityDuration: {
            kind: 'cumulative', value: 10, lower: 10, upper: 10, median: 10, observations: 1,
          },
        },
        signatures,
      },
    },
  };
}

const actions = (sequence: string, digest = 'digest') => ({'storeActions:sequence': sequence, 'storeActions:payloadDigest': digest});

describe('Compare runs', () => {
  describe('compareSignatures', () => {
    it('should report an added action against the baseline', () => {
      const comparisons = compareSignatures([run('recent', actions('load,loadUser'))], [run('base', actions('load'))], settings);

      expect(comparisons).toStrictEqual([{
        entityKey: stepKey,
        entityName: 'Profile > Load',
        metric: 'storeActions:sequence',
        status: 'changed',
        changes: ['added'],
        added: ['loadUser'],
        addedCount: 1,
        removed: [],
        removedCount: 0,
      }]);
    });

    it('should report a payload change only for equal sequences with differing digests', () => {
      const comparisons = compareSignatures([run('recent', actions('load', 'new'))], [run('base', actions('load', 'old'))], settings);

      expect(comparisons.map(({status, changes}) => ({status, changes}))).toStrictEqual([{status: 'changed', changes: ['payloadChanged']}]);
    });

    it('should compare the mode of the recent runs against the mode of the baseline', () => {
      const comparisons = compareSignatures(
        [run('recent-1', actions('load,save')), run('recent-2', actions('save,load')), run('recent-3', actions('save,load'))],
        [run('base-1', actions('load,save')), run('base-2', actions('save,load', 'other')), run('base-3', actions('load,save'))],
        settings,
      );

      expect(comparisons.map(({status, changes}) => ({status, changes}))).toStrictEqual([{status: 'changed', changes: ['reordered']}]);
    });

    it('should report an unchanged signature without changes', () => {
      const comparisons = compareSignatures([run('recent', actions('load'))], [run('base', actions('load'))], settings);

      expect(comparisons.map(({status, changes}) => ({status, changes}))).toStrictEqual([{status: 'unchanged', changes: []}]);
    });

    it('should report a signature without a baseline as new and one without recent values as missing', () => {
      const added = compareSignatures([run('recent', actions('load'))], [run('base')], settings);
      const vanished = compareSignatures([run('recent')], [run('base', actions('load'))], settings);

      expect([...added, ...vanished].map(({status, changes}) => ({status, changes}))).toStrictEqual([
        {status: 'new', changes: []},
        {status: 'missing', changes: []},
      ]);
    });

    it('should skip an entity without signatures in any run', () => {
      expect(compareSignatures([run('recent')], [run('base')], settings)).toStrictEqual([]);
    });

    it('should skip an entity that vanished from the current run', () => {
      const current: RunSummary = {...run('recent'), entities: {}};

      expect(compareSignatures([current], [run('base', actions('load'))], settings)).toStrictEqual([]);
    });

    it('should only compare the signature metrics listed in the compared metrics', () => {
      const recent = [run('recent', actions('load,loadUser'))];
      const baseline = [run('base', actions('load'))];

      expect({
        excluded: compareSignatures(recent, baseline, {...settings, comparedMetrics: ['JSHeapUsedSize']}),
        included: compareSignatures(recent, baseline, {...settings, comparedMetrics: ['storeActions:sequence']}).length,
      }).toStrictEqual({excluded: [], included: 1});
    });
  });

  describe('buildStepComparisons', () => {
    it('should attach the signature changes to their step without changing its status', () => {
      const recent = [run('recent', actions('load,loadUser'))];
      const baseline = [run('base-1', actions('load')), run('base-2', actions('load')), run('base-3', actions('load'))];
      const entities = collectEntities([...baseline, ...recent]);
      const [step] = buildStepComparisons(entities, compareRuns(recent, baseline, settings), compareSignatures(recent, baseline, settings));

      expect({status: step?.status, signatureChanges: step?.signatureChanges}).toStrictEqual({
        status: 'unchanged',
        signatureChanges: [{
          metric: 'storeActions:sequence', status: 'changed', changes: ['added'], added: ['loadUser'], addedCount: 1, removed: [], removedCount: 0,
        }],
      });
    });

    it('should leave out unchanged signatures', () => {
      const recent = [run('recent', actions('load'))];
      const baseline = [run('base', actions('load'))];
      const [step] = buildStepComparisons(collectEntities([...baseline, ...recent]), compareRuns(recent, baseline, settings), compareSignatures(recent, baseline, settings));

      expect(step?.signatureChanges).toStrictEqual([]);
    });
  });
});
