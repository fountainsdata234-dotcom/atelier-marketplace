import { api } from './api';

function decodeVapidPublicKey(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const decoded = window.atob(base64);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
  return bytes;
}

export async function getWebPushSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration('/service-worker.js');
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function persistWebPushSubscription(subscription: PushSubscription): Promise<void> {
  const serialized = subscription.toJSON();
  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
    throw new Error('Your browser did not provide a complete push subscription. Please try again.');
  }
  await api.saveWebPushSubscription({
    endpoint: serialized.endpoint,
    keys: { p256dh: serialized.keys.p256dh, auth: serialized.keys.auth },
  });
}

export async function enableWebPushNotifications(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('This browser does not support phone notifications.');
  }

  const { publicKey } = await api.getWebPushVapidPublicKey();
  if (!publicKey) throw new Error('Phone notifications are not configured on this server yet.');

  const permission = Notification.permission === 'default'
    ? await Notification.requestPermission()
    : Notification.permission;
  if (permission !== 'granted') throw new Error('Allow notifications in your browser settings to receive phone alerts.');

  const registration = await navigator.serviceWorker.register('/service-worker.js');
  const subscription = await registration.pushManager.getSubscription()
    || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidPublicKey(publicKey),
    });
  await persistWebPushSubscription(subscription);
}

export async function disableWebPushNotifications(): Promise<void> {
  const subscription = await getWebPushSubscription();
  if (!subscription) return;
  await api.removeWebPushSubscription(subscription.endpoint);
  await subscription.unsubscribe();
}
