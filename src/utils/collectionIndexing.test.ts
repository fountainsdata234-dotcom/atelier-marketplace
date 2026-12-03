import { describe, expect, it } from 'vitest';
import {
  buildCollectionImageSitemap,
  getCollectionIndexingReadiness,
  MIN_INDEXABLE_COLLECTION_DESCRIPTION_LENGTH,
} from './collectionIndexing';

const readyCollection = {
  title: 'The Indigo Edit',
  description: 'A considered collection of hand-dyed indigo garments and fabrics made for everyday wear.',
  imageUrls: [
    'https://images.example.com/indigo-1.jpg',
    'https://images.example.com/indigo-2.jpg',
    'https://images.example.com/indigo-3.jpg',
  ],
};

describe('collection Google indexing readiness', () => {
  it('requires a meaningful description, three unique HTTPS images, and a public seller', () => {
    expect(getCollectionIndexingReadiness(readyCollection).isIndexable).toBe(true);

    const readiness = getCollectionIndexingReadiness({
      ...readyCollection,
      description: 'Short',
      imageUrls: [
        readyCollection.imageUrls[0],
        `${readyCollection.imageUrls[0]}#duplicate`,
        'http://images.example.com/not-secure.jpg',
      ],
    }, false);

    expect(readiness.isIndexable).toBe(false);
    expect(readiness.validImageCount).toBe(1);
    expect(readiness.missingRequirements).toEqual(expect.arrayContaining([
      'Make sure your merchant profile is public and active.',
      `Add a useful description with at least ${MIN_INDEXABLE_COLLECTION_DESCRIPTION_LENGTH} characters.`,
      'Add 2 more unique HTTPS images.',
    ]));
  });

  it('lists only eligible collections and includes their image URLs in the sitemap', () => {
    const sitemap = buildCollectionImageSitemap([
      {
        id: 'indigo-collection',
        handle: '@indigo-house',
        ...readyCollection,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'thin-collection',
        handle: '@indigo-house',
        title: 'Small',
        description: '',
        imageUrls: [],
      },
    ], 'https://www.fabsattire.com');

    expect(sitemap).toContain('<loc>https://www.fabsattire.com/@indigo-house/collection/indigo-collection</loc>');
    expect(sitemap).toContain('<image:loc>https://images.example.com/indigo-1.jpg</image:loc>');
    expect(sitemap).toContain('<lastmod>2026-12-01</lastmod>');
    expect(sitemap).not.toContain('thin-collection');
  });
});
