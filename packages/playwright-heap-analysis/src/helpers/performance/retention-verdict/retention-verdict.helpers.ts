import {
  forEachRetainedHeapNode,
  type HeapHolder,
} from '@test-metrics/core';
import {
  cleanClassName,
} from '../class-name';
import {
  countedTypes,
  detachedNodesName,
  excludedNatives,
  excludedNativesByHolder,
  growthDecimals,
  unreadableSnapshotMessage,
} from './retention-verdict.consts';
import {
  type RetainedObjects,
  type RetentionContext,
  type RetentionViolation,
} from './retention-verdict.interfaces';

/**
 * Whether the browser made an object for itself, so that it says nothing about the page
 *
 * @param object class and type of the object
 * @param onlyHolder the only object that holds it, `undefined` if there are several
 */
function isEngineObject({type, className}: HeapHolder, onlyHolder: HeapHolder | undefined): boolean {
  if (type !== 'native') {
    return false;
  }

  return excludedNatives.has(className)
    || (onlyHolder?.type === 'native' && excludedNativesByHolder.get(className) === onlyHolder.className);
}

/**
 * Count what a heap snapshot retains, by names that are safe to print
 *
 * @param json content of a `.heapsnapshot` file
 */
export function countRetainedObjects(json: string): RetainedObjects {
  const classes = new Map<string, number>();
  let detachedNodes = 0;
  try {
    forEachRetainedHeapNode(json, (node, type, onlyHolder) => {
      // Also keeps strings out of the detached nodes: the name of a string is its text, which may start like one of them
      if (!countedTypes.has(type) || isEngineObject({type, className: node.className}, onlyHolder)) {
        return;
      }

      if (node.detached) {
        detachedNodes++;
      }

      const className = cleanClassName(node.className, type);
      classes.set(className, (classes.get(className) ?? 0) + 1);
    });
  } catch {
    // Neither logged nor kept as the cause: the message of JSON.parse quotes the snapshot, which holds data of the page
    throw new Error(unreadableSnapshotMessage);
  }

  return {classes, detachedNodes};
}

/**
 * Reject an amount of repetitions that would make the comparison pass or fail for no reason, e.g. `NaN`, which nothing reaches
 *
 * @param repetitions how often the flow runs between the snapshots
 */
export function checkRepetitions(repetitions: number): void {
  if (!Number.isSafeInteger(repetitions) || repetitions < 1) {
    throw new RangeError(`repetitions must be a positive integer, got ${repetitions}`);
  }
}

/**
 * What a violation is called in the message
 *
 * @param violation class or detached nodes that grew
 */
function violationName(violation: RetentionViolation): string {
  return violation.kind === 'class' ? violation.className : detachedNodesName;
}

/**
 * Everything that grew by at least one object per repetition, the largest growth first
 *
 * @param before counts of the snapshot before the repetitions
 * @param after counts of the snapshot after them
 * @param repetitions how often the flow ran in between
 */
export function findRetentionViolations(before: RetainedObjects, after: RetainedObjects, repetitions: number): RetentionViolation[] {
  checkRepetitions(repetitions);

  const violations: RetentionViolation[] = [...after.classes].map(([className, count]) => ({
    kind: 'class', className, count, growth: count - (before.classes.get(className) ?? 0),
  }));
  violations.push({kind: 'detached', count: after.detachedNodes, growth: after.detachedNodes - before.detachedNodes});

  return violations
    .filter(({growth}) => growth >= repetitions)
    .toSorted((a, b) => b.growth - a.growth || violationName(a).localeCompare(violationName(b), 'en'));
}

/**
 * Message of a failed check: a line per violation and the snapshots to look into
 *
 * @param violations what grew, in the order to print
 * @param context repetitions behind the growth and the paths of both snapshots
 */
export function formatRetentionViolations(violations: RetentionViolation[], {repetitions, snapshotPaths: [before, after]}: RetentionContext): string {
  return [
    ...violations.map(violation => {
      const perRepetition = Number((violation.growth / repetitions).toFixed(growthDecimals));
      return `${violationName(violation)}: ${violation.count} retained, +${violation.growth} over ${repetitions} repetitions (+${perRepetition} per repetition)`;
    }),
    `Snapshot before: ${before}`,
    `Snapshot after: ${after}`,
  ].join('\n');
}
