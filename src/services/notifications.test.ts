import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '../types';
import { storageService } from './storage';

function createMemoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => { values.clear(); },
  };
}

describe('notification dismissal persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a dismissed notification read after stale server data is merged, but allows new events', () => {
    const oldNotification: AppNotification = {
      id: 'notification-old',
      userId: 'user-1',
      title: 'New like',
      body: 'Someone liked your post.',
      type: 'like',
      createdAt: '2026-12-01T10:00:00.000Z',
      isRead: false,
    };
    const newNotification: AppNotification = {
      ...oldNotification,
      id: 'notification-new',
      title: 'New message',
      type: 'message',
      createdAt: '2026-12-01T10:01:00.000Z',
    };

    storageService.mergeNotifications([oldNotification]);
    storageService.markNotificationRead('user-1', oldNotification.id);
    storageService.mergeNotifications([oldNotification, newNotification]);

    const notifications = storageService.getNotifications('user-1');
    expect(notifications.find(item => item.id === oldNotification.id)?.isRead).toBe(true);
    expect(notifications.find(item => item.id === newNotification.id)?.isRead).toBe(false);
  });
});
