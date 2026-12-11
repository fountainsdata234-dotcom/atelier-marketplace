import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ClothPost, FabricListingDetails } from '../../../../src/types';
import { getCachedListing } from '../../services/marketplace';

const COLORS = {
  background: '#0C0D10',
  surface: '#17181B',
  border: '#292A2E',
  text: '#F6F1E8',
  muted: '#A6A09A',
  gold: '#D5A45C',
  error: '#F2A29A',
};

type ListingDetailRow = [label: string, value: string | number];
type OptionalListingDetailRow = [label: string, value: string | number | undefined];

function priceLabel(post: ClothPost) {
  const minimum = typeof post.priceMin === 'number' ? post.priceMin : post.pricing?.basic;
  const maximum = typeof post.priceMax === 'number' ? post.priceMax : null;
  if (typeof minimum !== 'number' || !Number.isFinite(minimum)) return 'Contact seller for pricing';
  const currency = post.currency || post.pricing?.currency;
  const formattedMinimum = minimum.toLocaleString();
  const formattedMaximum = maximum?.toLocaleString();
  const range = formattedMaximum && maximum !== minimum
    ? `${formattedMinimum}–${formattedMaximum}`
    : formattedMinimum;
  return `${currency ? `${currency} ` : ''}${range}`;
}

function detailRows(post: ClothPost) {
  const details = post.listingDetails;
  if (!details) return [];
  if (post.listingType === 'FABRIC' && 'material' in details) {
    const fabric: FabricListingDetails = details;
    const rows: OptionalListingDetailRow[] = [
      ['Material', fabric.material],
      ['Colour', fabric.colour],
      ['Pattern', fabric.pattern],
      ['Width', fabric.width ? `${fabric.width} ${fabric.widthUnit || ''}`.trim() : undefined],
      ['Sold by', fabric.priceUnit],
      ['Minimum order', fabric.minimumOrder],
    ];
    return rows.filter((entry): entry is ListingDetailRow => entry[1] !== undefined && entry[1] !== '');
  }
  if ('garmentType' in details) {
    const rows: OptionalListingDetailRow[] = [
      ['Garment', details.garmentType],
      ['For', details.gender],
      ['Sizes', details.sizes?.join(', ')],
      ['Fulfilment', details.fulfilment === 'ready_made' ? 'Ready-made' : details.fulfilment === 'made_to_order' ? 'Made to order' : undefined],
      ['Lead time', details.leadTimeDays ? `${details.leadTimeDays} days` : undefined],
      ['Customisation', details.customizationOptions?.join(', ')],
    ];
    return rows.filter((entry): entry is ListingDetailRow => entry[1] !== undefined && entry[1] !== '');
  }
  return [];
}

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [listing, setListing] = useState<ClothPost | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!id) {
      setErrorMessage('This listing link is incomplete.');
      return () => { active = false; };
    }
    void getCachedListing(id).then((cachedListing) => {
      if (!active) return;
      if (cachedListing) {
        setListing(cachedListing);
      } else {
        setErrorMessage('This listing is not saved on this device yet. Return to Explore while online, then open it again.');
      }
    }).catch((error: unknown) => {
      if (active) {
        setErrorMessage(error instanceof Error ? error.message : 'Saved listing details could not be loaded.');
      }
    });
    return () => { active = false; };
  }, [id]);

  const imageUrl = listing?.imageAssets?.[0]?.url || listing?.imageUrl;
  const location = [listing?.authorLocation?.city, listing?.authorLocation?.country]
    .filter(Boolean)
    .join(', ');

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <Text style={styles.topBarTitle}>LISTING DETAILS</Text>
        <View style={styles.backButton} />
      </View>
      {listing ? (
        <ScrollView contentContainerStyle={styles.content}>
          {imageUrl && !imageFailed ? (
            <Image
              source={{ uri: imageUrl }}
              style={styles.heroImage}
              resizeMode="cover"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <View style={[styles.heroImage, styles.imagePlaceholder]}>
              <Text style={styles.mutedText}>Image unavailable</Text>
            </View>
          )}
          <View style={styles.headingRow}>
            <Text style={styles.title}>{listing.title}</Text>
            {listing.isPromoted ? <Text style={styles.featured}>FEATURED</Text> : null}
          </View>
          <Text style={styles.price}>{priceLabel(listing)}</Text>
          <View style={styles.metaRow}>
            {listing.availability ? <Text style={styles.metaPill}>{listing.availability.replace('_', ' ')}</Text> : null}
            {typeof listing.stockQuantity === 'number' ? <Text style={styles.metaPill}>{listing.stockQuantity} available</Text> : null}
            {listing.ratingCount ? (
              <Text style={styles.metaPill}>
                {typeof listing.rating === 'number' ? listing.rating.toFixed(1) : 'Rated'} · {listing.ratingCount} ratings
              </Text>
            ) : null}
          </View>
          <Text style={styles.sectionTitle}>About this listing</Text>
          <Text style={styles.description}>{listing.description || 'No description provided.'}</Text>
          {detailRows(listing).length > 0 ? (
            <View style={styles.detailsCard}>
              {detailRows(listing).map(([label, value]) => (
                <View key={label} style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{label}</Text>
                  <Text style={styles.detailValue}>{String(value)}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {listing.tags.length > 0 ? (
            <View style={styles.tagsRow}>
              {listing.tags.map((tag) => <Text key={tag} style={styles.tag}>#{tag}</Text>)}
            </View>
          ) : null}
          <Text style={styles.sectionTitle}>Seller</Text>
          <View style={styles.sellerCard}>
            <Text style={styles.sellerName}>{listing.authorName}</Text>
            <Text style={styles.mutedText}>
              {listing.authorRole === 'fabric_seller' ? 'Fabric seller' : 'Tailor'}
              {location ? ` · ${location}` : ''}
            </Text>
            {listing.authorHandle ? <Text style={styles.handle}>{listing.authorHandle}</Text> : null}
          </View>
          <Text style={styles.cacheNote}>Showing listing details saved from the marketplace on this device.</Text>
        </ScrollView>
      ) : (
        <View style={styles.emptyState}>
          {errorMessage ? (
            <>
              <Text style={styles.errorTitle}>Listing details unavailable</Text>
              <Text style={styles.errorMessage}>{errorMessage}</Text>
            </>
          ) : (
            <>
              <ActivityIndicator color={COLORS.gold} />
              <Text style={styles.mutedText}>Loading saved listing details…</Text>
            </>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  topBar: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backButton: { width: 52, paddingVertical: 10 },
  backText: { color: COLORS.gold, fontSize: 13, fontWeight: '600' },
  topBarTitle: { color: COLORS.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  content: { padding: 18, paddingBottom: 36 },
  heroImage: { width: '100%', height: 310, backgroundColor: COLORS.surface, borderRadius: 12 },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 18 },
  title: { flex: 1, color: COLORS.text, fontSize: 23, fontWeight: '600', lineHeight: 30 },
  featured: { color: COLORS.gold, fontSize: 9, fontWeight: '700', letterSpacing: 1, marginTop: 8 },
  price: { color: COLORS.gold, fontSize: 18, fontWeight: '600', marginTop: 10 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 14 },
  metaPill: {
    color: COLORS.muted,
    fontSize: 11,
    textTransform: 'capitalize',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
  },
  sectionTitle: { color: COLORS.text, fontSize: 17, fontWeight: '600', marginTop: 24, marginBottom: 9 },
  description: { color: COLORS.muted, fontSize: 14, lineHeight: 22 },
  detailsCard: { marginTop: 18, paddingHorizontal: 13, backgroundColor: COLORS.surface, borderRadius: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  detailLabel: { color: COLORS.muted, fontSize: 12 },
  detailValue: { flex: 1, color: COLORS.text, fontSize: 12, textAlign: 'right' },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  tag: { color: COLORS.gold, fontSize: 12, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#302719', borderRadius: 16 },
  sellerCard: { padding: 14, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10 },
  sellerName: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  mutedText: { color: COLORS.muted, fontSize: 12, marginTop: 7 },
  handle: { color: COLORS.gold, fontSize: 12, marginTop: 6 },
  cacheNote: { color: COLORS.muted, fontSize: 11, lineHeight: 17, marginTop: 18 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30 },
  errorTitle: { color: COLORS.text, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  errorMessage: { color: COLORS.error, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 10 },
});
