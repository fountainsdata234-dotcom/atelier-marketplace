export interface FollowerNotificationRecord {
  user_id: string;
  title: string;
  body: string;
  type: 'system';
  created_at: string;
  is_read: false;
  action_url: string;
}

export function createFollowerNotificationRecords(
  followerIds: string[],
  merchantId: string,
  notification: Omit<FollowerNotificationRecord, 'user_id'>,
): Array<FollowerNotificationRecord & Record<string, unknown>> {
  return [...new Set(followerIds.map(id => id.trim()).filter(id => id && id !== merchantId))]
    .map(user_id => ({ user_id, ...notification }));
}
