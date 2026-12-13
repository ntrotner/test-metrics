import fs from 'node:fs';
import {committedBaselineDir, historyDir, recordBaseline} from '../performance-options.budget-failure';

// Compare every run against the committed baseline only, never against the runs before it
export default function globalSetup() {
  if (recordBaseline) {
    return;
  }

  fs.rmSync(historyDir, {recursive: true, force: true});
  fs.cpSync(committedBaselineDir, historyDir, {recursive: true});
}
