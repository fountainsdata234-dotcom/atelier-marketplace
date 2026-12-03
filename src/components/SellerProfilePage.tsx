import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Ban, MapPin, MessageCircle, Phone, Search, Share2, Users, CheckCircle2, Grid3X3, Layers } from 'lucide-react';
import { ClothPost, SellerCollection, User } from '../types';
import { buildCollectionShareUrl, getProfileInitials, getRoleLabel } from '../utils/profile';
import { api } from '../services/api';
import { safeCustomerErrorMessage } from '../utils/customerMessages';
import { buildWhatsAppUrl } from '../utils/whatsapp';
import { PostImage } from './PostImage';
import { MarketplaceReviews } from './MarketplaceReviews';

const SELLER_ATELIER_IMAGE = 'https://res.cloudinary.com/auwy7fil/image/upload/f_auto,q_auto,w_1200/v1790415437/ChatGPT_Image_Sep_26_2026_10_19_39_AM.png';

interface SellerProfilePageProps {
  seller: User;
  posts: ClothPost[];
  featuredPostId?: string | null;
  currentUser: User | null;
  onOpenAuth: () => void;
  isDarkMode: boolean;
  onBack: () => void;
  onShare: (seller: User) => void;
  onMessage: (seller: User) => void;
  onToggleFollow: (seller: User) => void;
  onSelectPost: (post: ClothPost) => void;
}

export const SellerProfilePage: React.FC<SellerProfilePageProps> = ({ seller, posts, featuredPostId, currentUser, onOpenAuth, isDarkMode, onBack, onShare, onMessage, onToggleFollow, onSelectPost }) => {
  const profileVisitLoggedRef = useRef<string | null>(null);
  useEffect(() => {
    if (profileVisitLoggedRef.current === seller.id) return;
    profileVisitLoggedRef.current = seller.id;
    void api.recordSellerProfileVisit(seller.id).catch(error => {
      console.error('Seller profile visit could not be recorded.', error);
    });
  }, [seller.id]);
  const allSellerPosts = useMemo(() => posts.filter(post =>
    post.authorId === seller.id
    && !post.deletedAt
    && (post.status === undefined || post.status === 'published')
    && (post.moderationStatus === undefined || post.moderationStatus === 'approved')
    && post.availability !== 'unavailable'
    && post.status !== 'sold_out'
    && !post.isBlocked,
  ), [posts, seller.id]);
  const [publicCollections, setPublicCollections] = useState<SellerCollection[]>([]);
  const [collectionsError, setCollectionsError] = useState('');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setPublicCollections([]);
    setCollectionsError('');
    setSelectedCollectionId(null);
    void api.getPublicSellerCollections()
      .then(collections => {
        if (active) setPublicCollections(collections.filter(collection => collection.sellerId === seller.id));
      })
      .catch(error => {
        if (!active) return;
        console.warn('Public seller collections could not be loaded.', error);
        setCollectionsError(safeCustomerErrorMessage(error, "This seller's collections couldn't be loaded."));
      });
    return () => { active = false; };
  }, [seller.id]);
  const collectionCover = useMemo(() => [...allSellerPosts]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .find(post => Boolean(post.imageUrl)), [allSellerPosts]);
  const publicCollectionCover = [...publicCollections]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .find(collection => collection.imageUrls.length > 0)?.imageUrls[0];
  const collectionCoverUrl = publicCollectionCover
    || collectionCover?.imageAssets?.find(asset => asset.url)?.url
    || collectionCover?.imageUrl;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'price'>('newest');
  const [isBlocked, setIsBlocked] = useState(false);
  const [isSavingBlock, setIsSavingBlock] = useState(false);
  const [blockError, setBlockError] = useState('');
  const [avatarUnavailable, setAvatarUnavailable] = useState(false);
  useEffect(() => setAvatarUnavailable(false), [seller.avatarUrl]);
  const collectionTags = useMemo(() => {
    const tagsByKey = new Map<string, string>();
    allSellerPosts.forEach(post => (Array.isArray(post.tags) ? post.tags : []).forEach(tag => {
      const cleanTag = tag.trim();
      const normalizedTag = cleanTag.toLowerCase();
      if (normalizedTag && !tagsByKey.has(normalizedTag)) tagsByKey.set(normalizedTag, cleanTag);
    }));
    return Array.from(tagsByKey.values()).sort((a, b) => a.localeCompare(b));
  }, [allSellerPosts]);
  const sellerPosts = useMemo(() => allSellerPosts.filter(post => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || `${post.title} ${post.description} ${post.tags.join(' ')}`.toLowerCase().includes(query);
    const matchesTag = selectedTag === 'all' || post.tags.some(tag => tag.trim().toLowerCase() === selectedTag.toLowerCase());
    return matchesSearch && matchesTag;
  }).sort((a, b) => {
    if (sortBy === 'price') return (a.pricing.basic || Number.MAX_SAFE_INTEGER) - (b.pricing.basic || Number.MAX_SAFE_INTEGER);
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  }), [allSellerPosts, searchQuery, selectedTag, sortBy]);
  const surface = isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm';
  const sellerWhatsAppUrl = buildWhatsAppUrl(
    seller.whatsappNumber || seller.phone,
    `Hello ${seller.shopName || seller.name}, I found your profile on FABSATTIRE and would like to discuss your services.`,
  );
  const openSellerListings = () => document.getElementById('seller-collection-listings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const openCollection = () => {
    if (publicCollections.length > 0) {
      const newestCollection = [...publicCollections]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      setSelectedCollectionId(newestCollection.id);
      document.getElementById('seller-public-collections')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    openSellerListings();
  };

  useEffect(() => {
    if (!featuredPostId || !allSellerPosts.some(post => post.id === featuredPostId)) return;
    const timer = window.setTimeout(() => document.getElementById(`collection-post-${featuredPostId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
    return () => window.clearTimeout(timer);
  }, [featuredPostId, allSellerPosts]);

  useEffect(() => {
    let active = true;
    setIsBlocked(false);
    setBlockError('');
    if (!currentUser || currentUser.id === seller.id) return;
    void api.getBlockedSellers()
      .then(blockedSellerIds => {
        if (active) setIsBlocked(blockedSellerIds.includes(seller.id));
      })
      .catch(() => {
        if (active) setBlockError('Seller block status could not be loaded.');
      });
    return () => { active = false; };
  }, [currentUser?.id, seller.id]);

  const toggleBlockSeller = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setIsSavingBlock(true);
    setBlockError('');
    try {
      const result = await api.setSellerBlocked(seller.id, !isBlocked);
      setIsBlocked(result.blocked);
    } catch (error) {
      setBlockError(safeCustomerErrorMessage(error, "This seller couldn't be blocked. Please try again."));
    } finally {
      setIsSavingBlock(false);
    }
  };

  return (
    <main className="w-full px-4 py-6 sm:px-6 lg:px-8">
      <button type="button" onClick={onBack} className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-amber-500 hover:text-amber-300"><ArrowLeft className="h-4 w-4" /> Back to marketplace</button>
      <section className={`overflow-hidden rounded-[2rem] border ${surface}`} onClick={(event) => {
        const card = (event.target as HTMLElement).closest('article[id^="collection-post-"]');
        if (!card) return;
        const post = allSellerPosts.find(item => item.id === card.id.replace('collection-post-', ''));
        if (post) onSelectPost(post);
      }}>
        <div className="relative overflow-hidden bg-gradient-to-br from-amber-500/25 via-neutral-950 to-orange-900/30 p-6 sm:p-10">
          <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-r from-neutral-950/95 via-neutral-950/75 to-neutral-950/35" />
          {collectionCoverUrl ? (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
              <PostImage src={collectionCoverUrl} alt="" loading="eager" fit="cover" className="h-full w-full opacity-35" imageClassName="object-center" />
            </div>
          ) : <img
            src={SELLER_ATELIER_IMAGE}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-[0.16]"
          />}
          <div className="pointer-events-none absolute -right-20 -top-28 z-0 h-72 w-72 rounded-full border border-amber-300/10 bg-amber-400/5" />
          <div className="relative z-10 flex flex-col gap-7 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-4">
              {seller.avatarUrl && !avatarUnavailable ? <img src={seller.avatarUrl} alt={seller.name} loading="lazy" decoding="async" onError={() => setAvatarUnavailable(true)} className="h-20 w-20 rounded-2xl object-cover ring-2 ring-amber-400/60" /> : <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-2xl font-black text-neutral-950">{getProfileInitials(seller.name)}</div>}
              <div><p className="text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300">Atelier storefront</p><div className="flex flex-wrap items-center gap-2"><h1 className="mt-1 text-3xl font-serif font-bold text-white sm:text-4xl">{seller.name}</h1>{seller.isPromoted && <span className="rounded-full bg-amber-400 px-3 py-1 text-[9px] font-black uppercase tracking-[0.16em] text-neutral-950 shadow-lg">Promoted</span>}</div><p className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">{getRoleLabel(seller.role)}</p><p className="text-xs text-amber-100/70">{seller.handle}{seller.shopName ? ` · ${seller.shopName}` : ''}</p></div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={openCollection} className="inline-flex items-center gap-2 rounded-xl border border-amber-300/70 bg-neutral-950/75 px-4 py-2.5 text-xs font-bold text-amber-100 backdrop-blur-sm hover:bg-neutral-900">Open collection <ArrowRight className="h-4 w-4" /></button>
              {currentUser?.id !== seller.id && <button type="button" onClick={() => onMessage(seller)} disabled={isBlocked || currentUser?.isBlocked} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-neutral-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"><MessageCircle className="h-4 w-4" /> Message privately</button>}
              {currentUser?.id !== seller.id && <button type="button" onClick={() => onToggleFollow(seller)} className="rounded-xl border border-amber-400/60 px-4 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-400/10">{currentUser && seller.followers?.includes(currentUser.id) ? 'Following' : 'Follow'}</button>}
              {currentUser?.id !== seller.id && <button type="button" onClick={toggleBlockSeller} disabled={isSavingBlock || currentUser?.isBlocked} aria-pressed={isBlocked} className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"><Ban className="h-4 w-4" />{isSavingBlock ? 'Saving…' : isBlocked ? 'Unblock seller' : 'Block seller'}</button>}
              <button type="button" onClick={() => onShare(seller)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-neutral-950 hover:bg-amber-300"><Share2 className="h-4 w-4" /> Share profile</button>
            </div>
          </div>
          {seller.bio && <p className="relative mt-6 max-w-2xl text-sm leading-relaxed text-neutral-200">{seller.bio}</p>}
          {blockError && <p role="status" className="relative mt-3 text-xs text-red-300">{blockError}</p>}
          <div className="relative mt-6 flex flex-wrap gap-3 text-xs text-neutral-200"><span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-amber-300" />{[seller.location.businessAddress, seller.location.city, seller.location.state, seller.location.country].filter(Boolean).join(', ')}</span><span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-amber-300" />{Array.isArray(seller.followers) ? seller.followers.length : 0} followers</span>{sellerWhatsAppUrl && <a href={sellerWhatsAppUrl} onClick={() => { void api.recordWhatsAppContact(seller.id, 'seller_profile').catch(error => console.error('Merchant WhatsApp contact could not be recorded.', error)); }} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-emerald-300"><Phone className="h-3.5 w-3.5" /> WhatsApp</a>}</div>
          <div className="relative mt-7 grid max-w-xl grid-cols-2 gap-2 border-t border-white/10 pt-5 text-center"><div><strong className="block text-lg text-white">{sellerPosts.length}</strong><span className="text-[9px] uppercase tracking-[0.16em] text-neutral-400">Pieces</span></div><div><strong className="block text-lg text-white">{seller.followers?.length || 0}</strong><span className="text-[9px] uppercase tracking-[0.16em] text-neutral-400">Followers</span></div></div>
          <div className="relative mt-5 grid gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 text-xs sm:grid-cols-2">
            <div>
              <p className="font-semibold text-white">Identity verification</p>
              <p className="mt-1 text-neutral-300">Identity verification features are under development.</p>
            </div>
            <div>
              <p className="font-semibold text-white">Skill certification</p>
              <p className="mt-1 text-neutral-300">Skill certification features are under development.</p>
            </div>
            <div>
              <p className="font-semibold text-white">Performance evidence</p>
              <p className="mt-1 text-neutral-300">Completed-job and response-time insights are under development.</p>
            </div>
            <div>
              <p className="font-semibold text-white">Portfolio specializations</p>
              {collectionTags.length > 0
                ? <div className="mt-1 flex flex-wrap gap-1.5">{collectionTags.slice(0, 6).map(tag => <span key={tag} className="rounded-full border border-amber-300/20 bg-amber-300/10 px-2 py-0.5 text-[10px] text-amber-100">{tag}</span>)}</div>
                : <p className="mt-1 text-neutral-300">No specialization tags have been listed.</p>}
              <p className="mt-1 text-[10px] text-neutral-400">Based on this seller's listing tags, not a skill certification.</p>
            </div>
          </div>
        </div>
        {(publicCollections.length > 0 || collectionsError) && (
          <section id="seller-public-collections" className={`scroll-mt-24 border-b p-5 sm:p-8 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white'}`}>
            <div className="mb-5 flex items-center gap-2">
              <Layers className="h-4 w-4 text-amber-500" />
              <div>
                <h2 className="text-xl font-serif font-bold">Collections</h2>
                <p className="mt-1 text-xs text-neutral-400">Explore this seller's curated images and available pieces.</p>
              </div>
            </div>
            {collectionsError ? <p role="status" className="text-xs text-red-400">{collectionsError}</p> : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {publicCollections.map(collection => (
                    <article
                      key={collection.id}
                      className={`group overflow-hidden rounded-2xl border text-left transition ${selectedCollectionId === collection.id ? 'border-amber-400 ring-2 ring-amber-400/40' : isDarkMode ? 'border-neutral-800 bg-neutral-950 hover:border-amber-500/50' : 'border-neutral-200 bg-neutral-50 hover:border-amber-500/50'}`}
                    >
                      <button type="button" onClick={() => setSelectedCollectionId(collection.id)} aria-pressed={selectedCollectionId === collection.id} className="block w-full text-left">
                        <span className="relative block">
                          <PostImage src={collection.imageUrls[0] || SELLER_ATELIER_IMAGE} alt="" className="aspect-[16/9]" imageClassName="transition-transform group-hover:scale-105" loading="lazy" />
                          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-neutral-950/80 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white">Preview <ArrowRight className="h-3 w-3" /></span>
                        </span>
                        <span className="block p-4">
                          <span className="block font-serif text-lg font-bold">{collection.title}</span>
                          <span className="mt-1 block text-xs text-neutral-400">{collection.imageUrls.length} item{collection.imageUrls.length === 1 ? '' : 's'}</span>
                        </span>
                      </button>
                      <a href={buildCollectionShareUrl(window.location.origin, seller.handle, collection.id)} className="block border-t border-neutral-800 px-4 py-2.5 text-[11px] font-semibold text-amber-500 hover:bg-amber-500/5">
                        Open public collection page
                      </a>
                    </article>
                  ))}
                </div>
                {publicCollections.find(collection => collection.id === selectedCollectionId) && (() => {
                  const selectedCollection = publicCollections.find(collection => collection.id === selectedCollectionId)!;
                  return (
                    <div className={`mt-6 rounded-2xl border p-4 sm:p-6 ${isDarkMode ? 'border-neutral-800 bg-neutral-950/60' : 'border-neutral-200 bg-neutral-50'}`}>
                      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-serif text-xl font-bold">{selectedCollection.title}</h3>
                          {selectedCollection.description && <p className="mt-1 max-w-2xl text-xs text-neutral-400">{selectedCollection.description}</p>}
                        </div>
                        <button type="button" onClick={openSellerListings} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-neutral-950 hover:bg-amber-300">Shop all pieces <ArrowRight className="h-3.5 w-3.5" /></button>
                      </div>
                      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                        {selectedCollection.imageUrls.map((imageUrl, index) => (
                          <PostImage key={`${selectedCollection.id}-${imageUrl}-${index}`} src={imageUrl} alt={`${selectedCollection.title}, item ${index + 1}`} className="aspect-square overflow-hidden rounded-xl border border-neutral-800" loading="lazy" />
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </section>
        )}
        <div className={`border-b px-5 py-4 sm:px-8 ${isDarkMode ? 'border-neutral-800/70 bg-[#121316]' : 'border-neutral-200 bg-white'}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className={`relative min-w-0 flex-1 sm:max-w-md ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
              <input type="search" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} placeholder="Search pieces, materials, or tags" aria-label="Search seller collection" className={`w-full rounded-lg border py-2.5 pl-9 pr-3 text-xs outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white placeholder-neutral-500' : 'border-neutral-300 bg-white text-neutral-900 placeholder-neutral-400'}`} />
            </label>
            <select value={sortBy} onChange={event => setSortBy(event.target.value as typeof sortBy)} aria-label="Sort seller collection" className={`rounded-lg border px-3 py-2.5 text-xs outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`}>
              <option value="newest">Newest</option><option value="price">Price: low to high</option>
            </select>
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            <button type="button" onClick={() => setSelectedTag('all')} aria-pressed={selectedTag === 'all'} className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold ${selectedTag === 'all' ? 'border-amber-400 bg-amber-400 text-neutral-950' : 'border-neutral-700 text-neutral-400 hover:border-amber-500/50'}`}>All pieces</button>
            {collectionTags.map(tag => <button key={tag} type="button" onClick={() => setSelectedTag(tag)} aria-pressed={selectedTag.toLowerCase() === tag.toLowerCase()} className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold ${selectedTag.toLowerCase() === tag.toLowerCase() ? 'border-amber-400 bg-amber-400 text-neutral-950' : 'border-neutral-700 text-neutral-400 hover:border-amber-500/50'}`}>#{tag}</button>)}
          </div>
          <p className="mt-2 text-[10px] text-neutral-500">{sellerPosts.length} matching piece{sellerPosts.length === 1 ? '' : 's'}</p>
        </div>
        <div id="seller-collection-listings" className="scroll-mt-24 p-5 sm:p-8"><div className="mb-6 flex flex-col gap-4 border-b border-neutral-800/70 pb-5 sm:flex-row sm:items-end sm:justify-between"><div><div className="flex items-center gap-2"><Grid3X3 className="h-4 w-4 text-amber-500" /><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-500">The collection</p></div><h2 className="mt-1 text-2xl font-serif font-bold">{seller.name}'s edit</h2><p className="mt-1 max-w-xl text-xs text-neutral-400">A considered edit of garments and materials published by this {getRoleLabel(seller.role).toLowerCase()}.</p><div className="mt-3 flex flex-wrap gap-1.5">{collectionTags.map(tag => <span key={tag} className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-amber-400">{tag}</span>)}</div></div><span className="text-xs text-neutral-400">{sellerPosts.length} piece{sellerPosts.length === 1 ? '' : 's'} available</span></div>{sellerPosts.length === 0 ? <p className="rounded-2xl border border-dashed border-neutral-700 p-8 text-center text-xs text-neutral-400">{allSellerPosts.length > 0 ? 'No pieces match these filters.' : 'This seller has not published a collection yet.'}</p> : <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{sellerPosts.map(post => <article id={`collection-post-${post.id}`} key={post.id} className={`group cursor-pointer overflow-hidden rounded-2xl border transition ${featuredPostId === post.id ? 'border-amber-400 ring-2 ring-amber-400/60 shadow-xl shadow-amber-500/20' : isDarkMode ? 'border-neutral-800 bg-neutral-950/60 hover:border-amber-500/40' : 'border-neutral-200 bg-neutral-50 hover:border-amber-500/40'}`}><div className="relative overflow-hidden"><PostImage src={post.imageAssets?.find(asset => asset.url)?.url || post.imageUrl} fallbackSrc={post.imageAssets?.[0]?.thumbnailUrl} alt={post.title} className="aspect-[4/3]" loading="lazy" />{featuredPostId === post.id && <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-neutral-950"><CheckCircle2 className="h-3 w-3" /> Shared piece</span>}</div><div className="p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-500">{post.tags[0] || getRoleLabel(seller.role)}</p><h3 className="mt-1 font-serif text-lg font-bold">{post.title}</h3><p className="mt-1 line-clamp-2 text-xs text-neutral-400">{post.description || 'Contact the seller for details about this piece.'}</p><div className="mt-3 flex items-center justify-between text-[10px] text-neutral-400"><span>{post.likes?.length || 0} likes</span><span>{post.saves?.length || 0} saves</span>        <span>{new Date(post.createdAt).toLocaleDateString()}</span></div></div></article>)}</div>}</div>
      </section>
      <MarketplaceReviews
        type="seller"
        targetId={seller.id}
        targetOwnerId={seller.id}
        currentUser={currentUser}
        onOpenAuth={onOpenAuth}
        isDarkMode={isDarkMode}
      />
    </main>
  );
};
