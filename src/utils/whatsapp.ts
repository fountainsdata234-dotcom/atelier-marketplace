import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';

export const FABSATTIRE_WHATSAPP_NUMBER = '+2348029772375';

export const normalizeWhatsAppNumber = (phone: string, defaultCountry?: CountryCode): string | undefined => {
  const trimmedPhone = phone.trim();
  const internationalPhone = trimmedPhone.startsWith('00')
    ? `+${trimmedPhone.slice(2)}`
    : trimmedPhone;
  const parsedPhone = parsePhoneNumberFromString(internationalPhone, defaultCountry);
  return parsedPhone?.isValid() ? parsedPhone.number : undefined;
};

export const getMerchantWhatsAppNumber = (
  profile: { whatsappNumber?: string; phone?: string } | null | undefined,
  postSnapshotNumber?: string,
): string | undefined => {
  if (profile) return profile.whatsappNumber?.trim() || profile.phone?.trim() || undefined;
  return postSnapshotNumber?.trim() || undefined;
};

export const buildWhatsAppUrl = (phone: string | undefined, message: string): string | null => {
  const normalizedPhone = phone?.replace(/\D/g, '').replace(/^00/, '') || '';
  if (normalizedPhone.length < 8 || normalizedPhone.length > 15) return null;
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
};
