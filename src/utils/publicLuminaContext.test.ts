import { describe, expect, it } from 'vitest';
import {
  buildPublicLuminaContext,
  buildPublicLuminaPromptContent,
  PUBLIC_LUMINA_SYSTEM_INSTRUCTION,
} from './publicLuminaContext';

describe('public Lumina context', () => {
  const isPubliclyVisible = (profile: Record<string, unknown>) => (
    profile.is_blocked !== true
    && profile.isBlocked !== true
    && profile.publiclyVisible !== false
  );

  it('only includes visible merchant profiles and public profile fields', () => {
    const context = buildPublicLuminaContext([
      {
        id: 'merchant-1',
        role: 'tailor',
        name: 'Ama Mensah',
        shop_name: 'Ama Stitches',
        handle: '@amastitches',
        email: 'private@example.test',
        phone: '+123456789',
        whatsapp_number: '+198765432',
        is_promoted: true,
        is_blocked: false,
        created_at: '2025-01-01',
        location: { city: 'Accra', state: 'Greater Accra', country: 'Ghana', businessAddress: 'Private address' },
      },
      { id: 'blocked', role: 'fabric_seller', is_blocked: true },
      { id: 'buyer', role: 'buyer', name: 'Buyer' },
      { id: 'admin', role: 'admin', name: 'Admin' },
      { id: 'hidden', role: 'tailor', publiclyVisible: false },
    ], [], isPubliclyVisible);

    expect(context.users).toEqual([{
      id: 'merchant-1',
      name: 'Ama Stitches',
      handle: '@amastitches',
      role: 'tailor',
      shopName: 'Ama Stitches',
      bio: '',
      location: { city: 'Accra', state: 'Greater Accra', country: 'Ghana' },
    }]);
    expect(JSON.stringify(context)).not.toContain('private@example.test');
    expect(JSON.stringify(context)).not.toContain('+123456789');
    expect(JSON.stringify(context)).not.toContain('+198765432');
    expect(JSON.stringify(context)).not.toContain('Private address');
    expect(JSON.stringify(context)).not.toContain('created_at');
  });

  it('includes only published, approved listings and strips moderation/private fields', () => {
    const context = buildPublicLuminaContext([], [
      {
        id: 'public-listing',
        title: 'Kente dress',
        description: 'Custom tailoring',
        author_id: 'merchant-1',
        author: { role: 'tailor', shop_name: 'Ama Stitches', handle: '@amastitches', is_blocked: false },
        status: 'published',
        moderation_status: 'approved',
        moderation_note: 'Internal moderation note',
        is_promoted: true,
        location: { city: 'Accra', country: 'Ghana', businessAddress: 'Private address' },
        created_at: '2025-01-01',
      },
      { id: 'draft', status: 'draft', moderation_status: 'approved' },
      { id: 'pending', status: 'published', moderation_status: 'pending' },
      { id: 'deleted', status: 'published', moderation_status: 'approved', deleted_at: '2025-01-02' },
      { id: 'blocked', status: 'published', moderation_status: 'approved', is_blocked: true },
      { id: 'hidden-author', status: 'published', moderation_status: 'approved', author: { role: 'tailor', is_blocked: true } },
    ], isPubliclyVisible);

    expect(context.listings).toEqual([{
      id: 'public-listing',
      title: 'Kente dress',
      description: 'Custom tailoring',
      authorId: 'merchant-1',
      authorName: 'Ama Stitches',
      authorHandle: '@amastitches',
      listingType: '',
      location: { city: 'Accra', state: '', country: 'Ghana' },
      createdAt: '2025-01-01',
    }]);
    expect(JSON.stringify(context)).not.toContain('Internal moderation note');
    expect(JSON.stringify(context)).not.toContain('Private address');
  });

  it('builds the model request without adding owner contact fields', () => {
    const context = buildPublicLuminaContext([{
      id: 'merchant-1',
      role: 'tailor',
      name: 'Ama Stitches',
      email: 'merchant-private@example.test',
    }], [], isPubliclyVisible);
    const request = buildPublicLuminaPromptContent('Who is the owner?', context, []);

    expect(request).toContain('Ama Stitches');
    expect(request).not.toContain('merchant-private@example.test');
    expect(request).not.toContain('fountainsdata234@gmail.com');
    expect(request).not.toContain('Phone not published');
    expect(PUBLIC_LUMINA_SYSTEM_INSTRUCTION).toContain('Never disclose private owner');
    expect(PUBLIC_LUMINA_SYSTEM_INSTRUCTION).not.toContain('fountainsdata234@gmail.com');
  });
});
