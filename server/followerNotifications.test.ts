import { describe, expect, it } from 'vitest';
import { createFollowerNotificationRecords } from './followerNotifications.js';

describe('createFollowerNotificationRecords', () => {
  it('creates one durable record per distinct follower without notifying the merchant', () => {
    const records = createFollowerNotificationRecords(
      ['merchant-1', 'follower-1', ' follower-2 ', 'follower-1', ''],
      'merchant-1',
      {
        title: 'New collection',
        body: 'A merchant shared a collection.',
        type: 'system',
        created_at: '2026-12-01T10:00:00.000Z',
        is_read: false,
        action_url: '/@atelier/collection/collection-1',
      },
    );

    expect(records.map(record => record.user_id)).toEqual(['follower-1', 'follower-2']);
    expect(records[0]).toMatchObject({
      title: 'New collection',
      type: 'system',
      is_read: false,
      action_url: '/@atelier/collection/collection-1',
    });
  });

  it('returns no records when the merchant has no followers', () => {
    expect(createFollowerNotificationRecords([], 'merchant-1', {
      title: 'New story',
      body: 'A merchant shared a story.',
      type: 'system',
      created_at: '2026-12-01T10:00:00.000Z',
      is_read: false,
      action_url: '/@atelier',
    })).toEqual([]);
  });
});
