import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  describeSignatureChange,
  diffSequences,
  diffSignature,
  maxListedEntries,
  pickBaselineSignature,
} from '.';

describe('Signature diff', () => {
  it('reports the entries the recent sequence added', () => {
    expect(diffSequences(['user/load'], ['user/load', 'user/loaded'])).toStrictEqual({
      changes: ['added'], added: ['user/loaded'], addedCount: 1, removed: [], removedCount: 0,
    });
  });

  it('reports the entries the recent sequence removed', () => {
    expect(diffSequences(['user/load', 'user/loaded'], ['user/loaded'])).toStrictEqual({
      changes: ['removed'], added: [], addedCount: 0, removed: ['user/load'], removedCount: 1,
    });
  });

  it('reports the same entries in another order as reordered', () => {
    expect(diffSequences(['user/load', 'user/loaded'], ['user/loaded', 'user/load'])).toStrictEqual({
      changes: ['reordered'], added: [], addedCount: 0, removed: [], removedCount: 0,
    });
  });

  it('reports no change for equal sequences', () => {
    expect(diffSequences(['user/load', 'user/loaded'], ['user/load', 'user/loaded']).changes).toStrictEqual([]);
  });

  it('counts a repeated entry once per extra occurrence', () => {
    expect(diffSequences(['user/load', 'user/loaded'], ['user/load', 'user/load', 'user/loaded', 'user/load'])).toStrictEqual({
      changes: ['added'], added: ['user/load', 'user/load'], addedCount: 2, removed: [], removedCount: 0,
    });
  });

  it('reports additions and removals together without a reorder', () => {
    expect(diffSequences(['a', 'b'], ['c', 'a']).changes).toStrictEqual(['added', 'removed']);
  });

  it('lists at most maxListedEntries entries but counts all of them', () => {
    const recent = Array.from({length: maxListedEntries + 5}, (_, index) => `action/${index}`);
    const diff = diffSequences([], recent);
    expect({listed: diff.added, count: diff.addedCount}).toStrictEqual({listed: recent.slice(0, maxListedEntries), count: maxListedEntries + 5});
  });

  it('reports a changed payload digest of an equal sequence', () => {
    expect(diffSignature({sequence: 'a,b', digest: 'old'}, {sequence: 'a,b', digest: 'new'}).changes).toStrictEqual(['payloadChanged']);
  });

  it('reports no payload change when the sequence changed as well', () => {
    expect(diffSignature({sequence: 'a,b', digest: 'old'}, {sequence: 'a,b,c', digest: 'new'}).changes).toStrictEqual(['added']);
  });

  it('reports no payload change when a digest is missing', () => {
    expect({
      baseline: diffSignature({sequence: 'a'}, {sequence: 'a', digest: 'new'}).changes,
      recent: diffSignature({sequence: 'a', digest: 'old'}, {sequence: 'a'}).changes,
    }).toStrictEqual({baseline: [], recent: []});
  });

  it('diffs the empty sequence as no entries', () => {
    expect(diffSignature({sequence: ''}, {sequence: 'a'}).added).toStrictEqual(['a']);
  });

  it('picks the most frequent signature of the baseline', () => {
    expect(pickBaselineSignature(['a', 'b', 'a', 'c'])).toBe('a');
  });

  it('picks the latest of equally frequent signatures', () => {
    expect({
      pair: pickBaselineSignature(['a', 'b']),
      tie: pickBaselineSignature(['b', 'a', 'a', 'b']),
    }).toStrictEqual({pair: 'b', tie: 'b'});
  });

  it('picks no signature without runs', () => {
    expect(pickBaselineSignature([])).toBeUndefined();
  });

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
