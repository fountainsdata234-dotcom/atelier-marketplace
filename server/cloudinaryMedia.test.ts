import { describe, expect, it } from 'vitest';
import { getSocialPreviewImage, isCloudinaryImageOwnedBy, parseCloudinaryImagePublicId } from './cloudinaryMedia.js';

describe('Cloudinary image URL parsing', () => {
  it('extracts a versioned public ID and removes the delivery extension', () => {
    expect(parseCloudinaryImagePublicId(
      'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/posts/user-123/image.jpg',
      'atelier-test',
    )).toBe('posts/user-123/image');
  });

  it('rejects URLs outside the configured Cloudinary account', () => {
    expect(parseCloudinaryImagePublicId(
      'https://res.cloudinary.com/other-account/image/upload/v1740000000/posts/user-123/image.jpg',
      'atelier-test',
    )).toBeNull();
    expect(parseCloudinaryImagePublicId(
      'https://example.com/atelier-test/image/upload/posts/user-123/image.jpg',
      'atelier-test',
    )).toBeNull();
  });

  it('rejects path traversal and malformed URL encodings', () => {
    expect(parseCloudinaryImagePublicId(
      'https://res.cloudinary.com/atelier-test/image/upload/posts/user-123/%2e%2e/image.jpg',
      'atelier-test',
    )).toBeNull();
    expect(parseCloudinaryImagePublicId(
      'https://res.cloudinary.com/atelier-test/image/upload/posts/user-123/%E0%A4%A.jpg',
      'atelier-test',
    )).toBeNull();
  });

  it('accepts listing images only from their owner folder', () => {
    const url = 'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/posts/user-123/image.jpg';
    expect(isCloudinaryImageOwnedBy(url, 'user-123', 'atelier-test')).toBe(true);
    expect(isCloudinaryImageOwnedBy(url, 'user-1234', 'atelier-test')).toBe(false);
  });
});

describe('merchant social preview images', () => {
  it('creates a landscape automatically cropped image with explicit Open Graph dimensions', () => {
    expect(getSocialPreviewImage(
      'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/profiles/user-123/avatar.jpg',
    )).toEqual({
      imageUrl: 'https://res.cloudinary.com/atelier-test/image/upload/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg/v1740000000/profiles/user-123/avatar.jpg',
      imageType: 'image/jpeg',
      imageWidth: 1200,
      imageHeight: 630,
    });
  });

  it('uses face-aware cropping for merchant avatars', () => {
    expect(getSocialPreviewImage(
      'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/profiles/user-123/avatar.jpg',
      'face',
    ).imageUrl).toContain('/c_fill,g_face,w_1200,h_630,q_auto,f_jpg/');
  });

  it('leaves non-Cloudinary HTTPS profile images unchanged', () => {
    expect(getSocialPreviewImage('https://images.example.com/merchant-avatar.jpg')).toEqual({
      imageUrl: 'https://images.example.com/merchant-avatar.jpg',
    });
  });
});
