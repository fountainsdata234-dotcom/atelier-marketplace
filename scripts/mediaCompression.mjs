import sharp from 'sharp';

const maxImageDimension = 2560;

export async function compressMigrationImage(buffer, path) {
  const metadata = await sharp(buffer, { animated: true, limitInputPixels: 40_000_000 }).metadata();
  if (!metadata.width || !metadata.height || !metadata.format) {
    throw new Error(`Image metadata is invalid for Supabase object ${path}.`);
  }

  const optimized = await sharp(buffer, { animated: metadata.pages > 1, limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: maxImageDimension, height: maxImageDimension, fit: 'inside', withoutEnlargement: true })
    [metadata.pages > 1 || metadata.hasAlpha ? 'webp' : 'jpeg'](
      metadata.pages > 1 || metadata.hasAlpha
        ? { quality: 82, effort: 4, alphaQuality: 90 }
        : { quality: 86, progressive: true, mozjpeg: true },
    )
    .toBuffer();

  if (metadata.pages > 1) {
    const optimizedMetadata = await sharp(optimized, { animated: true }).metadata();
    if (optimizedMetadata.pages !== metadata.pages) {
      throw new Error(`Animated image could not be preserved during compression for ${path}.`);
    }
  }

  const mustResize = metadata.width > maxImageDimension || metadata.height > maxImageDimension;
  return optimized.length < buffer.length || mustResize ? optimized : buffer;
}
