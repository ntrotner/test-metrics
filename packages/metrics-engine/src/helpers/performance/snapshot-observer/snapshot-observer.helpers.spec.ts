import type CDP from 'chrome-remote-interface';
import {
  type Metric,
} from '@test-metrics/core';
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../../browsers/chromium/chromium.client.fixture';
import {
  SnapshotObserver,
} from '.';

class CountingSnapshotObserverFixture extends SnapshotObserver {
  public readonly name = 'counting';
  public readonly plugins = [];
  private snapshots = 0;

  protected async measure(accumulator: Metric, _client: CDP.Client): Promise<void> {
    this.snapshots++;
    accumulator['snapshots'] = this.snapshots;
  }
}

describe('snapshot observer helpers', () => {
  it('should take one snapshot in every hook', async () => {
    const observer = new CountingSnapshotObserverFixture();
    const {client} = new ChromiumCDPFixture();
    const accumulators: Metric[] = [{}, {}, {}];

    await observer.onStart(accumulators[0]!, client);
    await observer.onSampling(accumulators[1]!, client);
    await observer.onStop(accumulators[2]!, client);

    expect(accumulators).toStrictEqual([{snapshots: 1}, {snapshots: 2}, {snapshots: 3}]);
  });
});
