import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  heapSnapshotJson,
} from '../../../fixtures';
import {
  countRetainedObjects,
  findRetentionViolations,
  formatRetentionViolations,
} from './retention-verdict.helpers';

describe('Retention verdict helpers', () => {
  it('should count objects and natives by their clean class name', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: 'Cart'},
      {name: 'Cart'},
      {name: '<div data-token="T0KEN">', type: 'native'},
      {name: '<div class="row">', type: 'native'},
      {name: 'T0KEN', type: 'string'},
      {name: 'onClick', type: 'closure'},
    ]))).toStrictEqual({classes: new Map([['Cart', 2], ['<div>', 2]]), detachedNodes: 0});
  });

  it('should skip the natives of the engine, but count an object with such a name', () => {
    const names = [
      'InternalNode',
      'PerformanceEventTiming',
      'PerformanceResourceTiming',
      'PerformanceLongAnimationFrameTiming',
      'PerformancePaintTiming',
      'LargestContentfulPaint',
      'InteractionContentfulPaint',
      'LayoutShift',
      'LayoutShiftAttribution',
    ];

    expect(countRetainedObjects(heapSnapshotJson([
      ...names.map(name => ({name, type: 'native', detached: true})),
      ...names.map(name => ({name})),
    ]))).toStrictEqual({classes: new Map(names.map(name => [name, 1])), detachedNodes: 0});
  });

  it('should skip a native rectangle that only the attribution of a layout shift holds', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: 'LayoutShiftAttribution', type: 'native'},
      {name: 'DOMRectReadOnly', type: 'native', heldBy: ['LayoutShiftAttribution']},
    ]))).toStrictEqual({classes: new Map(), detachedNodes: 0});
  });

  it.each([
    ['the page holds itself', [{name: 'DOMRectReadOnly', type: 'native'}]],
    ['the page holds next to the attribution', [
      {name: 'LayoutShiftAttribution', type: 'native'},
      {name: 'DOMRectReadOnly', type: 'native', heldBy: ['', 'LayoutShiftAttribution']},
    ]],
    ['is of a class of the page', [
      {name: 'LayoutShiftAttribution', type: 'native'},
      {name: 'DOMRectReadOnly', heldBy: ['LayoutShiftAttribution']},
    ]],
  ])('should count a rectangle that %s', (_, nodes) => {
    expect(countRetainedObjects(heapSnapshotJson(nodes))).toStrictEqual({classes: new Map([['DOMRectReadOnly', 1]]), detachedNodes: 0});
  });

  it('should count a native rectangle held by a page class named like the attribution', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: 'LayoutShiftAttribution'},
      {name: 'DOMRectReadOnly', type: 'native', heldBy: ['LayoutShiftAttribution']},
    ]))).toStrictEqual({classes: new Map([['LayoutShiftAttribution', 1], ['DOMRectReadOnly', 1]]), detachedNodes: 0});
  });

  it('should not print the name of a page class that looks like a C++ class', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: 'T0KEN::Cart'},
    ]))).toStrictEqual({classes: new Map([['[unreadable name]', 1]]), detachedNodes: 0});
  });

  it('should skip the C++ classes and V8 internals that pile up on a clean page', () => {
    const names = [
      'blink::UndoStep',
      'blink::SetCharacterDataCommand',
      'blink::InsertIntoTextNodeCommand',
      'blink::DeleteFromTextNodeCommand',
      'blink::HeapVectorBacking<cppgc::internal::BasicMember<blink::SimpleEditCommand, cppgc::internal::StrongMemberTag, cppgc::internal::DijkstraWriteBarrierPolicy>>',
      'blink::NetworkResourcesData::ResourceData',
      'blink::ComputedStyle',
      'system / WeakArrayList',
      'system / PropertyArray',
      'system / RegExpDataWrapper',
    ];

    expect(countRetainedObjects(heapSnapshotJson(names.map(name => ({name, type: 'native', detached: true}))))).toStrictEqual({classes: new Map(), detachedNodes: 0});
  });

  it('should count every other C++ class and V8 internal by its name', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: 'blink::AudioContext', type: 'native'},
      {name: 'blink::HeapVectorBacking<blink::Node>', type: 'native'},
      {name: 'system / ArrayBufferData', type: 'native'},
      {name: 'system / Context'},
      {name: '<div data-name="blink::UndoStep">', type: 'native', detached: true},
    ]))).toStrictEqual({
      classes: new Map([
        ['blink::AudioContext', 1], ['blink::HeapVectorBacking<blink::Node>', 1], ['system / ArrayBufferData', 1], ['system / Context', 1], ['<div>', 1],
      ]),
      detachedNodes: 1,
    });
  });

  it('should count the detached nodes of all tags together', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: '<div>', type: 'native', detached: true},
      {name: 'Detached <span class="a">', type: 'native'},
      {name: 'Text', type: 'native', detached: true},
      {name: '<div>', type: 'native'},
    ]))).toStrictEqual({classes: new Map([['<div>', 2], ['<span>', 1], ['Text', 1]]), detachedNodes: 3});
  });

  it('should not take a string for a detached node because of its text', () => {
    expect(countRetainedObjects(heapSnapshotJson([
      {name: 'Detached from server', type: 'string'},
    ]))).toStrictEqual({classes: new Map(), detachedNodes: 0});
  });

  it.each([
    ['unparsable', '"T0KEN" T0KEN'],
    ['truncated', heapSnapshotJson([{name: 'T0KEN'}]).slice(0, -5)],
    ['empty', ''],
    ['without nodes', JSON.stringify({token: 'T0KEN'})],
    ['without edges', heapSnapshotJson([{name: 'T0KEN'}]).replace('"edges"', '"T0KEN"')],
  ])('should not quote a snapshot that is %s', (_, json) => {
    let failure: unknown;
    try {
      countRetainedObjects(json);
    } catch (error) {
      failure = error;
    }

    expect(failure).toStrictEqual(new Error('heap snapshot is missing, truncated or not parsable'));
    expect(failure).not.toHaveProperty('cause');
  });

  it('should report a class that grows by at least one object per repetition', () => {
    expect(findRetentionViolations(
      {classes: new Map([['Passes', 3], ['Fails', 3], ['Shrinks', 30]]), detachedNodes: 0},
      {classes: new Map([['Passes', 12], ['Fails', 13], ['Shrinks', 3], ['New', 10]]), detachedNodes: 9},
      10,
    )).toStrictEqual([
      {
        kind: 'class', className: 'Fails', count: 13, growth: 10,
      },
      {
        kind: 'class', className: 'New', count: 10, growth: 10,
      },
    ]);
  });

  it('should pass a cache that replaces its entries', () => {
    const cache = () => countRetainedObjects(heapSnapshotJson(Array.from({length: 50}, () => ({name: 'Entry'}))));

    expect(findRetentionViolations(cache(), cache(), 10)).toStrictEqual([]);
  });

  it('should report detached nodes in total, although no tag reaches the limit', () => {
    const tags = ['<div>', '<span>', '<p>'];
    const after = countRetainedObjects(heapSnapshotJson(tags.map(name => ({name, type: 'native', detached: true}))));

    expect(findRetentionViolations({classes: new Map(), detachedNodes: 0}, after, 3)).toStrictEqual([{kind: 'detached', count: 3, growth: 3}]);
  });

  it('should list every violation, the largest growth first and then by name', () => {
    const names = Array.from({length: 30}, (_, index) => `Class${index + 10}`);
    const violations = findRetentionViolations(
      {classes: new Map(), detachedNodes: 0},
      {classes: new Map([...names.toReversed().map((name): [string, number] => [name, 5]), ['Zebra', 7]]), detachedNodes: 6},
      5,
    );

    expect(violations).toStrictEqual([
      {
        kind: 'class', className: 'Zebra', count: 7, growth: 7,
      },
      {kind: 'detached', count: 6, growth: 6},
      ...names.map(className => ({
        kind: 'class', className, count: 5, growth: 5,
      })),
    ]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('should reject %d repetitions', repetitions => {
    const nothing = {classes: new Map<string, number>(), detachedNodes: 0};

    expect(() => findRetentionViolations(nothing, nothing, repetitions)).toThrow(`repetitions must be a positive integer, got ${repetitions}`);
  });

  it('should format a line per violation and then both snapshots', () => {
    expect(formatRetentionViolations([
      {
        kind: 'class', className: '<div>', count: 42, growth: 20,
      },
      {kind: 'detached', count: 14, growth: 14},
      {
        kind: 'class', className: 'Cart', count: 11, growth: 10,
      },
    ], {repetitions: 6, snapshotPaths: ['/out/before.heapsnapshot', '/out/after.heapsnapshot']})).toBe([
      '<div>: 42 retained, +20 over 6 repetitions (+3.33 per repetition)',
      'detached DOM nodes: 14 retained, +14 over 6 repetitions (+2.33 per repetition)',
      'Cart: 11 retained, +10 over 6 repetitions (+1.67 per repetition)',
      'Snapshot before: /out/before.heapsnapshot',
      'Snapshot after: /out/after.heapsnapshot',
    ].join('\n'));
  });
});
