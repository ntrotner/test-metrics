import {
  type ReportedTestStep,
} from '../../../types/reporter.interfaces';

export class TestStepFixture implements ReportedTestStep {
  public startTime = new Date(0);

  constructor(public category: string, public title: string, public parent?: ReportedTestStep, private readonly path: string[] = [title]) {}

  public titlePath() {
    return this.path;
  }
}
