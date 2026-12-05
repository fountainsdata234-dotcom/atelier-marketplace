import { describe, expect, it } from 'vitest';
import {
  describeAdminActivity,
  formatAdminActivityTime,
  getActivityCategoryEventTypes,
  getAdminActivityDateRange,
  isActivityInCategory,
  sanitizeActivitySearch,
} from './adminActivityLog';

describe('admin activity log helpers', () => {
  it('explains who viewed which merchant post', () => {
    expect(describeAdminActivity({
      id: '1',
      occurredAt: '2026-12-04T20:00:00.000Z',
      eventType: 'listing_viewed',
      summary: 'Listing viewed.',
      actorName: 'Ama Mensah',
      actorRole: 'buyer',
      targetName: 'Kofi Tailoring',
      targetRole: 'tailor',
      listingTitle: 'Blue kente set',
    })).toBe('Ama Mensah (buyer) viewed “Blue kente set” by Kofi Tailoring (tailor).');
  });

  it('filters known activity categories and sanitizes log searches', () => {
    expect(isActivityInCategory('whatsapp_contact_clicked', 'contacts')).toBe(true);
    expect(isActivityInCategory('listing_viewed', 'contacts')).toBe(false);
    expect(getActivityCategoryEventTypes('all')).toBeNull();
    expect(sanitizeActivitySearch('  Ama, @Kofi (post)  ')).toBe('Ama @Kofi post');
  });

  it('builds explicit, exclusive month and custom date ranges', () => {
    const now = new Date('2026-03-05T12:00:00.000Z');
    const month = getAdminActivityDateRange('month', { month: '2026-02' }, now);
    expect(new Date(month.endAt).getTime() - new Date(month.startAt).getTime()).toBe(28 * 24 * 60 * 60 * 1000);

    const custom = getAdminActivityDateRange('custom', { from: '2026-02-01', through: '2026-02-03' }, now);
    expect(new Date(custom.endAt).getTime() - new Date(custom.startAt).getTime()).toBe(3 * 24 * 60 * 60 * 1000);
    expect(() => getAdminActivityDateRange('custom', { from: '2026-02-04', through: '2026-02-03' }, now)).toThrow();
  });

  it('caps current-month filters and older months at the retained activity window', () => {
    const now = new Date('2026-04-15T12:00:00.000Z');
    const currentMonth = getAdminActivityDateRange('month', { month: '2026-04' }, now);
    expect(currentMonth.endAt).toBe(now.toISOString());

    const retainedMonth = getAdminActivityDateRange('month', { month: '2026-01' }, now);
    expect(retainedMonth.startAt).toBe(new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString());
  });

  it('shows local time and its UTC equivalent', () => {
    const result = formatAdminActivityTime('2026-12-04T20:00:00.000Z');
    expect(result.utc).toBe('UTC: 2026-12-04T20:00:00.000Z');
    expect(result.local).not.toBe('Time unavailable');
    expect(result.timeZone).toBeTruthy();
  });
});
