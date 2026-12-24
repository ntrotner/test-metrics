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

describe('pageDomainPlugin', () => {
  let mockClient: ChromiumCDPFixture;

  beforeEach(() => {
    mockClient = new ChromiumCDPFixture();
  });

  it('should enable the Page domain and resolve false on success', async () => {
    mockClient.send.mockImplementation((_method: string, callback: SendCallback) => {
      callback(false);
    });

    await expect(nativeChromiumPlugins.pageDomainPlugin(mockClient.client)).resolves.toBe(false);
    expect(mockClient.send.mock.calls[0]?.[0]).toBe('Page.enable');
  });

  it('should resolve true if enabling the Page domain fails', async () => {
    mockClient.send.mockImplementation((_method: string, callback: SendCallback) => {
      callback(true);
    });

    await expect(nativeChromiumPlugins.pageDomainPlugin(mockClient.client)).resolves.toBe(true);
  });
});
