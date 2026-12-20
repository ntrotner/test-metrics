import {
  vi,
} from 'vitest';
import {
  type ReportedTestCase,
} from '../../../types/reporter.interfaces';

export class TestCaseFixture implements ReportedTestCase {
  public repeatEachIndex = 0;
  public parent = {project: vi.fn()};

  constructor(public id: string, private readonly path: string[]) {}

  public titlePath() {
    return this.path;
  }
}
