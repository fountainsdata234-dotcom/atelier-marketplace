
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Search, MapPin, Filter, Star, Heart, Bookmark, Share2, Phone, Scissors, Sparkles, Navigation, Download, ExternalLink, ChevronLeft, ChevronRight, TrendingUp, EyeOff, Flame } from 'lucide-react';
import { ClothPost, CountryGeo, DiscoveryEvent, MarketplaceFeedView, MarketplaceSort, MarketplaceStyleReferencePage, MarketplaceTrendCategory, MarketplaceTrendingPage, RecommendationEventType, RecommendationPreferences, SellerCollection, User, UserLocation } from '../types';
import { storageService } from '../services/storage';
import { api } from '../services/api';
import { MarketplaceInterlude } from './MarketplaceInterlude';
import { buildPostShareUrl, getProfileInitials, getRoleLabel } from '../utils/profile';
import { matchesLocationFilter } from '../utils/artisanFilters';
import { rankMarketplaceListingPages } from '../utils/marketplaceRanking';
import { getMarketplaceSearchRelevance, parseMarketplaceSearch } from '../utils/marketplaceSearch';
import { buildWhatsAppUrl, getMerchantWhatsAppNumber } from '../utils/whatsapp';
import { safeCustomerErrorMessage } from '../utils/customerMessages';
import { animateActionFeedback } from '../utils/actionFeedback';
import { SearchableLocationField } from './SearchableLocationField';
import { PostImage } from './PostImage';
import { ContentSkeleton } from './ContentSkeleton';
import { StoryRail } from './StoryRail';
import { StyleReferenceGallery } from './StyleReferenceGallery';

interface MarketplaceProps {
  posts: ClothPost[];
  postsLoadError: boolean;
  onRetryLoad: () => void;
  users: User[];
  currentUser: User | null;
  onOpenAuth: () => void;
  onSelectPost: (post: ClothPost) => void;
  onSaveImageToViewer: (url: string, title: string) => void;
  onSharePost: (post: ClothPost) => void;
  onShareTailorProfile: (user: User) => void;
  onToggleFollow: (user: User) => void;
  onSelectSeller: (user: User) => void;
  isDarkMode: boolean;
  onOpenPromotionPlans: () => void;
  pendingStoryFile: File | null;
  onPendingStoryFileHandled: () => void;
}

const calculateDistanceKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const earthRadiusKm = 6371;
  const deltaLat = (lat2 - lat1) * (Math.PI / 180);
  const deltaLon = (lon2 - lon1) * (Math.PI / 180);
  const value = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(deltaLon / 2) ** 2;
  return Math.round(earthRadiusKm * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)));
};

const getLikeCount = (post: ClothPost) => post.likeCount ?? post.likes.length;
const getSaveCount = (post: ClothPost) => post.saveCount ?? post.saves.length;
const TREND_CATEGORY_LABELS: Partial<Record<MarketplaceTrendCategory, string>> = {
  TRENDING_NOW: 'Trending Now',
  RISING: 'Rising',
  POPULAR: 'Popular',
  NEW_NOTICED: 'New & Noticed',
  MOST_VIEWED: 'Most Viewed',
};

const DISCOVERY_POST_THRESHOLD = 6;

const getTargetStyleReferenceId = () => new URLSearchParams(window.location.search).get('inspiration')
  || window.location.pathname.match(/^\/inspiration\/([^/]+)$/i)?.[1]
  || null;

const DISCOVERY_CATEGORIES: Array<{ keywords: string[] }> = [
  { keywords: ['bridal', 'bride', 'wedding', 'white wedding'] },
  { keywords: ['office', 'corporate', 'workwear', 'business wear'] },
  { keywords: ['evening', 'party', 'occasion', 'gown', 'cocktail'] },
  { keywords: ['traditional', 'native', 'ankara', 'agbada', 'kaftan'] },
  { keywords: ['casual', 'everyday', 'streetwear'] },
];

const discoveryImage = (post: ClothPost) => post.imageAssets?.find(asset => asset.url)?.url
  || post.imageAssets?.find(asset => asset.thumbnailUrl)?.thumbnailUrl
  || post.imageUrl;

const getTimeBasedGreeting = (name?: string) => {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return `${greeting}${name ? `, ${name}` : ''}.`;
};

interface DiscoveryCarouselProps {
  posts: ClothPost[];
  isDarkMode: boolean;
  onSelectPost: (post: ClothPost) => void;
}

const DiscoveryCarousel: React.FC<DiscoveryCarouselProps> = ({ posts, isDarkMode, onSelectPost }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const thumbnailTrackRef = useRef<HTMLDivElement>(null);
  const activeThumbnailRef = useRef<HTMLButtonElement>(null);
  const [hasThumbnailOverflow, setHasThumbnailOverflow] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const availablePosts = posts.filter(post => Boolean(discoveryImage(post)));

  useEffect(() => {
    if (availablePosts.length < 2 || prefersReducedMotion) return;
    const timer = window.setInterval(() => setActiveIndex(index => (index + 1) % availablePosts.length), 12000);
    return () => window.clearInterval(timer);
  }, [availablePosts.length, prefersReducedMotion]);

  useEffect(() => {
    const track = thumbnailTrackRef.current;
    if (!track) return;
    const updateOverflow = () => setHasThumbnailOverflow(track.scrollWidth > track.clientWidth + 1);
    updateOverflow();
    window.addEventListener('resize', updateOverflow);
    return () => window.removeEventListener('resize', updateOverflow);
  }, [availablePosts.length]);

  useEffect(() => {
    if (activeIndex >= availablePosts.length) setActiveIndex(0);
  }, [activeIndex, availablePosts.length]);

  useEffect(() => {
    const track = thumbnailTrackRef.current;
    const activeThumbnail = activeThumbnailRef.current;
    if (!track || !activeThumbnail) return;

    const trackBounds = track.getBoundingClientRect();
    const thumbnailBounds = activeThumbnail.getBoundingClientRect();
    const left = thumbnailBounds.left < trackBounds.left
      ? track.scrollLeft - (trackBounds.left - thumbnailBounds.left)
      : thumbnailBounds.right > trackBounds.right
        ? track.scrollLeft + thumbnailBounds.right - trackBounds.right
        : track.scrollLeft;
    if (left !== track.scrollLeft) {
      track.scrollTo({ left, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    }
  }, [activeIndex, prefersReducedMotion]);

  if (availablePosts.length < DISCOVERY_POST_THRESHOLD) return null;
  const activePost = availablePosts[activeIndex % availablePosts.length];
  const scrollThumbnails = (direction: -1 | 1) => {
    const track = thumbnailTrackRef.current;
    if (!track) return;
    track.scrollBy({
      left: direction * Math.max(track.clientWidth * 0.75, 120),
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  };

  return (
    <section className={`overflow-hidden rounded-[1.75rem] border ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
      <div className="flex items-end justify-between gap-4 border-b border-neutral-800/50 px-5 py-4 sm:px-6">
        <h2 className="font-serif text-xl font-bold sm:text-2xl">Explore the collection</h2>
        {availablePosts.length > 1 && (
          <div className="flex gap-2">
            <button type="button" aria-label="Previous collection item" onClick={() => setActiveIndex(index => (index - 1 + availablePosts.length) % availablePosts.length)} className="rounded-full border border-neutral-700 p-2"><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" aria-label="Next collection item" onClick={() => setActiveIndex(index => (index + 1) % availablePosts.length)} className="rounded-full border border-neutral-700 p-2"><ChevronRight className="h-4 w-4" /></button>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={event => {
          if (suppressClick.current) {
            suppressClick.current = false;
            event.preventDefault();
            return;
          }
          onSelectPost(activePost);
        }}
        onTouchStart={event => { touchStartX.current = event.changedTouches[0]?.clientX ?? null; }}
        onTouchEnd={event => {
          if (touchStartX.current === null) return;
          const distance = (event.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(distance) < 48) return;
          suppressClick.current = true;
          window.setTimeout(() => { suppressClick.current = false; }, 500);
          setActiveIndex(index => (index + (distance < 0 ? 1 : -1) + availablePosts.length) % availablePosts.length);
        }}
        className="group relative block h-[min(68svh,560px)] min-h-[420px] w-full touch-pan-y overflow-hidden text-left sm:h-[420px]"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.img
            key={activePost.id}
            initial={prefersReducedMotion ? false : { opacity: 0, x: 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, x: -28 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.55, ease: [0.22, 1, 0.36, 1] }}
            src={discoveryImage(activePost)}
            alt={activePost.imageAlt || activePost.title}
            className="absolute inset-0 h-full w-full bg-[#f3f0e9] object-contain"
          />
        </AnimatePresence>
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/5 to-transparent" />
        <div className="absolute bottom-0 left-0 p-5 text-white sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">{activePost.authorName}</p>
          <h3 className="mt-1 max-w-xl font-serif text-2xl font-bold sm:text-3xl">{activePost.title}</h3>
          <span className="mt-4 inline-flex rounded-full bg-white px-4 py-2 text-xs font-bold text-neutral-950">View piece</span>
        </div>
      </button>
      <div className="flex items-center gap-2 p-3" role="group" aria-label="Collection image thumbnails">
        {hasThumbnailOverflow && (
          <button
            type="button"
            aria-label="Scroll thumbnails left"
            onClick={() => scrollThumbnails(-1)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-neutral-700 text-neutral-300 transition hover:border-amber-400 hover:text-amber-300"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
        <div
          ref={thumbnailTrackRef}
          className="flex min-w-0 flex-1 snap-x snap-mandatory gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {availablePosts.map((post, index) => (
            <button
              key={post.id}
              ref={index === activeIndex ? activeThumbnailRef : undefined}
              type="button"
              aria-label={`Show ${post.title}`}
              aria-pressed={index === activeIndex}
              onClick={() => setActiveIndex(index)}
              className={`h-11 w-11 shrink-0 snap-start overflow-hidden rounded-xl border-2 transition sm:h-14 sm:w-14 ${index === activeIndex ? 'border-amber-400' : 'border-transparent opacity-70 hover:opacity-100'}`}
            >
              <img src={discoveryImage(post)} alt="" loading="lazy" className="h-full w-full bg-[#f3f0e9] object-contain" />
            </button>
          ))}
        </div>
        {hasThumbnailOverflow && (
          <button
            type="button"
            aria-label="Scroll thumbnails right"
            onClick={() => scrollThumbnails(1)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-neutral-700 text-neutral-300 transition hover:border-amber-400 hover:text-amber-300"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </section>
  );
};

export const Marketplace: React.FC<MarketplaceProps> = ({
  posts,
  postsLoadError,
  onRetryLoad,
  users,
  currentUser,
  onOpenAuth,
  onSelectPost,
  onSaveImageToViewer,
  onSharePost,
  onShareTailorProfile,
  onToggleFollow,
  onSelectSeller,
  isDarkMode,
  onOpenPromotionPlans,
  pendingStoryFile,
  onPendingStoryFileHandled,
}) => {
  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const stored = sessionStorage.getItem('atelier_recent_marketplace_searches_v1');
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string').slice(0, 6) : [];
    } catch {
      return [];
    }
  });
  const [activeFeedView, setActiveFeedView] = useState<MarketplaceFeedView>('for-you');
  const [sortOrder, setSortOrder] = useState<MarketplaceSort>('relevance');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [minimumPriceFilter, setMinimumPriceFilter] = useState('');
  const [maximumPriceFilter, setMaximumPriceFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [materialFilter, setMaterialFilter] = useState('');
  const [colourFilter, setColourFilter] = useState('');
  const [sizeFilter, setSizeFilter] = useState('');
  const [fulfilmentFilter, setFulfilmentFilter] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('');
  const [feedPosts, setFeedPosts] = useState<ClothPost[]>([]);
  const [featuredPosts, setFeaturedPosts] = useState<ClothPost[]>([]);
  const [featuredError, setFeaturedError] = useState<string | null>(null);
  const [featuredRetry, setFeaturedRetry] = useState(0);
  const [feedCursor, setFeedCursor] = useState<string | null>(null);
  const [feedHasMore, setFeedHasMore] = useState(false);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedRetry, setFeedRetry] = useState(0);
  const feedLoadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const feedLoadingMoreRef = useRef(false);
  const loadMoreListingsRef = useRef<(() => Promise<void>) | null>(null);
  const [similarListings, setSimilarListings] = useState<ClothPost[]>([]);
  const [similarSearches, setSimilarSearches] = useState<string[]>([]);
  const [similarListingsLoading, setSimilarListingsLoading] = useState(false);
  const [similarListingsError, setSimilarListingsError] = useState<string | null>(null);
  const [similarListingsRetry, setSimilarListingsRetry] = useState(0);
  const [publicCollections, setPublicCollections] = useState<SellerCollection[]>([]);
  const [styleReferencePage, setStyleReferencePage] = useState<MarketplaceStyleReferencePage | null>(null);
  const styleReferencePageRef = useRef(styleReferencePage);
  styleReferencePageRef.current = styleReferencePage;
  const [styleReferenceLoading, setStyleReferenceLoading] = useState(true);
  const [styleReferenceLoadingMore, setStyleReferenceLoadingMore] = useState(false);
  const [styleReferenceError, setStyleReferenceError] = useState<string | null>(null);
  const [showAllStyleReferences, setShowAllStyleReferences] = useState(false);
  const [styleReferenceRetry, setStyleReferenceRetry] = useState(0);
  const deepLinkLoadReferenceId = useRef<string | null>(null);
  const targetStyleReferenceId = getTargetStyleReferenceId();
  const [showAllCollections, setShowAllCollections] = useState(false);
  const [pendingActions, setPendingActions] = useState<Set<string>>(new Set());
  const [downloadMessage, setDownloadMessage] = useState<{ listingId: string; message: string } | null>(null);
  const reportedAnalyticsFailures = useRef(new Set<string>());
  const analyticsRetryAfter = useRef(0);
  const impressionRequestInFlight = useRef(false);
  const [failedPostImageUrls, setFailedPostImageUrls] = useState<Record<string, string[]>>({});
  const [failedAvatarUrls, setFailedAvatarUrls] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!showAllCollections) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowAllCollections(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [showAllCollections]);
  const postsRef = useRef(posts);
  postsRef.current = posts;
  const recommendationScope = useMemo(() => storageService.getRecommendationScope(currentUser?.id), [currentUser?.id]);
  const [recommendationPreferences, setRecommendationPreferences] = useState<RecommendationPreferences>(
    () => storageService.getRecommendationPreferences(storageService.getRecommendationScope(currentUser?.id)),
  );
  const [recommendationEvents, setRecommendationEvents] = useState<DiscoveryEvent[]>(
    () => storageService.getRecommendationEvents(storageService.getRecommendationScope(currentUser?.id)),
  );
  const [recommendationNotice, setRecommendationNotice] = useState<string | null>(null);
  const hasLoadedServerFeed = useRef(false);
  const actionLocks = useRef(new Set<string>());
  const feedGeneration = useRef(0);
  const handlePostImageError = (post: ClothPost, failedSource?: string) => {
    const source = failedSource || post.imageAssets?.[0]?.url || post.imageUrl;
    setFailedPostImageUrls(current => ({
      ...current,
      [post.id]: current[post.id]?.includes(source) ? current[post.id] : [...(current[post.id] || []), source],
    }));
  };
  const refreshRecommendationSignals = () => {
    setRecommendationEvents(storageService.getRecommendationEvents(recommendationScope));
  };
  const recordRecommendationSignal = (listingId: string, eventType: RecommendationEventType, reason?: string) => {
    const listing = feedPosts.find(post => post.id === listingId)
      || postsRef.current.find(post => post.id === listingId);
    storageService.recordRecommendationEvent(listingId, eventType, recommendationScope, listing, reason);
    refreshRecommendationSignals();
  };
  useEffect(() => {
    const preferences = storageService.getRecommendationPreferences(recommendationScope);
    setRecommendationPreferences(preferences);
    setRecommendationEvents(storageService.getRecommendationEvents(recommendationScope));
  }, [recommendationScope]);

  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    void api.getRecommendationPreferences().then(({ preferences }) => {
      if (cancelled || !preferences) return;
      storageService.saveRecommendationPreferences(recommendationScope, preferences);
      setRecommendationPreferences(preferences);
    }).catch(error => {
      if (!cancelled) {
        console.warn('Account recommendation preferences could not be loaded.', error);
      }
    });
    return () => { cancelled = true; };
  }, [currentUser?.id, recommendationScope]);

  useEffect(() => {
    const update = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== recommendationScope) return;
      setRecommendationPreferences(storageService.getRecommendationPreferences(recommendationScope));
      setRecommendationEvents(storageService.getRecommendationEvents(recommendationScope));
    };
    window.addEventListener('atelier_recommendations_updated', update);
    return () => window.removeEventListener('atelier_recommendations_updated', update);
  }, [recommendationScope]);

  const [showAllTrending, setShowAllTrending] = useState(false);
  const [activeTrendCategory, setActiveTrendCategory] = useState<MarketplaceTrendCategory>('TRENDING_NOW');
  const [trendingPage, setTrendingPage] = useState<MarketplaceTrendingPage | null>(null);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [trendingError, setTrendingError] = useState<string | null>(null);
  const seenPostIdsRef = useRef(new Set<string>());
  const seenImpressionIdsRef = useRef(new Set<string>());
  const marketplaceRootRef = useRef<HTMLDivElement | null>(null);
  const locationDataRequestRef = useRef<Promise<CountryGeo[]> | null>(null);
  const [trendingRetry, setTrendingRetry] = useState(0);
  const activeTrendingPage = trendingPage?.category === activeTrendCategory ? trendingPage : null;
  const [animatedHeading, setAnimatedHeading] = useState('Find your next favourite piece.');
  const carouselTouchStartX = useRef<number | null>(null);
  const suppressFeaturedClick = useRef(false);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    let active = true;
    const loadFeatured = () => {
      void api.getMarketplaceFeatured()
        .then(items => {
          if (active) {
            setFeaturedPosts(items);
            setFeaturedError(null);
          }
        })
        .catch(error => {
          if (active) {
            console.warn('Featured marketplace listings could not be loaded.', error);
            setFeaturedError(safeCustomerErrorMessage(error, 'Featured listings could not be loaded. Please try again.'));
          }
        });
    };
    loadFeatured();
    const timer = window.setInterval(loadFeatured, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [featuredRetry]);

  useEffect(() => {
    let active = true;
    void api.getPublicSellerCollections()
      .then(collections => {
        if (active) setPublicCollections(Array.isArray(collections) ? collections.filter(collection => collection.imageUrls.some(Boolean)) : []);
      })
      .catch(error => console.warn('Public seller collections could not be loaded.', error));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setStyleReferenceLoading(true);
    setStyleReferenceError(null);
    void api.getMarketplaceStyleReferences()
      .then(page => { if (active) setStyleReferencePage(page); })
      .catch(error => {
        if (active) {
          console.warn('Marketplace style references could not be loaded.', error);
          setStyleReferenceError(safeCustomerErrorMessage(error, 'Style inspiration could not be loaded.'));
        }
      })
      .finally(() => { if (active) setStyleReferenceLoading(false); });
    return () => { active = false; };
  }, [styleReferenceRetry]);

  useEffect(() => {
    if (!targetStyleReferenceId) return;
    setShowAllStyleReferences(true);
    const currentPage = styleReferencePageRef.current;
    if (styleReferenceLoading || !currentPage) return;
    if (currentPage.items.some(item => item.id === targetStyleReferenceId)) return;
    if (deepLinkLoadReferenceId.current === targetStyleReferenceId) return;

    if (!currentPage.hasMore) {
      setStyleReferenceError('This inspiration post is no longer available.');
      return;
    }

    deepLinkLoadReferenceId.current = targetStyleReferenceId;
    setStyleReferenceLoadingMore(true);
    setStyleReferenceError(null);
    const findLinkedReference = async () => {
      try {
        let page = currentPage;
        while (
          getTargetStyleReferenceId() === targetStyleReferenceId
          && page.hasMore
          && !page.items.some(item => item.id === targetStyleReferenceId)
        ) {
          const nextPage = await api.getMarketplaceStyleReferences(Number(page.nextCursor), 15);
          page = {
            items: [...page.items, ...nextPage.items.filter(item => !page.items.some(existing => existing.id === item.id))],
            nextCursor: nextPage.nextCursor,
            hasMore: nextPage.hasMore,
          };
          if (getTargetStyleReferenceId() === targetStyleReferenceId) {
            setStyleReferencePage(page);
          }
        }
        if (
          getTargetStyleReferenceId() === targetStyleReferenceId
          && !page.items.some(item => item.id === targetStyleReferenceId)
        ) {
          setStyleReferenceError('This inspiration post is no longer available.');
        }
      } catch (error) {
        if (getTargetStyleReferenceId() === targetStyleReferenceId) {
          console.warn('Linked style inspiration could not be loaded.', error);
          setStyleReferenceError(safeCustomerErrorMessage(error, 'The linked style inspiration could not be loaded.'));
        }
      } finally {
        if (getTargetStyleReferenceId() === targetStyleReferenceId) {
          setStyleReferenceLoadingMore(false);
        }
        if (deepLinkLoadReferenceId.current === targetStyleReferenceId) {
          deepLinkLoadReferenceId.current = null;
        }
      }
    };
    void findLinkedReference();
  }, [styleReferenceLoading, styleReferenceRetry, targetStyleReferenceId]);

  const loadMoreStyleReferences = async () => {
    const cursor = styleReferencePage?.nextCursor;
    if (!cursor || styleReferenceLoadingMore) return;
    setStyleReferenceLoadingMore(true);
    setStyleReferenceError(null);
    try {
      const nextPage = await api.getMarketplaceStyleReferences(Number(cursor), 15);
      setStyleReferencePage(current => current ? {
        items: [...current.items, ...nextPage.items.filter(item => !current.items.some(existing => existing.id === item.id))],
        nextCursor: nextPage.nextCursor,
        hasMore: nextPage.hasMore,
      } : nextPage);
    } catch (error) {
      console.warn('Additional marketplace style references could not be loaded.', error);
      setStyleReferenceError(safeCustomerErrorMessage(error, 'More style references could not be loaded. Please try again.'));
    } finally {
      setStyleReferenceLoadingMore(false);
    }
  };

  const rankFeedPage = (page: ClothPost[]) => {
    if (activeFeedView !== 'for-you' || sortOrder !== 'relevance') return page;
    return rankMarketplaceListingPages([page], users, recommendationEvents, recommendationPreferences, {
      search: searchQuery,
      searchHistory: storageService.getSearchHistory(currentUser?.id),
      currentUserId: currentUser?.id,
      categoryId: selectedCategory === 'all' ? undefined : selectedCategory,
    });
  };
  const rankFeedPageRef = useRef(rankFeedPage);
  rankFeedPageRef.current = rankFeedPage;
  const sourcePosts = feedPosts;
  const getPostImageSource = (post: ClothPost): string | undefined => {
    const candidates = [
      ...(post.imageAssets || []).flatMap(asset => [asset.url, asset.thumbnailUrl || '']),
      post.imageUrl,
    ].filter((url, index, urls): url is string => Boolean(url) && urls.indexOf(url) === index);
    return candidates.find(url => !failedPostImageUrls[post.id]?.includes(url));
  };
  const sellerPosts = useMemo(() => sourcePosts
    .filter(post => (post.status === undefined || (post.status === 'published' && (post.moderationStatus === undefined || post.moderationStatus === 'approved')))
      && !post.deletedAt
      && post.availability !== 'unavailable'
      && post.status !== 'sold_out'
      && !post.isBlocked
      && (post.authorRole === 'tailor' || post.authorRole === 'fabric_seller')
      && Boolean(post.imageAssets?.some(asset => asset.url.trim()) || post.imageUrl?.trim()))
    .map(post => {
      const author = users.find(user => user.id === post.authorId);
      return {
        ...post,
        title: post.title || 'Untitled atelier post',
        description: post.description || '',
        authorName: author?.shopName || author?.name || post.authorName || 'Atelier Member',
        authorHandle: author?.handle || post.authorHandle || '@atelier_member',
        authorAvatar: author?.avatarUrl || post.authorAvatar,
        authorWhatsapp: getMerchantWhatsAppNumber(author, post.authorWhatsapp) || '',
        authorLocation: author?.location || post.authorLocation || { country: '', state: '', city: '' },
        isPromoted: author?.isPromoted || post.isPromoted,
        tags: Array.isArray(post.tags) ? post.tags : [],
        likes: Array.isArray(post.likes) ? post.likes : [],
        saves: Array.isArray(post.saves) ? post.saves : [],
        rating: Number(post.rating) || 0,
        ratingCount: Number(post.ratingCount) || 0,
      };
    }), [sourcePosts, users, failedPostImageUrls]);
  const userById = useMemo(() => new Map(users.map(user => [user.id, user])), [users]);
  const tailorPosts = sellerPosts;
  const discoveryCategorySections = useMemo(() => DISCOVERY_CATEGORIES.map(category => ({
    ...category,
    posts: tailorPosts.filter(post => {
      const haystack = [
        post.categoryId || '',
        post.title,
        post.description,
        ...(post.tags || []),
        'garmentType' in (post.listingDetails || {}) ? String((post.listingDetails as { garmentType?: string }).garmentType || '') : '',
      ].join(' ').toLowerCase();
      return Boolean(discoveryImage(post)) && category.keywords.some(keyword => haystack.includes(keyword));
    }),
  })).filter(category => category.posts.length >= DISCOVERY_POST_THRESHOLD), [tailorPosts]);
  const topTailors = useMemo(() => {
    const counts = new Map<string, ClothPost[]>();
    tailorPosts.forEach(post => {
      if (!discoveryImage(post)) return;
      counts.set(post.authorId, [...(counts.get(post.authorId) || []), post]);
    });
    return Array.from(counts.entries())
      .map(([sellerId, sellerPostsForTailor]) => ({
        seller: userById.get(sellerId),
        posts: sellerPostsForTailor,
      }))
      .filter((entry): entry is { seller: User; posts: ClothPost[] } =>
        Boolean(entry.seller && entry.posts.length >= DISCOVERY_POST_THRESHOLD))
      .sort((a, b) => b.posts.length - a.posts.length)
      .slice(0, 8);
  }, [tailorPosts, userById]);
  const visibleSellerCollections = useMemo(() => (
    sellerPosts.length >= DISCOVERY_POST_THRESHOLD
      ? publicCollections.filter(collection => collection.imageUrls.filter(Boolean).length > 0).slice(0, 8)
      : []
  ), [publicCollections, sellerPosts.length]);
  const formatLocation = (location?: Partial<UserLocation>) => [location?.city, location?.state, location?.country].filter(Boolean).join(', ');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [filterCountry, setFilterCountry] = useState<string>('all');
  const [filterState, setFilterState] = useState<string>('all');
  const [filterCity, setFilterCity] = useState<string>('all');
  const [countrySearch, setCountrySearch] = useState('');
  const [stateSearch, setStateSearch] = useState('');
  const [citySearch, setCitySearch] = useState('');
  const [worldCountries, setWorldCountries] = useState<CountryGeo[]>([]);
  const [showLocationFilters, setShowLocationFilters] = useState(false);
  const [isLoadingLocationFilters, setIsLoadingLocationFilters] = useState(false);
  const [nearMeActive, setNearMeActive] = useState<boolean>(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [activeCarouselIndex, setActiveCarouselIndex] = useState<number>(0);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const selectedFilterCountry = worldCountries.find(country => country.name === filterCountry || country.code === filterCountry);
  const selectedFilterState = selectedFilterCountry?.states.find(state => state.name === filterState || state.code === filterState);
  const countryFilterOptions = worldCountries.filter(country => !countrySearch.trim()
    || country.name.toLowerCase().includes(countrySearch.trim().toLowerCase())
    || country.code.toLowerCase().includes(countrySearch.trim().toLowerCase())).slice(0, 100);
  const stateFilterOptions = (selectedFilterCountry?.states || []).filter(state => !stateSearch.trim()
    || state.name.toLowerCase().includes(stateSearch.trim().toLowerCase())
    || state.code.toLowerCase().includes(stateSearch.trim().toLowerCase())).slice(0, 100);
  const cityFilterOptions = (selectedFilterState?.cities || []).filter(city => !citySearch.trim()
    || city.toLowerCase().includes(citySearch.trim().toLowerCase())).slice(0, 100);

  useEffect(() => {
    if (activeFeedView !== 'newest' && !hasLoadedServerFeed.current && posts.length > 0) {
      const initialPosts = posts.slice(0, 16);
      setFeedPosts(current => current.length
        ? current
        : rankFeedPageRef.current(initialPosts));
    }
  }, [activeFeedView, posts]);

  useEffect(() => {
    const generation = ++feedGeneration.current;
    let cancelled = false;
    feedLoadingMoreRef.current = false;
    setFeedLoading(true);
    setFeedLoadingMore(false);
    setFeedError(null);
    setFeedCursor(null);
    setFeedHasMore(false);
    const timer = window.setTimeout(() => {
      void api.getMarketplaceFeed({
        view: activeFeedView,
        sort: sortOrder,
        search: searchQuery.trim() || undefined,
        categoryId: selectedCategory === 'all' ? undefined : selectedCategory,
        tag: selectedTag === 'all' ? undefined : selectedTag,
        minimumPrice: minimumPriceFilter === '' ? undefined : Number(minimumPriceFilter),
        maximumPrice: maximumPriceFilter === '' ? undefined : Number(maximumPriceFilter),
        currency: currencyFilter.trim().toUpperCase() || undefined,
        material: materialFilter.trim() || undefined,
        colour: colourFilter.trim() || undefined,
        size: sizeFilter.trim() || undefined,
        fulfilment: fulfilmentFilter ? fulfilmentFilter as 'ready_made' | 'made_to_order' : undefined,
        availability: availabilityFilter ? availabilityFilter as 'available' | 'made_to_order' | 'limited' : undefined,
        country: filterCountry === 'all' ? undefined : filterCountry,
        state: filterState === 'all' ? undefined : filterState,
        city: filterCity === 'all' ? undefined : filterCity,
        limit: 16,
      }).then(page => {
        if (cancelled || generation !== feedGeneration.current) return;
        hasLoadedServerFeed.current = true;
        const initialPosts = page.items.length > 0
          ? page.items
          : activeFeedView === 'newest' || hasActiveFeedFilters
            ? []
            : postsRef.current.slice(0, 16);
        setFeedPosts(rankFeedPageRef.current(initialPosts));
        setFeedCursor(page.nextCursor);
        setFeedHasMore(page.hasMore);
        if (searchQuery.trim().length >= 2) recordSearchEvent('impression', undefined, page.items.length);
      }).catch(error => {
        if (!cancelled && generation === feedGeneration.current) {
          const initialPosts = activeFeedView === 'newest' ? [] : postsRef.current.slice(0, 16);
          setFeedPosts(rankFeedPageRef.current(initialPosts));
          setFeedCursor(null);
          setFeedHasMore(false);
          setFeedError(activeFeedView === 'newest' || hasActiveFeedFilters
            ? safeCustomerErrorMessage(error, "We couldn't load listings. Please try again.")
            : null);
        }
      }).finally(() => {
        if (!cancelled && generation === feedGeneration.current) setFeedLoading(false);
      });
    }, searchQuery.trim() ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeFeedView, sortOrder, searchQuery, selectedCategory, selectedTag, minimumPriceFilter, maximumPriceFilter, currencyFilter, materialFilter, colourFilter, sizeFilter, fulfilmentFilter, availabilityFilter, filterCountry, filterState, filterCity, feedRetry, currentUser?.id]);

  const loadMoreListings = async () => {
    if (!feedHasMore || !feedCursor || feedLoadingMore || feedLoadingMoreRef.current) return;
    const generation = feedGeneration.current;
    feedLoadingMoreRef.current = true;
    setFeedLoadingMore(true);
    setFeedError(null);
    try {
      const page = await api.getMarketplaceFeed({
        view: activeFeedView,
        sort: sortOrder,
        search: searchQuery.trim() || undefined,
        categoryId: selectedCategory === 'all' ? undefined : selectedCategory,
        tag: selectedTag === 'all' ? undefined : selectedTag,
        minimumPrice: minimumPriceFilter === '' ? undefined : Number(minimumPriceFilter),
        maximumPrice: maximumPriceFilter === '' ? undefined : Number(maximumPriceFilter),
        currency: currencyFilter.trim().toUpperCase() || undefined,
        material: materialFilter.trim() || undefined,
        colour: colourFilter.trim() || undefined,
        size: sizeFilter.trim() || undefined,
        fulfilment: fulfilmentFilter ? fulfilmentFilter as 'ready_made' | 'made_to_order' : undefined,
        availability: availabilityFilter ? availabilityFilter as 'available' | 'made_to_order' | 'limited' : undefined,
        country: filterCountry === 'all' ? undefined : filterCountry,
        state: filterState === 'all' ? undefined : filterState,
        city: filterCity === 'all' ? undefined : filterCity,
        cursor: feedCursor,
        limit: 16,
      });
      if (generation !== feedGeneration.current) return;
      const existingIds = new Set(feedPosts.map(post => post.id));
      const newItems = page.items.filter(post => {
        if (existingIds.has(post.id)) return false;
        existingIds.add(post.id);
        return true;
      });
      const rankedNewItems = rankFeedPageRef.current(newItems);
      setFeedPosts(current => [...current, ...rankedNewItems]);
      setFeedCursor(page.nextCursor);
      setFeedHasMore(page.hasMore);
      if (searchQuery.trim().length >= 2) recordSearchEvent('impression', undefined, page.items.length);
    } catch (error) {
      if (generation === feedGeneration.current) setFeedError(safeCustomerErrorMessage(error, "We couldn't load more listings. Please try again."));
    } finally {
      if (generation === feedGeneration.current) {
        feedLoadingMoreRef.current = false;
        setFeedLoadingMore(false);
      }
    }
  };
  loadMoreListingsRef.current = loadMoreListings;

  useEffect(() => {
    const sentinel = feedLoadMoreSentinelRef.current;
    if (!sentinel || !feedHasMore || feedLoading || feedLoadingMore || feedError || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && !feedLoadingMoreRef.current) {
        void loadMoreListingsRef.current?.();
      }
    }, { rootMargin: '600px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [feedHasMore, feedLoading, feedLoadingMore, feedError]);

  const loadLocationFilters = () => {
    setShowLocationFilters(true);
    if (locationDataRequestRef.current) return;
    setIsLoadingLocationFilters(true);
    locationDataRequestRef.current = import('../data/geoData')
      .then(({ WORLD_COUNTRIES }) => {
        setWorldCountries(WORLD_COUNTRIES);
        return WORLD_COUNTRIES;
      })
      .catch(() => {
        locationDataRequestRef.current = null;
        setLocationStatus('Location filters could not be loaded. Try again.');
        return [];
      })
      .finally(() => setIsLoadingLocationFilters(false));
  };

  // Extract unique tags across all posts
  const allTags = useMemo(() => {
    const tagsByLowercase = new Map<string, string>();
    sellerPosts.forEach(post => post.tags.forEach(tag => {
      const normalized = tag.trim();
      if (normalized) tagsByLowercase.set(normalized.toLowerCase(), normalized);
    }));
    return Array.from(tagsByLowercase.values());
  }, [sellerPosts]);
  const categories = useMemo(() => Array.from(new Set(sellerPosts.map(post => post.categoryId).filter((category): category is string => Boolean(category)))).sort(), [sellerPosts]);
  const hasActiveFeedFilters = Boolean(searchQuery.trim()
    || selectedCategory !== 'all'
    || selectedTag !== 'all'
    || minimumPriceFilter
    || maximumPriceFilter
    || materialFilter
    || colourFilter
    || sizeFilter
    || fulfilmentFilter
    || availabilityFilter
    || filterCountry !== 'all'
    || filterState !== 'all'
    || filterCity !== 'all'
    || nearMeActive);

  const trendingPosts = useMemo(
    () => (activeTrendingPage?.items || []).slice(0, showAllTrending ? 48 : 7),
    [activeTrendingPage, showAllTrending],
  );
  const activeTrendCategoryLabel = TREND_CATEGORY_LABELS[activeTrendCategory];

  const rememberSearch = (value: string) => {
    const query = value.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (query.length < 2) return;
    const recent = [query, ...recentSearches.filter(item => item.toLowerCase() !== query.toLowerCase())].slice(0, 6);
    setRecentSearches(recent);
    storageService.recordSearchTerm(query, currentUser?.id);
    try {
      sessionStorage.setItem('atelier_recent_marketplace_searches_v1', JSON.stringify(recent));
    } catch (error) {
      console.warn('Unable to retain recent marketplace searches for this session.', error);
    }
  };
  const resetMarketplaceFilters = (search = '') => {
    setSearchQuery(search);
    setSelectedCategory('all');
    setSelectedTag('all');
    setSortOrder('relevance');
    setMinimumPriceFilter('');
    setMaximumPriceFilter('');
    setCurrencyFilter('');
    setMaterialFilter('');
    setColourFilter('');
    setSizeFilter('');
    setFulfilmentFilter('');
    setAvailabilityFilter('');
    setFilterCountry('all');
    setFilterState('all');
    setFilterCity('all');
    setCountrySearch('');
    setStateSearch('');
    setCitySearch('');
    setNearMeActive(false);
    setUserCoords(null);
  };
  const applySimilarSearch = (term: string) => {
    resetMarketplaceFilters(term);
    rememberSearch(term);
  };
  const searchSuggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const suggestions = new Map<string, { label: string; type: 'seller' | 'post' | 'tag' | 'recent'; user?: User; post?: ClothPost }>();
    if (!query) {
      recentSearches.forEach(term => suggestions.set(`recent-${term}`, { label: term, type: 'recent' }));
      return Array.from(suggestions.values()).slice(0, 6);
    }
    tailorPosts.forEach(post => {
      if (post.title.toLowerCase().includes(query)) suggestions.set(`post-${post.id}`, { label: post.title, type: 'post', post });
      post.tags.forEach(tag => { if (tag.toLowerCase().includes(query)) suggestions.set(`tag-${tag}`, { label: tag, type: 'tag' }); });
    });
    users.filter(user => !user.isBlocked && (user.role === 'tailor' || user.role === 'fabric_seller')).forEach(user => {
      [user.name, user.shopName || '', user.handle].forEach(value => { if (value && value.toLowerCase().includes(query)) suggestions.set(`seller-${user.id}`, { label: user.name, type: 'seller', user }); });
    });
    return Array.from(suggestions.values()).slice(0, 8);
  }, [tailorPosts, searchQuery, users, recentSearches]);

  const selectSearchSuggestion = (suggestion: (typeof searchSuggestions)[number]) => {
    if (suggestion.type === 'recent') {
      setSearchQuery(suggestion.label);
      rememberSearch(suggestion.label);
    } else if (suggestion.user) onSelectSeller(suggestion.user);
    else if (suggestion.post) openListing(suggestion.post);
    else {
      setSearchQuery(suggestion.label);
      rememberSearch(suggestion.label);
    }
    setIsSearchFocused(false);
    setActiveSuggestionIndex(-1);
  };

  const selectFeedView = (view: MarketplaceFeedView) => {
    setActiveFeedView(view);
    if (view === 'newest') {
      setSortOrder('newest');
      setNearMeActive(false);
    } else if (view === 'for-you') {
      setSortOrder('relevance');
    }
  };

  // Filter and sort posts
  const filteredPosts = useMemo(() => {
    let result = tailorPosts.filter(post => {
      // Find author to check blocked status
      const author = userById.get(post.authorId);
      if (author?.isBlocked) return false;

      // Search Query filter (matches author name, handle, title, description, tags)
      // Location filters
      if (!matchesLocationFilter(post.authorLocation, filterCountry, filterState, filterCity)) {
        return false;
      }

      return true;
    });

    if (activeFeedView !== 'newest' && nearMeActive && userCoords && !searchQuery.trim()) {
      result.sort((a, b) => {
        const distA = a.authorLocation.lat && a.authorLocation.lng
          ? calculateDistanceKm(userCoords.lat, userCoords.lng, a.authorLocation.lat, a.authorLocation.lng)
          : 99999;
        const distB = b.authorLocation.lat && b.authorLocation.lng
          ? calculateDistanceKm(userCoords.lat, userCoords.lng, b.authorLocation.lat, b.authorLocation.lng)
          : 99999;
        return distA - distB;
      });
    }

    return result;
  }, [tailorPosts, userById, filterCountry, filterState, filterCity, nearMeActive, userCoords, searchQuery, activeFeedView]);

  const visiblePosts = feedLoading ? [] : filteredPosts;

  useEffect(() => {
    let cancelled = false;
    if (feedLoading || visiblePosts.length > 0 || feedError || postsLoadError) {
      setSimilarListings([]);
      setSimilarSearches([]);
      setSimilarListingsError(null);
      setSimilarListingsLoading(false);
      return () => { cancelled = true; };
    }

    const rawIntent = searchQuery.trim()
      || (selectedTag !== 'all' ? selectedTag : '')
      || (selectedCategory !== 'all' ? selectedCategory : '')
      || materialFilter.trim()
      || colourFilter.trim();
    const parsedIntent = parseMarketplaceSearch(rawIntent);
    const fallbackTerms = rawIntent
      ? parsedIntent.termGroups.length > 1
        ? parsedIntent.termGroups.map(group => group[0])
        : parsedIntent.termGroups.flatMap(group => group.slice(1))
      : [];
    const searchTerms = Array.from(new Set(fallbackTerms.map(term => term.trim()).filter(term =>
      term.length > 1 && term.toLowerCase() !== rawIntent.toLowerCase(),
    ))).slice(0, 3);
    const requestView: MarketplaceFeedView = activeFeedView === 'newest' ? 'all' : activeFeedView;
    const requestSort: MarketplaceSort = activeFeedView === 'newest' ? 'newest' : 'relevance';

    setSimilarListings([]);
    setSimilarSearches([]);
    setSimilarListingsError(null);
    setSimilarListingsLoading(true);

    const loadSimilarListings = async () => {
      const settledSearches = await Promise.allSettled(searchTerms.map(term => api.getMarketplaceFeed({
        view: requestView,
        sort: 'relevance',
        search: term,
        limit: 6,
      })));
      const candidateById = new Map<string, ClothPost>();
      const successfulSearches: string[] = [];
      const failures: unknown[] = [];
      settledSearches.forEach((result, index) => {
        if (result.status === 'rejected') {
          failures.push(result.reason);
          return;
        }
        if (result.value.items.length > 0) successfulSearches.push(searchTerms[index]);
        result.value.items.forEach(post => candidateById.set(post.id, post));
      });

      if (candidateById.size === 0) {
        try {
          const broadPage = await api.getMarketplaceFeed({
            view: requestView,
            sort: requestSort,
            limit: 12,
          });
          broadPage.items.forEach(post => candidateById.set(post.id, post));
        } catch (error) {
          failures.push(error);
        }
      }

      if (cancelled) return;
      const candidates = Array.from(candidateById.values());
      const scoringSearch = parsedIntent.termGroups.length ? parsedIntent : null;
      candidates.sort((a, b) => {
        const scoreA = scoringSearch ? getMarketplaceSearchRelevance(a, scoringSearch) : 0;
        const scoreB = scoringSearch ? getMarketplaceSearchRelevance(b, scoringSearch) : 0;
        const dateA = Date.parse(a.publishedAt || a.createdAt) || 0;
        const dateB = Date.parse(b.publishedAt || b.createdAt) || 0;
        return scoreB - scoreA || dateB - dateA || a.id.localeCompare(b.id);
      });
      setSimilarListings(candidates.slice(0, 6));
      setSimilarSearches(successfulSearches);
      if (!candidates.length && failures.length) {
        setSimilarListingsError(safeCustomerErrorMessage(failures[0], 'Similar listings could not be loaded. Please try again.'));
      }
    };

    void loadSimilarListings()
      .catch(error => {
        if (!cancelled) setSimilarListingsError(safeCustomerErrorMessage(error, 'Similar listings could not be loaded. Please try again.'));
      })
      .finally(() => {
        if (!cancelled) setSimilarListingsLoading(false);
      });
    return () => { cancelled = true; };
  }, [
    activeFeedView,
    colourFilter,
    feedError,
    feedLoading,
    materialFilter,
    postsLoadError,
    searchQuery,
    selectedCategory,
    selectedTag,
    similarListingsRetry,
    visiblePosts.length,
  ]);

  const fallbackSearchOptions = useMemo(() => {
    if (similarSearches.length) return similarSearches;
    return Array.from(new Set(similarListings.flatMap(post => [
      ...(Array.isArray(post.tags) ? post.tags : []),
      post.categoryId || '',
    ]).map(term => term.trim()).filter(Boolean))).slice(0, 5);
  }, [similarListings, similarSearches]);

  useEffect(() => {
    if (featuredPosts.length < 2 || prefersReducedMotion) return;
    const timer = window.setInterval(() => setActiveCarouselIndex(index => (index + 1) % featuredPosts.length), 4500);
    return () => window.clearInterval(timer);
  }, [featuredPosts.length, prefersReducedMotion]);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const refreshTrends = () => {
      setTrendingLoading(true);
      setTrendingError(null);
      void api.getMarketplaceTrending({ category: activeTrendCategory, limit: 7 })
        .then(page => {
          if (!cancelled) setTrendingPage(page);
        })
        .catch(error => {
          if (!cancelled) {
            const reason = safeCustomerErrorMessage(error, "We couldn't refresh marketplace trends.");
            console.warn('Marketplace trend data could not be refreshed.', error);
            setTrendingPage(current => current?.category === activeTrendCategory ? current : null);
            setTrendingError(reason);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setTrendingLoading(false);
            timer = window.setTimeout(refreshTrends, 60_000);
          }
        });
    };
    refreshTrends();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeTrendCategory, trendingRetry]);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const userName = currentUser?.name.trim() || currentUser?.handle?.trim().replace(/^@+/, '');
    const messages = ['Find your next favourite piece.', getTimeBasedGreeting(userName), 'Glad you came back 😇'];
    let messageIndex = 0;
    let characterIndex = messages[0].length;
    let deleting = false;
    let timer: number;

    const step = () => {
      const message = messages[messageIndex];
      if (!deleting && characterIndex < message.length) {
        characterIndex += 1;
        setAnimatedHeading(message.slice(0, characterIndex));
        timer = window.setTimeout(step, 65);
        return;
      }
      if (deleting && characterIndex > 0) {
        characterIndex -= 1;
        setAnimatedHeading(message.slice(0, characterIndex));
        timer = window.setTimeout(step, 32);
        return;
      }
      if (!deleting) {
        timer = window.setTimeout(() => {
          deleting = true;
          step();
        }, 1400);
        return;
      }
      messageIndex = (messageIndex + 1) % messages.length;
      deleting = false;
      timer = window.setTimeout(step, 220);
    };

    timer = window.setTimeout(() => {
      deleting = true;
      step();
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [prefersReducedMotion, currentUser?.name, currentUser?.handle]);

  useEffect(() => {
    const root = marketplaceRootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const timers = new Map<string, number>();
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const listingId = (entry.target as HTMLElement).dataset.marketplaceListingId;
        if (!listingId) return;
        const sellerId = (entry.target as HTMLElement).dataset.marketplaceSellerId;
        if (currentUser?.id && currentUser.id === sellerId) return;

        if (entry.intersectionRatio >= 0.25 && !seenImpressionIdsRef.current.has(listingId)) {
          seenImpressionIdsRef.current.add(listingId);
          const feedPosition = visiblePosts.findIndex(post => post.id === listingId);
          const trendPosition = trendingPosts.findIndex(post => post.id === listingId);
          const fromSearch = searchQuery.trim().length >= 2;
          const feedName = fromSearch
            ? 'search'
            : selectedCategory !== 'all' ? 'category' : trendPosition >= 0 ? 'trending' : 'for_you';
          const rankedPosition = Math.max(1, (trendPosition >= 0 ? trendPosition : feedPosition) + 1);
          const recommendationReason = visiblePosts.find(post => post.id === listingId)?.recommendationReason;
          recordRecommendationSignal(listingId, 'IMPRESSION', recommendationReason);
          void recordTrendEvent(listingId, 'IMPRESSION', sellerId, {
            feedName,
            rankedPosition,
            reasonCode: recommendationReason || '',
          });
        }
        if (entry.intersectionRatio >= 0.5) {
          if (seenPostIdsRef.current.has(listingId) || timers.has(listingId)) return;
          const timer = window.setTimeout(() => {
            seenPostIdsRef.current.add(listingId);
            timers.delete(listingId);
            recordRecommendationSignal(listingId, 'VIEW', visiblePosts.find(post => post.id === listingId)?.recommendationReason);
            void recordTrendEvent(listingId, 'VIEW');
          }, 2000);
          timers.set(listingId, timer);
        } else {
          const timer = timers.get(listingId);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            timers.delete(listingId);
          }
        }
      });
    }, { threshold: [0.25, 0.5] });
    const cards = root.querySelectorAll<HTMLElement>('[data-marketplace-listing-id]');
    cards.forEach(card => observer.observe(card));
    return () => {
      observer.disconnect();
      timers.forEach(timer => window.clearTimeout(timer));
    };
  }, [visiblePosts, currentUser?.id, trendingPosts, activeCarouselIndex, recommendationScope, searchQuery, selectedCategory]);

  // Request browser geolocation for Near Me proximity filtering
  const handleEnableLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation is not supported by your browser.');
      return;
    }

    setLocationStatus('Pinpointing your coordinates...');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setUserCoords({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setNearMeActive(true);
        setLocationStatus('GPS active: Tailors prioritized by proximity.');
      },
      (error) => {
        setLocationStatus('Could not retrieve GPS location. You can select your city manually below.');
        setNearMeActive(false);
      },
      { timeout: 10000 }
    );
  };

  function recordTrendEvent(
    listingId: string,
    eventType: 'IMPRESSION' | 'VIEW' | 'SHARE' | 'ENQUIRY' | 'HIDE',
    sellerId?: string,
    recommendation?: {
      feedName: 'for_you' | 'trending' | 'category' | 'search';
      rankedPosition: number;
      reasonCode?: string;
    },
  ) {
    if (currentUser?.id && currentUser.id === sellerId) return;
    if (Date.now() < analyticsRetryAfter.current) return;
    const isImpression = eventType === 'IMPRESSION';
    if (isImpression && impressionRequestInFlight.current) return;
    if (isImpression) impressionRequestInFlight.current = true;
    void api.recordMarketplaceEvent(listingId, eventType, recommendation).catch(error => {
      analyticsRetryAfter.current = Date.now() + 60_000;
      if (reportedAnalyticsFailures.current.has(eventType)) return;
      reportedAnalyticsFailures.current.add(eventType);
      if (import.meta.env.DEV) console.warn(`Marketplace ${eventType.toLowerCase()} activity could not be recorded.`, error);
    }).finally(() => {
      if (isImpression) impressionRequestInFlight.current = false;
    });
  }

  function recordSearchEvent(
    eventType: 'impression' | 'click' | 'save' | 'enquiry',
    listingId?: string,
    resultCount?: number,
  ) {
    const query = searchQuery.trim();
    if (query.length < 2) return;
    if (Date.now() < analyticsRetryAfter.current) return;
    void api.recordMarketplaceSearchEvent(query, eventType, listingId, resultCount).catch(error => {
      analyticsRetryAfter.current = Date.now() + 60_000;
      if (reportedAnalyticsFailures.current.has(`search-${eventType}`)) return;
      reportedAnalyticsFailures.current.add(`search-${eventType}`);
      if (import.meta.env.DEV) console.warn(`Marketplace search ${eventType} activity could not be recorded.`, error);
    });
  }

  function openListing(post: ClothPost) {
    recordRecommendationSignal(post.id, 'VIEW');
    recordTrendEvent(post.id, 'VIEW', post.authorId);
    recordSearchEvent('click', post.id);
    onSelectPost(post);
  }

  // Handle Like
  const handleLike = (postId: string) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (actionLocks.current.has(postId)) return;
    actionLocks.current.add(postId);
    setPendingActions(new Set(actionLocks.current));

    const previousPost = feedPosts.find(post => post.id === postId);
    const wasLiked = Boolean(previousPost?.likes.includes(currentUser.id));
    storageService.toggleLikePost(postId, currentUser.id);
    setFeedPosts(current => current.map(post => {
      if (post.id !== postId) return post;
      const likes = post.likes.filter(userId => userId !== currentUser.id);
      if (!wasLiked) likes.push(currentUser.id);
      return { ...post, likes, likeCount: Math.max(0, (post.likeCount ?? post.likes.length) + (wasLiked ? -1 : 1)) };
    }));
    window.dispatchEvent(new CustomEvent('atelier_posts_updated'));

    api.toggleLike(postId)
      .then(result => {
        const likes = feedPosts.find(item => item.id === postId)?.likes.filter(userId => userId !== currentUser.id) || [];
        if (result.isLiked) likes.push(currentUser.id);
        setFeedPosts(current => current.map(post => post.id === postId
          ? { ...post, likes, likeCount: result.likesCount }
          : post));
        storageService.reconcilePostEngagement(postId, { likes });
        if (result.isLiked && !wasLiked) recordRecommendationSignal(postId, 'LIKE');
        window.dispatchEvent(new CustomEvent('atelier_posts_updated'));
      })
      .catch(error => {
        setLocationStatus(safeCustomerErrorMessage(error, "We couldn't update this like. Please try again."));
        storageService.toggleLikePost(postId, currentUser.id);
        setFeedPosts(current => current.map(post => post.id === postId
          ? { ...post, likes: previousPost?.likes || [], likeCount: previousPost?.likeCount ?? previousPost?.likes.length ?? 0 }
          : post));
        window.dispatchEvent(new CustomEvent('atelier_posts_updated'));
      })
      .finally(() => {
        actionLocks.current.delete(postId);
        setPendingActions(new Set(actionLocks.current));
      });
  };

  // Handle Save Picture
  const handleSave = (post: ClothPost, button: HTMLButtonElement) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (actionLocks.current.has(post.id)) return;
    actionLocks.current.add(post.id);
    setPendingActions(new Set(actionLocks.current));

    const previousPost = feedPosts.find(item => item.id === post.id) || post;
    const wasSaved = Boolean(previousPost?.saves.includes(currentUser.id));
    const previousSavedPhoto = storageService.getSavedPhotos().find(photo => photo.postId === post.id);
    const nextSaves = wasSaved
      ? previousPost.saves.filter(userId => userId !== currentUser.id)
      : [...previousPost.saves, currentUser.id];
    storageService.reconcilePostEngagement(post.id, { saves: nextSaves });
    if (wasSaved) {
      if (previousSavedPhoto) storageService.removeSavedPhoto(previousSavedPhoto.id);
    } else {
      storageService.addSavedPhoto({ url: getPostImageSource(post) || post.imageUrl, title: post.title, postId: post.id });
    }
    setFeedPosts(current => current.map(item => {
      if (item.id !== post.id) return item;
      const saves = item.saves.filter(userId => userId !== currentUser.id);
      if (!wasSaved) saves.push(currentUser.id);
      return { ...item, saves, saveCount: Math.max(0, (item.saveCount ?? item.saves.length) + (wasSaved ? -1 : 1)) };
    }));
    window.dispatchEvent(new CustomEvent('atelier_posts_updated'));

    api.toggleSave(post.id)
      .then(serverResult => {
        const saves = previousPost.saves.filter(userId => userId !== currentUser.id);
        if (serverResult.isSaved) saves.push(currentUser.id);
        setFeedPosts(current => current.map(item => {
          if (item.id !== post.id) return item;
          const itemSaves = item.saves.filter(userId => userId !== currentUser.id);
          if (serverResult.isSaved) itemSaves.push(currentUser.id);
          return { ...item, saves: itemSaves, saveCount: serverResult.savesCount };
        }));
        storageService.reconcilePostEngagement(post.id, { saves });
        if (serverResult.isSaved && !wasSaved) {
          storageService.addSavedPhoto({ url: getPostImageSource(post) || post.imageUrl, title: post.title, postId: post.id });
          animateActionFeedback(button, 'save');
          recordRecommendationSignal(post.id, 'SAVE');
          recordSearchEvent('save', post.id);
        }
        const savedPhotos = storageService.getSavedPhotos();
        if (!serverResult.isSaved) {
          const saved = savedPhotos.find(photo => photo.postId === post.id);
          if (saved) storageService.removeSavedPhoto(saved.id);
        } else if (!savedPhotos.some(photo => photo.postId === post.id)) {
          storageService.addSavedPhoto({ url: getPostImageSource(post) || post.imageUrl, title: post.title, postId: post.id });
        }
        window.dispatchEvent(new CustomEvent('atelier_posts_updated'));
      })
      .catch(error => {
        setLocationStatus(safeCustomerErrorMessage(error, "We couldn't update your saved listings. Please try again."));
        storageService.reconcilePostEngagement(post.id, { saves: previousPost.saves });
        if (!wasSaved) {
          const saved = storageService.getSavedPhotos().find(photo => photo.postId === post.id);
          if (saved) storageService.removeSavedPhoto(saved.id);
        } else if (previousSavedPhoto) {
          storageService.addSavedPhoto({ url: previousSavedPhoto.url, title: previousSavedPhoto.title, postId: previousSavedPhoto.postId });
        } else if (wasSaved) {
          storageService.addSavedPhoto({ url: post.imageUrl, title: post.title, postId: post.id });
        }
        setFeedPosts(current => current.map(item => item.id === post.id
          ? { ...item, saves: previousPost?.saves || [], saveCount: previousPost?.saveCount ?? previousPost?.saves.length ?? 0 }
          : item));
        window.dispatchEvent(new CustomEvent('atelier_posts_updated'));
      })
      .finally(() => {
        actionLocks.current.delete(post.id);
        setPendingActions(new Set(actionLocks.current));
      });
  };

  const downloadImage = async (post: ClothPost, button: HTMLButtonElement) => {
    setDownloadMessage(null);
    try {
      const blob = await api.downloadMarketplaceImage(post.id);
      const slug = post.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'atelier_garment';
      const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : blob.type === 'image/avif' ? 'avif' : 'jpg';
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${slug}.${extension}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
      animateActionFeedback(button, 'download');
    } catch (error) {
      setDownloadMessage({
        listingId: post.id,
        message: safeCustomerErrorMessage(error, "We couldn't download this image. Please try again."),
      });
    }
  };

  // Handle Follow Tailor
  const handleFollow = (authorId: string) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    const author = users.find(user => user.id === authorId);
    if (author) onToggleFollow(author);
  };

  // Direct WhatsApp Inquiry link
  const openWhatsApp = (post: ClothPost) => {
    const url = getWhatsAppUrl(post);
    if (!url) return;
    recordTrendEvent(post.id, 'ENQUIRY', post.authorId);
    recordSearchEvent('enquiry', post.id);
    void api.recordWhatsAppContact(post.authorId, 'listing', post.id).catch(error => {
      console.error('Listing WhatsApp contact could not be recorded.', error);
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const getWhatsAppUrl = (post: ClothPost) => {
    const seller = userById.get(post.authorId);
    const sellerName = seller?.shopName || seller?.name || post.authorName || 'the merchant';
    return buildWhatsAppUrl(
      getMerchantWhatsAppNumber(seller, post.authorWhatsapp),
      `Hello ${sellerName}, I saw "${post.title}" on FABSATTIRE and would like to discuss it.\n\nView this listing: ${buildPostShareUrl(window.location.origin, post.authorHandle, post.id)}`,
    );
  };

  return (
    <div ref={marketplaceRootRef} className="relative z-10 w-full px-2 sm:px-6 lg:px-8 py-6 space-y-8">
      {/* Top Header & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-amber-500/15 pb-6">
        <div>
          <motion.h1
            initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            className="h-[2.6em] max-w-3xl overflow-hidden text-3xl leading-tight font-serif font-bold tracking-tight sm:text-4xl lg:text-5xl"
          >
            <span>{prefersReducedMotion ? 'Find your next favourite piece.' : animatedHeading}</span>
            {!prefersReducedMotion && <span aria-hidden="true" className="ml-0.5 inline-block h-[0.85em] translate-y-0.5 border-r-2 border-amber-500 motion-safe:animate-pulse" />}
          </motion.h1>
          <p className={`text-xs mt-1 ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            Explore distinctive garments and fabrics, then contact each independent merchant directly on WhatsApp.
          </p>
        </div>

        {/* Global Search Bar (Searches tailors, tags, cloth titles) */}
        <div className="w-full md:w-96 relative">
          <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-neutral-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setActiveSuggestionIndex(-1);
            }}
            placeholder="Search fabrics, garments, tags, or descriptions..."
            role="combobox"
            aria-label="Search marketplace listings"
            aria-autocomplete="list"
            aria-expanded={isSearchFocused && searchSuggestions.length > 0}
            aria-controls="marketplace-search-suggestions"
            aria-activedescendant={activeSuggestionIndex >= 0 ? `marketplace-search-option-${activeSuggestionIndex}` : undefined}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (activeSuggestionIndex >= 0 && searchSuggestions[activeSuggestionIndex]) {
                  selectSearchSuggestion(searchSuggestions[activeSuggestionIndex]);
                } else {
                  rememberSearch(searchQuery);
                  setIsSearchFocused(false);
                }
                return;
              }
              if (!searchSuggestions.length) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const direction = event.key === 'ArrowDown' ? 1 : -1;
                setActiveSuggestionIndex(index => index < 0
                  ? (direction > 0 ? 0 : searchSuggestions.length - 1)
                  : (index + direction + searchSuggestions.length) % searchSuggestions.length);
              } else if (event.key === 'Escape') {
                setIsSearchFocused(false);
                setActiveSuggestionIndex(-1);
              }
            }}
            className={`w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border transition-all focus:outline-none focus:border-amber-500 ${
              isDarkMode
                ? 'bg-neutral-900/60 border-neutral-700 text-white placeholder-neutral-500'
                : 'bg-white border-neutral-300 text-neutral-900 placeholder-neutral-400 shadow-xs'
            }`}
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => window.setTimeout(() => setIsSearchFocused(false), 150)}
          />
          {isSearchFocused && searchSuggestions.length > 0 && (
            <div id="marketplace-search-suggestions" role="listbox" aria-label="Marketplace search suggestions" className={`absolute z-30 top-full left-0 right-0 mt-2 rounded-xl border shadow-xl overflow-hidden ${isDarkMode ? 'bg-neutral-900 border-neutral-700' : 'bg-white border-neutral-200'}`}>
              {searchSuggestions.map(suggestion => (
                <button
                  key={`${suggestion.type}-${suggestion.label}`}
                  type="button"
                  id={`marketplace-search-option-${searchSuggestions.indexOf(suggestion)}`}
                  role="option"
                  aria-selected={activeSuggestionIndex === searchSuggestions.indexOf(suggestion)}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => selectSearchSuggestion(suggestion)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-xs hover:bg-amber-500/10"
                >
                  {suggestion.user?.avatarUrl && !failedAvatarUrls.has(suggestion.user.avatarUrl)
                    ? <img src={suggestion.user.avatarUrl} alt={suggestion.user.name || 'Seller avatar'} onError={() => setFailedAvatarUrls(current => new Set(current).add(suggestion.user!.avatarUrl!))} className="h-9 w-9 rounded-lg object-cover" />
                    : suggestion.user ? <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-[10px] font-black text-neutral-950">{getProfileInitials(suggestion.user.name)}</span>
                      : suggestion.post ? <PostImage src={suggestion.post.imageUrl} alt={suggestion.post.title || 'Marketplace listing'} className="h-9 w-9 rounded-lg" watermark={false} />
                        : <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10"><Search className="h-3.5 w-3.5 text-amber-500" /></span>}
                  <span className="min-w-0"><strong className="block truncate">{suggestion.label}</strong><small className="text-[10px] text-neutral-400">{suggestion.type === 'recent' ? 'Recent search · this session' : suggestion.user ? getRoleLabel(suggestion.user.role) : suggestion.type === 'post' ? (suggestion.post?.isPromoted ? 'Promoted listing' : 'Marketplace listing') : 'Category'}</small></span>
                </button>
              ))}
            </div>
          )}
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear marketplace search"
              className="absolute right-3 top-2.5 text-xs text-neutral-500 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <StoryRail
        users={users}
        currentUser={currentUser}
        isDarkMode={isDarkMode}
        onOpenPlans={onOpenPromotionPlans}
        onSelectSeller={onSelectSeller}
        pendingStoryFile={pendingStoryFile}
        onPendingStoryFileHandled={onPendingStoryFileHandled}
      />
      {styleReferencePage?.items.length || styleReferenceLoading || styleReferenceError ? (
        <StyleReferenceGallery
          references={styleReferencePage?.items || []}
          users={users}
          isDarkMode={isDarkMode}
          hasMore={styleReferencePage?.hasMore ?? false}
          isLoading={styleReferenceLoading}
          isLoadingMore={styleReferenceLoadingMore}
          error={styleReferenceError}
          isOpen={showAllStyleReferences}
          targetReferenceId={targetStyleReferenceId}
          onLoadMore={() => void loadMoreStyleReferences()}
          onRetry={() => setStyleReferenceRetry(retry => retry + 1)}
          onOpen={() => setShowAllStyleReferences(true)}
          onClose={() => setShowAllStyleReferences(false)}
        />
      ) : null}

      <section aria-label="Marketplace discovery views" className={`rounded-2xl border p-3 sm:p-4 ${isDarkMode ? 'border-neutral-800 bg-[#121316]/80' : 'border-neutral-200 bg-white shadow-sm'}`}>
        <div role="tablist" aria-label="Browse marketplace listings" className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:thin]">
          {([
            ['for-you', 'Explore'],
            ['newest', 'Newest Uploads'],
            ['all', 'All listings'],
            ['clothing', 'Clothing'],
            ['fabrics', 'Fabrics'],
            ['tailors', 'Tailors'],
          ] as const).map(([view, label], index, tabs) => (
            <button
              key={view}
              id={`marketplace-tab-${view}`}
              type="button"
              role="tab"
              aria-selected={activeFeedView === view}
              aria-controls="marketplace-feed-panel"
              tabIndex={activeFeedView === view ? 0 : -1}
              onClick={() => selectFeedView(view)}
              onKeyDown={event => {
                const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                const targetIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + offset + tabs.length) % tabs.length;
                if (!offset && event.key !== 'Home' && event.key !== 'End') return;
                event.preventDefault();
                const target = tabs[targetIndex][0];
                selectFeedView(target);
                document.getElementById(`marketplace-tab-${target}`)?.focus();
              }}
              className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                activeFeedView === view
                  ? 'border-amber-400 bg-amber-400 text-neutral-950'
                  : isDarkMode
                    ? 'border-neutral-700 text-neutral-300 hover:border-amber-400/60'
                    : 'border-neutral-300 text-neutral-700 hover:border-amber-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-[11px] ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            {activeFeedView === 'for-you'
              ? 'Explore available outfits with relevance, your selected filters, and merchant diversity. Promoted placements stay clearly labelled.'
              : activeFeedView === 'newest'
                ? 'Approved and published listings in strict published-time order. Engagement does not change this list.'
              : activeFeedView === 'tailors'
                ? 'Explore published work from tailor profiles.'
                : activeFeedView === 'fabrics'
                  ? 'Browse fabric listings with material and price-unit details.'
                  : activeFeedView === 'clothing'
                    ? 'Browse garments, including ready-made and made-to-order pieces.'
                    : 'Browse clothing, fabrics, and tailor portfolios in clearly labeled cards.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="marketplace-category">Filter by category</label>
            <input
              id="marketplace-category"
              type="search"
              value={selectedCategory === 'all' ? '' : selectedCategory}
              onChange={event => setSelectedCategory(event.target.value.trim() || 'all')}
              list="marketplace-category-options"
              placeholder="All categories"
              autoComplete="off"
              className={`min-h-10 rounded-lg border px-3 text-xs ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-neutral-100' : 'border-neutral-300 bg-white text-neutral-800'}`}
            />
            <datalist id="marketplace-category-options">
              {categories.map(category => <option key={category} value={category} />)}
            </datalist>
            {activeFeedView !== 'for-you' && activeFeedView !== 'newest' && (
              <>
                <label className="sr-only" htmlFor="marketplace-sort">Sort listings</label>
                <select
                  id="marketplace-sort"
                  value={sortOrder}
                  onChange={event => setSortOrder(event.target.value as MarketplaceSort)}
                  className={`min-h-10 rounded-lg border px-3 text-xs ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-neutral-100' : 'border-neutral-300 bg-white text-neutral-800'}`}
                >
                  <option value="relevance">Relevance</option>
                  <option value="newest">Newest</option>
                  <option value="price_asc">Price: low to high</option>
                  <option value="price_desc">Price: high to low</option>
                  <option value="popularity">Popularity</option>
                </select>
              </>
            )}
          </div>
        </div>
      </section>
      <details className={`rounded-2xl border p-4 ${isDarkMode ? 'border-neutral-800 bg-[#121316]/80' : 'border-neutral-200 bg-white shadow-sm'}`}>
        <summary className="cursor-pointer text-sm font-semibold text-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
          More search filters
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Minimum price
            <input type="number" min="0" step="any" value={minimumPriceFilter} onChange={event => setMinimumPriceFilter(event.target.value)} className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Maximum price
            <input type="number" min="0" step="any" value={maximumPriceFilter} onChange={event => setMaximumPriceFilter(event.target.value)} className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Currency (required for price)
            <input value={currencyFilter} maxLength={8} onChange={event => setCurrencyFilter(event.target.value.replace(/[^a-z]/gi, '').toUpperCase())} placeholder="NGN" className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Material
            <input value={materialFilter} onChange={event => setMaterialFilter(event.target.value)} placeholder="Cotton, linen..." className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Colour
            <input value={colourFilter} onChange={event => setColourFilter(event.target.value)} placeholder="Black, indigo..." className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Size
            <input value={sizeFilter} onChange={event => setSizeFilter(event.target.value)} placeholder="M, 12, XL..." className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Clothing fulfilment
            <select value={fulfilmentFilter} onChange={event => setFulfilmentFilter(event.target.value)} className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`}>
              <option value="">Any</option><option value="ready_made">Ready-made</option><option value="made_to_order">Made to order</option>
            </select>
          </label>
          <label className={`text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
            Availability
            <select value={availabilityFilter} onChange={event => setAvailabilityFilter(event.target.value)} className={`mt-1 min-h-10 w-full rounded-lg border px-3 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`}>
              <option value="">Any</option><option value="available">Available</option><option value="limited">Limited stock</option><option value="made_to_order">Made to order</option>
            </select>
          </label>
        </div>
        <p className={`mt-3 text-[11px] ${isDarkMode ? 'text-neutral-500' : 'text-neutral-600'}`}>
          A place in your search (for example, “in Aba”) prioritizes matching seller locations but can include other areas; use the location filter to restrict results. Delivery availability is not inferred. Verified rating filters are unavailable because eligible rating-confidence data is not yet part of the feed.
        </p>
      </details>
      {featuredError && (
        <div role="alert" className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${isDarkMode ? 'border-red-500/30 bg-red-500/10 text-red-200' : 'border-red-200 bg-red-50 text-red-800'}`}>
          <span>{featuredError}</span>
          <button type="button" onClick={() => setFeaturedRetry(value => value + 1)} className="shrink-0 font-semibold underline underline-offset-2">Retry</button>
        </div>
      )}
      {recommendationNotice && <p role="status" className="text-xs text-neutral-500">{recommendationNotice}</p>}

      {featuredPosts.length > 0 && (
        <section aria-label="Featured marketplace listings" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/15 text-xs font-bold text-neutral-950 ring-1 ring-amber-500/30">👘</div>
              <h2 className="font-mono text-sm font-semibold uppercase tracking-wide text-amber-400">Featured atelier picks</h2>
            </div>
            <span className="text-[11px] text-neutral-400">Selected by the Fabs Attire team</span>
          </div>
          <div className="relative overflow-hidden rounded-[2rem] border border-amber-500/30 bg-neutral-950 shadow-[0_30px_80px_rgba(0,0,0,0.4)]">
            {(() => {
              const post = featuredPosts[activeCarouselIndex % featuredPosts.length];
              const imageSource = getPostImageSource(post);
              return (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={post.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, x: 28 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, x: -28 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.55, ease: [0.22, 1, 0.36, 1] }}
                    className="grid min-h-[500px] overflow-hidden bg-neutral-950 md:min-h-[390px] md:grid-cols-[1.15fr_0.85fr]"
                  >
                  <div
                    className="group/curated-image relative flex min-h-[min(72svh,620px)] touch-pan-y items-center justify-center overflow-hidden bg-[#f1ece3] md:min-h-0"
                    onTouchStart={event => { carouselTouchStartX.current = event.changedTouches[0]?.clientX ?? null; }}
                    onTouchEnd={event => {
                      if (carouselTouchStartX.current === null) return;
                      const distance = (event.changedTouches[0]?.clientX ?? carouselTouchStartX.current) - carouselTouchStartX.current;
                      carouselTouchStartX.current = null;
                      if (Math.abs(distance) < 48) return;
                      suppressFeaturedClick.current = true;
                      window.setTimeout(() => { suppressFeaturedClick.current = false; }, 500);
                      setActiveCarouselIndex(index => (index + (distance < 0 ? 1 : -1) + featuredPosts.length) % featuredPosts.length);
                    }}
                  >
                    <button
                      type="button"
                      onClick={event => {
                        if (suppressFeaturedClick.current) {
                          suppressFeaturedClick.current = false;
                          event.preventDefault();
                          return;
                        }
                        openListing(post);
                      }}
                      aria-label={`View ${post.title}`}
                      className="absolute inset-0 flex h-full w-full cursor-pointer items-center justify-center"
                    >
                      {imageSource && <PostImage src={imageSource} alt={post.imageAlt || post.title || 'Atelier garment listing'} className="absolute inset-0 h-full w-full" imageClassName="transition-transform duration-500" fit="contain" loading="eager" onError={event => handlePostImageError(post, event.currentTarget.currentSrc)} />}
                    </button>
                    <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap gap-2 sm:left-6 sm:top-6">
                      {post.isPromoted && <span className="rounded-full bg-amber-400 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.15em] text-neutral-950 shadow-sm">Promoted</span>}
                      <span className="rounded-full border border-neutral-900/10 bg-white/95 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-neutral-800 shadow-sm">
                        {post.listingType === 'FABRIC' ? 'Fabric' : post.listingType === 'TAILOR_PORTFOLIO' ? 'Tailor portfolio' : 'Clothing'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col justify-center border-t border-white/10 bg-gradient-to-br from-[#171615] via-[#111112] to-[#1c1710] p-5 sm:p-7 md:border-l md:border-t-0 md:p-8 lg:p-10">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">Featured listing</span>
                      {post.isPromoted && <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-200">Promoted</span>}
                    </div>
                    <p className="mt-5 text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">{post.authorName} <span className="px-1 text-neutral-600">/</span> {formatLocation(post.authorLocation)}</p>
                    <h2 className="mt-2 line-clamp-2 font-serif text-2xl font-bold leading-tight text-white sm:text-3xl lg:text-4xl">{post.title}</h2>
                    <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-neutral-300 sm:text-base">{post.description || post.tags.slice(0, 3).map(tag => `#${tag}`).join(' ') || 'Explore this piece from the seller collection.'}</p>
                    <p className="mt-5 text-lg font-bold text-white">{post.pricing.basic > 0 ? `${post.pricing.currency || 'USD'} ${post.pricing.basic.toLocaleString()}` : 'Price on enquiry'}</p>
                    {post.tags.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{post.tags.slice(0, 3).map(tag => <span key={tag} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] text-neutral-300">#{tag}</span>)}</div>}
                    <button type="button" onClick={() => openListing(post)} className="mt-6 inline-flex min-h-11 w-fit items-center gap-2 rounded-xl bg-amber-400 px-5 text-sm font-bold text-neutral-950 transition hover:bg-amber-300">
                      Discover this piece <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  </motion.div>
                </AnimatePresence>
              );
            })()}
            {featuredPosts.length > 1 && (
              <>
                <button type="button" onClick={() => setActiveCarouselIndex(index => (index - 1 + featuredPosts.length) % featuredPosts.length)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/55 p-2 text-white transition hover:bg-amber-400 hover:text-neutral-950" aria-label="Previous featured listing">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => setActiveCarouselIndex(index => (index + 1) % featuredPosts.length)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/55 p-2 text-white transition hover:bg-amber-400 hover:text-neutral-950" aria-label="Next featured listing">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {(trendingPosts.length > 0 || trendingLoading || trendingError || Boolean(activeTrendingPage?.fallbackMessage)) && (
        <section hidden aria-hidden="true" className={`hidden overflow-hidden rounded-[1.75rem] border ${isDarkMode ? 'border-orange-400/20 bg-[#13110f]' : 'border-orange-300/50 bg-[#fffaf3] shadow-sm'}`}>
          <div className={`flex flex-col gap-4 border-b p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${isDarkMode ? 'border-white/10 bg-gradient-to-r from-orange-950/50 via-neutral-950 to-neutral-950' : 'border-orange-200 bg-gradient-to-r from-orange-100 via-white to-amber-50'}`}>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-orange-400/30 bg-gradient-to-br from-orange-500/20 to-amber-400/10">
                <Flame aria-hidden="true" className="trending-flame h-6 w-6 text-orange-400" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className={`text-base font-black uppercase tracking-[0.12em] sm:text-lg ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{activeTrendCategoryLabel}</h2>
                  <span className="rounded-full border border-orange-400/30 bg-orange-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-orange-400">
                    Popular picks
                  </span>
                </div>
                <p className={`mt-1 text-[11px] ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Ranked by qualified engagement, recent growth, and freshness—not upload time.
                </p>
              </div>
            </div>
            <div role="group" aria-label="Trend category" className="flex flex-wrap gap-2">
              {(Object.entries(TREND_CATEGORY_LABELS) as [MarketplaceTrendCategory, string][]).map(([category, label]) => (
                <button
                  key={category}
                  type="button"
                  aria-pressed={activeTrendCategory === category}
                  onClick={() => {
                    setActiveTrendCategory(category);
                    setShowAllTrending(false);
                  }}
                  className={`min-h-9 rounded-full border px-3 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${
                    activeTrendCategory === category
                      ? 'border-orange-400 bg-orange-400 text-neutral-950'
                      : isDarkMode
                        ? 'border-neutral-700 text-neutral-300 hover:border-orange-400/60'
                        : 'border-neutral-300 text-neutral-700 hover:border-orange-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {trendingError && (
            <div className="mx-4 mt-4 flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200 sm:mx-5" role="status">
              <span>{trendingError}</span>
              <button type="button" onClick={() => setTrendingRetry(value => value + 1)} className="font-semibold underline underline-offset-2">Retry</button>
            </div>
          )}
          {trendingLoading && <p className="px-4 pt-4 text-xs text-neutral-400 sm:px-5" role="status">Loading popular pieces…</p>}
          {trendingPosts.length > 0 && (
            <div id="marketplace-trends-list" className="marketplace-masonry scroll-mt-24 grid grid-cols-1 gap-4 p-4 min-[360px]:grid-cols-2 sm:p-5 lg:grid-cols-3">
              {trendingPosts.map((post, index) => {
                const imageSource = getPostImageSource(post);
                const isLiked = currentUser ? post.likes.includes(currentUser.id) : false;
                const isSaved = currentUser ? post.saves.includes(currentUser.id) : false;
                const price = post.priceMin ?? (post.pricing?.basic || null);
                const currency = post.currency || post.pricing?.currency || post.authorLocation.currency || 'USD';
                return (
                  <article
                    key={post.id}
                    data-marketplace-listing-id={post.id}
                    data-marketplace-seller-id={post.authorId}
                    onClick={event => {
                      if ((event.target as HTMLElement).closest('button, a')) return;
                      openListing(post);
                    }}
                    className={`marketplace-card feed-card-wave flex-col overflow-hidden rounded-[1.5rem] border transition-all ${
                      isDarkMode ? 'border-neutral-800/90 bg-[#121316] hover:border-orange-400/50' : 'border-neutral-200/90 bg-white shadow-sm hover:border-orange-400/60'
                    } ${post.isPromoted ? 'border-amber-400/70 shadow-[0_18px_42px_rgba(251,191,36,0.14)]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-neutral-800/40 p-3">
                      <button type="button" onClick={() => {
                        const author = userById.get(post.authorId);
                        if (author) onSelectSeller(author);
                      }} className="flex min-w-0 items-center gap-2.5 text-left">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-amber-500/40 bg-amber-500/20 text-xs font-bold text-amber-400">
                          {post.authorAvatar && !failedAvatarUrls.has(post.authorAvatar)
                            ? <img src={post.authorAvatar} alt="" className="h-full w-full object-cover" onError={() => setFailedAvatarUrls(current => new Set(current).add(post.authorAvatar))} />
                            : post.authorName.charAt(0)}
                        </span>
                        <span className="min-w-0">
                          <span className={`block truncate text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{post.authorName}</span>
                          <span className="block truncate text-[10px] text-neutral-500">{formatLocation(post.authorLocation)}</span>
                        </span>
                      </button>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-400/25 bg-orange-500/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-orange-400">
                        <Flame className="h-3 w-3" /> #{index + 1}
                      </span>
                    </div>

                    <div className="feed-card-image group/img relative w-full overflow-hidden bg-neutral-950">
                      {imageSource
                        ? <PostImage src={imageSource} alt={post.imageAlt || post.title || 'Trending atelier piece'} className="aspect-[4/3] w-full" loading="lazy" decoding="async" onError={event => handlePostImageError(post, event.currentTarget.currentSrc)} />
                        : <div role="img" aria-label={`Image unavailable for ${post.title}`} className="flex aspect-[4/3] flex-col items-center justify-center gap-2 bg-neutral-900/80 text-neutral-500"><Scissors aria-hidden="true" className="h-8 w-8 text-amber-500/70" /><span className="text-xs">Listing image unavailable</span></div>}
                      <span className="absolute left-2.5 top-2.5 rounded-md border border-orange-300/30 bg-neutral-950/90 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-orange-200">{activeTrendCategoryLabel}</span>
                      {post.isPromoted && <span className="absolute right-2.5 top-2.5 rounded-md bg-amber-400 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-neutral-950">Promoted</span>}
                      <button type="button" onClick={event => handleSave(post, event.currentTarget)} disabled={pendingActions.has(post.id)} aria-pressed={isSaved} aria-label={`${isSaved ? 'Remove saved listing' : 'Save listing'}: ${post.title}`} className={`absolute right-2.5 bottom-2.5 rounded-xl p-2 transition ${isSaved ? 'bg-amber-500 text-neutral-950' : 'border border-white/20 bg-black/70 text-white hover:bg-black'}`}>
                        <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-neutral-950' : ''}`} />
                      </button>
                    </div>

                    <div className="space-y-2 p-3">
                      <div>
                        <h3 className={`font-serif text-base font-bold leading-snug ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{post.title}</h3>
                        <div className="mt-1 flex items-center gap-1 text-[11px]">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          <span className="font-semibold text-amber-500">{post.rating > 0 ? post.rating.toFixed(1) : 'New'}</span>
                          <span className={isDarkMode ? 'text-neutral-500' : 'text-neutral-500'}>({post.ratingCount || 0} reviews)</span>
                        </div>
                        <p className={`mt-1 line-clamp-2 text-xs leading-relaxed ${isDarkMode ? 'text-neutral-300' : 'text-neutral-600'}`}>{post.description || post.tags.slice(0, 3).map(tag => `#${tag}`).join(' ') || 'Contact the seller for details about this piece.'}</p>
                      </div>
                      <button type="button" onClick={() => openListing(post)} className="min-h-9 rounded-lg border border-amber-500/30 px-3 text-left text-[11px] font-semibold text-amber-500 hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
                        View listing details and gallery
                      </button>
                      {post.tags.length > 0 && <div className="flex flex-wrap gap-1">
                        {post.tags.slice(0, 3).map(tag => <span key={tag} className="rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-500">#{tag}</span>)}
                      </div>}
                      <div className={`flex items-center justify-between gap-2 rounded-xl border p-2 text-[11px] ${isDarkMode ? 'border-neutral-800/80 bg-neutral-900/30' : 'border-neutral-200 bg-neutral-50'}`}>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-amber-500/80">Price</span>
                        <span className={`text-right ${isDarkMode ? 'text-neutral-200' : 'text-neutral-800'}`}>{price === null ? 'Price on enquiry' : `${currency} ${Number(price).toLocaleString()}`}</span>
                      </div>
                      <div className="flex items-center justify-between border-t border-neutral-800/60 pt-2 text-[10px] text-neutral-500">
                        <span className="inline-flex items-center gap-1"><TrendingUp className="h-3 w-3 text-orange-400" />Popular now</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-neutral-800/60 bg-neutral-900/20 px-3 py-2">
                      <button type="button" disabled={pendingActions.has(post.id)} aria-pressed={isLiked} aria-label={`${isLiked ? 'Unlike' : 'Like'} ${post.title}`} onClick={() => handleLike(post.id)} className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-semibold transition-all sm:flex sm:w-auto sm:gap-1.5 sm:px-3 sm:py-2 ${isLiked ? 'border border-red-500/30 bg-red-500/15 text-red-400' : 'bg-neutral-800/40 text-neutral-400 hover:bg-neutral-800 hover:text-red-400'}`}>
                        <Heart className={`h-4 w-4 ${isLiked ? 'fill-red-400' : ''}`} /><span className="hidden sm:inline">{getLikeCount(post)}</span>
                      </button>
                      {getWhatsAppUrl(post) ? <button type="button" onClick={() => openWhatsApp(post)} aria-label="Contact seller on WhatsApp" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-600 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 sm:flex sm:w-auto sm:items-center sm:gap-1.5 sm:px-3 sm:py-2"><Phone className="h-3.5 w-3.5" /><span className="hidden sm:inline">WhatsApp</span></button> : null}
                    </div>

                  </article>
                );
              })}
            </div>
          )}
          {!trendingLoading && !trendingError && trendingPosts.length === 0 && (
            <p className={`m-4 rounded-xl border px-4 py-5 text-center text-xs sm:m-5 ${isDarkMode ? 'border-neutral-800 bg-neutral-900/40 text-neutral-400' : 'border-neutral-200 bg-white text-neutral-600'}`}>
              {activeTrendingPage?.fallbackMessage || 'No listings currently meet the qualified engagement thresholds for this trend category.'}
            </p>
          )}
          {(showAllTrending ? trendingPosts.length > 7 : trendingPosts.length >= 7) && (
            <div className="flex justify-center px-4 pb-5">
              <button
                type="button"
                disabled={trendingLoading}
                onClick={() => setShowAllTrending(value => !value)}
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-orange-400/30 bg-orange-500/10 px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-400 transition hover:border-orange-400 hover:bg-orange-500/20 disabled:cursor-wait disabled:opacity-50"
              >
                {trendingLoading ? 'Loading trends…' : showAllTrending ? 'Show top 7' : 'See all trends'}
                <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showAllTrending ? 'rotate-90' : ''}`} />
              </button>
            </div>
          )}
        </section>
      )}

      {/* Geospatial Location Filter Bar & Tags */}
      <section className={`p-4 rounded-2xl border space-y-3 transition-colors ${
        isDarkMode ? 'bg-[#121316]/80 border-neutral-800' : 'bg-white border-neutral-200 shadow-xs'
      }`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Near Me GPS Proximity Toggle */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleEnableLocation}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-all cursor-pointer ${
                nearMeActive
                  ? 'bg-amber-500 text-neutral-950 border-amber-400 shadow-md shadow-amber-500/20'
                  : 'border-neutral-700 hover:border-amber-500/50 text-neutral-300 hover:text-white'
              }`}
            >
              <Navigation className={`w-3.5 h-3.5 ${nearMeActive ? 'animate-spin' : ''}`} />
              <span>{nearMeActive ? 'Location Monitoring Active' : 'Filter Tailors Near Me (GPS)'}</span>
            </button>

            {locationStatus && (
              <span className="text-[11px] text-amber-400/90 font-mono hidden sm:inline">
                {locationStatus}
              </span>
            )}
            <button type="button" onClick={() => showLocationFilters ? setShowLocationFilters(false) : loadLocationFilters()} aria-expanded={showLocationFilters} className="rounded-xl border border-neutral-700 px-3.5 py-2 text-xs font-semibold text-neutral-300 transition hover:border-amber-500/50 hover:text-white">
              {isLoadingLocationFilters ? 'Loading locations...' : showLocationFilters ? 'Hide location filters' : 'Filter by country'}
            </button>
          </div>

          {/* Cascading Location Selectors */}
          {showLocationFilters && worldCountries.length > 0 && <div className="grid gap-2 text-xs sm:grid-cols-3">
            <SearchableLocationField
              label="Country"
              value={countrySearch}
              onChange={value => {
                setCountrySearch(value);
                const match = worldCountries.find(country => country.name.toLowerCase() === value.trim().toLowerCase()
                  || country.code.toLowerCase() === value.trim().toLowerCase());
                setFilterCountry(match?.name || 'all');
                setFilterState('all');
                setFilterCity('all');
                setStateSearch('');
                setCitySearch('');
              }}
              onClear={() => {
                setCountrySearch('');
                setFilterCountry('all');
                setFilterState('all');
                setFilterCity('all');
                setStateSearch('');
                setCitySearch('');
              }}
              options={countryFilterOptions.map(country => country.name)}
              placeholder="All countries · type to search"
              listId="marketplace-country-filter"
            />
            {selectedFilterCountry && <SearchableLocationField
              label="State / province"
              value={stateSearch}
              onChange={value => {
                setStateSearch(value);
                const match = selectedFilterCountry.states.find(state => state.name.toLowerCase() === value.trim().toLowerCase()
                  || state.code.toLowerCase() === value.trim().toLowerCase());
                setFilterState(match?.name || 'all');
                setFilterCity('all');
                setCitySearch('');
              }}
              onClear={() => {
                setStateSearch('');
                setFilterState('all');
                setFilterCity('all');
                setCitySearch('');
              }}
              options={stateFilterOptions.map(state => state.name)}
              placeholder="All states · type to search"
              listId="marketplace-state-filter"
            />}
            {selectedFilterState && <SearchableLocationField
              label="City"
              value={citySearch}
              onChange={value => {
                setCitySearch(value);
                const match = selectedFilterState.cities.find(city => city.toLowerCase() === value.trim().toLowerCase());
                setFilterCity(match || 'all');
              }}
              onClear={() => {
                setCitySearch('');
                setFilterCity('all');
              }}
              options={cityFilterOptions}
              placeholder="All cities · type to search"
              listId="marketplace-city-filter"
            />}

            {(filterCountry !== 'all' || filterState !== 'all' || filterCity !== 'all' || nearMeActive) && (
              <button
                onClick={() => {
                  setFilterCountry('all');
                  setFilterState('all');
                  setFilterCity('all');
                  setCountrySearch('');
                  setStateSearch('');
                  setCitySearch('');
                  setNearMeActive(false);
                  setLocationStatus(null);
                }}
                className="text-xs text-amber-400 hover:underline px-1"
              >
                Reset Location
              </button>
            )}
          </div>}
        </div>

        {/* Tags / Categories Filter bar */}
        {allTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-2 pb-1 scrollbar-none">
            <span className="text-[11px] text-neutral-400 uppercase tracking-wider shrink-0 mr-1 font-mono">
              Tags:
            </span>
            <button
              onClick={() => setSelectedTag('all')}
              className={`px-2.5 py-1 rounded-full text-xs shrink-0 transition-all ${
                selectedTag === 'all'
                  ? 'bg-amber-500 text-neutral-950 font-semibold'
                  : 'bg-neutral-800/60 hover:bg-neutral-800 text-neutral-400'
              }`}
            >
              All Items
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                onClick={() => setSelectedTag(tag)}
                className={`px-2.5 py-1 rounded-full text-xs capitalize shrink-0 transition-all ${
                  selectedTag === tag
                    ? 'bg-amber-500 text-neutral-950 font-semibold'
                    : 'bg-neutral-800/60 hover:bg-neutral-800 text-neutral-400'
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </section>

      <section id="marketplace-feed-panel" role="tabpanel" aria-labelledby={`marketplace-tab-${activeFeedView}`} className="space-y-5">
      <div>
        <h2 className={`font-serif text-2xl font-bold ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>
          {activeFeedView === 'newest' ? 'Newest Uploads' : activeFeedView === 'for-you' ? 'Explore Marketplace' : 'Marketplace Listings'}
        </h2>
        {activeFeedView === 'newest' && (
          <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            Latest approved publications first, with older listings loaded as you scroll.
          </p>
        )}
      </div>
      {/* Server-paginated listings feed */}
      {feedLoading && visiblePosts.length === 0 ? (
        <ContentSkeleton isDarkMode={isDarkMode} />
      ) : visiblePosts.length === 0 ? (
        <div className={`text-center py-16 px-6 rounded-3xl border ${
          isDarkMode ? 'bg-[#121316]/50 border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto mb-4">
            <Scissors className="w-8 h-8" />
          </div>

          <h3 className="text-2xl font-serif font-bold mb-2">
            {postsLoadError || feedError
              ? 'The atelier feed could not be reached'
              : hasActiveFeedFilters || sellerPosts.length > 0
                ? 'No exact matches found'
                : currentUser?.role === 'tailor'
                  ? 'Your first collection is waiting to be shared'
                  : currentUser?.role === 'fabric_seller'
                    ? 'Your fabric collection is ready to be listed'
                    : 'Fresh work from the atelier is on its way'}
          </h3>

          <p className={`text-xs max-w-md mx-auto mb-6 ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            {postsLoadError || feedError
              ? (feedError || 'Your saved listings are safe. Check your connection and try loading the feed again.')
              : hasActiveFeedFilters || sellerPosts.length > 0
                ? searchQuery.trim()
                  ? `No tailor, fabric, or listing matched “${searchQuery.trim()}”. Try a similar search or explore these available pieces.`
                  : 'No listings matched these filters. Try a related search or broaden your filters to see more pieces.'
                : currentUser?.role === 'tailor'
                  ? 'Publish garments, pricing, and fabric details for buyers to discover.'
                  : currentUser?.role === 'fabric_seller'
                    ? 'List materials, textures, and wholesale details for designers and tailors.'
                    : 'No listings match this view right now. Try a broader search or check back for fresh drops.'}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {postsLoadError || feedError ? (
              <button
                type="button"
                onClick={() => {
                  onRetryLoad();
                  setFeedRetry(value => value + 1);
                }}
                className="rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-semibold text-neutral-950 transition hover:bg-amber-300"
              >
                Retry loading listings
              </button>
            ) : hasActiveFeedFilters || sellerPosts.length > 0 ? (
              <button
                type="button"
                onClick={() => resetMarketplaceFilters()}
                className="rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-semibold text-neutral-950 transition hover:bg-amber-300"
              >
                Reset search and filters
              </button>
            ) : currentUser && (currentUser.role === 'tailor' || currentUser.role === 'fabric_seller') ? (
              <button
                onClick={() => window.dispatchEvent(new CustomEvent('navigate_to_tab', { detail: 'dashboard' }))}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-lg hover:shadow-amber-500/25 transition-all"
              >
                {currentUser.role === 'tailor' ? 'Post Your Cloth Collection →' : 'Post Your Fabric Inventory →'}
              </button>
            ) : (
              <button
                onClick={onOpenAuth}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-lg hover:shadow-amber-500/25 transition-all"
              >
                {currentUser ? 'Join as Tailor / Fabric Seller' : 'Register as Tailor / Fabric Merchant to Post'}
              </button>
            )}
          </div>
          {!postsLoadError && !feedError && (
            <section className="mt-8 border-t border-neutral-800/60 pt-6 text-left" aria-label="Similar searches and listings">
              <h4 className={`text-left text-lg font-semibold ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>
                {similarSearches.length ? 'Similar searches' : 'Other pieces to explore'}
              </h4>
              {similarListingsLoading && <p role="status" className="mt-2 text-xs text-neutral-500">Looking for related listings…</p>}
              {fallbackSearchOptions.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {fallbackSearchOptions.map(term => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => applySimilarSearch(term)}
                      className={`min-h-9 rounded-full border px-3 text-xs font-medium transition ${
                        isDarkMode ? 'border-neutral-700 text-neutral-200 hover:border-amber-400' : 'border-neutral-300 text-neutral-700 hover:border-amber-500'
                      }`}
                    >
                      Search “{term}”
                    </button>
                  ))}
                </div>
              )}
              {similarListings.length > 0 && (
                <div className="marketplace-masonry mt-4 grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 lg:grid-cols-3">
                  {similarListings.map(post => {
                    const imageSource = getPostImageSource(post);
                    return (
                      <button
                        key={post.id}
                        type="button"
                        onClick={() => openListing(post)}
                        className={`marketplace-card overflow-hidden rounded-2xl border text-left transition hover:border-amber-500/60 ${
                          isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white'
                        }`}
                      >
                        {imageSource
                          ? <PostImage src={imageSource} alt={post.imageAlt || post.title} className="aspect-[4/5] w-full bg-[#f3f0e9]" loading="lazy" decoding="async" fit="contain" onError={event => handlePostImageError(post, event.currentTarget.currentSrc)} />
                          : <div className="flex aspect-[4/5] items-center justify-center bg-neutral-900/80 text-xs text-neutral-500">Image unavailable</div>}
                        <span className="block p-3">
                          <strong className={`block truncate text-sm ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{post.title}</strong>
                          <span className="mt-1 block truncate text-xs text-neutral-500">{post.authorName}</span>
                          {post.tags.length > 0 && <span className="mt-2 block truncate text-[10px] text-amber-500">{post.tags.slice(0, 3).map(tag => `#${tag}`).join(' ')}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {similarListingsError && (
                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-red-400" role="alert">
                  <span>{similarListingsError}</span>
                  <button type="button" onClick={() => setSimilarListingsRetry(retry => retry + 1)} className="font-semibold underline underline-offset-2">Retry similar listings</button>
                </div>
              )}
              {!similarListingsLoading && !similarListingsError && similarListings.length === 0 && (
                <p className="mt-3 text-xs text-neutral-500">No close alternatives are available yet. Try a broader search or clear some filters.</p>
              )}
            </section>
          )}
        </div>
      ) : (
        <div className="marketplace-feed-grid">
          {visiblePosts.map((post, postIndex) => {
            const listingCount = postIndex + 1;
            const shouldShowInterlude = activeFeedView !== 'newest'
              && listingCount >= 12
              && (listingCount - 12) % 24 === 0;
            const shouldShowDiscovery = activeFeedView !== 'newest'
              && listingCount % 24 === 0;
            const isLiked = currentUser ? post.likes.includes(currentUser.id) : false;
            const isSaved = currentUser ? post.saves.includes(currentUser.id) : false;
            const likeCount = post.likeCount ?? post.likes.length;
            const details = (post.listingDetails || {}) as Record<string, unknown>;
            const priceMin = post.priceMin ?? (post.pricing?.basic || null);
            const priceMax = post.priceMax ?? priceMin;
            const currency = post.currency || post.pricing?.currency || post.authorLocation.currency || 'USD';
            const priceLabel = priceMin === null
              ? 'Price on enquiry'
              : `${currency} ${Number(priceMin).toLocaleString()}${priceMax !== null && priceMax !== priceMin ? ` – ${currency} ${Number(priceMax).toLocaleString()}` : ''}${typeof details.priceUnit === 'string' ? ` / ${details.priceUnit}` : ''}`;
            const locationLabel = formatLocation(post.authorLocation);
            const listingTypeLabel = post.listingType === 'FABRIC'
              ? 'Fabric'
              : post.listingType === 'TAILOR_PORTFOLIO'
                ? 'Tailor portfolio'
                : 'Clothing';
            const postImageSource = getPostImageSource(post);
            const authorAvatar = post.authorAvatar;

            // Distance calculation if userCoords present
            const distanceKm = userCoords && post.authorLocation.lat && post.authorLocation.lng
              ? calculateDistanceKm(userCoords.lat, userCoords.lng, post.authorLocation.lat, post.authorLocation.lng)
              : null;

            return (
              <React.Fragment key={post.id}>
              <article
                data-marketplace-listing-id={post.id}
                data-marketplace-seller-id={post.authorId}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button, a, input, textarea, select')) return;
                  openListing(post);
                }}
                  className={`marketplace-card feed-card-wave overflow-hidden rounded-xl border transition-all group flex flex-col sm:rounded-2xl ${
                  isDarkMode
                    ? 'bg-[#121316] border-neutral-800/90 hover:border-amber-500/40'
                    : 'bg-white border-neutral-200/90 hover:border-amber-500/40 shadow-sm'
                } ${post.isPromoted ? 'border-amber-400/70 shadow-[0_18px_42px_rgba(251,191,36,0.14)]' : ''}`}
              >
                  <div className={`hidden items-center justify-between gap-2 px-3 py-2.5 sm:flex ${isDarkMode ? 'bg-[#121316]' : 'bg-white'}`}>
                  <button type="button" onClick={() => {
                    const author = userById.get(post.authorId);
                    if (author) onSelectSeller(author);
                  }} className="flex min-w-0 items-center gap-2.5 text-left">
                    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-amber-500/15 text-xs font-bold text-amber-600">
                      {authorAvatar && !failedAvatarUrls.has(authorAvatar)
                        ? <img src={authorAvatar} alt="" className="h-full w-full object-cover" onError={() => setFailedAvatarUrls(current => new Set(current).add(authorAvatar))} />
                        : getProfileInitials(post.authorName)}
                    </span>
                    <span className="min-w-0">
                      <span className={`block truncate text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{post.authorName}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-neutral-500">{locationLabel || getRoleLabel(post.authorRole)}</span>
                    </span>
                  </button>
                  {post.isPromoted && <span className="shrink-0 rounded-full bg-amber-400/15 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-amber-600">Promoted</span>}
                </div>

                <div className="feed-card-image group/img relative w-full overflow-hidden bg-white">
                  {postImageSource ? (
                    <PostImage
                      src={postImageSource}
                      alt={post.title}
                      className="aspect-[2/3] w-full cursor-pointer bg-white sm:aspect-[4/5]"
                      imageClassName="transition-transform duration-500 group-hover/img:scale-[1.02]"
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      fit="cover"
                      draggable={false}
                      onContextMenu={(event) => event.preventDefault()}
                      onClick={() => openListing(post)}
                      onError={event => handlePostImageError(post, event.currentTarget.currentSrc)}
                    />
                  ) : (
                    <div
                      role="img"
                      aria-label={`Image unavailable for ${post.title}`}
                      className="flex aspect-[2/3] min-h-0 flex-col items-center justify-center gap-2 bg-neutral-900/80 text-neutral-500 sm:aspect-[4/5]"
                    >
                      <Scissors aria-hidden="true" className="h-8 w-8 text-amber-500/70" />
                      <span className="text-xs">Listing image unavailable</span>
                    </div>
                  )}

                  {/* Top image overlay badges */}
                  <div className="absolute left-2.5 top-2.5 z-20 hidden flex-wrap gap-1.5 sm:flex">
                    <span className={`rounded-full border px-2.5 py-1 text-[9px] font-semibold ${isDarkMode ? 'border-neutral-800 bg-neutral-950/85 text-white' : 'border-neutral-200 bg-white/90 text-neutral-800'}`}>
                      {listingTypeLabel}
                    </span>
                    {post.categoryId && <span className={`rounded-full border px-2.5 py-1 text-[9px] font-semibold capitalize ${isDarkMode ? 'border-neutral-800 bg-neutral-950/85 text-white' : 'border-neutral-200 bg-white/90 text-neutral-800'}`}>{post.categoryId.replace(/[-_]/g, ' ')}</span>}
                  </div>
                  <div className="absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-1 sm:hidden">
                    <div className="flex min-w-0 flex-wrap gap-1">
                      <span className="max-w-[4.5rem] truncate rounded-full border border-white/15 bg-black/55 px-2 py-1 text-[8px] font-semibold text-white backdrop-blur-sm">
                        {listingTypeLabel}
                      </span>
                      {post.isPromoted && <span className="max-w-[4rem] truncate rounded-full bg-amber-400 px-2 py-1 text-[8px] font-bold text-neutral-950">Promoted</span>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {post.categoryId && (
                        <span className="max-w-[4rem] truncate rounded-full border border-white/15 bg-black/55 px-2 py-1 text-[8px] font-semibold capitalize text-white backdrop-blur-sm">
                          {post.categoryId.replace(/[-_]/g, ' ')}
                        </span>
                      )}
                      {post.rating > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-black/65 px-1.5 py-1 text-[8px] font-bold text-white backdrop-blur-sm">
                          <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          {post.rating.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="absolute right-2 top-2 z-20 hidden flex-row gap-1 sm:flex sm:right-3 sm:top-3 sm:gap-2">
                    <button
                      type="button"
                      onClick={event => handleSave(post, event.currentTarget)}
                      disabled={pendingActions.has(post.id)}
                      aria-pressed={isSaved}
                      aria-label={`${isSaved ? 'Remove saved listing' : 'Save listing'}: ${post.title}`}
                      title={isSaved ? 'Remove from saved listings' : 'Save listing'}
                      className={`grid h-9 w-9 place-items-center rounded-full backdrop-blur-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:h-11 sm:w-11 ${
                        isSaved
                          ? 'bg-amber-500 text-neutral-950 font-bold shadow'
                          : 'border border-white/20 bg-black/70 text-white hover:bg-black/90'
                      }`}
                    >
                      <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-neutral-950' : ''}`} />
                    </button>
                    {activeFeedView === 'for-you' && recommendationPreferences.enabled && <button
                      type="button"
                      onClick={() => {
                      recordRecommendationSignal(post.id, 'NOT_INTERESTED');
                      if (!currentUser) {
                        setRecommendationNotice('We will avoid this listing on this device and adjust its category and style signals.');
                        return;
                      }
                      setPendingActions(current => new Set(current).add(`feedback-${post.id}`));
                      void api.setRecommendationFeedback(post.id, 'not_interested', true)
                        .then(() => {
                          setFeedPosts(current => current.filter(item => item.id !== post.id));
                          setRecommendationNotice('This listing is hidden from your recommendations for 30 days.');
                        })
                        .catch(error => {
                          setRecommendationNotice(`This device will avoid the listing, but your account preference could not be saved: ${safeCustomerErrorMessage(error, 'please try again later.')}`);
                        })
                        .finally(() => setPendingActions(current => {
                          const next = new Set(current);
                          next.delete(`feedback-${post.id}`);
                          return next;
                        }));
                      }}
                      disabled={pendingActions.has(`feedback-${post.id}`)}
                      aria-label={`Show me fewer listings like ${post.title}`}
                      title="Not interested"
                      className="grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:h-11 sm:w-11"
                    >
                      <EyeOff className="h-4 w-4" />
                    </button>}
                  </div>

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-2.5 pb-2.5 pt-12 text-white sm:hidden">
                    <div className="flex min-w-0 items-end justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => openListing(post)}
                        className="pointer-events-auto min-w-0 flex-1 text-left"
                      >
                        <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{post.title}</span>
                      </button>
                      <span title={priceLabel} className="max-w-[42%] shrink-0 truncate text-right text-[9px] font-bold text-amber-200">
                        {priceMin === null ? 'Enquire' : priceLabel}
                      </span>
                    </div>
                    <div className="mt-1.5 flex min-w-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const author = userById.get(post.authorId);
                          if (author) onSelectSeller(author);
                        }}
                        className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <span className="grid h-5 w-5 shrink-0 place-items-center overflow-hidden rounded-full bg-amber-400/20 text-[8px] font-bold text-amber-200">
                          {authorAvatar && !failedAvatarUrls.has(authorAvatar)
                            ? <img src={authorAvatar} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" onError={() => setFailedAvatarUrls(current => new Set(current).add(authorAvatar))} />
                            : getProfileInitials(post.authorName)}
                        </span>
                        <span className="min-w-0 truncate text-[8px] leading-tight text-white/85">
                          {post.authorName}{locationLabel ? ` · ${locationLabel}` : ''}
                        </span>
                      </button>
                      <div className="pointer-events-auto flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleLike(post.id)}
                          disabled={pendingActions.has(post.id)}
                          aria-label={`${isLiked ? 'Unlike' : 'Like'} ${post.title}`}
                          aria-pressed={isLiked}
                          className={`grid h-7 w-7 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm ${isLiked ? 'text-rose-400' : ''}`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={event => handleSave(post, event.currentTarget)}
                          disabled={pendingActions.has(post.id)}
                          aria-label={`${isSaved ? 'Remove saved listing' : 'Save listing'}: ${post.title}`}
                          aria-pressed={isSaved}
                          className={`grid h-7 w-7 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm ${isSaved ? 'text-amber-300' : ''}`}
                        >
                          <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                        {getWhatsAppUrl(post) && (
                          <button
                            type="button"
                            onClick={() => openWhatsApp(post)}
                            aria-label="Contact seller on WhatsApp"
                            className="grid h-7 w-7 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm"
                          >
                            <Phone className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="hidden flex-1 flex-col gap-2.5 p-3 sm:flex sm:p-4">
                  <div className="flex min-h-[3.25rem] items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => openListing(post)} className="block max-w-full text-left">
                        <h3 className={`line-clamp-2 text-sm font-semibold leading-snug ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{post.title}</h3>
                      </button>
                      <p className="mt-1 text-[10px] text-neutral-500">{listingTypeLabel}{locationLabel ? ` · ${locationLabel}` : ''}</p>
                    </div>
                        <span title={priceLabel} className="max-w-[42%] shrink-0 truncate pt-0.5 text-right text-[11px] font-bold leading-snug text-amber-600 sm:text-xs">{priceLabel}</span>
                  </div>
                  <div className={`mt-auto flex items-center justify-between gap-2 border-t pt-2.5 ${isDarkMode ? 'border-neutral-800' : 'border-neutral-100'}`}>
                    <button
                      type="button"
                      disabled={pendingActions.has(post.id)}
                      aria-label={`${isLiked ? 'Unlike' : 'Like'} ${post.title}`}
                      aria-pressed={isLiked}
                      onClick={() => handleLike(post.id)}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border text-xs font-semibold sm:w-auto sm:px-2.5 ${
                        isLiked ? 'border-red-300/50 bg-red-50 text-red-600' : isDarkMode ? 'border-neutral-700 text-neutral-300 hover:bg-neutral-800' : 'border-neutral-200 text-neutral-600 hover:bg-neutral-100'
                      }`}
                    >
                      <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
                      {likeCount > 0 && <span className="hidden sm:inline">{likeCount}</span>}
                    </button>
                    <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                      {getWhatsAppUrl(post) && (
                        <button type="button" onClick={() => openWhatsApp(post)} aria-label="Contact seller on WhatsApp" title="Contact seller on WhatsApp" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white transition-colors hover:bg-emerald-500 sm:flex sm:w-auto sm:items-center sm:gap-1.5 sm:px-3">
                          <Phone className="h-4 w-4" />
                          <span className="hidden sm:inline">WhatsApp</span>
                        </button>
                      )}
                      <button type="button" onClick={() => openListing(post)} aria-label={`View details for ${post.title}`} title="View listing details" className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border text-xs font-semibold transition-colors sm:flex sm:w-auto sm:gap-1 sm:px-3 ${isDarkMode ? 'border-neutral-700 text-neutral-200 hover:border-amber-400' : 'border-neutral-200 text-neutral-700 hover:border-amber-500'}`}>
                        <span className="hidden sm:inline">Details</span><ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
                {downloadMessage?.listingId === post.id && (
                  <p role="alert" className="border-t border-red-500/20 px-3 py-2 text-xs text-red-400">
                    {downloadMessage.message}
                  </p>
                )}

              </article>
              {shouldShowInterlude && postIndex + 1 < visiblePosts.length && (
                <div className="marketplace-feed-insert">
                  <MarketplaceInterlude posts={visiblePosts} users={users} isDarkMode={isDarkMode} onSelectSeller={onSelectSeller} />
                </div>
              )}
              {shouldShowDiscovery && postIndex + 1 < visiblePosts.length && (() => {
                const discoveryBatch = (postIndex + 1) / 12;
                const category = discoveryCategorySections[(discoveryBatch - 1) % Math.max(discoveryCategorySections.length, 1)];
                const collection = visibleSellerCollections[(discoveryBatch - 1) % Math.max(visibleSellerCollections.length, 1)];
                const tailor = topTailors[(discoveryBatch - 1) % Math.max(topTailors.length, 1)];
                return (
                  <div className="marketplace-feed-insert">
                    {discoveryBatch % 3 === 1 && category && (
                      <DiscoveryCarousel posts={category.posts} isDarkMode={isDarkMode} onSelectPost={openListing} />
                    )}
                    {discoveryBatch % 3 === 2 && collection && (
                      <section className={`overflow-hidden rounded-[1.75rem] border ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800/50 px-5 py-4 sm:px-7">
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-500">Collection</p>
                            <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>A considered edit from an independent merchant</p>
                          </div>
                          <button type="button" onClick={() => setShowAllCollections(true)} className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition ${isDarkMode ? 'border-neutral-700 text-neutral-200 hover:border-amber-400' : 'border-neutral-300 text-neutral-700 hover:border-amber-500'}`}>
                            See all collections
                          </button>
                        </div>
                        <div className="p-4 sm:p-6">
                          {(() => {
                            const seller = userById.get(collection.sellerId);
                            return (
                              <button type="button" onClick={() => seller && onSelectSeller(seller)} disabled={!seller} className="mb-4 flex min-w-0 items-center gap-3 text-left disabled:cursor-default">
                                <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full border border-amber-500/30 bg-amber-500/10 text-sm font-bold text-amber-500">
                                  {seller?.avatarUrl
                                    ? <img src={seller.avatarUrl} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                                    : getProfileInitials(seller?.shopName || seller?.name || 'Atelier')}
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate text-[10px] font-bold uppercase tracking-[0.16em] text-neutral-500">Merchant</span>
                                  <span className={`mt-0.5 block truncate text-sm font-semibold ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{seller?.shopName || seller?.name || 'Independent merchant'}</span>
                                </span>
                              </button>
                            );
                          })()}
                          <div className="grid h-52 grid-cols-2 gap-1 overflow-hidden rounded-2xl bg-neutral-950 sm:h-64 sm:grid-cols-4">
                            {collection.imageUrls.filter(Boolean).slice(0, 4).map((url, index) => (
                              <img key={`${collection.id}-${index}`} src={url} alt={index === 0 ? collection.title : ''} className="h-full min-h-0 w-full object-cover" loading="lazy" decoding="async" />
                            ))}
                          </div>
                          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                            <div className="min-w-0">
                              <h2 className={`font-serif text-2xl font-bold sm:text-3xl ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{collection.title}</h2>
                              {collection.description && <p className="mt-2 line-clamp-2 max-w-2xl text-sm text-neutral-500">{collection.description}</p>}
                            </div>
                            <button type="button" onClick={() => {
                              const seller = userById.get(collection.sellerId);
                              if (seller) onSelectSeller(seller);
                            }} className="inline-flex min-h-11 w-fit shrink-0 items-center gap-2 rounded-full bg-amber-400 px-5 text-xs font-bold text-neutral-950 transition hover:bg-amber-300">
                              Explore collection <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </section>
                    )}
                    {discoveryBatch % 3 === 0 && tailor && (
                      <section className={`overflow-hidden rounded-[1.75rem] border p-4 sm:p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-500">Top tailor to watch</p>
                        <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(220px,0.75fr)_1fr]">
                          <button type="button" onClick={() => onSelectSeller(tailor.seller)} className="overflow-hidden rounded-2xl">
                            <img src={discoveryImage(tailor.posts[0])} alt={tailor.seller.shopName || tailor.seller.name} className="h-64 w-full object-cover sm:h-full sm:min-h-72" />
                          </button>
                          <div className="flex flex-col justify-center">
                            <h2 className="font-serif text-2xl font-bold">{tailor.seller.shopName || tailor.seller.name}</h2>
                            <p className="mt-2 text-sm text-neutral-500">{tailor.posts.length} published pieces in this artisan's collection</p>
                            <button type="button" onClick={() => onSelectSeller(tailor.seller)} className="mt-5 min-h-11 w-fit rounded-full border border-amber-500 px-5 text-xs font-bold text-amber-500">View tailor profile</button>
                          </div>
                        </div>
                      </section>
                    )}
                  </div>
                );
              })()}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {feedError && visiblePosts.length > 0 && (
        <div role="alert" className="flex flex-col items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200 sm:flex-row sm:items-center">
          <span>{feedError}</span>
          <button type="button" onClick={() => void loadMoreListings()} className="rounded-lg border border-red-300/40 px-3 py-2 font-semibold hover:bg-red-500/20">
            Retry loading more
          </button>
        </div>
      )}

      {feedHasMore && <div ref={feedLoadMoreSentinelRef} aria-hidden="true" className="h-px" />}
      {feedLoadingMore && <p role="status" className="sr-only">Loading more listings…</p>}
      </section>

      {showAllCollections && (
        <div
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setShowAllCollections(false);
          }}
          className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-5"
        >
          <section role="dialog" aria-modal="true" aria-labelledby="marketplace-collections-title" className={`max-h-[92dvh] w-full max-w-5xl overflow-y-auto rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl sm:p-7 ${isDarkMode ? 'border border-neutral-800 bg-[#111214] text-white' : 'border border-neutral-200 bg-white text-neutral-900'}`}>
            <div className="flex items-start justify-between gap-4 border-b border-neutral-800/50 pb-5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-500">Independent ateliers</p>
                <h2 id="marketplace-collections-title" className="mt-1 font-serif text-2xl font-bold sm:text-3xl">Browse collections</h2>
                <p className="mt-1 text-xs text-neutral-500">Meet the makers behind each edit and explore their full storefront.</p>
              </div>
              <button type="button" onClick={() => setShowAllCollections(false)} className={`min-h-10 shrink-0 rounded-full border px-4 text-xs font-semibold ${isDarkMode ? 'border-neutral-700 hover:border-amber-400' : 'border-neutral-300 hover:border-amber-500'}`}>Close</button>
            </div>
            {publicCollections.length > 0 ? (
              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {publicCollections.map(item => {
                  const seller = userById.get(item.sellerId);
                  return (
                    <article key={item.id} className={`overflow-hidden rounded-2xl border ${isDarkMode ? 'border-neutral-800 bg-neutral-900/50' : 'border-neutral-200 bg-neutral-50'}`}>
                      <div className="grid aspect-[1.7/1] grid-cols-2 gap-1 overflow-hidden bg-neutral-950">
                        {item.imageUrls.filter(Boolean).slice(0, 2).map((url, index) => <img key={`${item.id}-modal-${index}`} src={url} alt={index === 0 ? item.title : ''} className="h-full w-full object-cover" loading="lazy" decoding="async" />)}
                      </div>
                      <div className="p-4">
                        <h3 className="truncate font-serif text-lg font-bold">{item.title}</h3>
                        {item.description && <p className="mt-1 line-clamp-2 min-h-9 text-xs leading-relaxed text-neutral-500">{item.description}</p>}
                        <div className="flex items-center gap-2.5">
                          <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-amber-500/15 text-xs font-bold text-amber-500">
                            {seller?.avatarUrl ? <img src={seller.avatarUrl} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" /> : getProfileInitials(seller?.shopName || seller?.name || 'Atelier')}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-neutral-500">Merchant</span>
                            <span className="block truncate text-xs font-semibold">{seller?.shopName || seller?.name || 'Independent merchant'}</span>
                          </span>
                        </div>
                        <button type="button" disabled={!seller} onClick={() => {
                          if (!seller) return;
                          setShowAllCollections(false);
                          onSelectSeller(seller);
                        }} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-amber-400 px-4 text-xs font-bold text-neutral-950 transition hover:bg-amber-300 disabled:cursor-default disabled:opacity-60">
                          Visit atelier <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="py-12 text-center text-sm text-neutral-500">No public collections are available yet. Check back soon.</p>
            )}
          </section>
        </div>
      )}

    </div>
  );
};
