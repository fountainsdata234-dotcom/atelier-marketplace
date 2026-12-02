export const FABSATTIRE_WHATSAPP_NUMBER = '+2348029772375';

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
