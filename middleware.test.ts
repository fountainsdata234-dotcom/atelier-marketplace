import { describe, expect, it } from 'vitest';
import { applyShareMetadata, getShareMetadataRequest } from './shareMetadata';

const referenceId = 'c3cb35e5-2d13-4e48-a7be-f8b8b31e25e0';

describe('style inspiration share links', () => {
  it('resolves clean and legacy links to the public metadata endpoint', () => {
    expect(getShareMetadataRequest(new URL(`https://www.fabsattire.com/inspiration/${referenceId}`))).toEqual({
      apiPath: `/api/public/share/style-references/${referenceId}`,
      canonicalUrl: `https://www.fabsattire.com/inspiration/${referenceId}`,
    });
    expect(getShareMetadataRequest(new URL(`https://www.fabsattire.com/marketplace?inspiration=${referenceId}`))).toEqual({
      apiPath: `/api/public/share/style-references/${referenceId}`,
      canonicalUrl: `https://www.fabsattire.com/inspiration/${referenceId}`,
    });
    expect(getShareMetadataRequest(new URL('https://www.fabsattire.com/inspiration/not-a-uuid'))).toBeNull();
  });

  it('sets social preview tags to the shared inspiration image', () => {
    const html = [
      '<title>Fabsattire</title>',
      '<meta name="description" content="Default description">',
      '<meta property="og:title" content="Default title">',
      '<meta property="og:description" content="Default description">',
      '<meta property="og:url" content="https://www.fabsattire.com/">',
      '<meta property="og:image" content="https://example.com/default.jpg">',
      '<meta property="og:image:secure_url" content="https://example.com/default.jpg">',
      '<meta property="og:image:alt" content="Default image">',
      '<meta property="og:image:type" content="image/jpeg">',
      '<meta name="twitter:title" content="Default title">',
      '<meta name="twitter:description" content="Default description">',
      '<meta name="twitter:image" content="https://example.com/default.jpg">',
      '<meta name="twitter:image:alt" content="Default image">',
      '<link rel="canonical" href="https://www.fabsattire.com/">',
    ].join('');
    const imageUrl = 'https://res.cloudinary.com/fabsattire/image/upload/style-inspiration.jpg';

    const updatedHtml = applyShareMetadata(html, {
      title: 'Style inspiration | Fabsattire',
      description: 'Explore this style inspiration on Fabsattire.',
      imageUrl,
      imageAlt: 'Fashion style inspiration',
      imageType: 'image/jpeg',
    }, `https://www.fabsattire.com/inspiration/${referenceId}`);

    expect(updatedHtml).toContain(`<meta property="og:image" content="${imageUrl}">`);
    expect(updatedHtml).toContain(`<meta name="twitter:image" content="${imageUrl}">`);
    expect(updatedHtml).toContain(`href="https://www.fabsattire.com/inspiration/${referenceId}"`);
  });
});
