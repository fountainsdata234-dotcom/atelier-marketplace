import { describe, expect, it } from 'vitest';
import { getMerchantWhatsAppNumber } from './whatsapp';

describe('getMerchantWhatsAppNumber', () => {
  it('uses the merchant current WhatsApp number instead of an old post snapshot', () => {
    expect(getMerchantWhatsAppNumber({ whatsappNumber: '+234 803 000 1111', phone: '+234 801 222 3333' }, '+234 800 999 0000'))
      .toBe('+234 803 000 1111');
  });

  it('falls back to the current profile phone when WhatsApp is blank', () => {
    expect(getMerchantWhatsAppNumber({ whatsappNumber: ' ', phone: '+234 801 222 3333' }, '+234 800 999 0000'))
      .toBe('+234 801 222 3333');
  });

  it('does not use a stale post number when the current profile has no contact number', () => {
    expect(getMerchantWhatsAppNumber({ whatsappNumber: '', phone: '' }, '+234 800 999 0000')).toBeUndefined();
  });

  it('uses the post snapshot only when the current profile is unavailable', () => {
    expect(getMerchantWhatsAppNumber(null, '+234 800 999 0000')).toBe('+234 800 999 0000');
  });
});