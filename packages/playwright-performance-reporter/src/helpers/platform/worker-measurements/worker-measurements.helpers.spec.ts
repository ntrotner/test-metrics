import {
  Buffer,
} from 'node:buffer';
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  parseWorkerMeasurements,
} from '.';

describe('parseWorkerMeasurements', () => {
  it('should parse a list of chunks', () => {
    expect(parseWorkerMeasurements(Buffer.from('[{"case":{}}]'))).toStrictEqual({chunks: [{case: {}}]});
  });

  it('should reject a body that is no json', () => {
    const parsed = parseWorkerMeasurements(Buffer.from('{'));

    expect(parsed).not.toHaveProperty('chunks');
    expect(JSON.stringify(parsed)).toMatch(/^{"error":"SyntaxError: /);
  });

  it('should reject json that is no list of chunks', () => {
    expect(parseWorkerMeasurements(Buffer.from('[1]'))).toStrictEqual({error: 'Not a list of chunks'});
  });
});
