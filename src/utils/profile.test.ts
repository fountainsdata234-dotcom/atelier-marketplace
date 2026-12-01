import { describe, expect, it } from 'vitest';
import { matchesReservedPublicIdentity, replaceSellerNameInTitle, validatePublicIdentity } from './profile';

describe('validatePublicIdentity', () => {
  it('reserves OBA in names, handles, and shop names', () => {
    expect(validatePublicIdentity('OBA')).not.toBeNull();
    expect(validatePublicIdentity('Tailor', '@OBA')).not.toBeNull();
    expect(validatePublicIdentity('Tailor', '@needlework', 'OBA Couture')).not.toBeNull();
  });

  describe('replaceSellerNameInTitle', () => {
    it('updates complete old-name occurrences while preserving the rest of the title', () => {
      expect(replaceSellerNameInTitle('Women wear made by Chizzy', 'Chizzy', 'Brisk'))
        .toBe('Women wear made by Brisk');
      expect(replaceSellerNameInTitle('Chizzy and Chizzy designs', 'Chizzy', 'Brisk'))
        .toBe('Brisk and Brisk designs');
      expect(replaceSellerNameInTitle('Chizzywear by Chizzy', 'Chizzy', 'Brisk'))
        .toBe('Chizzywear by Brisk');
    });
  });

  it('continues to reserve admin identities without rejecting similar words', () => {
    expect(validatePublicIdentity('Admin Atelier')).not.toBeNull();
    expect(validatePublicIdentity('Aoba Tailoring', '@aoba')).toBeNull();
  });

  it('reserves the active administrator identity regardless of case or separators', () => {
    expect(matchesReservedPublicIdentity('@Jane-Doe', ['Jane Doe'])).toBe(true);
    expect(validatePublicIdentity('Jane_Doe', '@different', '', ['Jane Doe'])).not.toBeNull();
    expect(validatePublicIdentity('Janet Doe', '@janet', '', ['Jane Doe'])).toBeNull();
  });
});
