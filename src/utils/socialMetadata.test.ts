import { afterEach, describe, expect, it, vi } from 'vitest';
import middleware from '../../middleware';

const html = `<!doctype html>
<html><head>
<title>Fabsattire</title>
<meta name="description" content="Default description" />
<link rel="canonical" href="https://www.fabsattire.com/" />
<meta property="og:title" content="Fabsattire" />
<meta property="og:description" content="Default description" />
<meta property="og:url" content="https://www.fabsattire.com/" />
<meta property="og:image" content="https://example.com/default.jpg" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Default image" />
<meta name="twitter:title" content="Fabsattire" />
<meta name="twitter:description" content="Default description" />
<meta name="twitter:image" content="https://example.com/default.jpg" />
<meta name="twitter:image:alt" content="Default image" />
</head></html>`;

afterEach(() => vi.unstubAllGlobals());

describe('post share middleware', () => {
  it('serves the selected post image and URL in crawler-visible metadata', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        title: 'Aso & Oke "Weekend" Set',
        description: 'A hand-finished outfit.',
        imageUrl: 'https://images.example.com/post.jpg',
        imageAlt: 'A model wearing the set',
        imageType: 'image/png',
        imageWidth: 640,
        imageHeight: 480,
      }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await middleware(new Request(
      'https://www.fabsattire.com/@maker/post/123e4567-e89b-42d3-a456-426614174000',
      { headers: { accept: 'text/html' } },
    ));
    const result = await response.text();

    expect(response.status).toBe(200);
    expect(result).toContain('<title>Aso &amp; Oke &quot;Weekend&quot; Set</title>');
    expect(result).toContain('property="og:image" content="https://images.example.com/post.jpg"');
    expect(result).toContain('property="og:image:type" content="image/png"');
    expect(result).toContain('property="og:image:width" content="640"');
    expect(result).toContain('property="og:image:height" content="480"');
    expect(result).toContain('name="twitter:image" content="https://images.example.com/post.jpg"');
    expect(result).toContain('property="og:url" content="https://www.fabsattire.com/@maker/post/123e4567-e89b-42d3-a456-426614174000"');
    expect(result).not.toContain('Default image');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('serves post-specific metadata to crawlers that do not request text/html', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        title: 'The shared post',
        description: 'A specific listing.',
        imageUrl: 'https://images.example.com/shared-post.jpg',
        imageAlt: 'Shared listing photo',
      }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await middleware(new Request(
      'https://www.fabsattire.com/@maker/post/123e4567-e89b-42d3-a456-426614174000',
      { headers: { accept: '*/*', 'user-agent': 'facebookexternalhit/1.1' } },
    ));
    const result = await response.text();

    expect(response.status).toBe(200);
    expect(result).toContain('property="og:image" content="https://images.example.com/shared-post.jpg"');
    expect(result).toContain('name="twitter:image" content="https://images.example.com/shared-post.jpg"');
    expect(result).not.toContain('default.jpg');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not make the share metadata request for ordinary pages', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await middleware(new Request('https://www.fabsattire.com/', {
      headers: { accept: 'text/html' },
    }));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
