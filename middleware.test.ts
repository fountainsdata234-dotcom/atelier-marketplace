import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import middleware, { applyShareMetadata, getShareMetadataRequest, getStaticPageShareMetadata } from './middleware';

const referenceId = 'c3cb35e5-2d13-4e48-a7be-f8b8b31e25e0';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('site-wide social preview image', () => {
  it('uses the compact, correctly sized Fabsattire showcase image', async () => {
    const [html, image] = await Promise.all([
      readFile(new URL('./index.html', import.meta.url), 'utf8'),
      readFile(new URL('./public/assets/fabsattire-social-preview-v1.jpg', import.meta.url)),
    ]);
    const imageUrl = 'https://www.fabsattire.com/assets/fabsattire-social-preview-v1.jpg';
    const metadata = await sharp(image).metadata();

    expect(html).toContain(`<meta property="og:image" content="${imageUrl}" />`);
    expect(html).toContain(`<meta name="twitter:image" content="${imageUrl}" />`);
    expect(metadata).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    expect(image.byteLength).toBeLessThan(300 * 1024);
  });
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

  it('resolves legacy seller and post query links to their public metadata endpoints', () => {
    const postId = '57155ac9-599d-46a3-a6af-c78a90c369a4';
    expect(getShareMetadataRequest(new URL('https://www.fabsattire.com/marketplace?seller=%40mira-world'))).toEqual({
      apiPath: '/api/public/share/profiles/mira-world',
      canonicalUrl: 'https://www.fabsattire.com/marketplace?seller=%40mira-world',
    });
    expect(getShareMetadataRequest(new URL(`https://www.fabsattire.com/marketplace?post=${postId}`))).toEqual({
      apiPath: `/api/public/share/posts/${postId}`,
      canonicalUrl: `https://www.fabsattire.com/marketplace?post=${postId}`,
    });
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

describe('general public page share metadata', () => {
  it('describes the marketplace page instead of reusing homepage metadata', () => {
    const share = getStaticPageShareMetadata(new URL('https://www.fabsattire.com/marketplace?category=fabrics'));

    expect(share?.metadata).toMatchObject({
      title: 'Marketplace | Fabsattire',
      description: expect.stringContaining('Fabsattire marketplace'),
      imageUrl: 'https://www.fabsattire.com/assets/fabsattire-social-preview-v1.jpg',
      imageType: 'image/jpeg',
      imageWidth: 1200,
      imageHeight: 630,
    });
    expect(share?.canonicalUrl).toBe('https://www.fabsattire.com/marketplace');
  });

  it('serves marketplace metadata to crawlers that request */*', async () => {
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
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      '<meta name="twitter:card" content="summary_large_image">',
      '<meta name="twitter:title" content="Default title">',
      '<meta name="twitter:description" content="Default description">',
      '<meta name="twitter:image" content="https://example.com/default.jpg">',
      '<meta name="twitter:image:alt" content="Default image">',
    ].join('');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { headers: { 'Content-Type': 'text/html' } })));

    const response = await middleware(new Request('https://www.fabsattire.com/marketplace', {
      headers: { Accept: '*/*', 'User-Agent': 'WhatsApp/2.24.20.79 A' },
    }));
    const responseHtml = await response.text();

    expect(response.status).toBe(200);
    expect(responseHtml).toContain('<title>Marketplace | Fabsattire</title>');
    expect(responseHtml).toContain('property="og:url" content="https://www.fabsattire.com/marketplace"');
    expect(responseHtml).toContain('property="og:image" content="https://www.fabsattire.com/assets/fabsattire-social-preview-v1.jpg"');
    expect(responseHtml).toContain('property="og:image:width" content="1200"');
    expect(responseHtml).toContain('name="twitter:image" content="https://www.fabsattire.com/assets/fabsattire-social-preview-v1.jpg"');
  });
});

describe('merchant profile share links', () => {
  it('resolves a profile URL to its public metadata endpoint', () => {
    expect(getShareMetadataRequest(new URL('https://www.fabsattire.com/@jxt-casual-wear'))).toEqual({
      apiPath: '/api/public/share/profiles/jxt-casual-wear',
      canonicalUrl: 'https://www.fabsattire.com/@jxt-casual-wear',
    });
  });

  describe('share metadata service failures', () => {
    it.each([
      {
        type: 'merchant profile',
        url: 'https://www.fabsattire.com/@mira-world',
        endpoint: '/api/public/share/profiles/mira-world',
      },
      {
        type: 'merchant post',
        url: 'https://www.fabsattire.com/@mira-world/post/57155ac9-599d-46a3-a6af-c78a90c369a4',
        endpoint: '/api/public/share/posts/57155ac9-599d-46a3-a6af-c78a90c369a4',
      },
      {
        type: 'inspiration post',
        url: `https://www.fabsattire.com/inspiration/${referenceId}?share=v2`,
        endpoint: `/api/public/share/style-references/${referenceId}`,
      },
    ])('does not return generic homepage metadata when $type data is unavailable', async ({ url, endpoint }) => {
      const html = [
        '<title>Fabsattire</title>',
        '<meta name="description" content="Default description">',
        '<meta name="robots" content="index,follow">',
        '<meta name="googlebot" content="index,follow">',
        '<meta property="og:type" content="website">',
        '<meta property="og:title" content="Default title">',
        '<meta property="og:description" content="Default description">',
        '<meta property="og:url" content="https://www.fabsattire.com/">',
        '<meta property="og:image" content="https://example.com/default.jpg">',
        '<meta name="twitter:card" content="summary_large_image">',
        '<meta name="twitter:title" content="Default title">',
        '<meta name="twitter:description" content="Default description">',
        '<meta name="twitter:image" content="https://example.com/default.jpg">',
      ].join('');
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes(endpoint)) return new Response('Unavailable', { status: 503 });
        return new Response(html, { headers: { 'Content-Type': 'text/html' } });
      }));

      const response = await middleware(new Request(url, {
        headers: { Accept: '*/*', 'User-Agent': 'facebookexternalhit/1.1' },
      }));
      const responseHtml = await response.text();

      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.get('Retry-After')).toBe('60');
      expect(responseHtml).toContain('<meta name="robots" content="noindex,follow">');
      expect(responseHtml).toContain('<title>Share preview temporarily unavailable | Fabsattire</title>');
      expect(responseHtml).not.toContain('Default title');
      expect(responseHtml).not.toContain('og:image');
      expect(responseHtml).not.toContain('twitter:image');
    });
  });

  describe('merchant collection indexing', () => {
    it('resolves a collection URL to its public metadata endpoint', () => {
      expect(getShareMetadataRequest(new URL('https://www.fabsattire.com/@indigo-house/collection/collection-1'))).toEqual({
        apiPath: '/api/public/share/collections/indigo-house/collection-1',
        canonicalUrl: 'https://www.fabsattire.com/@indigo-house/collection/collection-1',
      });
    });

    it('adds indexing directives and safe structured data for a ready collection', () => {
      const html = [
        '<head>',
        '<title>Fabsattire</title>',
        '<meta name="robots" content="index, follow">',
        '<meta name="googlebot" content="index, follow">',
        '<meta name="description" content="Default description">',
        '<meta property="og:title" content="Default title">',
        '<meta property="og:description" content="Default description">',
        '<meta property="og:url" content="https://www.fabsattire.com/">',
        '<meta property="og:image" content="https://example.com/default.jpg">',
        '<meta property="og:image:secure_url" content="https://example.com/default.jpg">',
        '<meta property="og:image:alt" content="Default image">',
        '<meta name="twitter:title" content="Default title">',
        '<meta name="twitter:description" content="Default description">',
        '<meta name="twitter:image" content="https://example.com/default.jpg">',
        '<meta name="twitter:image:alt" content="Default image">',
        '<link rel="canonical" href="https://www.fabsattire.com/">',
        '</head>',
      ].join('');
      const structuredData = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: '</script><img src=x>',
      };

      const updatedHtml = applyShareMetadata(html, {
        title: 'The Indigo Edit | Fabsattire',
        description: 'A complete collection of indigo garments and fabrics.',
        imageUrl: 'https://images.example.com/indigo-cover.jpg',
        imageAlt: 'The Indigo Edit collection',
        indexable: true,
        structuredData,
      }, 'https://www.fabsattire.com/@indigo-house/collection/collection-1');

      expect(updatedHtml).toContain('<meta name="robots" content="index,follow,max-image-preview:large">');
      expect(updatedHtml).toContain('<meta name="googlebot" content="index,follow,max-image-preview:large">');
      expect(updatedHtml).toContain('id="fabsattire-page-structured-data"');
      expect(updatedHtml).toContain('\\u003c/script>');
      expect(updatedHtml).not.toContain('</script><img src=x>');
    });

    it('prevents incomplete collections from being indexed', () => {
      const html = '<head><meta name="robots" content="index, follow"><meta name="googlebot" content="index, follow"></head>';
      const updatedHtml = applyShareMetadata(html, {
        title: 'The Indigo Edit | Fabsattire',
        description: 'Complete the collection details before search indexing.',
        imageUrl: 'https://images.example.com/indigo-cover.jpg',
        imageAlt: 'The Indigo Edit collection',
        indexable: false,
      }, 'https://www.fabsattire.com/@indigo-house/collection/collection-1');

      expect(updatedHtml).toContain('<meta name="robots" content="noindex,follow">');
      expect(updatedHtml).toContain('<meta name="googlebot" content="noindex,follow">');
    });

    it('marks incomplete collection routes noindex and returns 404 when the collection is gone', async () => {
      const html = '<head><meta name="robots" content="index, follow"><meta name="googlebot" content="index, follow"></head>';
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/public/share/collections/')) return new Response('Not found', { status: 404 });
        return new Response(html, { headers: { 'Content-Type': 'text/html' } });
      }));

      const response = await middleware(new Request('https://www.fabsattire.com/@indigo-house/collection/missing', {
        headers: { Accept: '*/*' },
      }));
      const responseHtml = await response.text();

      expect(response.status).toBe(404);
      expect(responseHtml).toContain('<meta name="robots" content="noindex,follow">');
      expect(responseHtml).toContain('<meta name="googlebot" content="noindex,follow">');
    });

    it('serves the generated collection image sitemap from the public SEO endpoint', async () => {
      const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('<urlset></urlset>', {
        headers: { 'Content-Type': 'application/xml; charset=utf-8' },
      }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await middleware(new Request('https://www.fabsattire.com/sitemap-collections.xml', {
        headers: { Accept: 'application/xml' },
      }));

      expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://atelier-marketplace.onrender.com/api/public/seo/collections-sitemap.xml');
      expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ headers: { Accept: 'application/xml' } }));
      expect(response.headers.get('Content-Type')).toContain('application/xml');
      expect(await response.text()).toBe('<urlset></urlset>');
    });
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
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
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
          imageType: 'image/jpeg',
          imageWidth: 1200,
          imageHeight: 630,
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
    expect(responseHtml).toContain('<meta property="og:image:type" content="image/jpeg">');
    expect(responseHtml).toContain('<meta property="og:image:width" content="1200">');
    expect(responseHtml).toContain('<meta property="og:image:height" content="630">');
    expect(responseHtml).toContain(`<meta name="twitter:image" content="${imageUrl}">`);
    expect(responseHtml).not.toContain('default.jpg');
    expect(responseHtml).toContain('JXT Casual Wear profile picture');
  });
});
