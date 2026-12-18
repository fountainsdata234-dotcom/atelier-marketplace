import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Scissors, Sparkles, Upload, Image as ImageIcon, Share2, Star, AlertTriangle, CheckCircle, Trash2, Heart, Bookmark, Phone, MessageSquare, DollarSign, Tag, Clock, Pause, Archive, RotateCcw, Camera } from 'lucide-react';
import { User, ClothPost, AdminPromoPlan, FabricRequest, ListingImageAsset, ListingType } from '../types';
import { compressAndGenerateImageLink, ProcessedImageResult } from '../utils/imageProgram';
import { storageService } from '../services/storage';
import { api, type MerchantCreditSnapshot } from '../services/api';
import { getProfileInitials, getRoleLabel } from '../utils/profile';
import { safeCustomerErrorMessage } from '../utils/customerMessages';
import { LISTING_TAG_OPTIONS, normalizeListingTags, toggleListingTag } from '../utils/listingTags';
import {
  calculatePaystackCheckoutBreakdown,
  PROMOTION_PLANS,
} from '../utils/monetization';
import { PostImage } from './PostImage';
import { MerchantCreditCoin } from './MerchantCreditCoin';
import { CreditPackageArtwork } from './CreditPackageArtwork';

interface TailorDashboardProps {
  currentUser: User;
  initialStudioTab?: 'overview' | 'posts' | 'plans';
  posts: ClothPost[];
  promoPlans: AdminPromoPlan[];
  onOpenSocialShare: (handle: string, name: string) => void;
  onOpenImage: (src: string, alt: string) => void;
  isDarkMode: boolean;
}

const clearPaymentReferenceFromUrl = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete('reference');
  url.searchParams.delete('trxref');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
};
const PROMOTION_PLAN_KEY_BY_ID: Record<string, keyof typeof PROMOTION_PLANS> = {
  'promo-1': 'starter',
  'promo-2': 'professional',
  'promo-3': 'premium',
};

const SUNSET_DUST = [
  { left: '7%', top: '18%', size: 3, delay: 0 },
  { left: '18%', top: '64%', size: 2, delay: 1.4 },
  { left: '31%', top: '31%', size: 4, delay: 2.1 },
  { left: '46%', top: '74%', size: 2, delay: 0.7 },
  { left: '58%', top: '21%', size: 3, delay: 2.8 },
  { left: '72%', top: '58%', size: 4, delay: 1.8 },
  { left: '84%', top: '26%', size: 2, delay: 0.3 },
  { left: '93%', top: '72%', size: 3, delay: 2.4 },
] as const;

const formatCreditCost = (cost: number | null) => (
  cost === null ? 'unavailable' : `${cost} ${cost === 1 ? 'credit' : 'credits'}`
);

interface CreditImpactCoin {
  id: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  delay: number;
  drift: number;
}

export const TailorDashboard: React.FC<TailorDashboardProps> = ({
  currentUser,
  posts,
  promoPlans,
  onOpenSocialShare,
  onOpenImage,
  isDarkMode,
  initialStudioTab,
}) => {
  const [promotionLocations, setPromotionLocations] = useState(Array.isArray(currentUser.promotionTargeting?.locations) ? currentUser.promotionTargeting.locations.join(', ') : '');
  const [promotionCategories, setPromotionCategories] = useState(Array.isArray(currentUser.promotionTargeting?.categories) ? currentUser.promotionTargeting.categories.join(', ') : '');
  const [promotionAudiences, setPromotionAudiences] = useState<Array<'Men' | 'Women' | 'Children'>>(
    Array.isArray(currentUser.promotionTargeting?.audiences) ? currentUser.promotionTargeting.audiences : ['Men', 'Women'],
  );
  const targetingObjective = currentUser.promotionTargeting?.objective;
  const [promotionObjective, setPromotionObjective] = useState<'Profile visits' | 'Project views' | 'Enquiries'>(
    targetingObjective === 'Profile visits' || targetingObjective === 'Project views' || targetingObjective === 'Enquiries'
      ? targetingObjective
      : 'Profile visits',
  );
  const [targetingStatus, setTargetingStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [paymentStatusType, setPaymentStatusType] = useState<'info' | 'success' | 'error'>('info');
  const [paymentLoadingPlan, setPaymentLoadingPlan] = useState('');

  const startPaystackPayment = async (planId: string) => {
    const planKey = PROMOTION_PLAN_KEY_BY_ID[planId] || '';
    if (!planKey) return;
    setPaymentLoadingPlan(planId);
    setPaymentStatus('');
    setPaymentStatusType('info');
    setPromotionVerificationReference('');
    try {
      const result = await api.initializePaystackPayment(planKey);
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setPaymentStatus(safeCustomerErrorMessage(error, 'Payment could not be started. Please try again.'));
      setPaymentStatusType('error');
    } finally {
      setPaymentLoadingPlan('');
    }
  };

  const savePromotionTargeting = async () => {
    const targeting = {
      locations: promotionLocations.split(',').map(value => value.trim()).filter(Boolean),
      categories: promotionCategories.split(',').map(value => value.trim()).filter(Boolean),
      audiences: promotionAudiences,
      objective: promotionObjective,
    };
    try {
      await api.saveProfile({ promotionTargeting: targeting });
      storageService.updateUser(currentUser.id, { promotionTargeting: targeting });
      setTargetingStatus('Promotion targeting saved.');
    } catch (error) {
      setTargetingStatus(safeCustomerErrorMessage(error, "Promotion targeting couldn't be saved."));
    }
  };

  // Post Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [pricingBasic, setPricingBasic] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [stockQuantity, setStockQuantity] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [listingType, setListingType] = useState<ListingType>(currentUser.role === 'fabric_seller' ? 'FABRIC' : 'CLOTHING');
  const [fabricMaterial, setFabricMaterial] = useState('');
  const [fabricColour, setFabricColour] = useState('');
  const [fabricPattern, setFabricPattern] = useState('');
  const [fabricWidth, setFabricWidth] = useState('');
  const [fabricWidthUnit, setFabricWidthUnit] = useState<'cm' | 'in'>('cm');
  const [fabricPriceUnit, setFabricPriceUnit] = useState<'yard' | 'metre' | 'piece' | 'roll'>('yard');
  const [fabricMinimumOrder, setFabricMinimumOrder] = useState('1');
  const [garmentType, setGarmentType] = useState('');
  const [garmentGender, setGarmentGender] = useState('');
  const [garmentSizes, setGarmentSizes] = useState('');
  const [customizationOptions, setCustomizationOptions] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('');
  const [fulfilment, setFulfilment] = useState<'ready_made' | 'made_to_order'>('ready_made');
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const currentAvatarUrl = currentUser.avatarUrl && failedAvatarUrl !== currentUser.avatarUrl ? currentUser.avatarUrl : null;
  const [sellerListings, setSellerListings] = useState<ClothPost[]>(() => posts.filter(post => post.authorId === currentUser.id));
  const [listingsLoadError, setListingsLoadError] = useState('');
  const [isLoadingListings, setIsLoadingListings] = useState(false);
  const [listingsRetry, setListingsRetry] = useState(0);
  const [imageAssets, setImageAssets] = useState<ListingImageAsset[]>([]);

  const normalizeTags = normalizeListingTags;
  const toggleTag = (tag: string) => {
    setTagsInput(previous => toggleListingTag(previous, tag));
  };
  // Image Program State
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [imageUploadProgress, setImageUploadProgress] = useState(0);
  const [compressionStats, setCompressionStats] = useState<ProcessedImageResult | null>(null);
  const [postStatus, setPostStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [fabricRequests, setFabricRequests] = useState<FabricRequest[]>([]);
  const [requestStatus, setRequestStatus] = useState<string | null>(null);
  const [warningModalOpen, setWarningModalOpen] = useState(() => Boolean(currentUser.isWarned && currentUser.warningNote));
  const [warningAckError, setWarningAckError] = useState('');
  const [isAcknowledgingWarning, setIsAcknowledgingWarning] = useState(false);
  const [activeStudioTab, setActiveStudioTab] = useState<'overview' | 'posts' | 'plans'>(initialStudioTab || 'overview');
  const [merchantCredits, setMerchantCredits] = useState<MerchantCreditSnapshot | null>(null);
  const [merchantCreditsLoading, setMerchantCreditsLoading] = useState(true);
  const [merchantCreditsError, setMerchantCreditsError] = useState('');
  const [merchantCreditPurchaseLoading, setMerchantCreditPurchaseLoading] = useState('');
  const [merchantCreditVerificationReference, setMerchantCreditVerificationReference] = useState('');
  const [merchantCreditStatus, setMerchantCreditStatus] = useState<{ type: 'info' | 'success' | 'error'; message: string } | null>(null);
  const [creditPurchaseCelebration, setCreditPurchaseCelebration] = useState<number | null>(null);
  const [creditImpactKey, setCreditImpactKey] = useState(0);
  const [creditImpactCoins, setCreditImpactCoins] = useState<CreditImpactCoin[]>([]);
  const creditCoinTargetRef = React.useRef<HTMLDivElement | null>(null);
  const creditPackageRefs = React.useRef<Record<string, HTMLElement | null>>({});
  const creditImpactTimersRef = React.useRef<number[]>([]);
  const [promotionVerificationReference, setPromotionVerificationReference] = useState('');
  const [promotionVerificationLoading, setPromotionVerificationLoading] = useState(false);

  const refreshMerchantCredits = React.useCallback(async () => {
    setMerchantCreditsLoading(true);
    try {
      const snapshot = await api.getMerchantCredits();
      setMerchantCredits(snapshot);
      setMerchantCreditsError('');
    } catch (error) {
      setMerchantCreditsError(safeCustomerErrorMessage(error, 'Merchant credits could not be refreshed.'));
    } finally {
      setMerchantCreditsLoading(false);
    }
  }, [currentUser.id]);

  const startMerchantCreditPayment = async (packageId: string) => {
    setMerchantCreditPurchaseLoading(packageId);
    setMerchantCreditStatus(null);
    try {
      const result = await api.initializeMerchantCreditPurchase(packageId);
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setMerchantCreditStatus({
        type: 'error',
        message: safeCustomerErrorMessage(error, 'Credit checkout could not be started. Please try again.'),
      });
    } finally {
      setMerchantCreditPurchaseLoading('');
    }
  };

  const verifyMerchantCreditPayment = React.useCallback(async (reference: string) => {
    setMerchantCreditVerificationReference(reference);
    setMerchantCreditStatus({ type: 'info', message: 'Verifying your credit purchase…' });
    try {
      const result = await api.verifyMerchantCreditPurchase(reference);
      if (result.status !== 'successful') {
        setMerchantCreditStatus({ type: 'info', message: 'Payment is still processing. Check again in a moment.' });
        return;
      }
      setMerchantCreditStatus({
        type: 'success',
        message: `${result.credits ?? 'Your'} credits were added to your wallet.`,
      });
      setCreditPurchaseCelebration(Number(result.credits) || null);
      const source = result.packageId ? creditPackageRefs.current[result.packageId]?.getBoundingClientRect() : null;
      const target = creditCoinTargetRef.current?.getBoundingClientRect();
      if (source && target) {
        const targetX = target.left + target.width / 2;
        const targetY = target.top + target.height / 2;
        const impactCoins = Array.from({ length: 10 }, (_, index) => ({
          id: Date.now() + index,
          startX: source.left + source.width * (0.28 + (index % 5) * 0.11),
          startY: source.top + source.height * (0.42 + (index % 3) * 0.1),
          targetX,
          targetY,
          delay: index * 0.07,
          drift: (index % 2 === 0 ? 1 : -1) * (34 + (index % 4) * 9),
        }));
        creditImpactTimersRef.current.forEach(timer => window.clearTimeout(timer));
        creditImpactTimersRef.current = impactCoins.map(coin =>
          window.setTimeout(() => setCreditImpactKey(current => current + 1), (coin.delay + 1.02) * 1000),
        );
        creditImpactTimersRef.current.push(window.setTimeout(() => setCreditImpactCoins([]), 1800));
        setCreditImpactCoins(impactCoins);
      }
      setMerchantCreditVerificationReference('');
      clearPaymentReferenceFromUrl();
      await refreshMerchantCredits();
    } catch (error) {
      setMerchantCreditStatus({
        type: 'error',
        message: safeCustomerErrorMessage(error, 'Payment verification is not complete yet. Please check again.'),
      });
    }
  }, [refreshMerchantCredits]);

  useEffect(() => () => {
    creditImpactTimersRef.current.forEach(timer => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (creditPurchaseCelebration === null) return;
    const timeout = window.setTimeout(() => setCreditPurchaseCelebration(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [creditPurchaseCelebration]);

  const verifyPromotionPayment = React.useCallback(async (reference: string) => {
    setPromotionVerificationReference(reference);
    setPromotionVerificationLoading(true);
    setPaymentStatus('Verifying your promotion payment…');
    setPaymentStatusType('info');
    try {
      const result = await api.verifyPaystackPayment(reference);
      if (result.status !== 'successful') {
        setPaymentStatus('Payment is still processing. Check again in a moment.');
        setPaymentStatusType('info');
        return;
      }
      setPromotionVerificationReference('');
      const isPromotionActive = result.isPromoted === true;
      setPaymentStatus(isPromotionActive
        ? 'Payment successful. Your promotion benefits are active.'
        : 'Payment confirmed, but this promotion has expired. Purchase another plan to activate promotion benefits.');
      setPaymentStatusType(isPromotionActive ? 'success' : 'info');
      const updatedUser = storageService.updateUser(currentUser.id, {
        isPromoted: isPromotionActive,
        promotionExpiresAt: result.expiresAt,
      }) || { ...currentUser, isPromoted: isPromotionActive, promotionExpiresAt: result.expiresAt };
      window.dispatchEvent(new CustomEvent('atelier_auth_changed', { detail: updatedUser }));
      clearPaymentReferenceFromUrl();
    } catch (error) {
      setPaymentStatus(safeCustomerErrorMessage(error, 'Payment verification is not complete yet. Please check again.'));
      setPaymentStatusType('error');
    } finally {
      setPromotionVerificationLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void refreshMerchantCredits();
  }, [refreshMerchantCredits]);

  useEffect(() => {
    if (initialStudioTab) setActiveStudioTab(initialStudioTab);
  }, [initialStudioTab]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get('reference') || params.get('trxref');
    if (!reference) {
      if (params.get('tab') === 'posts') setActiveStudioTab('posts');
      return;
    }
    if (reference.startsWith('FABS-CREDITS-')) {
      setActiveStudioTab('posts');
      void verifyMerchantCreditPayment(reference);
      return;
    }
    if (window.location.pathname.startsWith('/premium/verify')) {
      setActiveStudioTab('plans');
      void verifyPromotionPayment(reference);
    }
  }, [verifyMerchantCreditPayment, verifyPromotionPayment]);
  const resetPostForm = () => {
    imageAssets.forEach(asset => {
      void api.discardListingImage(asset).catch(error => {
        console.error('Unused listing image cleanup failed.', error);
        setPostStatus({ type: 'error', message: safeCustomerErrorMessage(error, 'The unused image could not be removed from storage.') });
      });
    });
    setTitle('');
    setDescription('');
    setImageAlt('');
    setTagsInput('');
    setImageUrl('');
    setImageAssets([]);
    setCompressionStats(null);
    setPricingBasic('');
    setPriceMax('');
    setStockQuantity('');
    setCategoryId('');
    setListingType(currentUser.role === 'fabric_seller' ? 'FABRIC' : 'CLOTHING');
    setFabricMaterial('');
    setFabricColour('');
    setFabricPattern('');
    setFabricWidth('');
    setFabricWidthUnit('cm');
    setFabricPriceUnit('yard');
    setFabricMinimumOrder('1');
    setGarmentType('');
    setGarmentGender('');
    setGarmentSizes('');
    setCustomizationOptions('');
    setLeadTimeDays('');
    setFulfilment('ready_made');
    setEditingListingId(null);
  };
  // Filter posts belonging to this tailor/seller
  const myPosts = sellerListings.filter(p => p.authorId === currentUser.id && !p.deletedAt).map(post => ({
    ...post,
    likes: Array.isArray(post.likes) ? post.likes : [],
    saves: Array.isArray(post.saves) ? post.saves : [],
    tags: Array.isArray(post.tags) ? post.tags : [],
  }));
  const totalLikes = myPosts.reduce((acc, p) => acc + p.likes.length, 0);
  const totalSaves = myPosts.reduce((acc, p) => acc + p.saves.length, 0);
  const totalViews7d = myPosts.reduce((acc, p) => acc + (typeof p.viewCount7d === 'number' ? p.viewCount7d : 0), 0);
  const viewsUnavailable = isLoadingListings
    || Boolean(listingsLoadError)
    || myPosts.some(post => post.viewCount7d === null);
  const followerCount = Array.isArray(currentUser.followers) ? currentUser.followers.length : 0;

  React.useEffect(() => {
    let active = true;
    setSellerListings(posts.filter(post => post.authorId === currentUser.id));
    setListingsLoadError('');
    setIsLoadingListings(true);
    void api.getMyListings()
      .then(listings => {
        if (!active) return;
        setSellerListings(listings);
      })
      .catch(error => {
        if (!active) return;
        setListingsLoadError(safeCustomerErrorMessage(error, "Your listings and engagement couldn't be refreshed."));
      })
      .finally(() => {
        if (active) setIsLoadingListings(false);
      });
    return () => { active = false; };
  }, [currentUser.id, listingsRetry]);

  React.useEffect(() => {
    setListingType(currentUser.role === 'fabric_seller' ? 'FABRIC' : 'CLOTHING');
  }, [currentUser.role]);

  const acknowledgeWarning = async () => {
    setWarningAckError('');
    setIsAcknowledgingWarning(true);
    try {
      await api.acknowledgeWarning();
      const cleared = storageService.updateUser(currentUser.id, { isWarned: false }) || { ...currentUser, isWarned: false };
      window.dispatchEvent(new CustomEvent('atelier_auth_changed', { detail: cleared }));
      setWarningModalOpen(false);
    } catch (error) {
      setWarningAckError(safeCustomerErrorMessage(error, "The warning couldn't be marked as read. Please try again."));
    } finally {
      setIsAcknowledgingWarning(false);
    }
  };

  React.useEffect(() => {
    setWarningModalOpen(Boolean(currentUser.isWarned && currentUser.warningNote));
  }, [currentUser.isWarned, currentUser.warningNote]);

  React.useEffect(() => {
    const loadRequests = async () => {
      const cached = storageService.getFabricRequests().filter((request: FabricRequest) => request.sellerId === currentUser.id);
      setFabricRequests(cached);
      try {
        const remote = await api.getFabricRequests();
        const incoming = remote.filter(request => request.sellerId === currentUser.id);
        setFabricRequests(incoming);
        storageService.saveFabricRequests([
          ...incoming,
          ...storageService.getFabricRequests().filter((request: FabricRequest) => !incoming.some((item: FabricRequest) => item.id === request.id)),
        ]);
      } catch {
        // Local cache keeps the studio usable when the API is unavailable.
      }
    };
    void loadRequests();
    const handleRequestsUpdated = () => setFabricRequests(storageService.getFabricRequests().filter(request => request.sellerId === currentUser.id));
    window.addEventListener('atelier_requests_updated', handleRequestsUpdated);
    return () => window.removeEventListener('atelier_requests_updated', handleRequestsUpdated);
  }, [currentUser.id]);

  const updateRequestStatus = async (request: FabricRequest, status: FabricRequest['status']) => {
    try {
      const updated = await api.updateFabricRequestStatus(request.id, status);
      storageService.saveFabricRequests(storageService.getFabricRequests().map(item => item.id === updated.id ? updated : item));
      setRequestStatus('Request status updated.');
    } catch {
      storageService.updateFabricRequestStatus(request.id, status);
      setRequestStatus('Request saved locally and will sync when the API is available.');
    }
  };

  // Handle file upload through Image Link Program
  const processImageUpload = async (files: File[]) => {
    if (!files.length) return;
    setIsProcessingImage(true);
    setImageUploadProgress(0);
    setPostStatus(null);
    try {
      if (files.length > 1) throw new Error('A standard post can include one photo. Add multiple photos to a collection instead.');
      let lastCompression: ProcessedImageResult | null = null;
      const file = files[0];
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
        throw new Error('Choose JPEG, PNG, WebP, or GIF images.');
      }
      if (file.size > 3 * 1024 * 1024) throw new Error(`${file.name} exceeds the 3 MB image limit.`);
      const result = await compressAndGenerateImageLink(file);
      if (!result.blob) throw new Error('Please sign in again before uploading an image.');
      const uploadedAsset = await api.uploadListingImage(result.blob, `${Date.now()}-${file.name}`, setImageUploadProgress);
      URL.revokeObjectURL(result.url);
      lastCompression = result;
      imageAssets.forEach(asset => {
        void api.discardListingImage(asset).catch(error => {
          console.error('Replaced listing image cleanup failed.', error);
          setPostStatus({ type: 'error', message: safeCustomerErrorMessage(error, 'The replaced image could not be removed from storage.') });
        });
      });
      setImageAssets([uploadedAsset]);
      setImageUrl(uploadedAsset.url);
      setCompressionStats(lastCompression);
    } catch (err: any) {
      setPostStatus({
        type: 'error',
        message: safeCustomerErrorMessage(err, "We couldn't prepare this image. Please try another file.")
      });
    } finally {
      setIsProcessingImage(false);
    }
  };
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await processImageUpload(Array.from(e.target.files || []));
    e.target.value = '';
  };

  // Submit Post
  const handlePublishPost = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPostStatus(null);
    const intent = new FormData(e.currentTarget).get('intent') === 'draft' ? 'draft' : 'publish';

    if (currentUser.isBlocked) {
      setPostStatus({
        type: 'error',
        message: 'Your account has been restricted by an administrator. Posting is disabled.'
      });
      return;
    }

    if (!imageUrl.trim() || imageAssets.length === 0) {
      setPostStatus({ type: 'error', message: 'Add at least one product photo before continuing.' });
      return;
    }

    const tags = normalizeTags(tagsInput);
    if (tags.length === 0) {
      setPostStatus({ type: 'error', message: 'Choose or add at least one tag.' });
      return;
    }

    const postTitle = (title.trim() || `${tags[0]} by ${currentUser.shopName || currentUser.name}`).slice(0, 160);

    const details = listingType === 'FABRIC'
      ? {
          material: fabricMaterial.trim(),
          colour: fabricColour.trim(),
          pattern: fabricPattern,
          width: fabricWidth ? Number(fabricWidth) : null,
          widthUnit: fabricWidthUnit,
          priceUnit: fabricPriceUnit || 'piece',
          minimumOrder: Number(fabricMinimumOrder) || 1,
        }
      : {
          garmentType: garmentType.trim() || postTitle,
          gender: garmentGender,
          sizes: garmentSizes.split(',').map(size => size.trim()).filter(Boolean),
          customizationOptions: customizationOptions.split(',').map(option => option.trim()).filter(Boolean),
          leadTimeDays: leadTimeDays ? Number(leadTimeDays) : null,
          fulfilment,
        };
    const postData = {
      authorId: currentUser.id,
      authorName: currentUser.shopName || currentUser.name,
      authorRole: (currentUser.role === 'fabric_seller' ? 'fabric_seller' : 'tailor') as 'tailor' | 'fabric_seller',
      authorHandle: currentUser.handle,
      authorAvatar: currentUser.avatarUrl,
      authorLocation: currentUser.location,
      authorWhatsapp: currentUser.whatsappNumber,
      isPromoted: currentUser.isPromoted,
      title: postTitle,
      description: description.trim(),
      listingType,
      categoryId,
      currency: currentUser.location.currency || 'USD',
      imageAssets,
      stockQuantity: stockQuantity ? Number(stockQuantity) : null,
      availability: listingType === 'FABRIC' ? 'available' as const : fulfilment === 'made_to_order' ? 'made_to_order' as const : 'available' as const,
      priceMin: pricingBasic === '' ? null : Number(pricingBasic),
      priceMax: priceMax === '' ? null : Number(priceMax),
      listingDetails: details,
      tags,
      pricing: {
        currency: currentUser.location.currency || 'USD',
        basic: Number(pricingBasic) || 0,
        premiumMaterial: 0,
        bespokeComplexity: 0,
      },
      imageUrl: imageUrl.trim(),
      imageAlt: imageAlt.trim() || `${postTitle} by ${currentUser.shopName || currentUser.name}`,
      imageHostSource: compressionStats ? `Cloudinary (${compressionStats.compressedSizeKb}KB)` : 'Cloudinary'
    };

    const previousListing = editingListingId ? sellerListings.find(post => post.id === editingListingId) : undefined;
    const previousAssets: ListingImageAsset[] = previousListing
      ? (previousListing.imageAssets?.length ? previousListing.imageAssets : [{ url: previousListing.imageUrl }])
      : [];
    let mediaCleanupFailed = false;
    try {
      const createdPost = editingListingId
        ? await api.updateListing(editingListingId, { ...postData, intent })
        : await api.createPost({ ...postData, intent });
      if (editingListingId) {
        try {
          await Promise.all(previousAssets.map(asset => api.discardListingImage(asset)));
        } catch (error) {
          mediaCleanupFailed = true;
          console.error('Replaced listing image cleanup failed after saving the listing.', error);
        }
      }
      const cachedPosts = storageService.getPosts();
      const normalizedPost = {
        ...(cachedPosts.find(item => item.id === createdPost.id) || {}),
        ...createdPost,
        ...postData,
        id: createdPost.id,
        authorId: currentUser.id,
        authorRole: currentUser.role,
        likes: createdPost.likes || [],
        saves: createdPost.saves || [],
        rating: createdPost.rating || 0,
        ratingCount: createdPost.ratingCount || 0,
      } as ClothPost;
      storageService.savePosts([normalizedPost, ...cachedPosts.filter(item => item.id !== createdPost.id)]);
      setSellerListings(current => [normalizedPost, ...current.filter(item => item.id !== normalizedPost.id)]);
      void refreshMerchantCredits();
    } catch (error) {
      const message = safeCustomerErrorMessage(error, "We couldn't publish this listing. Please try again.");
      setPostStatus({ type: 'error', message });
      if (/credits/i.test(message)) void refreshMerchantCredits();
      return;
    }

    setPostStatus(mediaCleanupFailed
      ? { type: 'error', message: 'Your listing was saved, but a replaced image could not be removed from storage. Please contact support so it can be cleaned up.' }
      : { type: 'success', message: intent === 'draft' ? 'Draft saved. It is visible only in your studio.' : 'Listing submitted for review and will appear in the marketplace after approval.' });
    resetPostForm();
  };

  // Delete Post
  const handleDeletePost = async (postId: string) => {
    if (!window.confirm('Are you sure you want to remove this bespoke design?')) return;

    const cachedPosts = storageService.getPosts();
    storageService.deletePost(postId, currentUser.id, false);

    try {
      await api.deletePost(postId);
      setSellerListings(current => current.filter(post => post.id !== postId));
      setPostStatus({ type: 'success', message: 'Post removed from the marketplace.' });
      void refreshMerchantCredits();
    } catch (error) {
      if (cachedPosts.some(post => post.id === postId)) storageService.savePosts(cachedPosts);
      setPostStatus({ type: 'error', message: safeCustomerErrorMessage(error, "We couldn't delete this listing. Please try again.") });
    }
  };

  const editListing = (post: ClothPost) => {
    const details = post.listingDetails || {};
    setEditingListingId(post.id);
    setListingType(post.listingType || (currentUser.role === 'fabric_seller' ? 'FABRIC' : 'CLOTHING'));
    setTitle(post.title);
    setDescription(post.description);
    setImageAlt(post.imageAlt || '');
    setTagsInput(post.tags.join(', '));
    setImageUrl(post.imageUrl);
    const coverImage = post.imageAssets?.find(asset => asset.url === post.imageUrl) || post.imageAssets?.[0];
    setImageAssets(coverImage ? [coverImage] : []);
    const legacyPrice = Number(post.pricing?.basic);
    setPricingBasic(post.priceMin === null || post.priceMin === undefined
      ? legacyPrice > 0 ? String(legacyPrice) : ''
      : String(post.priceMin));
    setPriceMax(post.priceMax === null || post.priceMax === undefined ? '' : String(post.priceMax));
    setStockQuantity(post.stockQuantity === null || post.stockQuantity === undefined ? '' : String(post.stockQuantity));
    setCategoryId(post.categoryId || '');
    setFabricMaterial('material' in details ? details.material || '' : '');
    setFabricColour('colour' in details ? details.colour || '' : '');
    setFabricPattern('pattern' in details ? details.pattern || '' : '');
    setFabricWidth('width' in details && details.width ? String(details.width) : '');
    setFabricWidthUnit('widthUnit' in details && details.widthUnit === 'in' ? 'in' : 'cm');
    setFabricPriceUnit('priceUnit' in details && details.priceUnit ? details.priceUnit : 'yard');
    setFabricMinimumOrder('minimumOrder' in details && details.minimumOrder ? String(details.minimumOrder) : '1');
    setGarmentType('garmentType' in details ? details.garmentType || '' : '');
    setGarmentGender('gender' in details ? details.gender || '' : '');
    setGarmentSizes('sizes' in details && Array.isArray(details.sizes) ? details.sizes.join(', ') : '');
    setCustomizationOptions('customizationOptions' in details && Array.isArray(details.customizationOptions) ? details.customizationOptions.join(', ') : '');
    setLeadTimeDays('leadTimeDays' in details && details.leadTimeDays ? String(details.leadTimeDays) : '');
    setFulfilment('fulfilment' in details && details.fulfilment === 'made_to_order' ? 'made_to_order' : 'ready_made');
    setActiveStudioTab('posts');
    setPostStatus(null);
    document.getElementById('listing-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const changeListingStatus = async (post: ClothPost, action: 'publish' | 'pause' | 'archive' | 'sold_out') => {
    try {
      const updated = await api.setListingStatus(post.id, action);
      const next = { ...post, ...updated, id: post.id } as ClothPost;
      setSellerListings(current => current.map(item => item.id === post.id ? next : item));
      storageService.savePosts(storageService.getPosts().map(item => item.id === post.id ? next : item));
      const message = action === 'publish' ? 'Listing submitted for moderation.'
        : action === 'sold_out' ? 'Listing marked sold out.'
          : `Listing ${action === 'pause' ? 'paused' : 'archived'}.`;
      setPostStatus({ type: 'success', message });
    } catch (error) {
      setPostStatus({ type: 'error', message: safeCustomerErrorMessage(error, "We couldn't update this listing. Please try again.") });
    }
  };

  return (
    <div className="relative z-10 flex w-full flex-col px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      <AnimatePresence>
        {warningModalOpen && currentUser.isWarned && currentUser.warningNote && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 14 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 10 }}
              className="w-full max-w-lg rounded-[28px] border border-red-500/30 bg-[#121316] p-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-red-300">Studio notice</p>
                  <h2 className="mt-2 text-2xl font-serif font-bold text-white">Important account message</h2>
                </div>
                <button type="button" onClick={() => setWarningModalOpen(false)} className="rounded-full border border-white/10 p-2 text-neutral-400 transition hover:text-white" aria-label="Close notice">
                  <AlertTriangle className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-sm leading-7 text-red-100">
                {currentUser.warningNote}
              </div>

              {warningAckError && <p role="status" className="mt-4 text-xs text-red-300">{warningAckError}</p>}
              <div className="mt-5 flex justify-end">
                <button type="button" onClick={() => void acknowledgeWarning()} disabled={isAcknowledgingWarning} className="rounded-xl bg-red-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-400 disabled:cursor-wait disabled:opacity-60">
                  {isAcknowledgingWarning ? 'Saving…' : 'I have read this'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Studio Header & Stats Banner */}
      <div className={`p-6 rounded-3xl border transition-all ${
        isDarkMode
          ? 'bg-gradient-to-br from-amber-500/10 via-[#121316] to-[#0c0d10] border-amber-500/30'
          : 'bg-gradient-to-br from-amber-50 via-white to-neutral-50 border-amber-300 shadow-sm'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 border border-amber-300/60 flex items-center justify-center font-serif text-2xl font-bold text-neutral-950 overflow-hidden">
                {currentAvatarUrl ? <img src={currentAvatarUrl} alt={currentUser.name} onError={() => setFailedAvatarUrl(currentAvatarUrl)} className="h-full w-full object-cover" /> : getProfileInitials(currentUser.name)}
              </div>
              {currentUser.isPromoted && (
                <div
                  title="Promoted Atelier"
                  className="absolute -bottom-2 -right-2 px-1.5 py-0.5 rounded-full bg-amber-400 text-neutral-950 text-[10px] font-bold shadow flex items-center gap-0.5"
                >
                  <Star className="w-3 h-3 fill-neutral-950" />
                  <span>VIP</span>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-serif font-bold">
                  {currentUser.name}
                </h1>
                {currentUser.isPromoted && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    ★ Promoted Atelier
                  </span>
                )}
              </div>

              <div className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-amber-400">{getRoleLabel(currentUser.role)}</div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-400 mt-1 font-mono">
                <span className="text-amber-400 font-semibold">{currentUser.handle}</span>
                <span>•</span>
                <span>{[currentUser.location.city, currentUser.location.state, currentUser.location.country].filter(Boolean).join(', ')}</span>
                <span>•</span>
                <span>{currentUser.role === 'fabric_seller' ? 'Fabric Merchant' : 'Master Tailor'}</span>
              </div>

              {currentUser.bio && (
                <p className={`text-xs mt-2 italic max-w-xl ${isDarkMode ? 'text-neutral-300' : 'text-neutral-600'}`}>
                  "{currentUser.bio}"
                </p>
              )}
            </div>
          </div>

          {/* Social Share & Engagement Action */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => onOpenSocialShare(currentUser.handle, currentUser.shopName || currentUser.name)}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-lg hover:shadow-amber-500/20 transition-all flex items-center gap-2 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Share Studio Handle</span>
            </button>
          </div>
        </div>

        {/* Real-time Metrics Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-6 pt-6 border-t border-amber-500/20">
          <div className="p-3 rounded-xl bg-neutral-900/40 border border-neutral-800">
            <span className="text-[10px] uppercase tracking-wider text-neutral-400 block font-mono">Followers</span>
                <span className="text-2xl font-serif font-bold text-amber-400">{followerCount}</span>
          </div>
          <div className="p-3 rounded-xl bg-neutral-900/40 border border-neutral-800">
            <span className="text-[10px] uppercase tracking-wider text-neutral-400 block font-mono">Total Likes</span>
            <span className="text-2xl font-serif font-bold text-red-400">{totalLikes}</span>
          </div>
          <div className="p-3 rounded-xl bg-neutral-900/40 border border-neutral-800">
            <span className="text-[10px] uppercase tracking-wider text-neutral-400 block font-mono">Client Saves</span>
            <span className="text-2xl font-serif font-bold text-purple-400">{totalSaves}</span>
          </div>
          <div className="p-3 rounded-xl bg-neutral-900/40 border border-neutral-800">
            <span className="text-[10px] uppercase tracking-wider text-neutral-400 block font-mono">Views (7 days)</span>
            <span className="text-2xl font-serif font-bold text-sky-400">{viewsUnavailable ? '—' : totalViews7d}</span>
          </div>
          <div className="p-3 rounded-xl bg-neutral-900/40 border border-neutral-800">
            <span className="text-[10px] uppercase tracking-wider text-neutral-400 block font-mono">Live Posts</span>
            <span className="text-2xl font-serif font-bold text-emerald-400">{myPosts.length}</span>
          </div>
        </div>
      </div>

      {(isLoadingListings || listingsLoadError) && (
        <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs ${isDarkMode ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'}`} role="status">
          <span>{isLoadingListings ? 'Refreshing your saved listings and engagement…' : listingsLoadError}</span>
          {listingsLoadError && <button type="button" onClick={() => setListingsRetry(value => value + 1)} className="font-semibold underline underline-offset-2">Retry</button>}
        </div>
      )}

      {/* Blocked Account Notice */}
      {currentUser.isBlocked && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/40 text-red-300 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-red-400 mt-0.5" />
          <div className="text-xs">
            <strong className="font-semibold block text-sm mb-1">Account Posting Restricted</strong>
            Your studio account has been blocked by an administrator. You can still view client inquiries, but publishing new items to the marketplace is disabled.
          </div>
        </div>
      )}

      <section className={`rounded-3xl border p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
        <div className="flex flex-col gap-2 border-b border-neutral-800/60 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-amber-400" /><h2 className="text-xl font-serif font-bold">Client requests</h2></div>
            <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>Every request arrives with the quantity, delivery details, and buyer notes attached.</p>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">{fabricRequests.filter(request => request.status === 'new').length} new</span>
        </div>
        {requestStatus && <p className="mt-3 text-xs text-emerald-400">{requestStatus}</p>}
        {fabricRequests.length === 0 ? (
          <div className="py-8 text-center text-xs text-neutral-500">No client requests yet. New structured inquiries will appear here.</div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {fabricRequests.map(request => (
              <article key={request.id} className={`overflow-hidden rounded-2xl border ${isDarkMode ? 'border-neutral-800 bg-neutral-900/40' : 'border-neutral-200 bg-neutral-50'}`}>
                <div className="flex gap-3 p-4">
                  <img src={request.postImageUrl} alt="" className="h-16 w-16 rounded-xl bg-neutral-950 object-contain" />
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-semibold">{request.postTitle}</h3><span className="rounded-full border border-amber-500/30 px-2 py-0.5 text-[9px] uppercase tracking-wider text-amber-300">{request.status}</span></div><p className="mt-1 text-xs text-neutral-400">From {request.buyerName} · {request.buyerEmail}</p><p className="mt-1 text-xs text-neutral-300">{request.quantity} {request.quantityUnit}{request.preferredColor ? ` · ${request.preferredColor}` : ''}{request.budget ? ` · Budget ${request.currency} ${request.budget}` : ''}</p></div>
                </div>
                <div className="grid gap-2 border-t border-neutral-800/60 px-4 py-3 text-xs text-neutral-400 sm:grid-cols-2"><span>Deliver to: <strong className="font-medium text-neutral-200">{request.deliveryLocation}</strong></span><span>Needed by: <strong className="font-medium text-neutral-200">{request.neededBy || 'Flexible'}</strong></span></div>
                {request.notes && <p className="border-t border-neutral-800/60 px-4 py-3 text-xs leading-relaxed text-neutral-300">{request.notes}</p>}
                <div className="flex flex-wrap gap-2 border-t border-neutral-800/60 px-4 py-3"><button type="button" onClick={() => updateRequestStatus(request, 'reviewed')} className="rounded-lg border border-neutral-700 px-2.5 py-1.5 text-[10px] font-semibold hover:border-amber-500 hover:text-amber-300">Mark reviewed</button><button type="button" onClick={() => updateRequestStatus(request, 'quoted')} className="rounded-lg border border-emerald-500/40 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/10">Quoted</button><button type="button" onClick={() => updateRequestStatus(request, 'closed')} className="rounded-lg border border-neutral-700 px-2.5 py-1.5 text-[10px] font-semibold hover:border-neutral-500">Close</button></div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className={`rounded-3xl border p-4 sm:p-5 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-800/80 pb-4">
          {[
            { key: 'overview', label: 'Studio Overview' },
            { key: 'posts', label: 'My Posts' },
            { key: 'plans', label: 'Promotion Plans' },
          ].map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveStudioTab(tab.key as 'overview' | 'posts' | 'plans')}
              className={`rounded-full px-3.5 py-2 text-xs font-semibold transition-all ${
                activeStudioTab === tab.key
                  ? 'bg-amber-500 text-neutral-950 shadow-lg shadow-amber-500/20'
                  : isDarkMode
                    ? 'bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeStudioTab === 'overview' && (
          <div className="grid gap-4 pt-4 lg:grid-cols-2">
            <div className={`rounded-2xl border p-5 ${isDarkMode ? 'border-neutral-800 bg-neutral-900/50' : 'border-neutral-200 bg-neutral-50'}`}>
              <div className="flex items-center gap-2 text-amber-400">
                <Sparkles className="h-4 w-4" />
                <h3 className="text-sm font-semibold uppercase tracking-[0.18em]">Quick actions</h3>
              </div>
              <div className="mt-4 space-y-3">
                <button type="button" onClick={() => setActiveStudioTab('posts')} className="flex w-full items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-left text-sm font-medium text-amber-200">
                  <span>Publish a new post</span>
                  <Scissors className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('navigate_to_tab', { detail: { view: 'marketplace', openStoryComposer: true } }))} className="flex w-full items-center justify-between rounded-xl border border-orange-500/30 bg-orange-500/10 px-3 py-3 text-left text-sm font-medium text-orange-200">
                  <span>Post a story</span>
                  <Camera className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => setActiveStudioTab('plans')} className="flex w-full items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-3 text-left text-sm font-medium text-emerald-200">
                  <span>View promotion plans</span>
                  <DollarSign className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className={`rounded-2xl border p-5 ${isDarkMode ? 'border-neutral-800 bg-neutral-900/50' : 'border-neutral-200 bg-neutral-50'}`}>
              <div className="flex items-center gap-2 text-amber-400">
                <MessageSquare className="h-4 w-4" />
                <h3 className="text-sm font-semibold uppercase tracking-[0.18em]">Studio health</h3>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-neutral-700/60 bg-neutral-900/50 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">Requests</div>
                  <div className="mt-2 text-lg font-bold text-amber-300">{fabricRequests.filter(req => req.status === 'new').length}</div>
                </div>
                <div className="rounded-xl border border-neutral-700/60 bg-neutral-900/50 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">Posts</div>
                  <div className="mt-2 text-lg font-bold text-emerald-300">{myPosts.length}</div>
                </div>
                <div className="rounded-xl border border-neutral-700/60 bg-neutral-900/50 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">Likes</div>
                  <div className="mt-2 text-lg font-bold text-red-300">{totalLikes}</div>
                </div>
                <div className="rounded-xl border border-neutral-700/60 bg-neutral-900/50 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">Saves</div>
                  <div className="mt-2 text-lg font-bold text-purple-300">{totalSaves}</div>
                </div>
                <div className="rounded-xl border border-neutral-700/60 bg-neutral-900/50 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">Views (7 days)</div>
                  <div className="mt-2 text-lg font-bold text-sky-300">{viewsUnavailable ? '—' : totalViews7d}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeStudioTab === 'posts' && (
          <div className="space-y-6 pt-4">
            <section className="relative isolate overflow-hidden rounded-[2rem] border border-amber-500/20 bg-[#090a0d] shadow-[0_28px_80px_rgba(0,0,0,.42)]">
              <div
                aria-hidden="true"
                className="absolute inset-0 -z-20"
                style={{
                  background:
                    'radial-gradient(ellipse at 72% 8%, rgba(255,190,91,.28) 0%, rgba(190,76,36,.16) 24%, transparent 54%), radial-gradient(ellipse at 16% 96%, rgba(103,38,40,.26) 0%, transparent 48%), linear-gradient(135deg,#08090d 0%,#151014 46%,#08090d 100%)',
                }}
              />
              <div aria-hidden="true" className="absolute inset-x-0 bottom-[-25%] -z-10 h-[75%] rotate-[-3deg] bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,.16),transparent_62%)]" />
              <svg aria-hidden="true" viewBox="0 0 1000 260" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 -z-10 h-32 w-full opacity-40">
                <path d="M0 150 C180 42 312 230 512 116 C716 2 826 186 1000 70 L1000 260 L0 260 Z" fill="url(#sunset-wave)" />
                <defs>
                  <linearGradient id="sunset-wave" x1="0" x2="1">
                    <stop offset="0" stopColor="#2f1419" stopOpacity=".2" />
                    <stop offset=".48" stopColor="#f59e0b" stopOpacity=".35" />
                    <stop offset="1" stopColor="#771f24" stopOpacity=".18" />
                  </linearGradient>
                </defs>
              </svg>
              {SUNSET_DUST.map(particle => (
                <motion.span
                  key={`${particle.left}-${particle.top}`}
                  aria-hidden="true"
                  className="absolute rounded-full bg-amber-200 shadow-[0_0_12px_rgba(251,191,36,.8)]"
                  style={{ left: particle.left, top: particle.top, width: particle.size, height: particle.size }}
                  animate={{ opacity: [0.18, 0.82, 0.18], y: [0, -8, 0], scale: [0.8, 1.35, 0.8] }}
                  transition={{ duration: 4.2, delay: particle.delay, repeat: Infinity, ease: 'easeInOut' }}
                />
              ))}

              <div className="relative p-5 sm:p-7 lg:p-8">
                <div className="flex flex-col gap-7 lg:grid lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:items-center">
                  <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300">
                      <span className="h-px w-7 bg-amber-400/70" />
                      Merchant credits
                    </div>
                    <h3 className="mt-3 font-serif text-2xl font-bold text-stone-100 sm:text-3xl">Your publishing wallet</h3>
                    {merchantCredits ? (
                      <div className="mt-6 flex items-center gap-4 sm:gap-6">
                        <div ref={creditCoinTargetRef} className="shrink-0">
                          <MerchantCreditCoin
                            impactKey={creditImpactKey}
                            className="h-[clamp(5.5rem,18vw,7.5rem)] w-[clamp(5.5rem,18vw,7.5rem)] shadow-[0_0_45px_rgba(245,158,11,.32)]"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200/70">Available credits</p>
                          <motion.p
                            key={merchantCredits.wallet.totalCredits}
                            initial={{ opacity: 0, y: 8, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            className="mt-1 text-4xl font-black tabular-nums text-amber-300 sm:text-5xl"
                          >
                            {merchantCredits.wallet.totalCredits.toLocaleString()}
                          </motion.p>
                          <p className="mt-1 text-xs text-stone-400">
                            {merchantCredits.wallet.purchasedCredits.toLocaleString()} purchased · {merchantCredits.wallet.bonusCredits.toLocaleString()} bonus
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-6 flex items-center gap-4">
                        <div ref={creditCoinTargetRef} className="shrink-0">
                          <MerchantCreditCoin className="h-[clamp(5.5rem,18vw,7.5rem)] w-[clamp(5.5rem,18vw,7.5rem)] shadow-[0_0_32px_rgba(245,158,11,.22)]" />
                        </div>
                        <p className="text-sm text-stone-400">{merchantCreditsLoading ? 'Loading your wallet…' : merchantCreditsError}</p>
                      </div>
                    )}

                    {merchantCredits && (
                      <div className="mt-6 rounded-xl border border-white/10 bg-black/20 px-3 py-3">
                        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-stone-500">Credit costs</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-stone-300">
                          Listing publication: {formatCreditCost(merchantCredits.creditCosts.productPublication)}
                          {' · '}Collection: {formatCreditCost(merchantCredits.creditCosts.collectionCreation)}
                          {' · '}Story: {formatCreditCost(merchantCredits.creditCosts.storyCreation)}
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-3 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-stone-100">Choose a credit package</p>
                        <p className="mt-1 text-[11px] text-stone-500">Secure Paystack checkout · credits activate only after server verification</p>
                      </div>
                      <span className="hidden rounded-full border border-amber-400/20 bg-amber-400/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-300 sm:inline">NGN</span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(merchantCredits?.packages || []).filter(item => item.isActive).map(item => (
                        <motion.article
                          key={item.id}
                          ref={element => { creditPackageRefs.current[item.id] = element; }}
                          whileHover={{ y: -3 }}
                          className="group rounded-2xl border border-white/10 bg-black/25 p-4 backdrop-blur-sm transition-colors hover:border-amber-400/35 hover:bg-black/35"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="font-serif text-lg font-bold text-stone-100">{item.name}</h4>
                              <p className="mt-1 text-xs text-stone-400">{item.credits.toLocaleString()} credits</p>
                            </div>
                            {item.label && <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-amber-300">{item.label}</span>}
                          </div>
                          <div className="mt-3 flex min-h-24 items-center justify-center rounded-xl border border-amber-300/10 bg-[radial-gradient(circle_at_50%_70%,rgba(245,158,11,.16),transparent_62%)]">
                            <CreditPackageArtwork packageId={item.id} />
                          </div>
                          <div className="mt-5 flex flex-col gap-3 border-t border-white/8 pt-4 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between">
                            <div className="min-w-0">
                              <span className="text-lg font-black text-amber-300">₦{item.chargeAmountNgn?.toLocaleString('en-NG', { maximumFractionDigits: 2 }) ?? item.priceNgn.toLocaleString('en-NG')}</span>
                              {item.feeNgn != null && item.feeNgn > 0 && (
                                <p className="mt-0.5 text-[9px] leading-relaxed text-stone-500">
                                  ₦{item.priceNgn.toLocaleString('en-NG')} package + ₦{item.feeNgn.toLocaleString('en-NG', { maximumFractionDigits: 2 })} Paystack fee
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void startMerchantCreditPayment(item.id)}
                              disabled={Boolean(merchantCreditPurchaseLoading)}
                              className="w-full rounded-xl bg-gradient-to-r from-amber-300 to-orange-400 px-3 py-2.5 text-[11px] font-black text-neutral-950 shadow-[0_8px_24px_rgba(245,158,11,.18)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 min-[420px]:w-auto min-[420px]:min-w-[105px]"
                            >
                              {merchantCreditPurchaseLoading === item.id ? 'Opening…' : 'Buy credits'}
                            </button>
                          </div>
                        </motion.article>
                      ))}
                    </div>
                    {!merchantCredits && !merchantCreditsLoading && (
                      <p className="mt-3 text-xs text-red-300">{merchantCreditsError}</p>
                    )}
                  </div>
                </div>

                <AnimatePresence>
                  {merchantCreditStatus && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      role={merchantCreditStatus.type === 'error' ? 'alert' : 'status'}
                      className={`mt-5 rounded-xl border px-4 py-3 text-xs ${
                        merchantCreditStatus.type === 'success'
                          ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-200'
                          : merchantCreditStatus.type === 'error'
                            ? 'border-red-400/35 bg-red-400/10 text-red-200'
                            : 'border-amber-400/35 bg-amber-400/10 text-amber-200'
                      }`}
                    >
                      <span>{merchantCreditStatus.message}</span>
                      {merchantCreditVerificationReference && (
                        <button
                          type="button"
                          onClick={() => void verifyMerchantCreditPayment(merchantCreditVerificationReference)}
                          className="ml-3 font-bold underline underline-offset-4"
                        >
                          Check payment again
                        </button>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {creditPurchaseCelebration !== null && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.82, y: 18 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: -12 }}
                      className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-[#08090d]/75 backdrop-blur-sm"
                    >
                      <motion.div
                        initial={{ rotateY: -120, scale: 0.7 }}
                        animate={{ rotateY: [0, 360, 720], scale: [0.7, 1.08, 1] }}
                        transition={{ duration: 1.35, ease: 'easeOut' }}
                        className="flex flex-col items-center"
                      >
                        <MerchantCreditCoin celebration className="h-28 w-28 shadow-[0_0_80px_rgba(245,158,11,.55)]" />
                        <p className="mt-5 text-center font-serif text-2xl font-bold text-stone-100">Credits added</p>
                        <p className="mt-1 text-lg font-black text-amber-300">+{creditPurchaseCelebration.toLocaleString()}</p>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {creditImpactCoins.map(coin => (
                    <motion.span
                      key={coin.id}
                      aria-hidden="true"
                      className="pointer-events-none fixed z-[80] grid h-7 w-7 place-items-center rounded-full border border-amber-100/80 bg-[radial-gradient(circle_at_35%_25%,#fff7c2,#fbbf24_38%,#b45309_78%)] shadow-[0_0_18px_rgba(251,191,36,.75)]"
                      initial={{
                        left: coin.startX,
                        top: coin.startY,
                        opacity: 0,
                        scale: 0.45,
                        rotate: -35,
                      }}
                      animate={{
                        left: [coin.startX, coin.startX + coin.drift, coin.targetX],
                        top: [coin.startY, coin.startY - 90 - coin.delay * 24, coin.targetY],
                        opacity: [0, 1, 1, 0],
                        scale: [0.45, 1, 0.88, 0.18],
                        rotate: [0, 230, 520],
                      }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 1.05, delay: coin.delay, ease: [0.18, 0.82, 0.22, 1] }}
                    >
                      <span className="text-[8px] font-black text-amber-950">F</span>
                    </motion.span>
                  ))}
                </AnimatePresence>
              </div>
            </section>

            <section className={`-mx-8 border-y px-4 py-5 transition-colors sm:mx-0 sm:rounded-3xl sm:border sm:p-6 ${isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'}`}>
              <div className="mb-5 flex items-center justify-between gap-3 border-b border-neutral-800/80 pb-4">
                <div className="flex min-w-0 items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center">
                  <Scissors className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xl font-serif font-bold">{currentUser.role === 'fabric_seller' ? 'List Fabric Material' : 'Publish Garment Post'}</h2>
                  <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>Upload a photo, add tags, and publish.</p>
                </div>
                </div>
              </div>

              <AnimatePresence>
                {postStatus && (
                  <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className={`p-3.5 rounded-xl text-xs flex items-center gap-2 mb-6 ${postStatus.type === 'success' ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300' : 'bg-red-500/15 border border-red-500/40 text-red-300'}`}>
                    {postStatus.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                    <span>{postStatus.message}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <form id="listing-editor" onSubmit={handlePublishPost} className="space-y-5">
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                  <div className="space-y-4">
                    <label className="block text-xs font-medium text-neutral-400">{listingType === 'FABRIC' ? 'Fabric photo *' : 'Post photo *'}</label>
                    <div
                      className="rounded-2xl border-2 border-dashed border-neutral-700 bg-neutral-900/30 p-6 text-center transition-all hover:border-amber-500/60"
                      onDragOver={event => event.preventDefault()}
                      onDrop={event => { event.preventDefault(); void processImageUpload(Array.from(event.dataTransfer.files)); }}
                    >
                      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" id="tailor-file-input" disabled={currentUser.isBlocked || isProcessingImage} onChange={handleFileUpload} className="hidden" />
                      <label htmlFor="tailor-file-input" className="flex cursor-pointer flex-col items-center justify-center">
                        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400"><ImageIcon className="h-6 w-6" /></div>
                        <span className="text-xs font-semibold text-neutral-200">{isProcessingImage ? `Uploading ${imageUploadProgress}%…` : imageUrl ? 'Choose a different photo' : 'Choose a photo'}</span>
                        <span className="mt-1 text-[10px] text-neutral-500">JPEG, PNG, WebP, or GIF · up to 3 MB</span>
                      </label>
                      {isProcessingImage && <div className="mx-auto mt-3 max-w-sm"><div className="h-1.5 overflow-hidden rounded-full bg-neutral-800"><div className="h-full rounded-full bg-amber-400 transition-[width]" style={{ width: `${imageUploadProgress}%` }} /></div><p className="mt-1 text-[10px] text-amber-300">{imageUploadProgress}% uploaded</p></div>}
                    </div>
                    {imageUrl && <div className="relative overflow-hidden rounded-2xl border border-amber-500/30 bg-neutral-900">
                      <PostImage src={imageAssets.find(asset => asset.url === imageUrl)?.thumbnailUrl || imageUrl} alt={title || 'Selected post photo'} className="aspect-[4/3] w-full" />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await Promise.all(imageAssets.map(asset => api.discardListingImage(asset)));
                            setImageAssets([]);
                            setImageUrl('');
                          } catch (error) {
                            console.error('Selected listing image cleanup failed.', error);
                            setPostStatus({ type: 'error', message: safeCustomerErrorMessage(error, 'The selected image could not be removed from storage.') });
                          }
                        }}
                        aria-label="Remove selected photo"
                        className="absolute right-3 top-3 rounded-full bg-black/75 px-3 py-1.5 text-xs font-semibold text-white"
                      >Remove</button>
                    </div>}
                  </div>
                  <div className="space-y-5">
                    <label className="block text-xs font-medium text-neutral-400">Cloth / item name <span className="text-neutral-500">(optional)</span>
                      <input type="text" minLength={3} maxLength={160} disabled={currentUser.isBlocked} value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Indigo linen dress" className="mt-2 w-full rounded-xl border border-neutral-700 bg-neutral-800/40 px-4 py-3 text-base text-neutral-100 focus:border-amber-500 focus:outline-none" />
                    </label>
                    <div>
                      <label htmlFor="post-tags" className="block text-xs font-medium text-neutral-400">Tags <span className="text-amber-400">*</span></label>
                      <input id="post-tags" type="text" disabled={currentUser.isBlocked} value={tagsInput} onChange={event => setTagsInput(event.target.value)} placeholder="Choose tags or add your own, separated by commas" className="mt-2 w-full rounded-xl border border-neutral-700 bg-neutral-800/40 px-4 py-3 text-base text-neutral-100 focus:border-amber-500 focus:outline-none" />
                      <div className="mt-3 flex flex-wrap gap-2">
                        {LISTING_TAG_OPTIONS.map(tag => {
                          const selected = normalizeTags(tagsInput).some(value => value.toLowerCase() === tag.toLowerCase());
                          return <button key={tag} type="button" aria-pressed={selected} onClick={() => toggleTag(tag)} className={`rounded-full border px-3 py-2 text-xs font-medium transition ${selected ? 'border-amber-400 bg-amber-400 text-neutral-950' : 'border-neutral-700 bg-neutral-800/60 text-neutral-300 hover:border-amber-500 hover:text-amber-300'}`}>{selected ? '✓ ' : '+ '}{tag}</button>;
                        })}
                      </div>
                      <p className="mt-2 text-[10px] text-neutral-500">Add one or more tags to help shoppers discover your post.</p>
                    </div>
                    {imageUrl && <div className="flex items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-900/50 p-3">
                      <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-300">{listingType.replace('_', ' ')}</span>
                      <span className="truncate text-xs text-neutral-400">{title.trim() || normalizeTags(tagsInput)[0] || 'Your post'}</span>
                    </div>}
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-neutral-800 pt-4">
                  {editingListingId && <button type="button" onClick={() => { resetPostForm(); setPostStatus(null); }} className="rounded-xl border border-neutral-700 px-4 py-3 text-xs font-semibold">Cancel edit</button>}
                  <button type="submit" name="intent" value="draft" disabled={currentUser.isBlocked || isProcessingImage} className="rounded-xl border border-neutral-600 px-4 py-3 text-xs font-semibold disabled:opacity-50">Save draft</button>
                  <button type="submit" name="intent" value="publish" disabled={currentUser.isBlocked || isProcessingImage} className="rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 px-6 py-3 text-xs font-semibold uppercase tracking-wider text-neutral-950 transition-all hover:shadow-lg hover:shadow-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50">{editingListingId ? 'Submit changes for review' : 'Publish post'}</button>
                </div>
              </form>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-serif font-bold">My listings ({myPosts.length})</h2>
              </div>
              {myPosts.length === 0 ? (
                <div className="rounded-2xl border border-neutral-800/60 bg-neutral-900/20 p-8 text-center text-xs text-neutral-400">You have not published any garments yet. Use the form above to post your first bespoke creation.</div>
              ) : (
                <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 sm:gap-6 xl:grid-cols-3">
                  {myPosts.map(post => (
                    <div key={post.id} className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/40">
                      <div className="relative aspect-4/3 overflow-hidden bg-neutral-900">
                        <button
                          type="button"
                          data-open-image-on-click
                          onClick={() => onOpenImage(post.imageUrl, post.title || 'Seller post')}
                          aria-label={`View ${post.title || 'post image'} full screen`}
                          className="absolute inset-0 z-10 h-full w-full cursor-zoom-in"
                        >
                          <PostImage
                            src={post.imageUrl}
                            fallbackSrc={post.imageAssets?.find(asset => asset.url === post.imageUrl)?.thumbnailUrl || post.imageAssets?.[0]?.thumbnailUrl}
                            alt={post.title}
                            className="h-full w-full"
                            imageClassName="brightness-110 saturate-110"
                            referrerPolicy="no-referrer"
                          />
                        </button>
                        <button type="button" onClick={() => handleDeletePost(post.id)} title="Delete post" className="absolute right-2 top-2 z-20 rounded-lg bg-black/70 p-1.5 text-white transition-colors hover:bg-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                      <div className="space-y-2 p-4">
                        <div className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-amber-300">{(post.status || 'published').replace('_', ' ')}{post.moderationStatus === 'pending' ? ' · moderation pending' : ''}</div>
                        {post.moderationStatus === 'rejected' && post.moderationNote && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-[10px] text-red-300">Review feedback: {post.moderationNote}</p>}
                        <h3 className="font-serif text-base font-bold leading-tight">{post.title}</h3>
                        <p className="text-xs text-neutral-400 line-clamp-2">{post.description || post.tags.slice(0, 3).map(tag => `#${tag}`).join(' ') || 'No description added.'}</p>
                        <div className="grid grid-cols-2 gap-2 border-t border-neutral-800 pt-2 text-[10px] font-mono text-neutral-400">
                          <span className="truncate">{post.likes.length} Likes</span>
                          <span className="truncate">{post.saves.length} Saves</span>
                          <span className="truncate">{post.viewCount7d === null ? '—' : post.viewCount7d ?? 0} Views (7d)</span>
                          <span className="truncate">{new Date(post.createdAt).toLocaleDateString()}</span>
                        </div>
                        <div className="flex flex-wrap gap-2 border-t border-neutral-800 p-3">
                          <button type="button" onClick={() => editListing(post)} className="rounded-lg border border-neutral-700 px-3 py-1.5 text-[10px] font-semibold">Edit</button>
                          {(post.status === 'draft' || post.status === 'rejected' || post.status === 'paused' || post.status === 'archived') && <button type="button" onClick={() => void changeListingStatus(post, 'publish')} className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-[10px] font-semibold text-amber-300">Submit for review</button>}
                          {post.status === 'published' && <button type="button" onClick={() => void changeListingStatus(post, 'pause')} className="inline-flex items-center gap-1 rounded-lg border border-neutral-700 px-3 py-1.5 text-[10px] font-semibold"><Pause className="h-3 w-3" />Pause</button>}
                          {post.status === 'published' && <button type="button" onClick={() => void changeListingStatus(post, 'sold_out')} className="rounded-lg border border-neutral-700 px-3 py-1.5 text-[10px] font-semibold">Sold out</button>}
                          {post.status !== 'archived' && <button type="button" onClick={() => void changeListingStatus(post, 'archive')} className="inline-flex items-center gap-1 rounded-lg border border-neutral-700 px-3 py-1.5 text-[10px] font-semibold"><Archive className="h-3 w-3" />Archive</button>}
                          {post.status === 'sold_out' && <button type="button" onClick={() => void changeListingStatus(post, 'publish')} className="inline-flex items-center gap-1 rounded-lg border border-neutral-700 px-3 py-1.5 text-[10px] font-semibold"><RotateCcw className="h-3 w-3" />Relist</button>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeStudioTab === 'plans' && (
          <section className="space-y-4 pt-4">
            <div className="flex items-center justify-between pb-2">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <h2 className="text-xl font-serif font-bold">Get More Eyes on Your Atelier</h2>
                </div>
                <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>Choose a promotion tier. Every plan adds purchased credits and activates the full promotion benefits immediately after verified payment.</p>
              </div>
            </div>
            {currentUser.isPromoted && currentUser.promotionExpiresAt && (
              <div className={`rounded-xl border px-4 py-3 text-sm ${isDarkMode ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
                Promoted until {new Date(currentUser.promotionExpiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {promoPlans.map(plan => {
                const planKey = PROMOTION_PLAN_KEY_BY_ID[plan.id];
                const terms = planKey ? PROMOTION_PLANS[planKey] : null;
                const checkout = terms ? calculatePaystackCheckoutBreakdown(terms.amount) : null;
                return (
                  <div key={plan.id} className={`flex flex-col justify-between overflow-hidden rounded-2xl border p-6 transition-all ${isDarkMode ? 'border-neutral-800 bg-[#121316] hover:border-amber-500/50 shadow-md' : 'border-neutral-200 bg-white shadow-sm hover:border-amber-500/50'}`}>
                    <div>
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <span className="rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white" style={{ backgroundColor: plan.accentColor || '#d97706' }}>{plan.badgeLabel}</span>
                        <span className="flex items-center gap-1 text-xs text-neutral-400 font-mono"><Clock className="h-3 w-3 text-amber-500" />{terms ? `${terms.durationDays} days` : 'Unavailable'}</span>
                      </div>
                      <h3 className="mb-2 text-xl font-serif font-bold">{terms?.label ?? 'Promoted Seller Visibility'}</h3>
                      <ul className={`mb-4 space-y-2 text-xs leading-relaxed ${isDarkMode ? 'text-neutral-300' : 'text-neutral-600'}`}>
                        <li>• Your listings receive more frequent marketplace discovery.</li>
                        <li>• Your merchant profile appears in the promoted-sellers rail.</li>
                        <li>• A “Promoted” badge appears on your listings and profile.</li>
                        <li>• Share 24-hour photo and video stories.</li>
                        <li>• Publish up to 10 seller collections.</li>
                        <li>• Receive <strong className="text-amber-300">{terms?.credits.toLocaleString()} purchased credits</strong> for listings, collections, stories, and boosts.</li>
                      </ul>
                    </div>

                    <div className="border-t border-neutral-800/80 pt-4">
                      {checkout && (
                        <p className="mb-2 text-[10px] text-neutral-400">
                          ₦{(terms!.amount / 100).toLocaleString('en-NG')} plan + ₦{(checkout.feeKobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })} Paystack fee
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void startPaystackPayment(plan.id)}
                        disabled={Boolean(paymentLoadingPlan) || !terms}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:cursor-wait disabled:opacity-60"
                      >
                        {paymentLoadingPlan === plan.id ? 'Opening secure checkout…' : terms ? `Pay securely — ₦${checkout ? (checkout.chargeAmountKobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 }) : (terms.amount / 100).toLocaleString('en-NG')}` : 'Unavailable'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <AnimatePresence>
              {paymentStatus && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  role={paymentStatusType === 'error' ? 'alert' : 'status'}
                  className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                    paymentStatusType === 'success'
                      ? isDarkMode ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : paymentStatusType === 'error'
                        ? isDarkMode ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-red-300 bg-red-50 text-red-800'
                        : isDarkMode ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  <span>{paymentStatus}</span>
                  {promotionVerificationReference && (
                    <button
                      type="button"
                      onClick={() => void verifyPromotionPayment(promotionVerificationReference)}
                      disabled={promotionVerificationLoading}
                      className="rounded-lg border border-current/30 px-3 py-2 text-xs font-bold disabled:opacity-50"
                    >
                      {promotionVerificationLoading ? 'Checking…' : 'Check payment again'}
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
            {currentUser.isPromoted && (
              <div className={`mt-6 rounded-2xl border p-5 ${isDarkMode ? 'border-amber-500/25 bg-amber-500/[0.05]' : 'border-amber-300 bg-amber-50'}`}>
                <h3 className="font-serif text-xl font-bold">Promotion targeting</h3>
                <p className="mt-1 text-xs text-neutral-500">Choose who should see your featured profile and project placements.</p>
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <label className="text-xs font-semibold">Locations
                    <input value={promotionLocations} onChange={event => setPromotionLocations(event.target.value)} placeholder="Aba, Lagos, Abuja" className="mt-2 w-full rounded-xl border border-neutral-700 bg-transparent px-3 py-3 text-sm outline-none focus:border-amber-400" />
                  </label>
                  <label className="text-xs font-semibold">Fashion categories
                    <input value={promotionCategories} onChange={event => setPromotionCategories(event.target.value)} placeholder="Suits, Agbada, Wedding" className="mt-2 w-full rounded-xl border border-neutral-700 bg-transparent px-3 py-3 text-sm outline-none focus:border-amber-400" />
                  </label>
                  <fieldset>
                    <legend className="text-xs font-semibold">Audience</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(['Men', 'Women', 'Children'] as const).map(audience => (
                        <button key={audience} type="button" onClick={() => setPromotionAudiences(current => current.includes(audience) ? current.filter(value => value !== audience) : [...current, audience])} className={`rounded-full border px-3 py-2 text-xs font-semibold ${promotionAudiences.includes(audience) ? 'border-amber-400 bg-amber-400 text-neutral-950' : 'border-neutral-700 text-neutral-400'}`}>{audience}</button>
                      ))}
                    </div>
                  </fieldset>
                  <label className="text-xs font-semibold">Campaign objective
                    <select value={promotionObjective} onChange={event => setPromotionObjective(event.target.value as typeof promotionObjective)} className="mt-2 w-full rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-3 text-sm outline-none focus:border-amber-400">
                      <option>Profile visits</option>
                      <option>Project views</option>
                      <option>Enquiries</option>
                    </select>
                  </label>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => void savePromotionTargeting()} className="rounded-xl bg-amber-400 px-5 py-3 text-xs font-bold text-neutral-950 hover:bg-amber-300">Save targeting</button>
                  {targetingStatus && <span className="text-xs text-neutral-400">{targetingStatus}</span>}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
