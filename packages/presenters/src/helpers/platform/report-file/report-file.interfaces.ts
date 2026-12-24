/**
 * A report a presenter renders once, when it is closed
 */
export type ReportFileOptions = {
  filePath: string;

  /**
   * What the report is, in the log line of a failed write, e.g. `JUnit report`
   */
  description: string;

  /**
   * Text of the report, called once
   */
  render: () => Promise<string> | string;

  /**
   * Create the folder of the report if it is missing
   */
  createDirectory: boolean;

  /**
   * Called with the text once it is written, e.g. to append it to the job summary
   */
  afterWrite?: ((text: string) => Promise<void>) | undefined;
};
