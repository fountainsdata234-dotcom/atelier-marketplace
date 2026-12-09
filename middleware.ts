import { next } from '@vercel/functions';

const NONCE_FETCH_HEADER = 'x-csp-nonce-fetch';
const SHARE_METADATA_API_ORIGIN = 'https://atelier-marketplace.onrender.com';

interface ShareMetadata {
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  imageType?: string;
  imageWidth?: number;
  imageHeight?: number;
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
  updated = updated.replace(
    /<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i,
    tag => tag.replace(/\bhref=(["'])(.*?)\1/i, (_match, quote: string) => `href=${quote}${escapeHtml(canonicalUrl)}${quote}`),
  );
  return updated;
}

export function getShareMetadataRequest(requestUrl: URL): { apiPath: string; canonicalUrl: string } | null {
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
): Promise<ShareMetadata | null> {
  if (!shareRequest) return null;

  try {
    const metadataUrl = new URL(shareRequest.apiPath, SHARE_METADATA_API_ORIGIN);
    const response = await fetch(metadataUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      if (response.status >= 500) console.error('Share metadata service returned an error.', response.status);
      return null;
    }

    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') return null;

    const record = data as Record<string, unknown>;
    if (typeof record.title !== 'string'
      || typeof record.description !== 'string'
      || typeof record.imageUrl !== 'string'
      || typeof record.imageAlt !== 'string') {
      console.error('Share metadata service returned an invalid response.');
      return null;
    }

    return {
      title: record.title,
      description: record.description,
      imageUrl: record.imageUrl,
      imageAlt: record.imageAlt,
      ...(typeof record.imageType === 'string' ? { imageType: record.imageType } : {}),
      ...(typeof record.imageWidth === 'number' ? { imageWidth: record.imageWidth } : {}),
      ...(typeof record.imageHeight === 'number' ? { imageHeight: record.imageHeight } : {}),
    };
  } catch (error) {
    console.error('Unable to load share metadata.', error);
    return null;
  }
}

export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?!html$)[^/]+$).*)'],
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
  const isPostShareRoute = /^\/@[^/]+\/post\/[^/]+$/i.test(requestUrl.pathname);
  const isProfileShareRoute = /^\/@[^/]+$/i.test(requestUrl.pathname);
  const isStyleReferenceShareRoute = /^\/inspiration\/[0-9a-f-]{36}$/i.test(requestUrl.pathname)
    || (requestUrl.pathname === '/marketplace' && requestUrl.searchParams.has('inspiration'));
  const isKnownShareRoute = isProfileShareRoute || isPostShareRoute || isStyleReferenceShareRoute;
  if (!accept.includes('text/html') && !isProfileShareRoute && !isPostShareRoute && !isStyleReferenceShareRoute) {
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
    const isAppShellFallback = isKnownShareRoute
      && originResponse.status === 404
      && contentType.includes('text/html');
    return new Response(null, {
      status: isAppShellFallback ? 200 : originResponse.status,
      statusText: isAppShellFallback ? 'OK' : originResponse.statusText,
      headers,
    });
  }

  const html = await originResponse.text();
  const shareMetadataRequest = getShareMetadataRequest(requestUrl);
  const shareMetadata = await getShareMetadata(shareMetadataRequest);
  const pageHtml = shareMetadata
    ? applyShareMetadata(html, shareMetadata, shareMetadataRequest?.canonicalUrl || `${requestUrl.origin}${requestUrl.pathname}`)
    : html;
  const isAppShellFallback = isKnownShareRoute
    && originResponse.status === 404
    && contentType.includes('text/html');
  return new Response(injectNonce(pageHtml, nonce), {
    status: isAppShellFallback ? 200 : originResponse.status,
    statusText: isAppShellFallback ? 'OK' : originResponse.statusText,
    headers,
  });
}
