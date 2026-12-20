import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../../browsers/chromium/chromium.client.fixture';
import {
  registerRequestSource,
  requestSourceOf,
} from './request-source.helpers';

describe('Request source', () => {
  it('should return the source registered for a client', () => {
    const {client} = new ChromiumCDPFixture();
    const source = {requests: []};

    registerRequestSource(client, source);

    expect(requestSourceOf(client)).toBe(source);
  });

  it('should replace the source of a client on a second registration', () => {
    const {client} = new ChromiumCDPFixture();
    const latest = {requests: []};

    registerRequestSource(client, {requests: []});
    registerRequestSource(client, latest);

    expect(requestSourceOf(client)).toBe(latest);
  });

  it('should return nothing for a client without a source', () => {
    expect(requestSourceOf(new ChromiumCDPFixture().client)).toBeUndefined();
  });
});
