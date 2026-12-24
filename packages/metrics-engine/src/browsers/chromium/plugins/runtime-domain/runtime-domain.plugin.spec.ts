import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
  type SendCallback,
} from '../../chromium.client.fixture';
import {
  nativeChromiumPlugins,
} from '..';

describe('runtimeDomainPlugin', () => {
  let mockClient: ChromiumCDPFixture;

  beforeEach(() => {
    mockClient = new ChromiumCDPFixture();
  });

  it('should enable the Runtime domain and resolve false on success', async () => {
    mockClient.send.mockImplementation((_method: string, callback: SendCallback) => {
      callback(false);
    });

    await expect(nativeChromiumPlugins.runtimeDomainPlugin(mockClient.client)).resolves.toBe(false);
    expect(mockClient.send.mock.calls[0]?.[0]).toBe('Runtime.enable');
  });

  it('should resolve true if enabling the Runtime domain fails', async () => {
    mockClient.send.mockImplementation((_method: string, callback: SendCallback) => {
      callback(true);
    });

    await expect(nativeChromiumPlugins.runtimeDomainPlugin(mockClient.client)).resolves.toBe(true);
  });
});
