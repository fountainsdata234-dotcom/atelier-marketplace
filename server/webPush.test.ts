import { describe, expect, it } from 'vitest';
import { isSupportedWebPushEndpoint } from './webPush.js';

describe('isSupportedWebPushEndpoint', () => {
  it('accepts known browser push-service hosts', () => {
    expect(isSupportedWebPushEndpoint('https://fcm.googleapis.com/fcm/send/subscription')).toBe(true);
    expect(isSupportedWebPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/subscription')).toBe(true);
    expect(isSupportedWebPushEndpoint('https://web.push.apple.com/subscription')).toBe(true);
    expect(isSupportedWebPushEndpoint('https://notify.notify.windows.com/subscription')).toBe(true);
  });

  it('rejects arbitrary or insecure endpoints', () => {
    expect(isSupportedWebPushEndpoint('http://fcm.googleapis.com/subscription')).toBe(false);
    expect(isSupportedWebPushEndpoint('https://fcm.googleapis.com.attacker.example/subscription')).toBe(false);
    expect(isSupportedWebPushEndpoint('https://localhost/subscription')).toBe(false);
    expect(isSupportedWebPushEndpoint('not-a-url')).toBe(false);
  });
});
