import {
  vi,
} from 'vitest';
import {
  type HistoryStore,
} from './history-store.interfaces';

export class HistoryStoreFixture {
  public pull = vi.fn<HistoryStore['pull']>(async () => {});
  public push = vi.fn<HistoryStore['push']>(async () => {});

  /**
   * The fixture as the history store option of the comparison presenter
   */
  public get store(): HistoryStore {
    return this;
  }
}
