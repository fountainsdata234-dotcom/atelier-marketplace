import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { v2 as cloudinary } from 'cloudinary';

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
const cloudApiKey = process.env.CLOUDINARY_API_KEY?.trim();
const cloudApiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
const applyChanges = process.argv.includes('--apply');

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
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
  const paths = [];
  while (pendingFolders.length) {
    const folder = pendingFolders.pop();
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.storage.from('uploads').list(folder, { limit: pageSize, offset });
      if (error) throw error;
      const items = data || [];
      for (const item of items) {
        const path = folder ? `${folder}/${item.name}` : item.name;
        if (item.id) paths.push(path);
        else pendingFolders.push(path);
      }
      if (items.length < pageSize) break;
    }
  }
  return paths;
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

async function uploadToCloudinary(path) {
  const { data, error } = await supabase.storage.from('uploads').download(path);
  if (error) throw error;
  const buffer = Buffer.from(await data.arrayBuffer());
  const publicId = getCloudinaryPublicId(path);
  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: 'auto',
      public_id: publicId,
      overwrite: true,
      unique_filename: false,
    }, (uploadError, uploaded) => {
      if (uploadError) reject(uploadError);
      else if (!uploaded?.secure_url || !uploaded.public_id) reject(new Error(`Cloudinary returned incomplete data for ${path}.`));
      else resolve(uploaded);
    });
    stream.end(buffer);
  });
  return { url: result.secure_url, publicId: result.public_id };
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

const paths = await listStorageObjects();
const referencedUrls = [];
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
          if (path) referencedUrls.push(path);
        } else if (Array.isArray(value)) value.forEach(collect);
        else if (value && typeof value === 'object') Object.values(value).forEach(collect);
      };
      collect(row[field]);
    }
  }
}

console.log(`Supabase uploads discovered: ${paths.length}`);
console.log(`Database references to Supabase uploads: ${referencedUrls.length}`);
const objectPaths = new Set(paths);
const unmatchedReferences = [...new Set(referencedUrls)].filter(path => !objectPaths.has(path));
console.log(`References with no matching bucket object: ${unmatchedReferences.length}`);
if (!applyChanges) {
  console.log('Dry run only. Re-run with --apply to upload media and rewrite database URLs. Supabase originals will be retained.');
} else {
  const uploadedByPath = new Map();
  for (let index = 0; index < paths.length; index += 1) {
    const path = paths[index];
    uploadedByPath.set(path, await uploadToCloudinary(path));
    console.log(`Migrated ${index + 1}/${paths.length} objects.`);
  }
  const updatedRows = await rewriteDatabaseReferences(uploadedByPath);
  console.log(`Database rows updated: ${updatedRows}`);
  console.log('Migration complete. Original Supabase objects were not deleted.');
}
