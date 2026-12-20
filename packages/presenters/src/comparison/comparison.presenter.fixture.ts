import {
  vi,
} from 'vitest';
import {
  type ComparisonPresenter,
} from './comparison.presenter';

export class ComparisonPresenterFixture {
  public getReport = vi.fn();

  /**
   * The fixture as the comparison presenter it stands in for, e.g. as the comparison of the Markdown summary
   */
  public get presenter(): ComparisonPresenter {
    return this as unknown as ComparisonPresenter;
  }
}
