import { next } from '@vercel/functions';

const NONCE_FETCH_HEADER = 'x-csp-nonce-fetch';
const SHARE_METADATA_API_ORIGIN = 'https://atelier-marketplace.onrender.com';
const SITE_SHARE_IMAGE_URL = 'https://www.fabsattire.com/assets/fabsattire-social-preview-v1.jpg';

interface ShareMetadata {
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  indexable?: boolean;
  structuredData?: Record<string, unknown>;
  imageType?: string;
  imageWidth?: number;
  imageHeight?: number;
}

const STATIC_PAGE_SHARE_METADATA: Record<string, Pick<ShareMetadata, 'title' | 'description' | 'imageAlt'>> = {
  '/': {
    title: 'Fabsattire | Tailors, Fabrics & Bespoke Fashion',
    description: 'Find skilled tailors, quality fabrics, and distinctive bespoke fashion. Explore maker collections and connect directly on Fabsattire.',
    imageAlt: 'Fabsattire bespoke fashion, fabrics, and tailoring marketplace',
  },
  '/marketplace': {
    title: 'Marketplace | Fabsattire',
    description: 'Explore clothing, fabrics, and bespoke fashion from independent tailors and fabric sellers on the Fabsattire marketplace.',
    imageAlt: 'Explore tailors, fabrics, and fashion on the Fabsattire marketplace',
  },
  '/artisan': {
    title: 'Find an Artisan | Fabsattire',
    description: 'Discover skilled tailors and fashion artisans near you, browse their profiles, and connect directly on Fabsattire.',
    imageAlt: 'Find skilled tailors and fashion artisans on Fabsattire',
  },
  '/about': {
    title: 'About Fabsattire',
    description: 'Learn how Fabsattire connects customers with independent tailors, fashion artisans, and fabric sellers.',
    imageAlt: 'About Fabsattire and its tailoring and fashion community',
  },
  '/contact': {
    title: 'Contact Fabsattire',
    description: 'Get in touch with the Fabsattire team for help with the marketplace, your account, or a partnership.',
    imageAlt: 'Contact the Fabsattire team',
  },
  '/privacy': {
    title: 'Privacy Policy | Fabsattire',
    description: 'Read how Fabsattire handles personal information and protects user privacy.',
    imageAlt: 'Fabsattire privacy policy',
  },
  '/terms': {
    title: 'Terms of Service | Fabsattire',
    description: 'Read the terms that apply when using the Fabsattire marketplace and services.',
    imageAlt: 'Fabsattire terms of service',
  },
};

export function getStaticPageShareMetadata(requestUrl: URL): { metadata: ShareMetadata; canonicalUrl: string } | null {
  const page = STATIC_PAGE_SHARE_METADATA[requestUrl.pathname.replace(/\/$/, '') || '/'];
  if (!page) return null;

  return {
    metadata: {
      ...page,
      imageUrl: SITE_SHARE_IMAGE_URL,
      imageType: 'image/jpeg',
      imageWidth: 1200,
      imageHeight: 630,
    },
    canonicalUrl: new URL(requestUrl.pathname, requestUrl.origin).href,
  };
}

const buildCsp = (nonce: string) =>
  [
    "default-src 'self'",
    "img-src 'self' data: https: blob:",
    "media-src 'self' blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com https://fonts.gstatic.com`,
    `style-src-elem 'self' 'nonce-${nonce}' https://fonts.googleapis.com https://fonts.gstatic.com`,
    "style-src-attr 'unsafe-inline'",
    `script-src 'self' 'nonce-${nonce}' https://*.googleapis.com https://apis.google.com https://www.gstatic.com https://*.gstatic.com`,
    "connect-src 'self' https://atelier-marketplace.onrender.com https://cosdpiistnxfsmoxotqm.supabase.co https://*.firebaseio.com https://*.firebaseapp.com https://*.googleapis.com https://www.googleapis.com https://nominatim.openstreetmap.org https://maps.googleapis.com https://maps.gstatic.com",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.openstreetmap.org",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join('; ');

const injectNonce = (html: string, nonce: string) =>
  html.replace(/<(script|style|link)(\s|>)/gi, (_, tag: string, tail: string) => `<${tag} nonce="${nonce}"${tail}`);

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function replaceMetaContent(html: string, key: string, content: string): string {
  const escapedKey = escapeRegExp(key);
  const pattern = new RegExp(`<meta\\b(?=[^>]*\\b(?:property|name)=["']${escapedKey}["'])[^>]*>`, 'i');
  return html.replace(pattern, tag => tag.replace(
    /\bcontent=(["'])(.*?)\1/i,
    (_match, quote: string) => `content=${quote}${escapeHtml(content)}${quote}`,
  ));
}

function removeMetaTag(html: string, key: string): string {
  const escapedKey = escapeRegExp(key);
  const pattern = new RegExp(`<meta\\b(?=[^>]*\\b(?:property|name)=["']${escapedKey}["'])[^>]*>\\s*`, 'i');
  return html.replace(pattern, '');
}

function removeShareMetadata(html: string): string {
  const keys = [
    'description',
    'og:type',
    'og:site_name',
    'og:title',
    'og:description',
    'og:url',
    'og:image',
    'og:image:secure_url',
    'og:image:type',
    'og:image:width',
    'og:image:height',
    'og:image:alt',
    'twitter:card',
    'twitter:title',
    'twitter:description',
    'twitter:image',
    'twitter:image:alt',
  ];
  return keys.reduce(removeMetaTag, html);
}

function replaceStructuredData(html: string, data: Record<string, unknown>): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const script = `<script id="fabsattire-page-structured-data" type="application/ld+json">${json}</script>`;
  const pattern = /<script\b(?=[^>]*\bid=["']fabsattire-page-structured-data["'])[^>]*>[\s\S]*?<\/script>\s*/i;
  return pattern.test(html)
    ? html.replace(pattern, script)
    : html.replace(/<\/head>/i, `${script}</head>`);
}

export function applyShareMetadata(html: string, metadata: ShareMetadata, canonicalUrl: string): string {
  let imageUrl: URL;
  try {
    imageUrl = new URL(metadata.imageUrl);
  } catch {
    return html;
  }
  if (imageUrl.protocol !== 'https:') return html;

  const safeTitle = escapeHtml(metadata.title);
  let updated = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`);
  updated = replaceMetaContent(updated, 'description', metadata.description);
  updated = replaceMetaContent(updated, 'og:title', metadata.title);
  updated = replaceMetaContent(updated, 'og:description', metadata.description);
  updated = replaceMetaContent(updated, 'og:url', canonicalUrl);
  updated = replaceMetaContent(updated, 'og:image', imageUrl.href);
  updated = replaceMetaContent(updated, 'og:image:secure_url', imageUrl.href);
  updated = replaceMetaContent(updated, 'og:image:alt', metadata.imageAlt);
  const imageType = metadata.imageType && /^image\/(?:jpeg|png|webp|gif)$/i.test(metadata.imageType)
    ? metadata.imageType
    : undefined;
  const imageWidth = Number.isSafeInteger(metadata.imageWidth) && Number(metadata.imageWidth) > 0
    ? String(metadata.imageWidth)
    : undefined;
  const imageHeight = Number.isSafeInteger(metadata.imageHeight) && Number(metadata.imageHeight) > 0
    ? String(metadata.imageHeight)
    : undefined;
  updated = imageType ? replaceMetaContent(updated, 'og:image:type', imageType) : removeMetaTag(updated, 'og:image:type');
  updated = imageWidth ? replaceMetaContent(updated, 'og:image:width', imageWidth) : removeMetaTag(updated, 'og:image:width');
  updated = imageHeight ? replaceMetaContent(updated, 'og:image:height', imageHeight) : removeMetaTag(updated, 'og:image:height');
  updated = replaceMetaContent(updated, 'twitter:title', metadata.title);
  updated = replaceMetaContent(updated, 'twitter:description', metadata.description);
  updated = replaceMetaContent(updated, 'twitter:image', imageUrl.href);
  updated = replaceMetaContent(updated, 'twitter:image:alt', metadata.imageAlt);
  if (typeof metadata.indexable === 'boolean') {
    const robots = metadata.indexable ? 'index,follow,max-image-preview:large' : 'noindex,follow';
    updated = replaceMetaContent(updated, 'robots', robots);
    updated = replaceMetaContent(updated, 'googlebot', robots);
  }
  if (metadata.structuredData) updated = replaceStructuredData(updated, metadata.structuredData);
  updated = updated.replace(
    /<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i,
    tag => tag.replace(/\bhref=(["'])(.*?)\1/i, (_match, quote: string) => `href=${quote}${escapeHtml(canonicalUrl)}${quote}`),
  );
  return updated;
}

export function getShareMetadataRequest(requestUrl: URL): { apiPath: string; canonicalUrl: string } | null {
  const queryPostId = requestUrl.searchParams.get('post');
  if (queryPostId && /^[0-9a-f-]{36}$/i.test(queryPostId)) {
    return {
      apiPath: `/api/public/share/posts/${encodeURIComponent(queryPostId)}`,
      canonicalUrl: requestUrl.href,
    };
  }

  const querySellerHandle = requestUrl.searchParams.get('seller');
  if (querySellerHandle && /^[a-z0-9._-]+$/i.test(querySellerHandle.replace(/^@/, ''))) {
    return {
      apiPath: `/api/public/share/profiles/${encodeURIComponent(querySellerHandle.replace(/^@/, ''))}`,
      canonicalUrl: requestUrl.href,
    };
  }

  const collectionMatch = requestUrl.pathname.match(/^\/@([^/]+)\/collection\/([^/]+)$/i);
  if (collectionMatch) {
    let handle: string;
    let collectionId: string;
    try {
      handle = decodeURIComponent(collectionMatch[1]);
      collectionId = decodeURIComponent(collectionMatch[2]);
    } catch {
      return null;
    }
    return {
      apiPath: `/api/public/share/collections/${encodeURIComponent(handle)}/${encodeURIComponent(collectionId)}`,
      canonicalUrl: `${requestUrl.origin}${requestUrl.pathname}`,
    };
  }

  const profileMatch = requestUrl.pathname.match(/^\/@([^/]+)$/i);
  if (profileMatch) {
    let handle: string;
    try {
      handle = decodeURIComponent(profileMatch[1]);
    } catch {
      return null;
    }
    return {
      apiPath: `/api/public/share/profiles/${encodeURIComponent(handle)}`,
      canonicalUrl: `${requestUrl.origin}${requestUrl.pathname}`,
    };
  }

  const postMatch = requestUrl.pathname.match(/^\/@[^/]+\/post\/([^/]+)$/i);
  if (postMatch) {
    let postId: string;
    try {
      postId = decodeURIComponent(postMatch[1]);
    } catch {
      return null;
    }
    return {
      apiPath: `/api/public/share/posts/${encodeURIComponent(postId)}`,
      canonicalUrl: `${requestUrl.origin}${requestUrl.pathname}`,
    };
  }

  const referenceMatch = requestUrl.pathname.match(/^\/inspiration\/([0-9a-f-]{36})$/i);
  const legacyReferenceId = requestUrl.pathname === '/marketplace'
    ? requestUrl.searchParams.get('inspiration')
    : null;
  const referenceId = referenceMatch?.[1] || legacyReferenceId;
  if (!referenceId || !/^[0-9a-f-]{36}$/i.test(referenceId)) return null;

  const canonicalUrl = new URL(`/inspiration/${encodeURIComponent(referenceId)}`, requestUrl.origin);
  if (requestUrl.searchParams.get('share') === 'v2') {
    canonicalUrl.searchParams.set('share', 'v2');
  }

  return {
    apiPath: `/api/public/share/style-references/${encodeURIComponent(referenceId)}`,
    canonicalUrl: canonicalUrl.href,
  };
}

async function getShareMetadata(
  shareRequest: ReturnType<typeof getShareMetadataRequest>,
): Promise<{ metadata: ShareMetadata | null; notFound: boolean }> {
  if (!shareRequest) return { metadata: null, notFound: false };

  try {
    const metadataUrl = new URL(shareRequest.apiPath, SHARE_METADATA_API_ORIGIN);
    const response = await fetch(metadataUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      if (response.status >= 500) console.error('Share metadata service returned an error.', response.status);
      return { metadata: null, notFound: response.status === 400 || response.status === 404 };
    }

    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') return { metadata: null, notFound: false };

    const record = data as Record<string, unknown>;
    if (typeof record.title !== 'string'
      || typeof record.description !== 'string'
      || typeof record.imageUrl !== 'string'
      || typeof record.imageAlt !== 'string') {
      console.error('Share metadata service returned an invalid response.');
      return { metadata: null, notFound: false };
    }

    const imageUrl = new URL(record.imageUrl);
    if (imageUrl.protocol !== 'https:') {
      console.error('Share metadata service returned a non-HTTPS image URL.');
      return { metadata: null, notFound: false };
    }

    return {
      notFound: false,
      metadata: {
        title: record.title,
        description: record.description,
        imageUrl: imageUrl.href,
        imageAlt: record.imageAlt,
        ...(typeof record.indexable === 'boolean' ? { indexable: record.indexable } : {}),
        ...(record.structuredData && typeof record.structuredData === 'object'
          ? { structuredData: record.structuredData as Record<string, unknown> }
          : {}),
        ...(typeof record.imageType === 'string' ? { imageType: record.imageType } : {}),
        ...(typeof record.imageWidth === 'number' ? { imageWidth: record.imageWidth } : {}),
        ...(typeof record.imageHeight === 'number' ? { imageHeight: record.imageHeight } : {}),
      },
    };
  } catch (error) {
    console.error('Unable to load share metadata.', error);
    return { metadata: null, notFound: false };
  }
}

export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?!html$|xml$)[^/]+$).*)'],
};

export default async function middleware(request: Request) {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const csp = buildCsp(nonce);

  if (request.headers.get(NONCE_FETCH_HEADER) === '1') {
    return next({ headers: { 'Content-Security-Policy': csp } });
  }

  const accept = request.headers.get('accept') || '';
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return next({ headers: { 'Content-Security-Policy': csp } });
  }

  const requestUrl = new URL(request.url);
  if (requestUrl.pathname === '/sitemap-collections.xml') {
    try {
      const sitemapResponse = await fetch(new URL('/api/public/seo/collections-sitemap.xml', SHARE_METADATA_API_ORIGIN), {
        method: request.method,
        headers: { Accept: 'application/xml' },
        signal: AbortSignal.timeout(8000),
      });
      const sitemapHeaders = new Headers(sitemapResponse.headers);
      sitemapHeaders.set('Content-Security-Policy', csp);
      if (!sitemapHeaders.has('Content-Type')) sitemapHeaders.set('Content-Type', 'application/xml; charset=utf-8');
      return new Response(request.method === 'HEAD' ? null : sitemapResponse.body, {
        status: sitemapResponse.status,
        statusText: sitemapResponse.statusText,
        headers: sitemapHeaders,
      });
    } catch (error) {
      console.error('Collection sitemap could not be loaded.', error);
      return new Response('Collection sitemap is temporarily unavailable.', {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Content-Security-Policy': csp,
          'Content-Type': 'text/plain; charset=utf-8',
        },
      });
    }
  }

  const isPostShareRoute = /^\/@[^/]+\/post\/[^/]+$/i.test(requestUrl.pathname);
  const isProfileShareRoute = /^\/@[^/]+$/i.test(requestUrl.pathname);
  const isCollectionShareRoute = /^\/@[^/]+\/collection\/[^/]+$/i.test(requestUrl.pathname);
  const isStyleReferenceShareRoute = /^\/inspiration\/[0-9a-f-]{36}$/i.test(requestUrl.pathname)
    || (requestUrl.pathname === '/marketplace' && requestUrl.searchParams.has('inspiration'));
  const staticPageShareMetadata = getStaticPageShareMetadata(requestUrl);
  const isQueryShareRoute = Boolean(requestUrl.searchParams.get('seller') || requestUrl.searchParams.get('post'));
  if (!accept.includes('text/html') && !isProfileShareRoute && !isPostShareRoute && !isCollectionShareRoute && !isStyleReferenceShareRoute && !staticPageShareMetadata && !isQueryShareRoute) {
    return next({ headers: { 'Content-Security-Policy': csp } });
  }

  const originHeaders = new Headers(request.headers);
  originHeaders.set(NONCE_FETCH_HEADER, '1');
  const originResponse = await fetch(request.url, {
    method: request.method,
    headers: originHeaders,
    redirect: 'manual',
  });

  const contentType = originResponse.headers.get('content-type') || '';
  const headers = new Headers(originResponse.headers);
  headers.set('Content-Security-Policy', csp);

  if (!contentType.includes('text/html')) {
    return new Response(originResponse.body, {
      status: originResponse.status,
      statusText: originResponse.statusText,
      headers,
    });
  }

  headers.delete('content-length');
  headers.delete('content-encoding');

  if (request.method === 'HEAD') {
    return new Response(null, {
      status: originResponse.status,
      statusText: originResponse.statusText,
      headers,
    });
  }

  const html = await originResponse.text();
  const shareMetadataRequest = getShareMetadataRequest(requestUrl);
  const { metadata: shareMetadata, notFound } = await getShareMetadata(shareMetadataRequest);
  if (shareMetadataRequest && !shareMetadata) {
    const title = notFound ? 'Page not found | Fabsattire' : 'Share preview temporarily unavailable | Fabsattire';
    const noIndexHtml = replaceMetaContent(
      replaceMetaContent(
        removeShareMetadata(html).replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, `<title>${title}</title>`),
        'robots',
        'noindex,follow',
      ),
      'googlebot',
      'noindex,follow',
    );
    headers.set('Cache-Control', 'no-store');
    if (!notFound) headers.set('Retry-After', '60');
    return new Response(injectNonce(noIndexHtml, nonce), {
      status: notFound ? 404 : 503,
      statusText: notFound ? 'Not Found' : 'Service Unavailable',
      headers,
    });
  }
  const pageMetadata = shareMetadata || (!shareMetadataRequest ? staticPageShareMetadata?.metadata : null);
  const pageCanonicalUrl = shareMetadataRequest?.canonicalUrl || staticPageShareMetadata?.canonicalUrl || `${requestUrl.origin}${requestUrl.pathname}`;
  const pageHtml = pageMetadata
    ? applyShareMetadata(html, pageMetadata, pageCanonicalUrl)
    : html;
  return new Response(injectNonce(pageHtml, nonce), {
    status: originResponse.status,
    statusText: originResponse.statusText,
    headers,
  });
}
