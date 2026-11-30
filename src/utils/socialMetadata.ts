export interface PostShareMetadata {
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

function removeMeta(html: string, key: string): string {
  const escapedKey = escapeRegExp(key);
  return html.replace(new RegExp(`<meta\\b(?=[^>]*\\b(?:property|name)=["']${escapedKey}["'])[^>]*>\\s*`, 'i'), '');
}

export function applyPostShareMetadata(html: string, metadata: PostShareMetadata, canonicalUrl: string): string {
  let imageUrl: URL;
  try {
    imageUrl = new URL(metadata.imageUrl);
  } catch {
    return html;
  }
  if (imageUrl.protocol !== 'https:') return html;

  const safeTitle = escapeHtml(metadata.title);
  const result = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`);
  let updated = replaceMetaContent(result, 'description', metadata.description);
  updated = replaceMetaContent(updated, 'og:title', metadata.title);
  updated = replaceMetaContent(updated, 'og:description', metadata.description);
  updated = replaceMetaContent(updated, 'og:url', canonicalUrl);
  updated = replaceMetaContent(updated, 'og:image', imageUrl.href);
  updated = replaceMetaContent(updated, 'og:image:secure_url', imageUrl.href);
  updated = replaceMetaContent(updated, 'og:image:alt', metadata.imageAlt);
  updated = replaceMetaContent(updated, 'twitter:title', metadata.title);
  updated = replaceMetaContent(updated, 'twitter:description', metadata.description);
  updated = replaceMetaContent(updated, 'twitter:image', imageUrl.href);
  updated = replaceMetaContent(updated, 'twitter:image:alt', metadata.imageAlt);
  updated = updated.replace(
    /<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i,
    tag => tag.replace(/\bhref=(["'])(.*?)\1/i, (_match, quote: string) => `href=${quote}${escapeHtml(canonicalUrl)}${quote}`),
  );

  if (metadata.imageType && /^image\/[a-z0-9.+-]+$/i.test(metadata.imageType)) {
    updated = replaceMetaContent(updated, 'og:image:type', metadata.imageType);
  } else {
    updated = removeMeta(updated, 'og:image:type');
  }

  for (const [key, value] of [['og:image:width', metadata.imageWidth], ['og:image:height', metadata.imageHeight]] as const) {
    if (Number.isSafeInteger(value) && value! > 0) {
      updated = replaceMetaContent(updated, key, String(value));
    } else {
      updated = removeMeta(updated, key);
    }
  }

  return updated;
}
