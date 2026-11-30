import { describe, expect, it } from 'vitest';
import { applyPostShareMetadata } from './socialMetadata';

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

describe('applyPostShareMetadata', () => {
  it('renders the specific post title, canonical URL, and image into crawler-readable metadata', () => {
    const result = applyPostShareMetadata(html, {
      title: 'Aso & Oke "Weekend" Set',
      description: 'A hand-finished outfit.',
      imageUrl: 'https://images.example.com/post.jpg',
      imageAlt: 'A model wearing the set',
      imageType: 'image/jpeg',
      imageWidth: 1200,
      imageHeight: 900,
    }, 'https://www.fabsattire.com/@maker/post/post-123');

    expect(result).toContain('<title>Aso &amp; Oke &quot;Weekend&quot; Set</title>');
    expect(result).toContain('property="og:image" content="https://images.example.com/post.jpg"');
    expect(result).toContain('name="twitter:image" content="https://images.example.com/post.jpg"');
    expect(result).toContain('property="og:url" content="https://www.fabsattire.com/@maker/post/post-123"');
    expect(result).toContain('rel="canonical" href="https://www.fabsattire.com/@maker/post/post-123"');
    expect(result).toContain('property="og:image:width" content="1200"');
    expect(result).not.toContain('Default image');
  });

  it('leaves default metadata untouched for non-HTTPS images', () => {
    const result = applyPostShareMetadata(html, {
      title: 'Private draft',
      description: 'Not for sharing.',
      imageUrl: 'http://images.example.com/post.jpg',
      imageAlt: 'Draft image',
    }, 'https://www.fabsattire.com/@maker/post/post-123');

    expect(result).toBe(html);
  });
});
