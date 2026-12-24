import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  diffSequences,
  diffSignature,
  findFirstDivergence,
  maxListedEntries,
  pickBaselineSignature,
  pickSignature,
  summarizeSignatures,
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

  it('reports hashed sequences only as changed, without splitting the hash', () => {
    const metric = {file: 'eventLogFile'};
    expect([diffSignature({sequence: 'a'}, {sequence: 'b'}, metric), diffSignature({sequence: 'a'}, {sequence: 'a'}, metric)]).toStrictEqual([
      {
        changes: ['sequenceChanged'], added: [], addedCount: 0, removed: [], removedCount: 0,
      },
      {
        changes: [], added: [], addedCount: 0, removed: [], removedCount: 0,
      },
    ]);
  });

  it('finds the first swapped, added and removed entry', () => {
    expect([
      findFirstDivergence(['a', 'b'], ['b', 'a']),
      findFirstDivergence(['a'], ['a', 'b']),
      findFirstDivergence(['a', 'b'], ['a']),
    ]).toStrictEqual([
      {
        index: 0, baseline: 'a', recent: 'b', baselineLength: 2, recentLength: 2,
      },
      {
        index: 1, baseline: undefined, recent: 'b', baselineLength: 1, recentLength: 2,
      },
      {
        index: 1, baseline: 'b', recent: undefined, baselineLength: 2, recentLength: 1,
      },
    ]);
  });

  it('finds no divergence in equal or empty sequences', () => {
    expect([findFirstDivergence(['a'], ['a']), findFirstDivergence([], [])]).toStrictEqual([undefined, undefined]);
  });

  it('picks the latest file of the summaries with the picked sequence', () => {
    expect(pickSignature([
      {eventLogSignature: 'a', eventLogFile: '1.json'},
      {eventLogSignature: 'a', eventLogFile: '2.json'},
      undefined,
      {eventLogSignature: 'b', eventLogFile: '3.json'},
    ], 'eventLogSignature', {file: 'eventLogFile'})).toStrictEqual({sequence: 'a', digest: undefined, file: '2.json'});
  });

  it('never pairs the latest signature with the file of an earlier measurement', () => {
    expect(summarizeSignatures([
      {time: 2, target: 'page', metric: {eventLogSignature: 'empty'}},
      {time: 1, target: 'page', metric: {eventLogSignature: 'older', eventLogFile: '1.json'}},
    ])).toStrictEqual({eventLogSignature: 'empty'});
  });
});
