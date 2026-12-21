import {
  type JunitCase,
} from '../helpers/performance/junit-cases';
import {
  escapeXml,
  escapeXmlAttribute,
} from '../helpers/platform/escape-xml';
import {
  junitIndent,
  timePrecision,
} from './junit.consts';
import {
  type JunitReport,
} from './junit.interfaces';

/**
 * Attributes of an element, each value escaped
 *
 * @param attributes pairs of attribute name and value, in the order they are written
 */
function renderAttributes(attributes: Array<[string, string | number]>): string {
  return attributes.map(([name, value]) => ` ${name}="${escapeXmlAttribute(String(value))}"`).join('');
}

/**
 * Lines of a testcase: properties, failures and system-out, each element only if it has content
 *
 * @param testcase testcase to render
 * @param depth indentation level of the testcase
 */
function renderCase(testcase: JunitCase, depth: number): string[] {
  const indent = junitIndent.repeat(depth);
  const inner = junitIndent.repeat(depth + 1);
  const open = `${indent}<testcase${renderAttributes([['classname', testcase.classname], ['name', testcase.name], ['time', Number(testcase.time.toFixed(timePrecision))]])}`;
  const children = [
    ...(testcase.properties.length > 0
      ? [
        `${inner}<properties>`,
        ...testcase.properties.map(({name, value}) => `${inner}${junitIndent}<property${renderAttributes([['name', name], ['value', value]])}/>`),
        `${inner}</properties>`,
      ]
      : []),
    ...testcase.failures.map(({message, type}) => `${inner}<failure${renderAttributes([['message', message], ['type', type]])}>${escapeXml(message)}</failure>`),
    ...(testcase.systemOut.length > 0 ? [`${inner}<system-out>${escapeXml(testcase.systemOut.join('\n'))}</system-out>`] : []),
  ];
  return children.length > 0 ? [`${open}>`, ...children, `${indent}</testcase>`] : [`${open}/>`];
}

/**
 * JUnit XML of a run: one suite of testcases, whose time sums the tests only, as steps run within their test
 *
 * @param report name and testcases of the run
 */
export function renderJunit(report: JunitReport): string {
  let time = 0;
  for (const testcase of report.cases) {
    time += testcase.isTest ? testcase.time : 0;
  }

  const totals = renderAttributes([
    ['name', report.title],
    ['tests', report.cases.length],
    ['failures', report.cases.filter(testcase => testcase.failures.length > 0).length],
    ['errors', 0],
    ['skipped', 0],
    ['time', Number(time.toFixed(timePrecision))],
  ]);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites${totals}>`,
    `${junitIndent}<testsuite${totals}>`,
    ...report.cases.flatMap(testcase => renderCase(testcase, 2)),
    `${junitIndent}</testsuite>`,
    '</testsuites>',
    '',
  ].join('\n');
}
