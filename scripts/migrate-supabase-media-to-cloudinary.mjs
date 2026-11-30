import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { v2 as cloudinary } from 'cloudinary';
import { compressMigrationImage } from './mediaCompression.mjs';

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
const cloudApiKey = process.env.CLOUDINARY_API_KEY?.trim();
const cloudApiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
const applyChanges = process.argv.includes('--apply');
const deleteSupabase = process.argv.includes('--delete-supabase');
const showDetails = process.argv.includes('--details');

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
}
if (deleteSupabase && !applyChanges) {
  throw new Error('--delete-supabase requires --apply.');
}
if (applyChanges && (!cloudName || !cloudApiKey || !cloudApiSecret)) {
  throw new Error('Cloudinary credentials are required when running with --apply.');
}
if (cloudName && cloudApiKey && cloudApiSecret) {
  cloudinary.config({ cloud_name: cloudName, api_key: cloudApiKey, api_secret: cloudApiSecret });
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const pageSize = 1000;

async function listStorageObjects() {
  const pendingFolders = [''];
  const objects = [];
  while (pendingFolders.length) {
    const folder = pendingFolders.pop();
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.storage.from('uploads').list(folder, { limit: pageSize, offset });
      if (error) throw error;
      const items = data || [];
      for (const item of items) {
        if (item.name === '.emptyFolderPlaceholder') continue;
        const path = folder ? `${folder}/${item.name}` : item.name;
        if (item.id) {
          const metadata = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
          const size = Number(metadata.size || 0);
          objects.push({
            path,
            size: Number.isFinite(size) && size > 0 ? size : 0,
            contentType: typeof metadata.mimetype === 'string' ? metadata.mimetype : '',
          });
        } else {
          pendingFolders.push(path);
        }
      }
      if (items.length < pageSize) break;
    }
  }
  return objects;
}

async function listRows(table, columns) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from(table).select(columns).range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

function getStoragePath(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    const root = new URL(supabaseUrl);
    const prefix = '/storage/v1/object/public/uploads/';
    if (url.origin !== root.origin || !url.pathname.startsWith(prefix)) return null;
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    return path && !path.split('/').some(part => !part || part === '.' || part === '..') ? path : null;
  } catch {
    return null;
  }
}

function getCloudinaryPublicId(path) {
  const hash = createHash('sha256').update(path).digest('hex');
  const segments = path.split('/');
  if (['profiles', 'posts', 'atelier', 'stories'].includes(segments[0]) && segments.length >= 3) {
    return `${segments[0]}/${segments[1]}/migrated-${hash}`;
  }
  return `migrated/${hash}`;
}

function contentTypeFor(path, contentType) {
  if (contentType) return contentType.toLowerCase();
  const extension = path.split('.').pop()?.toLowerCase();
  const contentTypes = {
    avif: 'image/avif',
    gif: 'image/gif',
    heic: 'image/heic',
    heif: 'image/heif',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    mov: 'video/quicktime',
    mp4: 'video/mp4',
    png: 'image/png',
    webm: 'video/webm',
    webp: 'image/webp',
  };
  return contentTypes[extension] || 'application/octet-stream';
}

async function uploadToCloudinary(object) {
  const { path } = object;
  const { data, error } = await supabase.storage.from('uploads').download(path);
  if (error) throw error;
  const sourceBuffer = Buffer.from(await data.arrayBuffer());
  const contentType = contentTypeFor(path, object.contentType || data.type);
  const isImage = contentType.startsWith('image/');
  const isVideo = contentType.startsWith('video/');
  if (!isImage && !isVideo) throw new Error(`Unsupported media type for Supabase object ${path}: ${contentType}.`);
  const buffer = isImage ? await compressMigrationImage(sourceBuffer, path) : sourceBuffer;
  const publicId = getCloudinaryPublicId(path);
  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: isVideo ? 'video' : 'image',
      public_id: publicId,
      overwrite: true,
      unique_filename: false,
      ...(isVideo ? {
        transformation: [{
          width: 1080,
          height: 1920,
          crop: 'limit',
          quality: 'auto:good',
          video_codec: 'auto',
          format: 'mp4',
        }],
      } : {}),
    }, (uploadError, uploaded) => {
      if (uploadError) reject(uploadError);
      else if (!uploaded?.secure_url || !uploaded.public_id) reject(new Error(`Cloudinary returned incomplete data for ${path}.`));
      else resolve(uploaded);
    });
    stream.end(buffer);
  });
  return {
    url: result.secure_url,
    publicId: result.public_id,
    sourceBytes: sourceBuffer.length,
    uploadBytes: buffer.length,
    storedBytes: Number(result.bytes || 0),
  };
}

function replaceNestedUrls(value, uploadedByPath) {
  if (typeof value === 'string') {
    const path = getStoragePath(value);
    return path ? uploadedByPath.get(path)?.url || value : value;
  }
  if (Array.isArray(value)) return value.map(item => replaceNestedUrls(item, uploadedByPath));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceNestedUrls(item, uploadedByPath)]));
}

async function updateRow(table, id, values) {
  const { error } = await supabase.from(table).update(values).eq('id', id);
  if (error) throw error;
}

async function rewriteDatabaseReferences(uploadedByPath) {
  let updatedRows = 0;
  const tables = [
    { name: 'profiles', columns: 'id,avatar_url' },
    { name: 'posts', columns: 'id,image_url,image_assets' },
    { name: 'tailor_stories', columns: 'id,media_url,thumbnail_url,cloudinary_public_id' },
    { name: 'seller_collections', columns: 'id,image_urls' },
    { name: 'marketplace_style_references', columns: 'id,image_url,storage_path' },
  ];

  for (const table of tables) {
    const rows = await listRows(table.name, table.columns);
    for (const row of rows) {
      const changes = {};
      if (table.name === 'profiles') {
        const avatarUrl = replaceNestedUrls(row.avatar_url, uploadedByPath);
        if (avatarUrl !== row.avatar_url) changes.avatar_url = avatarUrl;
      } else if (table.name === 'posts') {
        const imageUrl = replaceNestedUrls(row.image_url, uploadedByPath);
        const imageAssets = replaceNestedUrls(row.image_assets, uploadedByPath);
        if (imageUrl !== row.image_url) changes.image_url = imageUrl;
        if (JSON.stringify(imageAssets) !== JSON.stringify(row.image_assets)) changes.image_assets = imageAssets;
      } else if (table.name === 'tailor_stories') {
        const mediaUrl = replaceNestedUrls(row.media_url, uploadedByPath);
        const thumbnailUrl = replaceNestedUrls(row.thumbnail_url, uploadedByPath);
        if (mediaUrl !== row.media_url) {
          changes.media_url = mediaUrl;
          const path = getStoragePath(row.media_url);
          const uploaded = path ? uploadedByPath.get(path) : undefined;
          if (uploaded) changes.cloudinary_public_id = uploaded.publicId;
        }
        if (thumbnailUrl !== row.thumbnail_url) changes.thumbnail_url = thumbnailUrl;
      } else if (table.name === 'seller_collections') {
        const imageUrls = replaceNestedUrls(row.image_urls, uploadedByPath);
        if (JSON.stringify(imageUrls) !== JSON.stringify(row.image_urls)) changes.image_urls = imageUrls;
      } else if (table.name === 'marketplace_style_references') {
        const imageUrl = replaceNestedUrls(row.image_url, uploadedByPath);
        if (imageUrl !== row.image_url) {
          changes.image_url = imageUrl;
          const path = getStoragePath(row.image_url);
          const uploaded = path ? uploadedByPath.get(path) : undefined;
          if (uploaded) changes.storage_path = `cloudinary:${uploaded.publicId}`;
        }
      }
      if (Object.keys(changes).length) {
        await updateRow(table.name, row.id, changes);
        updatedRows += 1;
      }
    }
  }
  return updatedRows;
}

async function collectReferencedStoragePaths() {
  const paths = [];
  for (const table of [
    { name: 'profiles', columns: 'avatar_url', fields: ['avatar_url'] },
    { name: 'posts', columns: 'image_url,image_assets', fields: ['image_url', 'image_assets'] },
    { name: 'tailor_stories', columns: 'media_url,thumbnail_url', fields: ['media_url', 'thumbnail_url'] },
    { name: 'seller_collections', columns: 'image_urls', fields: ['image_urls'] },
    { name: 'marketplace_style_references', columns: 'image_url', fields: ['image_url'] },
  ]) {
    const rows = await listRows(table.name, table.columns);
    for (const row of rows) {
      for (const field of table.fields) {
        const collect = value => {
          if (typeof value === 'string') {
            const path = getStoragePath(value);
            if (path) paths.push(path);
          } else if (Array.isArray(value)) value.forEach(collect);
          else if (value && typeof value === 'object') Object.values(value).forEach(collect);
        };
        collect(row[field]);
      }
    }
  }
  return paths;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const objects = await listStorageObjects();
const paths = objects.map(object => object.path);
const referencedUrls = await collectReferencedStoragePaths();
const totalBytes = objects.reduce((total, object) => total + object.size, 0);
const unknownSizeObjects = objects.filter(object => !object.size).length;
const objectsByType = {};
for (const object of objects) {
  const type = contentTypeFor(object.path, object.contentType);
  objectsByType[type] = (objectsByType[type] || 0) + 1;
}
console.log(`Supabase uploads discovered: ${objects.length} (${formatBytes(totalBytes)} known size, ${unknownSizeObjects} size unknown)`);
console.log(`Database references to Supabase uploads: ${referencedUrls.length}`);
console.log(`Objects by media type: ${JSON.stringify(objectsByType)}`);
if (showDetails) {
  for (const object of objects) {
    console.log(`${object.path}\t${object.size ? formatBytes(object.size) : 'size unavailable'}\t${contentTypeFor(object.path, object.contentType)}`);
  }
}
const objectPaths = new Set(paths);
const unmatchedReferences = [...new Set(referencedUrls)].filter(path => !objectPaths.has(path));
console.log(`References with no matching bucket object: ${unmatchedReferences.length}`);
if (!applyChanges) {
  console.log('Inventory only. Re-run with --apply to compress/upload media and rewrite database references.');
  console.log('Use --apply --delete-supabase only after reviewing the inventory; it verifies references before removing copied objects.');
} else {
  const uploadedByPath = new Map();
  let uploadedSourceBytes = 0;
  let uploadedBytes = 0;
  let cloudinaryStoredBytes = 0;
  for (let index = 0; index < objects.length; index += 1) {
    const object = objects[index];
    const uploaded = await uploadToCloudinary(object);
    uploadedByPath.set(object.path, uploaded);
    uploadedSourceBytes += uploaded.sourceBytes;
    uploadedBytes += uploaded.uploadBytes;
    cloudinaryStoredBytes += uploaded.storedBytes;
    console.log(`Migrated ${index + 1}/${objects.length} objects.`);
  }
  const updatedRows = await rewriteDatabaseReferences(uploadedByPath);
  console.log(`Database rows updated: ${updatedRows}`);
  const remainingReferences = [...new Set(await collectReferencedStoragePaths())]
    .filter(path => uploadedByPath.has(path));
  if (remainingReferences.length) {
    throw new Error(`${remainingReferences.length} database references still point to migrated Supabase objects; source files were retained.`);
  }
  console.log(`Source bytes: ${formatBytes(uploadedSourceBytes)}; sent to Cloudinary: ${formatBytes(uploadedBytes)}; Cloudinary stored bytes: ${formatBytes(cloudinaryStoredBytes)}.`);

  if (deleteSupabase) {
    if (unmatchedReferences.length) {
      console.warn(`${unmatchedReferences.length} database references already point to missing Supabase objects; their fields will be left unchanged.`);
    }
    const currentObjects = await listStorageObjects();
    const currentByPath = new Map(currentObjects.map(object => [object.path, object]));
    const changedObjects = objects.filter(object => {
      const current = currentByPath.get(object.path);
      return !current || current.size !== object.size || current.contentType !== object.contentType;
    });
    const initialPaths = new Set(paths);
    const addedObjects = currentObjects.filter(object => !initialPaths.has(object.path));
    if (changedObjects.length || addedObjects.length) {
      throw new Error('Supabase uploads changed during migration; cleanup was stopped. Pause uploads and rerun the migration.');
    }
    for (let offset = 0; offset < paths.length; offset += 100) {
      const { error: removeError } = await supabase.storage.from('uploads').remove(paths.slice(offset, offset + 100));
      if (removeError) throw removeError;
    }
    const remainingObjects = await listStorageObjects();
    if (remainingObjects.length) {
      throw new Error(`${remainingObjects.length} Supabase objects remain after cleanup.`);
    }
    console.log(`Removed ${paths.length} migrated objects from the Supabase uploads bucket.`);
  } else {
    console.log('Supabase originals were retained. Add --delete-supabase to remove them after verified migration.');
  }
}
