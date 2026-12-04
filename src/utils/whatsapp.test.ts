import { describe, expect, it } from 'vitest';
import { getMerchantWhatsAppNumber, normalizeWhatsAppNumber } from './whatsapp';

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

describe('normalizeWhatsAppNumber', () => {
  it('normalizes valid international numbers for WhatsApp', () => {
    expect(normalizeWhatsAppNumber('+234 803 000 1111')).toBe('+2348030001111');
    expect(normalizeWhatsAppNumber('0044 20 7946 0958')).toBe('+442079460958');
  });

  it('rejects invalid numbers and numbers without an international country code', () => {
    expect(normalizeWhatsAppNumber('not a phone number')).toBeUndefined();
    expect(normalizeWhatsAppNumber('08030001111')).toBeUndefined();
  });

  it('normalizes local numbers using the selected country', () => {
    expect(normalizeWhatsAppNumber('0803 000 1111', 'NG')).toBe('+2348030001111');
    expect(normalizeWhatsAppNumber('020 7946 0958', 'GB')).toBe('+442079460958');
  });
});