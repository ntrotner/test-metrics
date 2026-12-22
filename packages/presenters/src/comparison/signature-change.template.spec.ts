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
});
