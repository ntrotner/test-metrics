import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  describeSignatureChange,
} from './signature-change.template';

describe('Signature change template', () => {
  it('describes a changed signature by its label, the listed entries and their true counts', () => {
    expect(describeSignatureChange({
      metric: 'storeActions:sequence', status: 'changed', changes: ['added', 'removed'], added: ['loadUser'], addedCount: 1, removed: ['a', 'b'], removedCount: 3,
    }))
      .toBe('Store actions: added loadUser (+1), removed a, b, … (-3)');
  });

  it('describes a reorder, a payload change, a new and a missing signature', () => {
    const unchanged = {
      added: [], addedCount: 0, removed: [], removedCount: 0,
    };

    expect([
      describeSignatureChange({
        metric: 'storeActions:sequence', status: 'changed', changes: ['reordered'], ...unchanged,
      }),
      describeSignatureChange({
        metric: 'storeActions:sequence', status: 'changed', changes: ['payloadChanged'], ...unchanged,
      }),
      describeSignatureChange({
        metric: 'storeActions:sequence', status: 'new', changes: [], ...unchanged,
      }),
      describeSignatureChange({
        metric: 'other:sequence', status: 'missing', changes: [], ...unchanged,
      }),
    ]).toStrictEqual(['Store actions: reordered', 'Store actions: payload changed', 'Store actions: new', 'other:sequence: missing']);
  });

  it('describes a changed event log by its first divergent event, numbered from 1', () => {
    const eventLog: Parameters<typeof describeSignatureChange>[0] = {
      metric: 'eventLogSignature', status: 'changed', changes: [], added: [], addedCount: 0, removed: [], removedCount: 0,
    };

    expect([
      describeSignatureChange({
        ...eventLog,
        changes: ['reordered'],
        firstDivergence: {
          index: 0, baseline: 'console "log:a"', recent: 'error "Error: b"', baselineLength: 2, recentLength: 2,
        },
      }),
      describeSignatureChange({
        ...eventLog, changes: ['removed'], removed: ['console "log:a"'], removedCount: 1, firstDivergence: {
          index: 1, baseline: 'console "log:a"', baselineLength: 2, recentLength: 1,
        },
      }),
      describeSignatureChange({...eventLog, changes: ['sequenceChanged']}),
    ]).toStrictEqual([
      'Event log: event 1 differs, baseline console "log:a", current error "Error: b" (reordered)',
      'Event log: event 2 differs, baseline console "log:a", current (end of log) (+0, -1)',
      'Event log: sequence changed, its entries could not be compared',
    ]);
  });
});
