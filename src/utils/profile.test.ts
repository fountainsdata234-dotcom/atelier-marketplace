import { describe, expect, it } from 'vitest';
import { validatePublicIdentity } from './profile';

describe('validatePublicIdentity', () => {
  it('reserves OBA in names, handles, and shop names', () => {
    expect(validatePublicIdentity('OBA')).not.toBeNull();
    expect(validatePublicIdentity('Tailor', '@OBA')).not.toBeNull();
    expect(validatePublicIdentity('Tailor', '@needlework', 'OBA Couture')).not.toBeNull();
  });

  it('continues to reserve admin identities without rejecting similar words', () => {
    expect(validatePublicIdentity('Admin Atelier')).not.toBeNull();
    expect(validatePublicIdentity('Aoba Tailoring', '@aoba')).toBeNull();
  });
});
