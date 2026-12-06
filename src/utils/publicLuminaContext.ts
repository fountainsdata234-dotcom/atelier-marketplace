type DataRecord = Record<string, unknown>;

export type PublicLuminaProfile = {
  id: string;
  name: string;
  handle: string;
  role: 'tailor' | 'fabric_seller';
  shopName: string;
  bio: string;
  location: {
    city: string;
    state: string;
    country: string;
  };
};

export type PublicLuminaListing = {
  id: string;
  title: string;
  description: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  listingType: string;
  location: {
    city: string;
    state: string;
    country: string;
  };
  createdAt: string;
};

export type PublicLuminaContext = {
  users: PublicLuminaProfile[];
  listings: PublicLuminaListing[];
};

export type LuminaConversationMessage = {
  role: 'user' | 'assistant';
  text: string;
};

export const PUBLIC_LUMINA_SYSTEM_INSTRUCTION = [
  'You are Lumina, an intelligent public-facing assistant inside Fabsattire, a fashion and fabric marketplace.',
  'Help visitors discover publicly visible merchant profiles and public marketplace listings.',
  'Do not reveal or direct users to admin-only pages.',
  'Generate a fresh answer for each request using the supplied public data and recent conversation.',
  'You can explain, compare, search, summarize, recommend, and guide visitors through public marketplace features.',
  'Never claim an action was completed unless the application explicitly performs it.',
  'For marketplace facts, use only the supplied public marketplace data. If it does not contain an answer, say that clearly instead of guessing.',
  'Never disclose private owner, administrator, or user contact information. If asked for private contact details, say they are not available through the public assistant.',
  'Understand spelling mistakes, informal language, and follow-up questions. Be concise but useful, and do not use canned greetings or fixed scripts.',
].join('\n');

function asRecord(value: unknown): DataRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as DataRecord
    : null;
}

function readString(record: DataRecord, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function publicLocation(value: unknown): PublicLuminaListing['location'] {
  const location = asRecord(value) || {};
  return {
    city: readString(location, 'city'),
    state: readString(location, 'state'),
    country: readString(location, 'country'),
  };
}

function isBlocked(record: DataRecord): boolean {
  return record.is_blocked === true || record.isBlocked === true;
}

export function buildPublicLuminaContext(
  profiles: DataRecord[],
  posts: DataRecord[],
  isPubliclyVisible: (profile: DataRecord) => boolean,
): PublicLuminaContext {
  const users = profiles.flatMap(profile => {
    const role = profile.role;
    if ((role !== 'tailor' && role !== 'fabric_seller') || !isPubliclyVisible(profile)) return [];
    const merchantRole: PublicLuminaProfile['role'] = role;

    return [{
      id: readString(profile, 'id'),
      name: readString(profile, 'shop_name', 'shopName', 'name'),
      handle: readString(profile, 'handle'),
      role: merchantRole,
      shopName: readString(profile, 'shop_name', 'shopName'),
      bio: readString(profile, 'bio'),
      location: publicLocation(profile.location),
    }];
  });

  const listings = posts.flatMap(post => {
    const author = asRecord(post.author);
    const status = readString(post, 'status');
    const moderationStatus = readString(post, 'moderation_status', 'moderationStatus');
    const availability = readString(post, 'availability');
    const deletedAt = post.deleted_at ?? post.deletedAt;
    const authorRole = author ? readString(author, 'role') : '';
    if (
      status !== 'published'
      || moderationStatus !== 'approved'
      || availability === 'unavailable'
      || Boolean(deletedAt)
      || isBlocked(post)
      || (author && (
        (authorRole !== 'tailor' && authorRole !== 'fabric_seller')
        || isBlocked(author)
        || !isPubliclyVisible(author)
      ))
    ) return [];

    return [{
      id: readString(post, 'id'),
      title: readString(post, 'title'),
      description: readString(post, 'description'),
      authorId: readString(post, 'authorId', 'author_id'),
      authorName: readString(post, 'authorName', 'author_name')
        || (author ? readString(author, 'shop_name', 'shopName', 'name') : ''),
      authorHandle: readString(post, 'authorHandle', 'author_handle')
        || (author ? readString(author, 'handle') : ''),
      listingType: readString(post, 'listingType', 'listing_type'),
      location: publicLocation(post.location),
      createdAt: readString(post, 'createdAt', 'created_at'),
    }];
  });

  return { users, listings };
}

export function buildPublicLuminaPromptContent(
  prompt: string,
  context: PublicLuminaContext,
  conversation: LuminaConversationMessage[],
): string {
  const history = conversation.slice(-20)
    .map(message => `${message.role}: ${message.text.slice(0, 2_000)}`)
    .join('\n');

  return [
    `User request: ${prompt}`,
    history ? `Recent conversation:\n${history}` : '',
    `Public Fabsattire marketplace data (use only these public records):\n${JSON.stringify(context)}`,
  ].filter(Boolean).join('\n\n');
}
