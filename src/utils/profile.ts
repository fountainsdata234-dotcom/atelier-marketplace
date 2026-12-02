import type { UserRole } from '../types.js';

export function getProfileInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'AT';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

export function getRoleLabel(role: UserRole): string {
  if (role === 'fabric_seller') return 'Fabric Seller';
  if (role === 'tailor') return 'Tailor';
  if (role === 'admin') return 'Administrator';
  return 'Buyer';
}

const RESERVED_IDENTITY_PATTERN = /(^|[\s_.-])(admin|administrator|owner|site owner|boss|super admin|super administrator|oba)([\s_.-]|$)/i;

export function matchesReservedPublicIdentity(value: string, reservedIdentities: string[]): boolean {
  const normalize = (identity: string) => identity.trim().replace(/^@/, '').toLocaleLowerCase().replace(/[\s_.-]+/g, ' ').trim();
  const normalizedValue = normalize(value);
  return Boolean(normalizedValue) && reservedIdentities.some(identity => normalize(identity) === normalizedValue);
}

export function validatePublicIdentity(name: string, handle = '', shopName = '', reservedIdentities: string[] = []): string | null {
  const values = [name, handle, shopName];
  if (values.some(value => RESERVED_IDENTITY_PATTERN.test(value))) {
    return 'Admin, OBA, owner, boss, and administrator names or handles are reserved for the site owner.';
  }
  const normalizedHandle = handle.trim().replace(/^@/, '').toLowerCase();
  if (['admin', 'administrator', 'owner', 'siteowner', 'boss', 'superadmin', 'oba'].includes(normalizedHandle.replace(/[\s_.-]/g, ''))) {
    return 'This handle is reserved for the site owner.';
  }
  const ownerAliases = ['fountainsdata', 'fountainsdata234', 'fountainsdata234@gmail.com'];
  const normalizedOwnerAlias = values.map(value => value.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9]+/g, ''));
  if (normalizedOwnerAlias.some(value => ownerAliases.includes(value))) {
    return 'The site owner’s name and handle are reserved.';
  }
  if (values.some(value => matchesReservedPublicIdentity(value, reservedIdentities))) {
    return 'The site administrator currently uses that name or handle.';
  }
  return null;
}

export function getPublicUserName(user: { role?: UserRole; name?: string; shopName?: string }): string {
  if (user.role === 'admin') return user.name?.trim() || 'ADMIN';
  return user.name?.trim() || user.shopName?.trim() || 'Atelier Member';
}

export function replaceSellerNameInTitle(title: string, previousName: string, nextName: string): string {
  const previous = previousName.trim();
  const next = nextName.trim();
  if (!previous || !next || previous.toLocaleLowerCase() === next.toLocaleLowerCase()) return title;
  const escaped = previous.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const matcher = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'giu');
  return title.replace(matcher, (_match, prefix: string) => `${prefix}${next}`);
}

export function getHandleSlug(handle: string): string {
  return handle.replace(/^@/, '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-');
}

export function getImageAltText(input?: string, fallback?: string): string {
  const value = input?.trim();
  if (value) return value;
  return fallback || 'FABSATTIRE marketplace product image';
}

export function buildSellerShareUrl(origin: string, handle: string): string {
  return `${origin}/@${getHandleSlug(handle)}`;
}

export function buildPostShareUrl(origin: string, handle: string, postId: string): string {
  return `${buildSellerShareUrl(origin, handle)}/post/${encodeURIComponent(postId)}`;
}

export function buildCollectionShareUrl(origin: string, handle: string, collectionId: string): string {
  return `${buildSellerShareUrl(origin, handle)}/collection/${encodeURIComponent(collectionId)}`;
}