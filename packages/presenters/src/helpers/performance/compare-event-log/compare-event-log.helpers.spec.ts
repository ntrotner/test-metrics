import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type EventLogSummary,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  compareEventLogs,
  describeSequenceChange,
} from '.';

const entityKey = 'case|open page|0';

/**
 * Run whose step `open page` has the given event log, or none
 *
 * @param id id and file name of the run
 * @param eventLog event log of the step
 */
function runWith(id: string, eventLog?: EventLogSummary): RunSummary {
  return {
    id,
    file: `${id}.json`,
    startedAt: 0,
    entities: {
      [entityKey]: {
        key: entityKey,
        kind: 'step',
        testId: 'case',
        testName: 'suite > test',
        stepName: 'open page',
        order: 1,
        duration: 10,
        metrics: {},
        ...(eventLog === undefined ? {} : {eventLog}),
      },
    },
  };
}

describe('compareEventLogs', () => {
  it('compares against the most frequent baseline signature', () => {
    const baseline = [runWith('a', {signature: 'x', file: 'x-a.json'}), runWith('b', {signature: 'y'}), runWith('c', {signature: 'x', file: 'x-c.json'})];

    expect(compareEventLogs(entityKey, runWith('current', {signature: 'y', file: 'y.json'}), baseline)).toStrictEqual({
      status: 'sequence-changed', current: 'y', baseline: 'x', currentFile: 'y.json', baselineFile: 'x-c.json',
    });
  });

  it('breaks a tie of baseline signatures towards the newest run', () => {
    const baseline = [runWith('a', {signature: 'x'}), runWith('b', {signature: 'y'}), runWith('c', {signature: 'y'}), runWith('d', {signature: 'x'})];

    expect(compareEventLogs(entityKey, runWith('current', {signature: 'y'}), baseline)).toStrictEqual({
      status: 'sequence-changed', current: 'y', baseline: 'x',
    });
  });

  it('reports an unchanged sequence', () => {
    expect(compareEventLogs(entityKey, runWith('current', {signature: 'x'}), [runWith('a', {signature: 'x', file: 'a.json'})])).toStrictEqual({
      status: 'sequence-unchanged', current: 'x', baseline: 'x', baselineFile: 'a.json',
    });
  });

  it('has no entry without a baseline signature', () => {
    expect(compareEventLogs(entityKey, runWith('current', {signature: 'x'}), [runWith('a'), runWith('b')])).toBeUndefined();
  });

  it('has no entry without a current signature', () => {
    expect(compareEventLogs(entityKey, runWith('current'), [runWith('a', {signature: 'x'})])).toBeUndefined();
  });

  it('describes a change by its first divergence, or by both signatures without one', () => {
    expect([
      describeSequenceChange({
        status: 'sequence-changed', current: 'b', baseline: 'a', firstDivergence: {
          index: 0, baselineLength: 0, currentLength: 0, description: '#1: first',
        },
      }),
      describeSequenceChange({status: 'sequence-changed', current: 'b', baseline: 'a'}),
    ]).toStrictEqual(['#1: first', 'signature b differs from the baseline a, the event log files could not be compared']);
  });
});
