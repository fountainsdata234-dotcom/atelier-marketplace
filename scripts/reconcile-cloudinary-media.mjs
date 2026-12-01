import { createClient } from '@supabase/supabase-js';
import { v2 as cloudinary } from 'cloudinary';

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
const cloudApiKey = process.env.CLOUDINARY_API_KEY?.trim();
const cloudApiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
const supabaseOrigin = (() => {
  try { return new URL(supabaseUrl).origin; } catch { return ''; }
})();
const applyChanges = process.argv.includes('--apply');
const pageSize = 500;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
}
if (!cloudName || !cloudApiKey || !cloudApiSecret) {
  throw new Error('Cloudinary credentials are required to audit stored media.');
}

cloudinary.config({ cloud_name: cloudName, api_key: cloudApiKey, api_secret: cloudApiSecret });
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const resourceCache = new Map();

function cloudinaryResourceFromUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.username || url.password || url.port) return null;
    const prefix = `/${cloudName}/`;
    if (!url.pathname.startsWith(prefix)) return null;
    const segments = url.pathname.slice(prefix.length).split('/');
    const resourceType = segments.shift();
    if ((resourceType !== 'image' && resourceType !== 'video') || segments.shift() !== 'upload') return null;
    const versionIndex = segments.findIndex(segment => /^v\d+$/.test(segment));
    if (versionIndex < 0) return null;
    const publicId = decodeURIComponent(segments.slice(versionIndex + 1).join('/')).replace(/\.[^/.]+$/, '');
    if (!publicId || publicId.split('/').some(part => !part || part === '.' || part === '..')) return null;
    return { publicId, resourceType };
  } catch {
    return null;
  }
}

function isLegacySupabaseUpload(value) {
  if (typeof value !== 'string' || !supabaseOrigin) return false;
  try {
    const url = new URL(value);
    return url.origin === supabaseOrigin && url.pathname.startsWith('/storage/v1/object/public/uploads/');
  } catch {
    return false;
  }
}

async function resourceExists(resource) {
  const key = `${resource.resourceType}:${resource.publicId}`;
  if (!resourceCache.has(key)) {
    resourceCache.set(key, cloudinary.api.resource(resource.publicId, {
      resource_type: resource.resourceType,
      type: 'upload',
    }).then(() => true).catch(error => {
      if (Number(error?.http_code || error?.error?.http_code) === 404) return false;
      throw new Error('Cloudinary could not verify one or more media references.');
    }));
  }
  return resourceCache.get(key);
}

async function mediaUrlExists(value) {
  if (isLegacySupabaseUpload(value)) return false;
  const resource = cloudinaryResourceFromUrl(value);
  return !resource || resourceExists(resource);
}

async function listRows(table, columns) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from(table).select(columns).range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

async function runPool(items, concurrency, callback) {
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      await callback(items[index], index);
    }
  }));
}

async function auditProfiles() {
  const profiles = await listRows('profiles', 'id,avatar_url');
  let missing = 0;
  await runPool(profiles, 5, async profile => {
    if (await mediaUrlExists(profile.avatar_url)) return;
    missing += 1;
    if (applyChanges) {
      const { error } = await supabase.from('profiles').update({ avatar_url: '' }).eq('id', profile.id);
      if (error) throw error;
    }
  });
  return { scanned: profiles.length, missing };
}

async function auditPosts() {
  const posts = await listRows('posts', 'id,image_url,image_assets,status,updated_at');
  let missingAssets = 0;
  let postsWithoutMedia = 0;
  await runPool(posts, 5, async post => {
    const assets = Array.isArray(post.image_assets) ? post.image_assets : [];
    const candidates = assets.length > 0
      ? assets
      : (typeof post.image_url === 'string' && post.image_url ? [{ url: post.image_url }] : []);
    const availableAssets = [];
    let removed = 0;
    for (const asset of candidates) {
      if (!asset || typeof asset !== 'object' || typeof asset.url !== 'string') continue;
      const mainExists = await mediaUrlExists(asset.url);
      const thumbnailExists = typeof asset.thumbnailUrl === 'string'
        && await mediaUrlExists(asset.thumbnailUrl);
      if (!mainExists || (asset.thumbnailUrl && !thumbnailExists)) removed += 1;
      if (!mainExists && !thumbnailExists) {
        continue;
      }
      const primaryUrl = mainExists ? asset.url : asset.thumbnailUrl;
      const thumbnailUrl = thumbnailExists ? asset.thumbnailUrl : primaryUrl;
      availableAssets.push({
        ...asset,
        url: primaryUrl,
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
      });
    }
    if (removed === 0 && availableAssets.length === assets.length && (availableAssets[0]?.url || '') === (post.image_url || '')) return;
    missingAssets += removed;
    const nextPrimaryUrl = availableAssets[0]?.url || '';
    const updates = {
      image_url: nextPrimaryUrl,
      image_assets: availableAssets,
      updated_at: new Date().toISOString(),
      ...(!availableAssets.length && post.status === 'published' ? { status: 'paused' } : {}),
    };
    if (!availableAssets.length) postsWithoutMedia += 1;
    if (applyChanges) {
      const { error } = await supabase.from('posts').update(updates).eq('id', post.id);
      if (error) throw error;
    }
  });
  return { scanned: posts.length, missingAssets, postsWithoutMedia };
}

async function auditCollections() {
  const collections = await listRows('seller_collections', 'id,image_urls');
  let missing = 0;
  await runPool(collections, 5, async collection => {
    if (!Array.isArray(collection.image_urls)) return;
    const retained = [];
    for (const url of collection.image_urls) {
      if (await mediaUrlExists(url)) retained.push(url);
      else missing += 1;
    }
    if (retained.length === collection.image_urls.length || !applyChanges) return;
    const { error } = await supabase.from('seller_collections').update({ image_urls: retained }).eq('id', collection.id);
    if (error) throw error;
  });
  return { scanned: collections.length, missing };
}

async function auditStories() {
  const stories = await listRows('tailor_stories', 'id,media_type,media_url,cloudinary_public_id');
  const missingIds = [];
  await runPool(stories, 5, async story => {
    const resource = cloudinaryResourceFromUrl(story.media_url);
    if (!resource) {
      if (isLegacySupabaseUpload(story.media_url)) {
        missingIds.push(story.id);
        return;
      }
      if (typeof story.cloudinary_public_id === 'string' && story.cloudinary_public_id.startsWith('stories/')) {
        const resourceType = story.media_type === 'video' ? 'video' : 'image';
        const exists = await resourceExists({ publicId: story.cloudinary_public_id, resourceType });
        if (!exists) missingIds.push(story.id);
      }
      return;
    }
    if (!await resourceExists(resource)) missingIds.push(story.id);
  });
  if (applyChanges && missingIds.length) {
    const { error } = await supabase.from('tailor_stories').delete().in('id', missingIds);
    if (error) throw error;
  }
  return { scanned: stories.length, missing: missingIds.length };
}

async function auditStyleReferences() {
  const references = await listRows('marketplace_style_references', 'id,image_url');
  const missingIds = [];
  await runPool(references, 5, async reference => {
    if (!await mediaUrlExists(reference.image_url)) missingIds.push(reference.id);
  });
  if (applyChanges && missingIds.length) {
    const { error } = await supabase.from('marketplace_style_references').delete().in('id', missingIds);
    if (error) throw error;
  }
  return { scanned: references.length, missing: missingIds.length };
}

const [profiles, posts, collections, stories, styleReferences] = await Promise.all([
  auditProfiles(),
  auditPosts(),
  auditCollections(),
  auditStories(),
  auditStyleReferences(),
]);

console.log(JSON.stringify({
  mode: applyChanges ? 'apply' : 'dry-run',
  profiles,
  posts,
  collections,
  stories,
  styleReferences,
}, null, 2));
