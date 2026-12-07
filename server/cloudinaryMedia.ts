import { v2 as cloudinary } from 'cloudinary';

const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
const cloudinaryConfigured = Boolean(
  cloudName
  && process.env.CLOUDINARY_API_KEY?.trim()
  && process.env.CLOUDINARY_API_SECRET?.trim(),
);

if (cloudinaryConfigured) {
  cloudinary.config({
    cloud_name: cloudName,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

export { cloudinary, cloudinaryConfigured };

export interface SocialPreviewImage {
  imageUrl: string;
  imageType?: string;
  imageWidth?: number;
  imageHeight?: number;
}

export function getSocialPreviewImage(value: string, focus: 'auto' | 'face' = 'auto'): SocialPreviewImage {
  const imageUrl = new URL(value);
  if (imageUrl.protocol !== 'https:') throw new Error('Social preview images must use HTTPS.');

  if (imageUrl.hostname === 'res.cloudinary.com' && !imageUrl.search && !imageUrl.hash) {
    const uploadPath = '/image/upload/';
    if (imageUrl.pathname.includes(uploadPath)) {
      const gravity = focus === 'face' ? 'g_face' : 'g_auto';
      imageUrl.pathname = imageUrl.pathname.replace(
        uploadPath,
        `${uploadPath}c_fill,${gravity},w_1200,h_630,q_auto,f_jpg/`,
      );
      return {
        imageUrl: imageUrl.href,
        imageType: 'image/jpeg',
        imageWidth: 1200,
        imageHeight: 630,
      };
    }
  }

  return { imageUrl: imageUrl.href };
}

export function parseCloudinaryImagePublicId(value: string, expectedCloudName: string): string | null {
  try {
    const rawPath = value.match(/^https:\/\/[^/?#]+([^?#]*)/i)?.[1] || '';
    const rawSegments = rawPath.split('/');
    const decodedSegments = rawSegments.map(segment => decodeURIComponent(segment));
    if (decodedSegments.some(segment => segment === '.' || segment === '..' || /[\\/]/.test(segment))) return null;
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.username || url.password || url.port) return null;
    const prefix = `/${expectedCloudName}/image/upload/`;
    if (!url.pathname.startsWith(prefix)) return null;

    const encodedId = url.pathname.slice(prefix.length).split('/');
    if (encodedId[0]?.startsWith('v') && /^v\d+$/.test(encodedId[0])) encodedId.shift();
    const publicId = decodeURIComponent(encodedId.join('/')).replace(/\.[^/.]+$/, '');
    if (!publicId || publicId.split('/').some(part => !part || part === '.' || part === '..')) return null;
    return publicId;
  } catch {
    return null;
  }
}

export function cloudinaryPublicIdFromUrl(value: string): string | null {
  return cloudinaryConfigured ? parseCloudinaryImagePublicId(value, cloudName) : null;
}

export function isOwnedCloudinaryImageUrl(value: unknown, userId: string): value is string {
  return isCloudinaryImageOwnedBy(value, userId, cloudName);
}

export function isCloudinaryImageOwnedBy(value: unknown, userId: string, expectedCloudName: string): value is string {
  if (typeof value !== 'string') return false;
  const publicId = parseCloudinaryImagePublicId(value, expectedCloudName);
  return publicId !== null && publicId.startsWith(`posts/${userId}/`);
}

export function uploadCloudinaryImage(
  buffer: Buffer,
  folder: string,
  fileName: string,
): Promise<{ url: string; publicId: string }> {
  if (!cloudinaryConfigured) return Promise.reject(new Error('Cloudinary is not configured for media uploads.'));
  const publicId = fileName.replace(/\.[^.]+$/, '');
  if (!/^[a-zA-Z0-9_-]+$/.test(publicId) || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(folder)) {
    return Promise.reject(new Error('Cloudinary media path is invalid.'));
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: 'image',
      folder,
      public_id: publicId,
      overwrite: true,
      unique_filename: false,
    }, (error, result) => {
      if (error) {
        reject(error);
        return;
      }
      if (!result?.secure_url || !result.public_id) {
        reject(new Error('Cloudinary returned incomplete media upload data.'));
        return;
      }
      resolve({ url: result.secure_url, publicId: result.public_id });
    });
    stream.end(buffer);
  });
}

export async function deleteCloudinaryImage(publicId: string): Promise<void> {
  if (!cloudinaryConfigured) throw new Error('Cloudinary is not configured to remove this media.');
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(publicId)) {
    throw new Error('Cloudinary media path is invalid; cleanup was not attempted.');
  }
  const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
  if (result.result !== 'ok' && result.result !== 'not found') {
    throw new Error(`Cloudinary did not confirm media cleanup (${result.result}).`);
  }
}

export async function deleteCloudinaryUserMedia(userId: string): Promise<void> {
  if (!cloudinaryConfigured) throw new Error('Cloudinary is not configured to remove account media.');
  if (!/^[a-zA-Z0-9_-]+$/.test(userId)) throw new Error('Account media owner identifier is invalid.');

  for (const folder of ['profiles', 'posts', 'atelier', 'stories']) {
    for (const resourceType of ['image', 'video'] as const) {
      let nextCursor: string | undefined;
      do {
        const result = await cloudinary.api.delete_resources_by_prefix(`${folder}/${userId}/`, {
          resource_type: resourceType,
          type: 'upload',
          max_results: 500,
          invalidate: true,
          ...(nextCursor ? { next_cursor: nextCursor } : {}),
        });
        if (result.deleted && Object.values(result.deleted).some(value => !['ok', 'deleted', 'not found', 'not_found'].includes(String(value)))) {
          throw new Error(`Cloudinary did not confirm ${resourceType} account media cleanup.`);
        }
        nextCursor = typeof result.next_cursor === 'string' ? result.next_cursor : undefined;
      } while (nextCursor);
    }
  }
}
