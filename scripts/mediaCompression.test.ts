import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { compressMigrationImage } from './mediaCompression.mjs';

describe('migration image compression', () => {
  it('resizes and reduces a large photograph before upload', async () => {
    const width = 2700;
    const height = 1200;
    const source = await sharp(randomBytes(width * height * 3), {
      raw: { width, height, channels: 3 },
    }).jpeg({ quality: 100 }).toBuffer();

    const compressed = await compressMigrationImage(source, 'posts/user/listing.jpg');
    const metadata = await sharp(compressed).metadata();

    expect(metadata.width).toBeLessThanOrEqual(2560);
    expect(metadata.height).toBeLessThanOrEqual(2560);
    expect(compressed.length).toBeLessThan(source.length);
  }, 20_000);
});
