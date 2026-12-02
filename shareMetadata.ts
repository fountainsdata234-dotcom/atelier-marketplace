export interface ShareMetadata {
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  imageType?: string;
  imageWidth?: number;
  imageHeight?: number;
}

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

  return {
    apiPath: `/api/public/share/style-references/${encodeURIComponent(referenceId)}`,
    canonicalUrl: `${requestUrl.origin}/inspiration/${encodeURIComponent(referenceId)}`,
  };
}
