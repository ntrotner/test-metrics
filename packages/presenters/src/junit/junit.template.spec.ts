import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type JunitCase,
} from '../helpers/performance/junit-cases';
import {
  renderJunit,
} from './junit.template';

const testcase = (overrides: Partial<JunitCase> = {}): JunitCase => ({
  classname: 'Profile',
  name: 'Profile',
  time: 1.5,
  isTest: true,
  properties: [],
  failures: [],
  systemOut: [],
  ...overrides,
});

describe('renderJunit', () => {
  it('renders one suite whose time sums the tests and whose failures count the failing testcases', () => {
    const xml = renderJunit({
      title: 'Performance report',
      cases: [
        testcase({
          time: 0.1,
          properties: [{name: 'duration', value: '100'}, {name: 'JSHeapUsedSize', value: '2048'}],
          failures: [{message: 'first', type: 'BudgetViolation'}, {message: 'second', type: 'BudgetViolation'}],
          systemOut: ['duration: 100 ms', 'JSHeapUsedSize: 2.0 kB'],
        }),
        testcase({name: 'Open', time: 0.05, isTest: false}),
        testcase({classname: 'Load', name: 'Load', time: 0.2}),
      ],
    });

    expect(xml).toBe([
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuites name="Performance report" tests="3" failures="1" errors="0" skipped="0" time="0.3">',
      '  <testsuite name="Performance report" tests="3" failures="1" errors="0" skipped="0" time="0.3">',
      '    <testcase classname="Profile" name="Profile" time="0.1">',
      '      <properties>',
      '        <property name="duration" value="100"/>',
      '        <property name="JSHeapUsedSize" value="2048"/>',
      '      </properties>',
      '      <failure message="first" type="BudgetViolation">first</failure>',
      '      <failure message="second" type="BudgetViolation">second</failure>',
      '      <system-out>duration: 100 ms',
      'JSHeapUsedSize: 2.0 kB</system-out>',
      '    </testcase>',
      '    <testcase classname="Profile" name="Open" time="0.05"/>',
      '    <testcase classname="Load" name="Load" time="0.2"/>',
      '  </testsuite>',
      '</testsuites>',
      '',
    ].join('\n'));
  });

  it('escapes attributes and text and drops characters XML cannot hold', () => {
    const xml = renderJunit({
      title: 'A & "B"',
      cases: [testcase({
        classname: '<T>\n',
        name: 'it\'s\u0000',
        properties: [{name: 'a"b', value: '1\t2'}],
        failures: [{message: 'x < y\ny > z', type: 'BudgetViolation'}],
        systemOut: ['a & b', 'c\u0001'],
      })],
    });

    expect(xml.split('\n').slice(1, 11)).toStrictEqual([
      '<testsuites name="A &amp; &quot;B&quot;" tests="1" failures="1" errors="0" skipped="0" time="1.5">',
      '  <testsuite name="A &amp; &quot;B&quot;" tests="1" failures="1" errors="0" skipped="0" time="1.5">',
      '    <testcase classname="&lt;T&gt;&#10;" name="it&apos;s" time="1.5">',
      '      <properties>',
      '        <property name="a&quot;b" value="1&#9;2"/>',
      '      </properties>',
      '      <failure message="x &lt; y&#10;y &gt; z" type="BudgetViolation">x &lt; y',
      'y &gt; z</failure>',
      '      <system-out>a &amp; b',
      'c</system-out>',
    ]);
  });

  it('rounds the times of testcases and suite to milliseconds', () => {
    const xml = renderJunit({title: 'Rounded', cases: [testcase({time: 0.123_456}), testcase({classname: 'Load', name: 'Load', time: 0.000_444})]});

    expect(xml.split('\n').slice(1, 5)).toStrictEqual([
      '<testsuites name="Rounded" tests="2" failures="0" errors="0" skipped="0" time="0.124">',
      '  <testsuite name="Rounded" tests="2" failures="0" errors="0" skipped="0" time="0.124">',
      '    <testcase classname="Profile" name="Profile" time="0.123"/>',
      '    <testcase classname="Load" name="Load" time="0"/>',
    ]);
  });

  it('renders an empty suite without testcases', () => {
    expect(renderJunit({title: 'Empty', cases: []})).toBe([
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuites name="Empty" tests="0" failures="0" errors="0" skipped="0" time="0">',
      '  <testsuite name="Empty" tests="0" failures="0" errors="0" skipped="0" time="0">',
      '  </testsuite>',
      '</testsuites>',
      '',
    ].join('\n'));
  });
});
