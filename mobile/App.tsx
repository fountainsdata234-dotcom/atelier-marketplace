import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ClothPost, MarketplaceFeedPage, MarketplaceFeedView } from '../src/types';
import { getCachedFeed, getMarketplaceFeed, saveCachedFeed } from './src/services/marketplace';

const COLORS = {
  background: '#0C0D10',
  surface: '#17181B',
  border: '#292A2E',
  text: '#F6F1E8',
  muted: '#A6A09A',
  gold: '#D5A45C',
  offline: '#E8B96E',
  error: '#F2A29A',
};

const FEED_VIEWS: Array<{ label: string; value: MarketplaceFeedView }> = [
  { label: 'All', value: 'all' },
  { label: 'Clothing', value: 'clothing' },
  { label: 'Fabrics', value: 'fabrics' },
  { label: 'Tailors', value: 'tailors' },
  { label: 'For you', value: 'for-you' },
  { label: 'Newest', value: 'newest' },
];

function formatPrice(post: ClothPost) {
  const amount = typeof post.priceMin === 'number' ? post.priceMin : post.pricing?.basic;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return 'Contact seller';
  const currency = post.currency || post.pricing?.currency;
  return `${currency ? `${currency} ` : ''}${amount.toLocaleString()}`;
}

function ListingCard({ post, onPress }: { post: ClothPost; onPress: () => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageUrl = post.imageAssets?.[0]?.url || post.imageUrl;
  const location = [post.authorLocation?.city, post.authorLocation?.country]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open listing: ${post.title}`}
      onPress={onPress}
      style={styles.card}
    >
      {imageUrl && !imageFailed ? (
        <Image
          source={{ uri: imageUrl }}
          style={styles.listingImage}
          resizeMode="cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <View style={[styles.listingImage, styles.imagePlaceholder]}>
          <Text style={styles.placeholderText}>Image unavailable</Text>
        </View>
      )}
      <View style={styles.cardBody}>
        <View style={styles.cardHeading}>
          <Text style={styles.listingTitle} numberOfLines={2}>{post.title}</Text>
          {post.isPromoted ? <Text style={styles.promoted}>FEATURED</Text> : null}
        </View>
        <Text style={styles.listingPrice}>{formatPrice(post)}</Text>
        <Text style={styles.sellerName} numberOfLines={1}>
          {post.authorName || 'Fabsattire seller'}
          {location ? `  |  ${location}` : ''}
        </Text>
      </View>
    </Pressable>
  );
}

export default function App() {
  const router = useRouter();
  const [view, setView] = useState<MarketplaceFeedView>('all');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<MarketplaceFeedPage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [cacheWarning, setCacheWarning] = useState('');
  const [reloadCounter, setReloadCounter] = useState(0);
  const requestId = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const currentPage = useRef(page);
  const currentFeedKey = useRef('');
  currentPage.current = page;

  const feedKey = JSON.stringify({ view, search });
  const refresh = useCallback(() => setReloadCounter((value) => value + 1), []);

  useEffect(() => {
    const request = ++requestId.current;
    const isSameFeed = currentFeedKey.current === feedKey && currentPage.current !== null;
    currentFeedKey.current = feedKey;
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);
    setErrorMessage('');
    setCacheWarning('');
    setIsOffline(false);
    setIsRefreshing(isSameFeed);
    if (!isSameFeed) {
      setPage(null);
      setIsLoading(true);
    }

    const isCurrentRequest = () => request === requestId.current;

    void (async () => {
      let cachedPage: MarketplaceFeedPage | null = null;
      try {
        cachedPage = await getCachedFeed(feedKey);
        if (cachedPage && isCurrentRequest() && !isSameFeed) {
          setPage(cachedPage);
          setIsOffline(true);
          setIsLoading(false);
        }
      } catch {
        if (isCurrentRequest()) {
          setCacheWarning('Offline storage could not be read on this device.');
        }
      }

      try {
        const freshPage = await getMarketplaceFeed({ view, sort: 'newest', search, limit: 16 });
        if (!isCurrentRequest()) return;
        setPage(freshPage);
        setIsOffline(false);
        try {
          await saveCachedFeed(feedKey, freshPage);
        } catch {
          if (isCurrentRequest()) {
            setCacheWarning('Listings loaded, but could not be saved for offline use.');
          }
        }
      } catch (error) {
        if (!isCurrentRequest()) return;
        if (cachedPage) {
          setPage(cachedPage);
          setIsOffline(true);
        } else {
          setErrorMessage(error instanceof Error ? error.message : 'Listings could not be loaded.');
        }
      } finally {
        if (isCurrentRequest()) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    })();

    return () => {
      requestId.current += 1;
    };
  }, [feedKey, reloadCounter, search, view]);

  const loadMore = useCallback(async () => {
    const existingPage = currentPage.current;
    if (
      !existingPage?.hasMore
      || !existingPage.nextCursor
      || isLoadingMore
      || isLoadingMoreRef.current
      || isOffline
    ) return;
    isLoadingMoreRef.current = true;
    const request = requestId.current;
    setIsLoadingMore(true);
    try {
      const nextPage = await getMarketplaceFeed({
        view,
        sort: 'newest',
        search,
        cursor: existingPage.nextCursor,
        limit: 16,
      });
      if (request !== requestId.current) return;
      const mergedPage: MarketplaceFeedPage = {
        ...nextPage,
        items: [
          ...existingPage.items,
          ...nextPage.items.filter((item) => !existingPage.items.some((existing) => existing.id === item.id)),
        ],
      };
      currentPage.current = mergedPage;
      setPage(mergedPage);
      try {
        await saveCachedFeed(feedKey, mergedPage);
      } catch {
        if (request === requestId.current) {
          setCacheWarning('More listings loaded, but could not be saved for offline use.');
        }
      }
    } catch (error) {
      if (request === requestId.current) {
        setErrorMessage(error instanceof Error ? error.message : 'More listings could not be loaded.');
      }
    } finally {
      if (request === requestId.current) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [feedKey, isLoadingMore, isOffline, search, view]);

  const renderHeader = () => (
    <View>
      <View style={styles.brandRow}>
        <View style={styles.brandIdentity}>
          <View style={styles.brandMark}><Text style={styles.brandMarkText}>F</Text></View>
          <View>
            <Text style={styles.brandName}>FABSATTIRE</Text>
            <Text style={styles.brandCaption}>MADE WITH INTENTION</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open merchant credits wallet"
          onPress={() => router.push('/wallet')}
          style={styles.walletButton}
        >
          <Text style={styles.walletButtonText}>Wallet</Text>
        </Pressable>
      </View>

      <Text style={styles.eyebrow}>THE ATELIER MARKETPLACE</Text>
      <Text style={styles.headline}>Find your next{'\n'}one-of-a-kind.</Text>
      <Text style={styles.intro}>
        Discover independent tailors, makers, and fabrics from real sellers.
      </Text>

      <View style={styles.searchRow}>
        <TextInput
          accessibilityLabel="Search marketplace"
          placeholder="Search styles, fabrics, makers"
          placeholderTextColor={COLORS.muted}
          returnKeyType="search"
          value={searchText}
          onChangeText={setSearchText}
          onSubmitEditing={() => setSearch(searchText.trim())}
          style={styles.searchInput}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Submit marketplace search"
          onPress={() => setSearch(searchText.trim())}
          style={styles.searchButton}
        >
          <Text style={styles.searchButtonText}>Search</Text>
        </Pressable>
      </View>

      <FlatList
        horizontal
        data={FEED_VIEWS}
        keyExtractor={(item) => item.value}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterList}
        renderItem={({ item }) => {
          const selected = item.value === view;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setView(item.value)}
              style={[styles.filterChip, selected && styles.filterChipSelected]}
            >
              <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{item.label}</Text>
            </Pressable>
          );
        }}
      />

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Discover</Text>
        <Text style={styles.sectionCount}>
          {page ? `${page.items.length}${page.hasMore ? '+' : ''} listings` : 'Fresh from the marketplace'}
        </Text>
      </View>
      {isOffline ? (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>Offline - showing saved listing details. Photos may need internet.</Text>
        </View>
      ) : null}
      {errorMessage && page ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{errorMessage}</Text>
          <Pressable accessibilityRole="button" onPress={refresh}>
            <Text style={styles.errorRetryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {cacheWarning ? <Text style={styles.warningText}>{cacheWarning}</Text> : null}
    </View>
  );

  const renderFooter = () => {
    if (isLoadingMore) {
      return <ActivityIndicator color={COLORS.gold} style={styles.footerLoader} />;
    }
    if (page?.hasMore && !isOffline) {
      return (
        <Pressable accessibilityRole="button" onPress={() => void loadMore()} style={styles.moreButton}>
          <Text style={styles.moreButtonText}>Load more</Text>
        </Pressable>
      );
    }
    return <View style={styles.listEndSpace} />;
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <FlatList
        data={page?.items ?? []}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ListingCard
            post={item}
            onPress={() => router.push({ pathname: '/listing/[id]', params: { id: item.id } })}
          />
        )}
        ListHeaderComponent={renderHeader}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={(
          <View style={styles.emptyState}>
            {isLoading ? (
              <ActivityIndicator color={COLORS.gold} />
            ) : errorMessage ? (
              <>
                <Text style={styles.emptyTitle}>Could not reach the marketplace</Text>
                <Text style={styles.emptyMessage}>{errorMessage}</Text>
                <Pressable accessibilityRole="button" onPress={refresh} style={styles.retryButton}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.emptyTitle}>No listings to show</Text>
                <Text style={styles.emptyMessage}>There are no published listings for this view yet.</Text>
              </>
            )}
          </View>
        )}
        contentContainerStyle={styles.listContent}
        refreshControl={(
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refresh}
            tintColor={COLORS.gold}
            colors={[COLORS.gold]}
            progressBackgroundColor={COLORS.surface}
          />
        )}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.4}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingBottom: 28,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 34,
  },
  brandIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  walletButton: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.gold,
    borderRadius: 18,
  },
  walletButtonText: {
    color: COLORS.gold,
    fontSize: 12,
    fontWeight: '700',
  },
  brandMark: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.gold,
    borderRadius: 19,
  },
  brandMarkText: {
    color: COLORS.gold,
    fontSize: 20,
    fontWeight: '600',
  },
  brandName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2.4,
  },
  brandCaption: {
    color: COLORS.muted,
    fontSize: 8,
    letterSpacing: 1.8,
    marginTop: 3,
  },
  eyebrow: {
    color: COLORS.gold,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 2.1,
  },
  headline: {
    color: COLORS.text,
    fontSize: 39,
    fontWeight: '500',
    lineHeight: 45,
    marginTop: 11,
  },
  intro: {
    color: COLORS.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
    maxWidth: 330,
  },
  searchRow: {
    flexDirection: 'row',
    marginTop: 22,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 14,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    fontSize: 13,
  },
  searchButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    backgroundColor: COLORS.gold,
    borderRadius: 10,
  },
  searchButtonText: {
    color: COLORS.background,
    fontSize: 13,
    fontWeight: '700',
  },
  filterList: {
    gap: 8,
    paddingVertical: 18,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
  },
  filterChipSelected: {
    borderColor: COLORS.gold,
    backgroundColor: '#302719',
  },
  filterText: {
    color: COLORS.muted,
    fontSize: 12,
  },
  filterTextSelected: {
    color: COLORS.gold,
    fontWeight: '600',
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 7,
    marginBottom: 14,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '500',
  },
  sectionCount: {
    color: COLORS.muted,
    fontSize: 11,
  },
  offlineBanner: {
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#35291A',
    borderRadius: 8,
  },
  offlineText: {
    color: COLORS.offline,
    fontSize: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#321F1F',
    borderRadius: 8,
  },
  errorBannerText: {
    flex: 1,
    color: COLORS.error,
    fontSize: 12,
  },
  errorRetryText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '600',
  },
  warningText: {
    color: COLORS.offline,
    fontSize: 12,
    marginBottom: 12,
  },
  card: {
    overflow: 'hidden',
    marginBottom: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
  },
  listingImage: {
    width: '100%',
    height: 230,
    backgroundColor: '#232428',
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    color: COLORS.muted,
    fontSize: 12,
  },
  cardBody: {
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  cardHeading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  listingTitle: {
    flex: 1,
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  promoted: {
    color: COLORS.gold,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 4,
  },
  listingPrice: {
    color: COLORS.gold,
    fontSize: 14,
    fontWeight: '600',
    marginTop: 8,
  },
  sellerName: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 8,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 35,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  emptyMessage: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
    textAlign: 'center',
  },
  retryButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginTop: 16,
    borderWidth: 1,
    borderColor: COLORS.gold,
    borderRadius: 9,
  },
  retryText: {
    color: COLORS.gold,
    fontSize: 13,
    fontWeight: '600',
  },
  footerLoader: {
    marginTop: 16,
  },
  moreButton: {
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 11,
    marginTop: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
  },
  moreButtonText: {
    color: COLORS.text,
    fontSize: 13,
  },
  listEndSpace: {
    height: 8,
  },
});
