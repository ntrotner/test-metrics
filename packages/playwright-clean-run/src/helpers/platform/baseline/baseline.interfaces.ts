/**
 * What identifies the baseline of a test
 */
export type BaselineTest = {
  /**
   * `rootDir` of the config, which the spec file in the title path is relative to
   */
  rootDir: string;
  /**
   * Spec file, titles of the groups and title of the test
   */
  titlePath: readonly string[];
  projectName: string;
};
