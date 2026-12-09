import { afterEach, describe, expect, it, vi } from 'vitest';
import middleware, { applyShareMetadata, getShareMetadataRequest } from './middleware';

const referenceId = 'c3cb35e5-2d13-4e48-a7be-f8b8b31e25e0';

afterEach(() => {
  vi.unstubAllGlobals();
});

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
    expect(getShareMetadataRequest(new URL(`https://www.fabsattire.com/inspiration/${referenceId}?share=v2`))).toEqual({
      apiPath: `/api/public/share/style-references/${referenceId}`,
      canonicalUrl: `https://www.fabsattire.com/inspiration/${referenceId}?share=v2`,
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

  it('serves the home page and image-specific metadata to social crawlers', async () => {
    const imageUrl = 'https://res.cloudinary.com/fabsattire/image/upload/style-inspiration.jpg';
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
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/public/share/style-references/')) {
        return new Response(JSON.stringify({
          title: 'Style inspiration | Fabsattire',
          description: 'Explore this style inspiration on Fabsattire.',
          imageUrl,
          imageAlt: 'Fashion style inspiration',
          imageType: 'image/jpeg',
        }), { headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(html, { headers: { 'Content-Type': 'text/html' } });
    }));

    const homeResponse = await middleware(new Request('https://www.fabsattire.com/', {
      headers: { Accept: 'text/html' },
    }));
    const versionedShareUrl = `https://www.fabsattire.com/inspiration/${referenceId}?share=v2`;
    const response = await middleware(new Request(versionedShareUrl, {
      headers: { Accept: '*/*' },
    }));
    const responseHtml = await response.text();

    expect(homeResponse.status).toBe(200);
    expect(response.status).toBe(200);
    expect(responseHtml).toContain(`<meta property="og:image" content="${imageUrl}">`);
    expect(responseHtml).toContain(`<meta name="twitter:image" content="${imageUrl}">`);
    expect(responseHtml).toContain(`<meta property="og:url" content="${versionedShareUrl}">`);
  });
});

describe('merchant profile share links', () => {
  it('resolves a profile URL to its public metadata endpoint', () => {
    expect(getShareMetadataRequest(new URL('https://www.fabsattire.com/@jxt-casual-wear'))).toEqual({
      apiPath: '/api/public/share/profiles/jxt-casual-wear',
      canonicalUrl: 'https://www.fabsattire.com/@jxt-casual-wear',
    });
  });

  it('keeps known share routes crawlable when metadata or the app-shell rewrite is unavailable', async () => {
    const html = [
      '<title>Fabsattire</title>',
      '<meta property="og:title" content="Fabsattire">',
      '<meta property="og:image" content="https://www.fabsattire.com/assets/fabsattire-social-preview-v1.jpg">',
    ].join('');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/public/share/profiles/')) {
        return new Response('unavailable', { status: 503 });
      }
      return new Response(html, {
        status: 404,
        headers: { 'Content-Type': 'text/html' },
      });
    }));

    const response = await middleware(new Request('https://www.fabsattire.com/@jxt-casual-wear', {
      headers: { Accept: '*/*', 'User-Agent': 'WhatsApp' },
    }));
    const responseHtml = await response.text();

    expect(response.status).toBe(200);
    expect(responseHtml).toContain('property="og:title"');
    expect(responseHtml).toContain('fabsattire-social-preview-v1.jpg');
  });

  it('serves the merchant profile picture as the social preview image', async () => {
    const imageUrl = 'https://images.example.com/merchant-avatar.jpg';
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
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/public/share/profiles/')) {
        return new Response(JSON.stringify({
          title: 'JXT Casual Wear | Fabsattire',
          description: 'Meet JXT Casual Wear on Fabsattire.',
          imageUrl,
          imageAlt: 'JXT Casual Wear profile picture',
        }), { headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(html, { headers: { 'Content-Type': 'text/html' } });
    }));

    const response = await middleware(new Request('https://www.fabsattire.com/@jxt-casual-wear', {
      headers: { Accept: '*/*', 'User-Agent': 'facebookexternalhit/1.1' },
    }));
    const responseHtml = await response.text();

    expect(response.status).toBe(200);
    expect(responseHtml).toContain(`<meta property="og:image" content="${imageUrl}">`);
    expect(responseHtml).toContain(`<meta name="twitter:image" content="${imageUrl}">`);
    expect(responseHtml).not.toContain('default.jpg');
    expect(responseHtml).toContain('JXT Casual Wear profile picture');
  });
});
