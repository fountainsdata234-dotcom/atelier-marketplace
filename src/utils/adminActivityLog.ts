import type { AdminActivityLogEntry } from '../types.js';

export type AdminActivityCategory =
  | 'all'
  | 'views'
  | 'posts'
  | 'contacts'
  | 'collections'
  | 'reviews'
  | 'accounts'
  | 'payments';

export type AdminActivityPeriod =
  | '24h'
  | '7d'
  | '30d'
  | '90d'
  | 'this-month'
  | 'month'
  | 'custom';

const CATEGORY_EVENT_TYPES: Record<Exclude<AdminActivityCategory, 'all'>, string[]> = {
  views: ['listing_viewed', 'listing_impression', 'search_impression', 'seller_profile_viewed', 'story_viewed'],
  posts: [
    'listing_created', 'listing_updated', 'listing_deleted', 'listing_title_renamed',
    'listing_liked', 'listing_unliked', 'listing_saved', 'listing_unsaved', 'listing_shared',
    'listing_enquiry', 'listing_hidden', 'listing_approved', 'listing_rejected',
    'listing_suspended', 'listing_restored', 'listing_featured', 'listing_unfeatured',
    'search_click', 'search_save', 'search_enquiry',
  ],
  contacts: ['whatsapp_contact_clicked', 'message_sent', 'fabric_request_created'],
  collections: [
    'collection_created', 'collection_deleted', 'collection_slots_checkout_started',
    'collection_slots_payment_successful', 'story_created', 'story_viewed', 'story_liked',
    'story_unliked', 'story_upload_discarded', 'story_deleted', 'story_expired_cleanup',
  ],
  reviews: [
    'review_submitted', 'review_response_posted', 'review_reported', 'review_appeal_submitted',
    'review_approved', 'review_rejected', 'review_removed', 'review_appeal_approved',
    'review_appeal_rejected', 'review_report_reviewed', 'review_report_dismissed',
    'listing_reported', 'listing_report_reviewed', 'listing_report_dismissed',
  ],
  accounts: [
    'account_created', 'account_deleted', 'account_blocked', 'account_unblocked',
    'profile_updated', 'admin_profile_updated', 'admin_access_granted', 'admin_access_removed',
    'admin_broadcast_sent', 'seller_deleted', 'seller_followed', 'seller_unfollowed',
    'seller_blocked_by_client', 'seller_unblocked_by_client', 'listing_status_changed',
  ],
  payments: [
    'premium_checkout_started', 'premium_payment_successful',
    'collection_slots_checkout_started', 'collection_slots_payment_successful',
    'promotion_plans_updated',
  ],
};

export const ADMIN_ACTIVITY_CATEGORIES: Array<{ value: AdminActivityCategory; label: string }> = [
  { value: 'all', label: 'All activity' },
  { value: 'views', label: 'Views & discovery' },
  { value: 'posts', label: 'Posts & engagement' },
  { value: 'contacts', label: 'Contacts & messages' },
  { value: 'collections', label: 'Collections & stories' },
  { value: 'reviews', label: 'Reviews & reports' },
  { value: 'accounts', label: 'Accounts & admin' },
  { value: 'payments', label: 'Payments & promotions' },
];

export function getActivityCategoryEventTypes(category: AdminActivityCategory): string[] | null {
  return category === 'all' ? null : CATEGORY_EVENT_TYPES[category];
}

export function isActivityInCategory(eventType: string, category: AdminActivityCategory): boolean {
  const eventTypes = getActivityCategoryEventTypes(category);
  return eventTypes === null || eventTypes.includes(eventType);
}

export function matchesAdminActivityQuery(
  entry: Record<string, unknown>,
  category: AdminActivityCategory,
  search: string,
): boolean {
  const eventType = String(entry.eventType || entry.event_type || '');
  if (!isActivityInCategory(eventType, category)) return false;
  if (!search) return true;

  const searchableText = [
    entry.eventType, entry.event_type,
    entry.summary,
    entry.actorName, entry.actor_name,
    entry.targetName, entry.target_name,
    entry.listingTitle, entry.listing_title,
  ].filter((value): value is string => typeof value === 'string').join(' ').toLocaleLowerCase();
  return searchableText.includes(search.toLocaleLowerCase());
}

export function sanitizeActivitySearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}@.\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

function activityName(name: string | undefined, role: string | undefined): string {
  const cleanName = name?.trim() || 'Visitor';
  const cleanRole = role?.replace(/_/g, ' ').trim();
  return cleanRole ? `${cleanName} (${cleanRole})` : cleanName;
}

export function describeAdminActivity(entry: AdminActivityLogEntry): string {
  const actor = activityName(entry.actorName, entry.actorRole);
  const target = entry.targetName?.trim()
    ? activityName(entry.targetName, entry.targetRole)
    : '';
  const listing = entry.listingTitle?.trim() ? `“${entry.listingTitle.trim()}”` : 'a marketplace post';
  const byMerchant = target ? ` by ${target}` : '';
  const source = typeof entry.metadata?.source === 'string'
    ? entry.metadata.source.replace(/_/g, ' ')
    : '';

  switch (entry.eventType) {
    case 'listing_viewed':
    case 'listing_impression':
      return `${actor} ${entry.eventType === 'listing_viewed' ? 'viewed' : 'was shown'} ${listing}${byMerchant}.`;
    case 'search_impression': {
      const count = typeof entry.metadata?.resultCount === 'number' ? entry.metadata.resultCount : null;
      return `${actor} searched the marketplace${count === null ? '' : ` and saw ${count} results`}.`;
    }
    case 'seller_profile_viewed':
      return `${actor} viewed ${target || 'a merchant'}'s profile.`;
    case 'whatsapp_contact_clicked':
      return `${actor} opened ${target || 'a merchant'}'s WhatsApp contact${source ? ` from ${source}` : ''}${entry.listingTitle ? ` about ${listing}` : ''}.`;
    case 'message_sent':
      return `${actor} sent a private message${target ? ` to ${target}` : ' to a merchant'}${entry.listingTitle ? ` about ${listing}` : ''}.`;
    case 'fabric_request_created':
      return `${actor} sent a fabric request${target ? ` to ${target}` : ''}.`;
    case 'listing_liked':
      return `${actor} liked ${listing}${byMerchant}.`;
    case 'listing_unliked':
      return `${actor} removed a like from ${listing}${byMerchant}.`;
    case 'listing_saved':
      return `${actor} saved ${listing}${byMerchant}.`;
    case 'listing_unsaved':
      return `${actor} removed ${listing} from saved posts${byMerchant}.`;
    case 'listing_shared':
      return `${actor} shared ${listing}${byMerchant}.`;
    case 'listing_created':
      return `${actor} created ${listing}.`;
    case 'listing_updated':
      return `${actor} updated ${listing}.`;
    case 'listing_deleted':
      return `${actor} deleted ${listing}.`;
    case 'seller_followed':
      return `${actor} followed ${target || 'a merchant'}.`;
    case 'seller_unfollowed':
      return `${actor} unfollowed ${target || 'a merchant'}.`;
    case 'collection_created':
      return `${actor} created a collection.`;
    case 'collection_deleted':
      return `${actor} deleted a collection.`;
    case 'story_viewed':
      return `${actor} viewed a merchant's story${target ? ` from ${target}` : ''}.`;
    case 'story_created':
      return `${actor} published a story.`;
    case 'review_submitted':
      return `${actor} submitted a review${target ? ` for ${target}` : ''}${entry.listingTitle ? ` about ${listing}` : ''}.`;
    case 'review_response_posted':
      return `${actor} responded to a review${target ? ` from ${target}` : ''}.`;
    case 'account_blocked':
      return `${actor} blocked ${target || 'an account'}.`;
    case 'account_unblocked':
      return `${actor} unblocked ${target || 'an account'}.`;
    default: {
      const summary = entry.summary.trim();
      const rolePrefix = /^(merchant|client|administrator|member|visitor)\b/i;
      return summary
        ? summary.replace(rolePrefix, actor)
        : `${actor} performed ${entry.eventType.replace(/_/g, ' ')}.`;
    }
  }
}

export function formatAdminActivityTime(value: string): { local: string; utc: string; timeZone: string } {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { local: 'Time unavailable', utc: 'Time unavailable', timeZone: 'local time' };
  }

  const formatter = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return {
    local: formatter.format(date),
    utc: `UTC: ${date.toISOString()}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time',
  };
}

function localDateStart(value: string, field: string): Date {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(`Choose a valid ${field} date.`);
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) {
    throw new Error(`Choose a valid ${field} date.`);
  }
  return date;
}

export function getAdminActivityDateRange(
  period: AdminActivityPeriod,
  options: { month?: string; from?: string; through?: string } = {},
  now = new Date(),
): { startAt: string; endAt: string } {
  let start: Date;
  let end: Date;

  if (period === '24h' || period === '7d' || period === '30d' || period === '90d') {
    const days = period === '24h' ? 1 : Number.parseInt(period, 10);
    start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    end = now;
  } else if (period === 'this-month') {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = now;
  } else if (period === 'month') {
    const match = options.month?.match(/^(\d{4})-(\d{2})$/);
    if (!match) throw new Error('Choose a month to filter.');
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (monthIndex < 0 || monthIndex > 11) throw new Error('Choose a valid month to filter.');
    start = new Date(year, monthIndex, 1);
    end = new Date(year, monthIndex + 1, 1);
    if (start > now) throw new Error('Choose a month that has started.');
  } else {
    if (!options.from || !options.through) throw new Error('Choose both a start date and an end date.');
    start = localDateStart(options.from, 'start');
    const through = localDateStart(options.through, 'end');
    if (start > through) throw new Error('The start date must be on or before the end date.');
    end = new Date(through.getFullYear(), through.getMonth(), through.getDate() + 1);
  }

  const oldestRetainedAt = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  if (start < oldestRetainedAt) start = oldestRetainedAt;
  if (end > now) end = now;
  if (start >= end) throw new Error('The selected date range is empty.');
  return { startAt: start.toISOString(), endAt: end.toISOString() };
}
