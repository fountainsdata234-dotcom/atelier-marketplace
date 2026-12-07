import webPush from 'web-push';

export interface WebPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

const publicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() || '';
const privateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim() || '';
const subject = process.env.WEB_PUSH_VAPID_SUBJECT?.trim() || '';

const webPushConfigured = Boolean(publicKey && privateKey && subject);

if (webPushConfigured) {
  webPush.setVapidDetails(subject, publicKey, privateKey);
}

export function getWebPushPublicKey(): string | null {
  return webPushConfigured ? publicKey : null;
}

export function isWebPushConfigured(): boolean {
  return webPushConfigured;
}

export function isSupportedWebPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
    const hostname = url.hostname.toLowerCase();
    return hostname === 'fcm.googleapis.com'
      || hostname === 'push.services.mozilla.com'
      || hostname.endsWith('.push.services.mozilla.com')
      || hostname === 'web.push.apple.com'
      || hostname.endsWith('.push.apple.com')
      || hostname.endsWith('.notify.windows.com');
  } catch {
    return false;
  }
}

export function sendWebPushNotification(subscription: WebPushSubscription, payload: string): Promise<unknown> {
  if (!webPushConfigured) throw new Error('Web Push VAPID settings are not configured.');
  return webPush.sendNotification(subscription, payload, { TTL: 2_419_200, urgency: 'normal' });
}
