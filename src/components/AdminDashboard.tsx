import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Shield, Users, UserPlus, UserX, Ban, CheckCircle2, MessageSquare, Send, Edit3, Save, Phone, Clock, DollarSign, Bot, Scissors, Trash2, Search, X, Flag, Activity, Database, Cloud, Gauge, Camera, LoaderCircle, Coins } from 'lucide-react';
import { User, ClothPost, AdminActivityLogFilters, AdminActivityLogPage, AdminPromoPlan, BroadcastMessage, ListingReport, MarketplaceAbuseFlag, MarketplaceStyleReferencePage } from '../types';
import { storageService } from '../services/storage';
import { api } from '../services/api';
import { buildWhatsAppUrl } from '../utils/whatsapp';
import { buildPostShareUrl } from '../utils/profile';
import { safeCustomerErrorMessage } from '../utils/customerMessages';
import { MAX_IMAGE_UPLOAD_BYTES } from '../utils/mediaLimits';
import {
  ADMIN_ACTIVITY_CATEGORIES,
  describeAdminActivity,
  formatAdminActivityTime,
  getAdminActivityDateRange,
  sanitizeActivitySearch,
  type AdminActivityCategory,
  type AdminActivityPeriod,
} from '../utils/adminActivityLog';
import { calculatePaystackCheckoutBreakdown, PROMOTION_PLANS } from '../utils/monetization';

const LUMINA_WELCOME = "Hi? I’m Lumina ✨ What will you want me to help you with today, boss? 😂";
type ProviderTelemetry = Awaited<ReturnType<typeof api.getProviderTelemetry>>;

const normalizeAiMessages = (value: unknown): Array<{ role: 'admin' | 'assistant'; text: string }> => {
  if (!Array.isArray(value)) return [];
  return value
    .filter((message): message is { role?: unknown; text?: unknown } => Boolean(message) && typeof message === 'object')
    .map(message => ({
      role: message.role === 'admin' ? 'admin' as const : 'assistant' as const,
      text: typeof message.text === 'string' ? message.text : '',
    }))
    .filter(message => message.text.length > 0)
    .slice(-50);
};

const isMerchantActivityRole = (role?: string) => role === 'tailor' || role === 'fabric_seller';
const activityContactUrl = (phone?: string, name?: string) => phone
  ? buildWhatsAppUrl(phone, `Hello ${name || 'there'}, I am following up from FABSATTIRE.`)
  : null;

const LuminaTypingText: React.FC<{ text?: string }> = ({ text = '' }) => {
  const [visibleText, setVisibleText] = useState('');

  useEffect(() => {
    let index = 0;
    setVisibleText('');
    const interval = window.setInterval(() => {
      index += Math.max(1, Math.ceil(text.length / 180));
      setVisibleText(text.slice(0, index));
      if (index >= text.length) window.clearInterval(interval);
    }, 12);
    return () => window.clearInterval(interval);
  }, [text]);

  return <span className={visibleText.length < text.length ? 'typing-caret' : undefined}>{visibleText}</span>;
};

interface AdminDashboardProps {
  currentUser: User;
  users: User[];
  posts: ClothPost[];
  promoPlans: AdminPromoPlan[];
  broadcasts: BroadcastMessage[];
  isDarkMode: boolean;
  onOpenSeller: (seller: User) => void;
  onNavigate: (view: string) => void;
  onCloseLumina: () => void;
  isLuminaPage?: boolean;
  initialTab?: 'sellers' | 'posts' | 'style_references' | 'moderation' | 'reports' | 'abuse' | 'activity' | 'promo_plans' | 'credits' | 'broadcast' | 'admins' | 'ai';
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  users: usersProp,
  posts: postsProp,
  promoPlans,
  broadcasts,
  isDarkMode,
  onOpenSeller,
  onNavigate,
  onCloseLumina,
  isLuminaPage = false,
  initialTab = 'sellers',
}) => {
  const users = Array.isArray(usersProp) ? usersProp : [];
  const posts = Array.isArray(postsProp) ? postsProp : [];
  const safePromoPlans = useMemo(() => Array.isArray(promoPlans) ? promoPlans : [], [promoPlans]);
  const safeBroadcasts = useMemo(() => Array.isArray(broadcasts) ? broadcasts : [], [broadcasts]);
  const isSuperAdmin = currentUser.isSuperAdmin === true;

  // Sub-admin management state
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminStatus, setAdminStatus] = useState<string | null>(null);
  const [adminMarketplacePosts, setAdminMarketplacePosts] = useState<ClothPost[]>([]);
  const [adminMarketplaceLoading, setAdminMarketplaceLoading] = useState(false);
  const [adminMarketplaceStatus, setAdminMarketplaceStatus] = useState<string | null>(null);
  const [featuredDurations, setFeaturedDurations] = useState<Record<string, 7 | 14 | 30 | 90>>({});
  const [deletedSellerIds, setDeletedSellerIds] = useState<string[]>([]);
  const [sellerSearch, setSellerSearch] = useState('');
  const [visibleSellerCount, setVisibleSellerCount] = useState(10);

  // Broadcast message state
  const [broadcastTarget, setBroadcastTarget] = useState<'all' | 'sellers' | 'buyers'>('all');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastSentMsg, setBroadcastSentMsg] = useState<string | null>(null);

  // Promotion Template Cards state
  const [editablePlans, setEditablePlans] = useState<AdminPromoPlan[]>(safePromoPlans);
  const [planSaveStatus, setPlanSaveStatus] = useState<string | null>(null);

  // Admin workspace tab state.
  const [activeTab, setActiveTab] = useState<'sellers' | 'posts' | 'style_references' | 'moderation' | 'reports' | 'abuse' | 'activity' | 'promo_plans' | 'credits' | 'broadcast' | 'admins' | 'ai'>(initialTab);
  const [creditConfig, setCreditConfig] = useState<Awaited<ReturnType<typeof api.getMerchantCreditAdminConfig>> | null>(null);
  const [creditConfigLoading, setCreditConfigLoading] = useState(false);
  const [creditConfigStatus, setCreditConfigStatus] = useState<string | null>(null);
  const [bonusGrant, setBonusGrant] = useState({ userId: '', credits: '50', reason: '', expiresAt: '' });
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiActionId, setAiActionId] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessages, setAiMessages] = useState<Array<{ role: 'admin' | 'assistant'; text: string }>>([{ role: 'assistant', text: LUMINA_WELCOME }]);
  const [aiResults, setAiResults] = useState<User[]>([]);
  const [aiListingResults, setAiListingResults] = useState<ClothPost[]>([]);
  const [aiMetrics, setAiMetrics] = useState<Record<string, number> | null>(null);
  const [aiContextTargetId, setAiContextTargetId] = useState<string | null>(null);
  const [aiMemories, setAiMemories] = useState<string[]>([]);
  const [moderationListings, setModerationListings] = useState<ClothPost[]>([]);
  const [moderationStatus, setModerationStatus] = useState<string | null>(null);
  const [listingReports, setListingReports] = useState<ListingReport[]>([]);
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const [abuseFlags, setAbuseFlags] = useState<MarketplaceAbuseFlag[]>([]);
  const [abuseQueueStatus, setAbuseQueueStatus] = useState<string | null>(null);
  const [isClosingLumina, setIsClosingLumina] = useState(false);
  const [providerTelemetry, setProviderTelemetry] = useState<ProviderTelemetry | null>(null);
  const [providerTelemetryError, setProviderTelemetryError] = useState<string | null>(null);
  const [adminStyleReferencePage, setAdminStyleReferencePage] = useState<MarketplaceStyleReferencePage | null>(null);
  const [adminStyleReferencesLoading, setAdminStyleReferencesLoading] = useState(false);
  const [adminStyleReferencesLoadingMore, setAdminStyleReferencesLoadingMore] = useState(false);
  const [adminStyleReferencesUploading, setAdminStyleReferencesUploading] = useState(false);
  const [adminStyleReferencesProgress, setAdminStyleReferencesProgress] = useState(0);
  const [adminStyleReferenceFiles, setAdminStyleReferenceFiles] = useState<File[]>([]);
  const [adminStyleReferenceStatus, setAdminStyleReferenceStatus] = useState<string | null>(null);
  const [adminStyleReferenceDeletingId, setAdminStyleReferenceDeletingId] = useState<string | null>(null);
  const [activityPage, setActivityPage] = useState<AdminActivityLogPage | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityLoadingMore, setActivityLoadingMore] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityDeleteStatus, setActivityDeleteStatus] = useState<string | null>(null);
  const [activityDeleting, setActivityDeleting] = useState(false);
  const [selectedActivityIds, setSelectedActivityIds] = useState<string[]>([]);
  const [activitySearchDraft, setActivitySearchDraft] = useState('');
  const [activityCategoryDraft, setActivityCategoryDraft] = useState<AdminActivityCategory>('all');
  const [activityFiltersDirty, setActivityFiltersDirty] = useState(false);
  const [activityPeriod, setActivityPeriod] = useState<AdminActivityPeriod>('30d');
  const [activityMonth, setActivityMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [activityFrom, setActivityFrom] = useState('');
  const [activityThrough, setActivityThrough] = useState('');
  const [activityFilters, setActivityFilters] = useState<AdminActivityLogFilters>(() => ({
    ...getAdminActivityDateRange('30d'),
    search: '',
    category: 'all',
  }));

  const closeLumina = () => {
    if (isClosingLumina) return;
    setIsClosingLumina(true);
    window.setTimeout(onCloseLumina, 280);
  };

  useEffect(() => {
    setEditablePlans(safePromoPlans);
  }, [safePromoPlans]);

  useEffect(() => {
    if (isLuminaPage) return;
    let active = true;
    const loadTelemetry = async () => {
      try {
        const telemetry = await api.getProviderTelemetry();
        if (active) {
          setProviderTelemetry(telemetry);
          setProviderTelemetryError(null);
        }
      } catch (error) {
        if (active) setProviderTelemetryError(safeCustomerErrorMessage(error, 'Provider usage is temporarily unavailable.'));
      }
    };
    void loadTelemetry();
    const interval = window.setInterval(loadTelemetry, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [isLuminaPage]);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (activeTab !== 'credits' || !isSuperAdmin) return;
    let active = true;
    setCreditConfigLoading(true);
    setCreditConfigStatus(null);
    void api.getMerchantCreditAdminConfig()
      .then(config => { if (active) setCreditConfig(config); })
      .catch(error => {
        if (active) setCreditConfigStatus(safeCustomerErrorMessage(error, 'Credit configuration could not be loaded.'));
      })
      .finally(() => { if (active) setCreditConfigLoading(false); });
    return () => { active = false; };
  }, [activeTab, isSuperAdmin]);

  useEffect(() => {
    if (activeTab !== 'style_references') return;
    let active = true;
    setAdminStyleReferencesLoading(true);
    setAdminStyleReferenceStatus(null);
    void api.getMarketplaceStyleReferences()
      .then(page => { if (active) setAdminStyleReferencePage(page); })
      .catch(error => {
        if (active) setAdminStyleReferenceStatus(safeCustomerErrorMessage(error, 'Style references could not be loaded.'));
      })
      .finally(() => { if (active) setAdminStyleReferencesLoading(false); });
    return () => { active = false; };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'activity') return;
    let active = true;
    setActivityLoading(true);
    setActivityError(null);
    setActivityPage(null);
    setSelectedActivityIds([]);
    void api.getAdminActivityLog(50, undefined, activityFilters)
      .then(page => { if (active) setActivityPage(page); })
      .catch(error => {
        if (active) setActivityError(safeCustomerErrorMessage(error, 'The activity log could not be loaded.'));
      })
      .finally(() => { if (active) setActivityLoading(false); });
    return () => { active = false; };
  }, [activeTab, activityFilters]);

  const loadMoreActivity = async () => {
    if (!activityPage?.nextCursor || activityLoadingMore) return;
    setActivityLoadingMore(true);
    setActivityError(null);
    try {
      const nextPage = await api.getAdminActivityLog(50, activityPage.nextCursor, activityFilters);
      setActivityPage(current => current
        ? { ...nextPage, items: [...current.items, ...nextPage.items] }
        : nextPage);
    } catch (error) {
      setActivityError(safeCustomerErrorMessage(error, 'More activity could not be loaded.'));
    } finally {
      setActivityLoadingMore(false);
    }
  };

  const applyActivityFilters = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const range = getAdminActivityDateRange(activityPeriod, {
        month: activityMonth,
        from: activityFrom,
        through: activityThrough,
      });
      setActivityError(null);
      setActivityDeleteStatus(null);
      setSelectedActivityIds([]);
      setActivityFiltersDirty(false);
      setActivityFilters({
        ...range,
        search: sanitizeActivitySearch(activitySearchDraft),
        category: activityCategoryDraft,
      });
    } catch (error) {
      setActivityError(error instanceof Error ? error.message : 'Choose a valid activity date range.');
    }
  };

  const reloadActivityLog = async () => {
    const page = await api.getAdminActivityLog(50, undefined, activityFilters);
    setActivityPage(page);
    setSelectedActivityIds([]);
  };

  const selectLoadedActivity = () => {
    const ids = Array.from(new Set([
      ...selectedActivityIds,
      ...(activityPage?.items.map(entry => entry.id) || []),
    ]));
    if (ids.length > 500) {
      setActivityError('Select no more than 500 activity records per deletion.');
      return;
    }
    setActivityError(null);
    setSelectedActivityIds(ids);
  };

  const deleteSelectedActivity = async () => {
    if (!isSuperAdmin || !selectedActivityIds.length || activityDeleting) return;
    if (!window.confirm(`Permanently delete ${selectedActivityIds.length} selected activity record${selectedActivityIds.length === 1 ? '' : 's'}? This cannot be undone.`)) return;

    setActivityDeleting(true);
    setActivityError(null);
    setActivityDeleteStatus(null);
    try {
      const result = await api.deleteAdminActivityLog({ ids: selectedActivityIds });
      setActivityDeleteStatus(`Deleted ${result.deletedCount} selected activity record${result.deletedCount === 1 ? '' : 's'}.`);
      try {
        await reloadActivityLog();
      } catch (error) {
        setActivityError(safeCustomerErrorMessage(error, 'The records were deleted, but the activity log could not be refreshed.'));
      }
    } catch (error) {
      setActivityError(safeCustomerErrorMessage(error, 'The selected activity records could not be deleted.'));
    } finally {
      setActivityDeleting(false);
    }
  };

  const deleteActivityDateRange = async () => {
    if (!isSuperAdmin || activityDeleting) return;
    const start = new Date(activityFilters.startAt);
    const end = new Date(activityFilters.endAt);
    const lastIncludedDay = new Date(end.getTime() - 1);
    const rangeLabel = `${start.toLocaleDateString()} to ${lastIncludedDay.toLocaleDateString()}`;
    if (!window.confirm(`Permanently delete every activity record in the selected date range (${rangeLabel})? This cannot be undone.`)) return;

    setActivityDeleting(true);
    setActivityError(null);
    setActivityDeleteStatus(null);
    try {
      const result = await api.deleteAdminActivityLog({
        startAt: activityFilters.startAt,
        endAt: activityFilters.endAt,
      });
      setActivityDeleteStatus(`Deleted ${result.deletedCount} activity record${result.deletedCount === 1 ? '' : 's'} from ${rangeLabel}.`);
      try {
        await reloadActivityLog();
      } catch (error) {
        setActivityError(safeCustomerErrorMessage(error, 'The records were deleted, but the activity log could not be refreshed.'));
      }
    } catch (error) {
      setActivityError(safeCustomerErrorMessage(error, 'Activity records in that date range could not be deleted.'));
    } finally {
      setActivityDeleting(false);
    }
  };

  const handleStyleReferenceFilesChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    if (files.length > 10) {
      setAdminStyleReferenceFiles([]);
      setAdminStyleReferenceStatus('Choose no more than 10 images in one batch.');
      return;
    }
    if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      setAdminStyleReferenceFiles([]);
      setAdminStyleReferenceStatus('Use JPEG, PNG, or WebP images.');
      return;
    }
    if (files.some(file => file.size > MAX_IMAGE_UPLOAD_BYTES)) {
      setAdminStyleReferenceFiles([]);
      setAdminStyleReferenceStatus('Each image must be 3 MB or smaller.');
      return;
    }
    setAdminStyleReferenceFiles(files);
    setAdminStyleReferenceStatus(null);
  };

  const uploadStyleReferences = async () => {
    if (!adminStyleReferenceFiles.length || adminStyleReferencesUploading) return;
    const batchSize = adminStyleReferenceFiles.length;
    setAdminStyleReferencesUploading(true);
    setAdminStyleReferencesProgress(0);
    setAdminStyleReferenceStatus(null);
    try {
      const uploaded = await api.uploadAdminStyleReferences(adminStyleReferenceFiles, setAdminStyleReferencesProgress);
      setAdminStyleReferenceFiles([]);
      try {
        const page = await api.getMarketplaceStyleReferences();
        setAdminStyleReferencePage(page);
        setAdminStyleReferenceStatus(`${uploaded.length} style reference${uploaded.length === 1 ? '' : 's'} published.`);
      } catch (error) {
        console.warn('Published style references could not be refreshed.', error);
        setAdminStyleReferencePage(current => current ? {
          ...current,
          items: [...uploaded, ...current.items].slice(0, 15),
          nextCursor: null,
          hasMore: false,
        } : null);
        setAdminStyleReferenceStatus(`${batchSize} images were published, but the list could not be refreshed.`);
      }
    } catch (error) {
      setAdminStyleReferenceStatus(safeCustomerErrorMessage(error, 'The style references could not be uploaded.'));
    } finally {
      setAdminStyleReferencesUploading(false);
    }
  };

  const loadMoreAdminStyleReferences = async () => {
    const cursor = adminStyleReferencePage?.nextCursor;
    if (!cursor || adminStyleReferencesLoadingMore) return;
    setAdminStyleReferencesLoadingMore(true);
    setAdminStyleReferenceStatus(null);
    try {
      const nextPage = await api.getMarketplaceStyleReferences(Number(cursor), 15);
      setAdminStyleReferencePage(current => current ? {
        items: [...current.items, ...nextPage.items.filter(item => !current.items.some(existing => existing.id === item.id))],
        nextCursor: nextPage.nextCursor,
        hasMore: nextPage.hasMore,
      } : nextPage);
    } catch (error) {
      setAdminStyleReferenceStatus(safeCustomerErrorMessage(error, 'More style references could not be loaded.'));
    } finally {
      setAdminStyleReferencesLoadingMore(false);
    }
  };

  const deleteStyleReference = async (referenceId: string) => {
    if (adminStyleReferenceDeletingId) return;
    if (!window.confirm('Remove this style reference from the marketplace?')) return;
    setAdminStyleReferenceDeletingId(referenceId);
    setAdminStyleReferenceStatus(null);
    try {
      await api.deleteMarketplaceStyleReference(referenceId);
      try {
        setAdminStyleReferencePage(await api.getMarketplaceStyleReferences());
        setAdminStyleReferenceStatus('Style reference removed.');
      } catch (refreshError) {
        console.warn('Removed style references could not be refreshed.', refreshError);
        setAdminStyleReferencePage(current => current ? {
          ...current,
          items: current.items.filter(reference => reference.id !== referenceId),
          nextCursor: null,
          hasMore: false,
        } : current);
        setAdminStyleReferenceStatus('Style reference removed, but the list could not be refreshed.');
      }
    } catch (error) {
      setAdminStyleReferenceStatus(safeCustomerErrorMessage(error, 'This style reference could not be removed.'));
    } finally {
      setAdminStyleReferenceDeletingId(null);
    }
  };

  useEffect(() => {
    if (!isSuperAdmin) return;
    try {
      const saved = window.localStorage.getItem(`atelier-admin-ai-chat:${currentUser.id}`);
      if (saved) {
        const parsed = JSON.parse(saved) as Array<{ role: 'admin' | 'assistant'; text: string }>;
        const messages = normalizeAiMessages(parsed);
        if (messages.length > 0) setAiMessages(messages);
      }
      const savedContext = window.localStorage.getItem(`atelier-admin-ai-context:${currentUser.id}`);
      if (savedContext) setAiContextTargetId(savedContext);
      const savedMemories = window.localStorage.getItem(`atelier-admin-ai-memory:${currentUser.id}`);
      if (savedMemories) {
        const parsed = JSON.parse(savedMemories) as unknown;
        if (Array.isArray(parsed)) setAiMemories(parsed.filter((value): value is string => typeof value === 'string' && value.trim().length > 0));
      }
    } catch (error) {
      console.warn('Admin AI local chat history could not be loaded.', error);
    }
  }, [currentUser.id, isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    if (aiContextTargetId) window.localStorage.setItem(`atelier-admin-ai-context:${currentUser.id}`, aiContextTargetId);
    else window.localStorage.removeItem(`atelier-admin-ai-context:${currentUser.id}`);
  }, [aiContextTargetId, currentUser.id, isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    try {
      window.localStorage.setItem(`atelier-admin-ai-chat:${currentUser.id}`, JSON.stringify(aiMessages.slice(-50)));
    } catch (error) {
      console.warn('Admin AI local chat history could not be saved.', error);
    }
  }, [aiMessages, currentUser.id, isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    try {
      window.localStorage.setItem(`atelier-admin-ai-memory:${currentUser.id}`, JSON.stringify(aiMemories));
    } catch (error) {
      console.warn('Admin AI local memory could not be saved.', error);
    }
  }, [aiMemories, currentUser.id, isSuperAdmin]);

  useEffect(() => {
    if (activeTab !== 'posts') return;
    let active = true;
    setAdminMarketplaceLoading(true);
    setAdminMarketplaceStatus(null);
    void api.getAdminMarketplacePosts()
      .then(items => { if (active) setAdminMarketplacePosts(items); })
      .catch((error: unknown) => {
        if (active) setAdminMarketplaceStatus(safeCustomerErrorMessage(error, "We couldn't load the marketplace catalog. Please try again."));
      })
      .finally(() => { if (active) setAdminMarketplaceLoading(false); });
    return () => { active = false; };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'moderation') return;
    void api.getListingsForModeration()
      .then(setModerationListings)
      .catch((error: unknown) => setModerationStatus(safeCustomerErrorMessage(error, "We couldn't load the moderation queue. Please try again.")));
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'abuse') return;
    setAbuseQueueStatus(null);
    void api.getMarketplaceAbuseFlags()
      .then(setAbuseFlags)
      .catch((error: unknown) => setAbuseQueueStatus(safeCustomerErrorMessage(error, "We couldn't load the activity queue. Please try again.")));
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'reports') return;
    void api.getListingReports()
      .then(setListingReports)
      .catch((error: unknown) => setReportStatus(safeCustomerErrorMessage(error, "We couldn't load reports. Please try again.")));
  }, [activeTab]);

  const moderateListing = async (listing: ClothPost, decision: 'approve' | 'reject') => {
    const reason = decision === 'reject' ? window.prompt('Optional feedback for the seller:') || '' : '';
    try {
      await api.moderateListing(listing.id, decision, reason);
      setModerationListings(current => current.filter(item => item.id !== listing.id));
      setModerationStatus(decision === 'approve' ? 'Listing approved and published.' : 'Listing rejected; the seller can edit and resubmit it.');
    } catch (error) {
      setModerationStatus(safeCustomerErrorMessage(error, "The moderation decision couldn't be saved. Please try again."));
    }
  };

  const resolveListingReport = async (report: ListingReport, status: 'reviewed' | 'dismissed') => {
    const reason = window.prompt('Enter the reason for this report decision (at least 5 characters):');
    if (reason === null) return;
    try {
      await api.updateListingReport(report.id, status, reason.trim());
      setListingReports(current => current.filter(item => item.id !== report.id));
      setReportStatus(status === 'reviewed' ? 'Report marked as reviewed.' : 'Report dismissed.');
    } catch (error) {
      setReportStatus(safeCustomerErrorMessage(error, "The report couldn't be updated. Please try again."));
    }
  };

  const updateAbuseFlag = async (flag: MarketplaceAbuseFlag, status: 'investigating' | 'resolved' | 'dismissed') => {
    const prompt = status === 'investigating'
      ? 'Add a note about the investigation (at least 5 characters):'
      : 'Explain the resolution or dismissal (at least 5 characters):';
    const reason = window.prompt(prompt);
    if (reason === null) return;
    try {
      await api.resolveMarketplaceAbuseFlag(flag.id, status, reason.trim());
      setAbuseFlags(current => current.filter(item => item.id !== flag.id));
      setAbuseQueueStatus(status === 'investigating' ? 'Signal marked for investigation.' : 'Signal review decision recorded.');
    } catch (error) {
      setAbuseQueueStatus(safeCustomerErrorMessage(error, "The activity report couldn't be updated. Please try again."));
    }
  };

  const runAdminAi = async () => {
    if (!isSuperAdmin || !aiPrompt.trim()) return;
    const prompt = aiPrompt.trim();
    const isAffirmative = /^(?:yes|yeah|yep|sure|confirm|confirmed|do it|go ahead|proceed|send it)$/i.test(prompt);
    const isNegative = /^(?:no|nope|cancel|stop|don't|do not)$/i.test(prompt);
    if (aiActionId && isAffirmative) {
      setAiPrompt('');
      await confirmAdminAi();
      return;
    }
    if (aiActionId && isNegative) {
      setAiPrompt('');
      setAiActionId(null);
      setAiReply('Cancelled. No action was taken.');
      setAiMessages(current => [...current, { role: 'admin' as const, text: prompt }, { role: 'assistant' as const, text: 'Cancelled. No action was taken.' }].slice(-50));
      return;
    }
    const memoryMatch = prompt.match(/^(?:remember|learn|note)\s+(?:that\s+)?(.+)$/i);
    if (memoryMatch?.[1]) {
      const learnedFact = memoryMatch[1].trim().replace(/[.]+$/, '');
      setAiMemories(current => current.includes(learnedFact) ? current : [...current, learnedFact]);
    }
    setAiMessages(current => [...current, { role: 'admin' as const, text: prompt }].slice(-50));
    setAiPrompt('');
    setAiBusy(true);
    setAiReply(null);
    setAiActionId(null);
    setAiResults([]);
    setAiListingResults([]);
    setAiMetrics(null);
    try {
      const isAdminAction = /\b(?:block|warn|promote|broadcast|approve|reject|pause|archive|whatsapp|contact|message)\b/i.test(prompt);
      const result = await (!isAdminAction
        ? (() => api.assistantCommand(prompt).then(live => ({
          kind: live.kind,
          message: typeof live.message === 'string' && live.message.trim() ? live.message : 'I could not produce a live answer.',
          results: (Array.isArray(live.results) ? live.results : []).map(id => users.find(user => user.id === id)).filter((user): user is User => Boolean(user)),
          metrics: Array.isArray(live.metrics)
            ? live.metrics.reduce((values, metric) => {
              if (metric && typeof metric.label === 'string' && Number.isFinite(metric.value)) {
                values[metric.label] = metric.value;
              }
              return values;
            }, {} as Record<string, number>)
            : undefined,
          target: typeof live.targetId === 'string' ? users.find(user => user.id === live.targetId) : undefined,
          suggestions: live.suggestions,
        })))()
        : api.adminAiCommand(
          prompt,
          aiContextTargetId || undefined,
          aiMessages,
          aiMemories,
        ));
      const responseMessage = typeof result.message === 'string' && result.message.trim()
        ? result.message
        : 'I could not produce a response. Please try that again.';
      setAiReply(responseMessage);
      setAiActionId(result.actionId || null);
      setAiResults(result.results || []);
      setAiListingResults(result.listingResults || []);
      setAiMetrics(result.metrics || null);
      setAiMessages(current => [...current, { role: 'assistant' as const, text: responseMessage }].slice(-50));
      if (result.navigationView) onNavigate(result.navigationView);
      if (result.results?.length === 1 && /\b(open|profile|find|search|show|lookup|locate|go to|navigate to|take me to)\b/i.test(prompt)) {
        onOpenSeller(result.results[0]);
      }
      if (result.target) onOpenSeller(result.target);
      if (result.results?.length === 1) setAiContextTargetId(result.results[0].id);
    } catch (error) {
      const message = safeCustomerErrorMessage(error, 'The admin operator could not process that instruction.');
      setAiReply(message);
      setAiMessages(current => [...current, { role: 'assistant' as const, text: message }].slice(-50));
    } finally {
      setAiBusy(false);
    }
  };

  const useAccountForLumina = async (seller: User) => {
    const handle = seller.handle.replace(/^@/, '');
    const contextMessage = `Use this account: ${seller.name} (@${handle}). My next questions are about this particular seller.`;
    const prompt = `Tell me the important current information about ${seller.name} (@${handle}), including their role, location, listings, published listings, likes, and ratings.`;
    const nextMessages = [...aiMessages, { role: 'admin' as const, text: contextMessage }].slice(-50);
    setAiContextTargetId(seller.id);
    window.localStorage.setItem(`atelier-admin-ai-context:${currentUser.id}`, seller.id);
    setAiMessages(nextMessages);
    setAiPrompt('');
    setAiBusy(true);
    setAiReply(null);
    setAiActionId(null);
    setAiResults([]);
    setAiListingResults([]);
    setAiMetrics(null);
    try {
      const result = await api.adminAiCommand(prompt, seller.id, nextMessages, aiMemories);
      setAiReply(result.message);
      setAiActionId(result.actionId || null);
      setAiResults(result.results || []);
      setAiListingResults(result.listingResults || []);
      setAiMetrics(result.metrics || null);
      setAiMessages(current => [...current, { role: 'assistant' as const, text: result.message }].slice(-50));
    } catch (error) {
      const message = safeCustomerErrorMessage(error, 'Lumina could not load that seller’s information.');
      setAiReply(message);
      setAiMessages(current => [...current, { role: 'assistant' as const, text: message }].slice(-50));
    } finally {
      setAiBusy(false);
    }
  };

  const confirmAdminAi = async () => {
    if (!aiActionId) return;
    setAiBusy(true);
    try {
      const result = await api.adminAiConfirm(aiActionId);
      setAiReply(result.message);
      setAiActionId(null);
      setAiMessages(current => [...current, { role: 'assistant' as const, text: result.message }].slice(-50));
      if (result.target) {
        const url = buildWhatsAppUrl(
          result.target.whatsappNumber || result.target.phone,
          result.whatsappMessage || `Hello ${result.target.name}, I’m contacting you from Fabsattire.`,
        );
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      const message = safeCustomerErrorMessage(error, 'The approved admin action could not be completed.');
      setAiReply(message);
      setAiMessages(current => [...current, { role: 'assistant' as const, text: message }].slice(-50));
    } finally {
      setAiBusy(false);
    }
  };

  // Filtered lists
  const uniqueUsers = Array.from(new Map(users.map(user => [user.id, user])).values());
  const moderatableUsers = uniqueUsers.filter(u => (u.role === 'tailor' || u.role === 'fabric_seller') && !deletedSellerIds.includes(u.id));
  const sellerSearchTerm = sellerSearch.trim().toLowerCase();
  const filteredModeratableUsers = sellerSearchTerm
    ? moderatableUsers.filter(user => [
        user.name,
        user.shopName,
        user.handle,
        user.email,
        user.role.replace('_', ' '),
        user.location?.city,
        user.location?.state,
        user.location?.country,
        user.phone,
        user.whatsappNumber,
        user.bio,
      ].some(value => value?.toLowerCase().includes(sellerSearchTerm)))
    : moderatableUsers;
  const visibleModeratableUsers = filteredModeratableUsers.slice(0, visibleSellerCount);
  const tailors = uniqueUsers.filter(u => u.role === 'tailor');
  const fabricSellers = uniqueUsers.filter(u => u.role === 'fabric_seller');
  const customers = uniqueUsers.filter(u => u.role === 'buyer');
  const adminUsers = uniqueUsers.filter(u => u.role === 'admin');

  // Handle Add Admin
  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminStatus(null);
    if (!newAdminEmail.trim() || !newAdminEmail.includes('@')) {
      setAdminStatus('Please enter a valid email address.');
      return;
    }
    try {
      const added = await api.addAdmin(newAdminEmail.trim().toLowerCase());
      const newAdmin = {
        ...added,
        followers: added.followers || [],
        isPromoted: added.isPromoted || false,
        isBlocked: added.isBlocked || false,
        createdAt: added.createdAt || new Date().toISOString(),
        role: 'admin',
      } as User;
      const existingUsers = storageService.getUsers();
      storageService.saveUsers([...existingUsers.filter(user => user.id !== newAdmin.id), newAdmin]);
      storageService.setCurrentUser(currentUser);
      setAdminStatus(`${added.email || newAdminEmail} is now an administrator.`);
      setNewAdminEmail('');
    } catch (error) {
      setAdminStatus(safeCustomerErrorMessage(error, "Administrator access couldn't be granted. Please try again."));
    }
  };

  // Handle Delete Sub-Admin
  const handleDeleteAdmin = (adminId: string) => {
    if (!isSuperAdmin) {
      alert('Only the Firebase administrator can remove administrators.');
      return;
    }
    if (confirm('Are you sure you want to remove this administrator?')) {
      void api.removeAdmin(adminId)
        .then(() => {
          const res = storageService.deleteSecondaryAdmin(adminId, currentUser);
          setAdminStatus(safeCustomerErrorMessage(new Error(res.message), 'The administrator account was updated.'));
        })
        .catch((error: unknown) => setAdminStatus(safeCustomerErrorMessage(error, "Administrator access couldn't be removed. Please try again.")));
    }
  };

  const handleToggleAdminBlock = async (admin: User) => {
    if (!isSuperAdmin || admin.isSuperAdmin) return;
    const blocked = !admin.isBlocked;
    const reason = window.prompt(`Reason for ${blocked ? 'blocking' : 'unblocking'} ${admin.name || admin.email}:`)?.trim();
    if (!reason || reason.length < 5) return;
    try {
      await api.setUserBlocked(admin.id, blocked, reason);
      storageService.updateUser(admin.id, { isBlocked: blocked });
      setAdminStatus(`${admin.name || admin.email} has been ${blocked ? 'blocked' : 'unblocked'}.`);
    } catch (error) {
      setAdminStatus(safeCustomerErrorMessage(error, "Administrator access couldn't be updated. Please try again."));
    }
  };

  // Toggle Promote Tailor
  const handleTogglePromote = async (tailor: User) => {
    const updated = !tailor.isPromoted;
    setAdminStatus(null);
    storageService.updateUser(tailor.id, { isPromoted: updated });

    try {
      await api.updateUserProfile(tailor.id, { isPromoted: updated });
      setAdminStatus(`${tailor.shopName || tailor.name} is now ${updated ? 'promoted' : 'no longer promoted'}.`);
    } catch (error) {
      storageService.updateUser(tailor.id, { isPromoted: !updated });
      console.error('Profile sync failed while updating promotion state', error);
      setAdminStatus(safeCustomerErrorMessage(error, "The promotion status couldn't be updated. Please try again."));
    }
  };

  // Toggle Block Tailor
  const handleToggleBlock = async (tailor: User) => {
    const updated = !tailor.isBlocked;
    const reason = window.prompt(`Reason for ${updated ? 'blocking' : 'unblocking'} ${tailor.name}:`)?.trim();
    if (!reason || reason.length < 5) return;
    storageService.updateUser(tailor.id, { isBlocked: updated });
    try {
      await api.setUserBlocked(tailor.id, updated, reason);
      setAdminStatus(`${tailor.name} has been ${updated ? 'blocked' : 'unblocked'}.`);
    } catch (error) {
      storageService.updateUser(tailor.id, { isBlocked: !updated });
      setAdminStatus(safeCustomerErrorMessage(error, "The account restriction couldn't be updated. Please try again."));
    }
  };

  const handleDeleteSeller = async (tailor: User) => {
    if (!window.confirm(`Permanently delete ${tailor.shopName || tailor.name}, their posts, messages, profile, and Firebase account? This cannot be undone.`)) return;
    try {
      await api.deleteSeller(tailor.id);
      storageService.deleteUser(tailor.id);
      setDeletedSellerIds(ids => [...ids, tailor.id]);
      setAdminStatus(`${tailor.shopName || tailor.name} and all linked account data were permanently deleted.`);
    } catch (error) {
      setAdminStatus(safeCustomerErrorMessage(error, "The seller account couldn't be deleted. Please try again."));
    }
  };

  // Warn User
  const handleWarnUser = async (tailor: User) => {
    const defaultMessage = tailor.warningNote || 'Please review the platform rules and avoid misuse of the marketplace.';
    const draft = window.prompt(
      `Send a warning note to ${tailor.name} (${tailor.email}):`,
      defaultMessage
    );

    if (draft === null) return;

    const warningNote = draft.trim().slice(0, 500) || 'Please review the platform rules and avoid misuse of the marketplace.';
    try {
      await api.updateUserProfile(tailor.id, { isWarned: true, warningNote });
      storageService.warnUser(tailor.id, warningNote);
      setAdminStatus(`Warning sent to ${tailor.name}.`);
    } catch (error) {
      setAdminStatus(safeCustomerErrorMessage(error, "The warning couldn't be sent. Please try again."));
    }
  };

  // Send Broadcast
  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;

    storageService.sendBroadcast({
      sender: isSuperAdmin ? 'Super Administrator' : `${currentUser.name} (Admin)`,
      target: broadcastTarget,
      title: broadcastTitle.trim(),
      body: broadcastBody.trim()
    });

    try {
      await api.sendBroadcast({
        sender: isSuperAdmin ? 'Super Administrator' : `${currentUser.name} (Admin)`,
        target: broadcastTarget,
        title: broadcastTitle.trim(),
        body: broadcastBody.trim(),
      });
    } catch (error) {
      setBroadcastSentMsg(safeCustomerErrorMessage(error, "The announcement couldn't be sent. Please try again."));
      return;
    }

    setBroadcastSentMsg(`Notification sent successfully to ${broadcastTarget.toUpperCase()}!`);
    setBroadcastTitle('');
    setBroadcastBody('');
    setTimeout(() => setBroadcastSentMsg(null), 4000);
  };

  // Update Plan field in memory
  const handlePlanChange = (index: number, field: keyof AdminPromoPlan, value: any) => {
    const updated = [...editablePlans];
    updated[index] = { ...updated[index], [field]: value };
    setEditablePlans(updated);
  };

  // Save all 3 Promo Plan templates
  const handleSavePromoPlans = async () => {
    storageService.savePromoPlans(editablePlans);
    try {
      const savedPlans = await api.savePromoPlans(editablePlans);
      storageService.savePromoPlans(savedPlans);
      window.dispatchEvent(new CustomEvent('atelier_plans_updated'));
      setPlanSaveStatus('Promotion templates saved and updated live across all seller dashboards.');
    } catch (error) {
      setPlanSaveStatus(safeCustomerErrorMessage(error, "The promotion plans couldn't be saved. Please try again."));
    }
    setTimeout(() => setPlanSaveStatus(null), 4000);
  };

  const handleSaveCreditConfig = async () => {
    if (!creditConfig) return;
    setCreditConfigStatus('Saving merchant credit configuration…');
    try {
      await Promise.all([
        api.saveMerchantCreditPackages(creditConfig.packages.map(item => ({
          packageKey: item.package_key,
          displayName: item.display_name,
          priceKobo: Number(item.price_kobo),
          credits: Number(item.credits),
          recommended: item.recommended,
          bestValue: item.best_value,
          active: item.active,
          sortOrder: Number(item.sort_order),
        }))),
        api.saveMerchantCreditActionCosts(creditConfig.costs.map(item => ({
          action: item.action,
          credits: Number(item.credits),
          active: item.active,
        }))),
      ]);
      setCreditConfigStatus('Credit packages and action costs saved.');
    } catch (error) {
      setCreditConfigStatus(safeCustomerErrorMessage(error, 'Credit configuration could not be saved.'));
    }
  };

  const handleGrantBonusCredits = async () => {
    const credits = Number(bonusGrant.credits);
    if (!bonusGrant.userId.trim() || !Number.isInteger(credits) || credits <= 0 || !bonusGrant.reason.trim() || !bonusGrant.expiresAt) {
      setCreditConfigStatus('Provide a merchant ID, positive credit amount, reason and expiry date.');
      return;
    }
    setCreditConfigStatus('Granting bonus credits…');
    try {
      await api.grantMerchantCreditBonus({
        userId: bonusGrant.userId.trim(),
        credits,
        reason: bonusGrant.reason.trim(),
        expiresAt: new Date(bonusGrant.expiresAt).toISOString(),
      });
      setCreditConfigStatus('Bonus credits granted and recorded in the audit ledger.');
      setBonusGrant({ userId: '', credits: '50', reason: '', expiresAt: '' });
      setCreditConfig(await api.getMerchantCreditAdminConfig());
    } catch (error) {
      setCreditConfigStatus(safeCustomerErrorMessage(error, 'Bonus credits could not be granted.'));
    }
  };

  // Delete Post as Admin
  const handleDeletePost = async (postId: string) => {
    if (!window.confirm('Delete this post from the marketplace as administrator?')) return;
    try {
      await api.deletePost(postId);
      storageService.deletePost(postId, currentUser.id, true);
      setAdminMarketplacePosts(current => current.filter(post => post.id !== postId));
      setAdminMarketplaceStatus('Post removed from the marketplace.');
    } catch (error) {
      setAdminMarketplaceStatus(safeCustomerErrorMessage(error, "The listing couldn't be deleted. Please try again."));
    }
  };

  const toggleFeaturedPost = async (post: ClothPost) => {
    const currentlyFeatured = Boolean(post.isFeatured && post.featuredUntil && Date.parse(post.featuredUntil) > Date.now());
    const durationDays = featuredDurations[post.id] || 14;
    try {
      await api.setMarketplaceListingFeatured(post.id, !currentlyFeatured, durationDays);
      const now = new Date();
      const featuredUntil = currentlyFeatured ? null : new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000).toISOString();
      setAdminMarketplacePosts(current => current.map(item => item.id === post.id
        ? { ...item, isFeatured: !currentlyFeatured, featuredAt: currentlyFeatured ? null : now.toISOString(), featuredUntil }
        : item));
      setAdminMarketplaceStatus(currentlyFeatured ? 'Listing removed from Featured.' : `Listing featured for ${durationDays} days.`);
    } catch (error) {
      setAdminMarketplaceStatus(safeCustomerErrorMessage(error, "The featured status couldn't be updated. Please try again."));
    }
  };

  const setAdminPostSuspended = async (post: ClothPost) => {
    const action = post.status === 'published' ? 'suspend' : 'restore';
    try {
      await api.setAdminListingStatus(post.id, action);
      setAdminMarketplacePosts(current => current.map(item => item.id === post.id
        ? { ...item, status: action === 'suspend' ? 'paused' : 'published', isFeatured: false, featuredAt: null, featuredUntil: null }
        : item));
      setAdminMarketplaceStatus(action === 'suspend' ? 'Listing suspended from public sections.' : 'Listing restored to the marketplace.');
    } catch (error) {
      setAdminMarketplaceStatus(safeCustomerErrorMessage(error, "The listing status couldn't be updated. Please try again."));
    }
  };

  const activityToday = new Date();
  const activityDateMax = `${activityToday.getFullYear()}-${String(activityToday.getMonth() + 1).padStart(2, '0')}-${String(activityToday.getDate()).padStart(2, '0')}`;
  const activityRetentionStart = new Date(activityToday.getTime() - 90 * 24 * 60 * 60 * 1000);
  const activityDateMin = `${activityRetentionStart.getFullYear()}-${String(activityRetentionStart.getMonth() + 1).padStart(2, '0')}-${String(activityRetentionStart.getDate()).padStart(2, '0')}`;
  const activityTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local timezone';

  return (
    <div className={`${isLuminaPage ? `fixed inset-0 z-[80] overflow-y-auto px-3 py-3 sm:p-6 ${isClosingLumina ? 'lumina-collapse' : 'lumina-expand'}` : 'relative z-10 w-full px-4 py-6 sm:px-6 lg:px-8'} space-y-8`}>
      {/* Admin Top Banner */}
      <div className={`${isLuminaPage ? 'hidden' : ''} p-6 rounded-3xl border transition-all ${
        isDarkMode
          ? 'bg-gradient-to-br from-amber-500/10 via-[#121316] to-[#0c0d10] border-amber-500/40 shadow-xl'
          : 'bg-gradient-to-br from-amber-50 via-white to-neutral-50 border-amber-300 shadow-sm'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-500 to-amber-300 text-neutral-950 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Shield className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-serif font-bold">Atelier Administration Portal</h1>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-neutral-950">
                  {isSuperAdmin ? 'Super Admin' : 'Sub-Admin'}
                </span>
              </div>
              <p className={`text-xs mt-0.5 font-mono ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Active Session: {currentUser.email}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs w-full sm:w-auto">
            <div className="px-3 py-1.5 rounded-xl bg-neutral-900/60 border border-neutral-800 font-mono text-left sm:text-center">
              <span className="text-amber-400 font-bold">{users.length}</span> Total Users
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-neutral-900/60 border border-neutral-800 font-mono text-left sm:text-center">
              <span className="text-emerald-400 font-bold">{tailors.length}</span> Tailors
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-neutral-900/60 border border-neutral-800 font-mono text-left sm:text-center">
              <span className="text-cyan-400 font-bold">{fabricSellers.length}</span> Fabric Sellers
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-neutral-900/60 border border-neutral-800 font-mono text-left sm:text-center">
              <span className="text-blue-400 font-bold">{customers.length}</span> Customers
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-neutral-900/60 border border-neutral-800 font-mono text-left sm:text-center">
              <span className="text-purple-400 font-bold">{posts.length}</span> Live Posts
            </div>
          </div>
        </div>
      </div>

      {!isLuminaPage && (
        <section className={`rounded-3xl border p-5 ${isDarkMode ? 'border-neutral-800 bg-neutral-950/60' : 'border-neutral-200 bg-white shadow-sm'}`}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold"><Activity className="h-4 w-4 text-amber-400" /> Provider usage and health</h2>
              <p className="mt-1 text-xs text-neutral-500">Refreshes every minute. Quotas are shown only when the provider exposes a verified value.</p>
            </div>
            {providerTelemetry?.updatedAt && <span className="text-[10px] text-neutral-500">Updated {new Date(providerTelemetry.updatedAt).toLocaleTimeString()}</span>}
          </div>
          {providerTelemetryError && <p className="mt-3 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300">{providerTelemetryError}</p>}
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {(['supabase', 'cloudinary', 'gemini'] as const).map(providerKey => {
              const provider = providerTelemetry?.providers[providerKey];
              const Icon = providerKey === 'supabase' ? Database : providerKey === 'cloudinary' ? Cloud : Gauge;
              const percent = provider?.usage?.percentUsed;
              return (
                <div key={providerKey} className={`rounded-2xl border p-4 ${isDarkMode ? 'border-neutral-800 bg-neutral-900/60' : 'border-neutral-200 bg-neutral-50'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-semibold"><Icon className="h-4 w-4 text-amber-400" /> {provider?.label || providerKey}</span>
                    <span className={`text-[10px] font-bold uppercase ${provider?.available ? 'text-emerald-400' : 'text-neutral-500'}`}>{provider?.available ? 'Verified' : 'Unavailable'}</span>
                  </div>
                  {provider?.usage ? (
                    <>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-800"><div className="h-full rounded-full bg-amber-400 transition-all" style={{ width: `${Math.min(percent || 0, 100)}%` }} /></div>
                      <p className="mt-2 text-xs text-neutral-300">{provider.usage.used.toLocaleString()} / {provider.usage.total.toLocaleString()} {provider.unit} · {provider.usage.remaining.toLocaleString()} remaining</p>
                    </>
                  ) : (
                    <>
                      <p className="mt-3 text-xs leading-relaxed text-neutral-500">{provider?.details || 'Waiting for provider telemetry.'}</p>
                      {providerKey === 'supabase' && provider?.measurements && provider.measurements.length > 0 && (
                        <div className="mt-3 max-h-44 overflow-y-auto pr-1">
                          <div className="grid grid-cols-2 gap-2">
                            {provider.measurements.map(measurement => (
                              <div key={measurement.label} className="rounded-lg border border-neutral-800/80 px-2.5 py-2">
                                <p className="truncate text-[10px] text-neutral-500">{measurement.label}</p>
                                <p className="mt-1 text-xs font-semibold text-neutral-200">{measurement.value.toLocaleString(undefined, { maximumFractionDigits: 2 })} <span className="font-normal text-neutral-500">{measurement.unit}</span></p>
                                <p className="mt-1 text-[9px] text-neutral-600">Plan limit unavailable</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {providerKey === 'supabase' && provider?.analytics && (
                        <div className="mt-3 max-h-36 space-y-2 overflow-y-auto pr-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">Live activity</p>
                          {provider.analytics.map(item => (
                            <div key={item.endpoint} className="rounded-lg border border-neutral-800/80 px-2.5 py-2">
                              <div className="flex items-center justify-between gap-3">
                                <span className="truncate text-[10px] text-neutral-400">{item.label}</span>
                                <span className={`shrink-0 text-[10px] font-bold uppercase ${item.available ? 'text-emerald-400' : 'text-neutral-500'}`}>
                                  {item.available ? 'Connected' : 'Unavailable'}
                                </span>
                              </div>
                              {item.available && item.data && typeof item.data === 'object' && !Array.isArray(item.data) && (
                                <div className="mt-2 grid grid-cols-2 gap-1">
                                  {Object.entries(item.data as Record<string, unknown>)
                                    .filter(([, value]) => typeof value === 'number' || typeof value === 'string')
                                    .slice(0, 6)
                                    .map(([key, value]) => <span key={key} className="truncate text-[10px] text-neutral-500">{key}: <strong className="text-neutral-300">{String(value)}</strong></span>)}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

        {/* Tab Navigation */}
        <div className={`${isLuminaPage ? 'hidden' : ''} flex flex-wrap gap-2 mt-6 pt-4 border-t border-amber-500/20 text-xs font-medium`}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('navigate_to_tab', { detail: { view: 'marketplace', openStoryComposer: true } }))}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-300 to-orange-500 text-neutral-950 font-bold shadow cursor-pointer"
          ><Camera className="mr-1.5 inline h-3.5 w-3.5" />Post a story</button>
          <button
            onClick={() => setActiveTab('sellers')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'sellers'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            Marketplace Users ({moderatableUsers.length})
          </button>

          <button
            onClick={() => setActiveTab('promo_plans')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'promo_plans'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            Promotion Plan Templates (3 Cards)
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('credits')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                activeTab === 'credits'
                  ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                  : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
              }`}
            >
              <span className="inline-flex items-center gap-1.5"><Coins className="h-3.5 w-3.5" /> Merchant credits</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('broadcast')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'broadcast'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            Broadcast Announcement
          </button>

          <button
            onClick={() => setActiveTab('posts')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'posts'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            Marketplace Posts ({posts.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'activity'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            <span className="inline-flex items-center gap-1.5"><Activity className="h-3.5 w-3.5" /> Activity log</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('style_references')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'style_references'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            <span className="inline-flex items-center gap-1.5"><Camera className="h-3.5 w-3.5" /> Style references</span>
          </button>

          <button
            onClick={() => setActiveTab('moderation')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'moderation'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            Listing review
          </button>

          <button
            onClick={() => setActiveTab('reports')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            <span className="inline-flex items-center gap-1.5"><Flag className="h-3.5 w-3.5" /> Listing reports</span>
          </button>

          <button
            onClick={() => setActiveTab('abuse')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'abuse'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            <span className="inline-flex items-center gap-1.5"><Shield className="h-3.5 w-3.5" /> Abuse signals</span>
          </button>

          <button
            onClick={() => setActiveTab('admins')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'admins'
                ? 'bg-amber-500 text-neutral-950 font-semibold shadow'
                : 'bg-neutral-800/40 text-neutral-400 hover:text-white'
            }`}
          >
            Admin Management ({adminUsers.length})
          </button>
        </div>

        {activeTab === 'ai' && isSuperAdmin && (
          <section className={`${isLuminaPage ? 'min-h-[calc(100vh-1.5rem)] rounded-[2rem] border' : '-mx-4 mt-4 min-h-[calc(100vh-7rem)] overflow-hidden rounded-none border-y sm:-mx-6 lg:-mx-8'} ${isDarkMode ? 'border-neutral-800 bg-[#0f1115]' : 'border-neutral-200 bg-white shadow-sm'}`}>
            <header className={`flex items-center justify-between gap-4 border-b px-5 py-5 sm:px-7 ${isDarkMode ? 'border-neutral-800' : 'border-neutral-200'}`}>
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-orange-500 text-neutral-950 shadow-lg shadow-amber-500/20"><Bot className="h-5 w-5" aria-hidden="true" /></div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-bold">Lumina</h2><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-300">Private admin companion</span></div>
                  <p className="mt-1 truncate text-xs text-neutral-500">Live site intelligence · {aiMemories.length} saved memories on this device</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {isLuminaPage && <button type="button" onClick={closeLumina} aria-label="Close Lumina" className="rounded-full border border-amber-500/30 p-2 text-amber-300 transition hover:bg-amber-500/10"><X className="h-4 w-4" /></button>}
                <button type="button" onClick={() => { setAiMemories([]); window.localStorage.removeItem(`atelier-admin-ai-memory:${currentUser.id}`); }} className="rounded-xl border border-neutral-700 px-3 py-2 text-[10px] font-bold text-neutral-400 transition hover:border-red-500/40 hover:text-red-300">Forget memory</button>
                <button type="button" onClick={() => { setAiMessages([{ role: 'assistant', text: LUMINA_WELCOME }]); setAiReply(null); setAiActionId(null); setAiResults([]); setAiListingResults([]); setAiMetrics(null); setAiContextTargetId(null); window.localStorage.setItem(`atelier-admin-ai-chat:${currentUser.id}`, JSON.stringify([{ role: 'assistant', text: LUMINA_WELCOME }])); }} className="rounded-xl border border-amber-500/30 px-3 py-2 text-[10px] font-bold text-amber-300 transition hover:bg-amber-500/10">Start new chat</button>
              </div>
            </header>
            <div className="min-h-[380px] max-h-[58vh] space-y-4 overflow-y-auto px-5 py-6 sm:px-8" aria-live="polite">
              {aiMessages.length === 0 && <p className="p-3 text-xs text-neutral-500">I’m ready. You can type naturally—even with small spelling mistakes. Try “seach tailro @fabs”.</p>}
              {aiMessages.map((message, index) => (
                <div key={`${index}-${message.text}`} className={`flex ${message.role === 'admin' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 ${index === aiMessages.length - 1 ? 'animate-[lumina-message-in_300ms_ease-out]' : ''} ${message.role === 'admin' ? 'rounded-br-md bg-amber-400 text-neutral-950' : isDarkMode ? 'rounded-bl-md bg-neutral-900 text-neutral-200' : 'rounded-bl-md bg-neutral-100 text-neutral-800'}`}>
                    <span className={`mb-1 block text-[9px] font-bold uppercase tracking-wider ${message.role === 'admin' ? 'text-neutral-700' : 'text-neutral-500'}`}>{message.role === 'admin' ? 'You' : 'Lumina'}</span>
                    <p className="whitespace-pre-wrap">{message.role === 'assistant' ? <LuminaTypingText text={message.text} /> : message.text}</p>
                  </div>
                </div>
              ))}
              {aiBusy && (
                <div className="flex justify-start" aria-live="polite" aria-label="Lumina is typing">
                  <div className={`rounded-2xl rounded-bl-md px-4 py-3 ${isDarkMode ? 'bg-neutral-900' : 'bg-neutral-100'}`}>
                    <span className="flex items-center gap-1">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400 [animation-delay:-.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400 [animation-delay:-.1s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400" />
                    </span>
                  </div>
                </div>
              )}
            </div>
            <form onSubmit={event => { event.preventDefault(); void runAdminAi(); }} className={`flex items-end gap-3 border-t px-5 py-4 sm:px-7 ${isDarkMode ? 'border-neutral-800' : 'border-neutral-200'}`}>
              <textarea
                value={aiPrompt}
                onChange={event => setAiPrompt(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void runAdminAi();
                  }
                }}
                rows={1}
                placeholder="Message Lumina…"
                aria-label="Message Lumina"
                className={`max-h-32 min-h-11 flex-1 resize-none rounded-2xl border px-4 py-3 text-sm outline-none transition focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white placeholder:text-neutral-600' : 'border-neutral-200 bg-neutral-50 text-neutral-900 placeholder:text-neutral-400'}`}
              />
              <button type="submit" disabled={aiBusy || !aiPrompt.trim()} className="min-h-11 rounded-2xl bg-amber-400 px-5 text-xs font-bold text-neutral-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50">{aiBusy ? 'Thinking…' : 'Send'}</button>
            </form>
            {aiMetrics && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Marketplace analytics">
                {[
                  ['Users', aiMetrics.totalUsers],
                  ['Sellers', aiMetrics.sellers],
                  ['Buyers', aiMetrics.buyers],
                  ['Live listings', aiMetrics.publishedListings],
                  ['Pending review', aiMetrics.pendingListings],
                  ['Promoted', aiMetrics.promotedSellers],
                  ['Blocked', aiMetrics.blockedUsers],
                  ['Tailors', aiMetrics.tailors],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border border-amber-500/15 bg-amber-500/5 p-3">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-neutral-500">{label}</p>
                    <p className="mt-1 text-xl font-black text-amber-300">{value}</p>
                  </div>
                ))}
              </div>
            )}
            {aiResults.length > 0 && (
              <div className="mt-4 grid gap-2 sm:grid-cols-2" aria-label="Assistant results">
                {aiResults.map(result => (
                  <div key={result.id} className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-neutral-100">{result.shopName || result.name}</p>
                        <p className="truncate text-[11px] text-amber-300">@{result.handle.replace(/^@/, '')} · {result.role.replace('_', ' ')}</p>
                        <p className="mt-1 text-[10px] text-neutral-500">{result.location?.city || 'Unknown city'} · {result.followers?.length || 0} followers</p>
                      </div>
                      {result.isPromoted && <span className="rounded-full bg-amber-500/15 px-2 py-1 text-[9px] font-bold text-amber-300">Promoted</span>}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => onOpenSeller(result)} className="rounded-lg border border-amber-500/30 px-2.5 py-1.5 text-[10px] font-bold text-amber-300">Open profile</button>
                      <button type="button" onClick={() => void useAccountForLumina(result)} disabled={aiBusy} className="rounded-lg border border-sky-500/30 px-2.5 py-1.5 text-[10px] font-bold text-sky-300 disabled:cursor-not-allowed disabled:opacity-50">Use this account</button>
                      {result.whatsappNumber && <button type="button" onClick={() => { setAiContextTargetId(result.id); setAiPrompt(`contact @${result.handle.replace(/^@/, '')} on WhatsApp`); }} className="rounded-lg border border-emerald-500/30 px-2.5 py-1.5 text-[10px] font-bold text-emerald-300">Ask to contact on WhatsApp</button>}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {aiListingResults.length > 0 && (
              <div className="mt-4 space-y-2" aria-label="Listing results">
                {aiListingResults.map(listing => (
                  <div key={listing.id} className="flex items-center justify-between gap-3 rounded-xl border border-neutral-800 bg-neutral-900/60 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-neutral-100">{listing.title}</p>
                      <p className="truncate text-[11px] text-amber-300">{listing.authorName || listing.authorHandle} · {listing.status || 'unknown status'}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-neutral-800 px-2 py-1 text-[9px] text-neutral-400">{listing.listingType || 'listing'}</span>
                  </div>
                ))}
              </div>
            )}
            {aiActionId && aiReply && <div className="mx-5 mb-5 rounded-2xl border border-red-500/25 bg-red-500/5 p-4 text-sm text-neutral-200 sm:mx-8">{aiReply}<button type="button" onClick={() => void confirmAdminAi()} disabled={aiBusy} className="mt-3 block rounded-lg bg-red-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{aiBusy ? 'Executing…' : 'Confirm and execute'}</button></div>}
          </section>
        )}
      {activeTab === 'activity' && (
        <section className={`mt-4 rounded-3xl border p-4 sm:p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
          <header className="mb-5 flex flex-col gap-3 border-b border-neutral-800/60 pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-serif font-bold"><Activity className="h-5 w-5 text-amber-400" /> Site activity</h2>
              <p className="mt-1 text-xs text-neutral-500">Each entry explains who acted and what they did. Times are shown in {activityTimeZone}; hover a time to see UTC. Logs are retained for 90 days.</p>
            </div>
            <span className="text-xs text-neutral-500">{activityPage?.items.length || 0} matching events loaded</span>
          </header>
          {activityError && <p role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{activityError}</p>}
          {activityDeleteStatus && <p role="status" className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">{activityDeleteStatus}</p>}
          <form onSubmit={applyActivityFilters} className={`mb-5 grid grid-cols-1 gap-3 rounded-2xl border p-3 sm:grid-cols-2 lg:grid-cols-6 ${isDarkMode ? 'border-neutral-800 bg-neutral-950/50' : 'border-neutral-200 bg-neutral-50'}`}>
            <label className="block min-w-0 lg:col-span-2">
              <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Search person, action, or post</span>
              <input
                type="search"
                value={activitySearchDraft}
                onChange={event => {
                  setActivitySearchDraft(event.target.value);
                  setActivityFiltersDirty(true);
                }}
                maxLength={100}
                placeholder="e.g. Ama, viewed, kente"
                className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Activity type</span>
              <select value={activityCategoryDraft} onChange={event => {
                setActivityCategoryDraft(event.target.value as AdminActivityCategory);
                setActivityFiltersDirty(true);
              }} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`}>
                {ADMIN_ACTIVITY_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Date range</span>
              <select value={activityPeriod} onChange={event => {
                setActivityPeriod(event.target.value as AdminActivityPeriod);
                setActivityFiltersDirty(true);
              }} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`}>
                <option value="24h">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="month">Specific month</option>
                <option value="custom">Custom dates</option>
              </select>
            </label>
            {activityPeriod === 'month' && (
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Month</span>
                <input type="month" value={activityMonth} min={activityDateMin.slice(0, 7)} max={activityDateMax.slice(0, 7)} onChange={event => {
                  setActivityMonth(event.target.value);
                  setActivityFiltersDirty(true);
                }} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
              </label>
            )}
            {activityPeriod === 'custom' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-neutral-500">From</span>
                  <input type="date" value={activityFrom} min={activityDateMin} max={activityDateMax} onChange={event => {
                    setActivityFrom(event.target.value);
                    setActivityFiltersDirty(true);
                  }} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Through</span>
                  <input type="date" value={activityThrough} min={activityDateMin} max={activityDateMax} onChange={event => {
                    setActivityThrough(event.target.value);
                    setActivityFiltersDirty(true);
                  }} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-amber-500 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'}`} />
                </label>
              </>
            )}
            <div className="flex items-end">
              <button type="submit" className="min-h-10 w-full rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-black transition hover:bg-amber-400">Apply filters</button>
            </div>
          </form>
          {isSuperAdmin && (
            <div className={`mb-4 flex flex-col gap-3 rounded-2xl border p-3 sm:flex-row sm:items-center sm:justify-between ${isDarkMode ? 'border-neutral-800 bg-neutral-950/50' : 'border-neutral-200 bg-neutral-50'}`}>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!activityPage?.items.length || activityDeleting} onClick={selectLoadedActivity} className="min-h-9 rounded-lg border border-neutral-700 px-3 py-2 text-xs font-semibold text-neutral-300 transition hover:border-amber-500/50 disabled:opacity-40">Select loaded</button>
                <button type="button" disabled={!selectedActivityIds.length || activityDeleting} onClick={() => setSelectedActivityIds([])} className="min-h-9 rounded-lg border border-neutral-700 px-3 py-2 text-xs font-semibold text-neutral-300 transition hover:border-amber-500/50 disabled:opacity-40">Clear selection</button>
                <button type="button" disabled={!selectedActivityIds.length || activityDeleting} onClick={() => void deleteSelectedActivity()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-2 text-xs font-bold text-red-300 transition hover:bg-red-500/10 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />{activityDeleting ? 'Deleting…' : `Delete selected (${selectedActivityIds.length})`}</button>
              </div>
              <div className="flex flex-col gap-1 sm:items-end">
                <button type="button" disabled={activityDeleting || activityFiltersDirty} onClick={() => void deleteActivityDateRange()} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-2 text-xs font-bold text-red-300 transition hover:bg-red-500/10 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />Delete all in applied date range</button>
                <span className="text-[10px] text-neutral-500">{activityFiltersDirty ? 'Apply changed filters before deleting by date.' : 'Deletes all events in that period, regardless of search or category.'}</span>
              </div>
            </div>
          )}
          {activityLoading && <div className="py-12 text-center text-sm text-neutral-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Loading site activity…</div>}
          {!activityLoading && activityPage?.items.length === 0 && <p className="py-12 text-center text-sm text-neutral-500">No activity matches those filters.</p>}
          {!activityLoading && (activityPage?.items.length || 0) > 0 && (
            <div className="max-h-[65vh] space-y-3 overflow-y-auto overscroll-contain pr-1">
              {activityPage!.items.map(entry => {
                const actorContact = entry.actorRole !== 'admin'
                  ? activityContactUrl(entry.actorPhone, entry.actorName)
                  : null;
                const targetContact = entry.targetUserId !== entry.actorId
                  ? activityContactUrl(entry.targetPhone, entry.targetName)
                  : null;
                const timestamp = formatAdminActivityTime(entry.occurredAt);
                const listingUrl = entry.listingId && entry.listingHandle
                  ? buildPostShareUrl(window.location.origin, entry.listingHandle, entry.listingId)
                  : null;
                return (
                  <article key={entry.id} className={`min-w-0 rounded-2xl border p-4 ${isDarkMode ? 'border-neutral-800 bg-neutral-950/60' : 'border-neutral-200 bg-neutral-50'}`}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-400">{entry.eventType.replace(/_/g, ' ')}</span>
                          {isSuperAdmin && <input type="checkbox" checked={selectedActivityIds.includes(entry.id)} disabled={!selectedActivityIds.includes(entry.id) && selectedActivityIds.length >= 500} onChange={event => setSelectedActivityIds(current => event.target.checked ? [...new Set([...current, entry.id])] : current.filter(id => id !== entry.id))} aria-label={`Select activity record: ${describeAdminActivity(entry)}`} className="h-4 w-4 cursor-pointer accent-amber-400 disabled:cursor-not-allowed disabled:opacity-40" />}
                          <time dateTime={entry.occurredAt} title={timestamp.utc} className="inline-flex items-center gap-1 text-[11px] text-neutral-500"><Clock className="h-3 w-3" />{timestamp.local}</time>
                        </div>
                        <p className="mt-2 break-words text-sm font-medium">{describeAdminActivity(entry)}</p>
                        <p className="mt-1 break-words text-xs text-neutral-500">
                          <span className="font-semibold text-neutral-300">{entry.actorName || 'Visitor'}</span>
                          {entry.actorRole ? ` · ${entry.actorRole.replace(/_/g, ' ')}` : ''}
                          {entry.targetName ? <> <span aria-hidden="true">→</span> <span className="font-semibold text-neutral-300">{entry.targetName}</span>{entry.targetRole ? ` · ${entry.targetRole.replace(/_/g, ' ')}` : ''}</> : null}
                        </p>
                        {entry.listingTitle && (
                          <p className="mt-2 break-words text-xs text-neutral-400">
                            Listing: {entry.listingTitle}
                            {listingUrl && <> · <a href={listingUrl} target="_blank" rel="noreferrer" className="font-semibold text-amber-400 underline underline-offset-2">Open post</a></>}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                        {actorContact && (
                          <a href={actorContact} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/30 px-3 py-2 text-[11px] font-semibold text-emerald-400 transition hover:bg-emerald-500/10">
                            <Phone className="h-3.5 w-3.5" />{isMerchantActivityRole(entry.actorRole) ? 'Contact merchant' : 'Contact client'}
                          </a>
                        )}
                        {targetContact && (
                          <a href={targetContact} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/30 px-3 py-2 text-[11px] font-semibold text-emerald-400 transition hover:bg-emerald-500/10">
                            <Phone className="h-3.5 w-3.5" />{isMerchantActivityRole(entry.targetRole) ? 'Contact merchant' : 'Contact client'}
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {activityPage?.hasMore && (
            <button type="button" onClick={() => void loadMoreActivity()} disabled={activityLoadingMore} className="mt-5 min-h-10 w-full rounded-xl border border-amber-500/30 px-4 py-2 text-sm font-semibold text-amber-400 transition hover:bg-amber-500/10 disabled:opacity-50">
              {activityLoadingMore ? 'Loading…' : 'Load older activity'}
            </button>
          )}
        </section>
      )}
      {/* TAB 1: Tailors & Fabric Sellers Management */}
      {activeTab === 'sellers' && (
        <section className={`p-6 rounded-3xl border transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="mb-5 flex flex-col gap-4">
            <div>
              <h2 className="text-xl font-serif font-bold">Registered Tailors & Fabric Sellers</h2>
              <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Contact sellers on WhatsApp, warn, promote, or block users. Posts can be removed from the Posts tab.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label className="relative block min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-400" />
                <input
                  type="search"
                  value={sellerSearch}
                  onChange={event => {
                    setSellerSearch(event.target.value);
                    setVisibleSellerCount(10);
                  }}
                  placeholder="Search sellers by name, shop, role, location, phone, or email..."
                  aria-label="Search registered tailors and fabric sellers"
                  className={`w-full rounded-xl border py-3 pl-10 pr-10 text-sm outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 ${
                    isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white placeholder-neutral-500' : 'border-neutral-300 bg-white text-neutral-900 placeholder-neutral-400'
                  }`}
                />
                {sellerSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setSellerSearch('');
                      setVisibleSellerCount(10);
                    }}
                    aria-label="Clear seller search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 hover:text-amber-400"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </label>
              <span className="shrink-0 text-xs text-neutral-400" aria-live="polite">
                {sellerSearchTerm
                  ? `${filteredModeratableUsers.length} result${filteredModeratableUsers.length === 1 ? '' : 's'}`
                  : `${moderatableUsers.length} sellers`}
              </span>
            </div>
          </div>

          {moderatableUsers.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-400">
              No marketplace users registered yet.
            </div>
          ) : filteredModeratableUsers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-700 p-8 text-center text-sm text-neutral-400">
              No sellers match “{sellerSearch.trim()}”. Try a name, role, or location.
            </div>
          ) : (
            <>
              <div className="grid max-h-[70vh] grid-cols-1 gap-4 overflow-y-auto overscroll-contain pr-1 xl:grid-cols-2">
              {visibleModeratableUsers.map((tailor) => (
                <div
                  key={tailor.id}
                  className={`rounded-2xl border p-4 space-y-3 transition-all ${
                    isDarkMode ? 'border-neutral-800 bg-neutral-900/40' : 'border-neutral-200 bg-neutral-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-neutral-100 truncate">{tailor.shopName || tailor.name}</div>
                      <div className="text-[11px] text-amber-400 font-mono truncate">{tailor.handle}</div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1">
                      {tailor.isPromoted && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          ★ Promoted
                        </span>
                      )}
                      {tailor.isBlocked ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/20 text-red-400 border border-red-500/40">
                          Blocked
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400">
                          Active
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-neutral-300">
                    <div>
                      <span className="text-neutral-400 block text-[10px] uppercase tracking-wide">Role</span>
                      <span className="capitalize font-mono">{tailor.role.replace('_', ' ')}</span>
                    </div>
                    <div>
                      <span className="text-neutral-400 block text-[10px] uppercase tracking-wide">Location</span>
                      <span>{[tailor.location.city, tailor.location.state, tailor.location.country].filter(Boolean).join(', ')}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-neutral-400 block text-[10px] uppercase tracking-wide">Phone</span>
                      <span className="font-mono">{tailor.phone}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {buildWhatsAppUrl(tailor.whatsappNumber || tailor.phone, `Hello ${tailor.name}, I am contacting you from FABSATTIRE.`) && <a href={buildWhatsAppUrl(tailor.whatsappNumber || tailor.phone, `Hello ${tailor.name}, I am contacting you from FABSATTIRE.`) || undefined} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500 hover:text-neutral-950">WhatsApp</a>}
                    <button
                      onClick={() => handleTogglePromote(tailor)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        tailor.isPromoted
                          ? 'bg-neutral-800 text-amber-400 border border-amber-500/50'
                          : 'bg-amber-400 text-neutral-950 hover:bg-amber-300'
                      }`}
                    >
                      {tailor.isPromoted ? 'Demote' : '★ Promote'}
                    </button>

                    <button
                      onClick={() => handleToggleBlock(tailor)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        tailor.isBlocked
                          ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                          : 'bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500 hover:text-white'
                      }`}
                    >
                      {tailor.isBlocked ? 'Unblock' : 'Block'}
                    </button>

                    <button
                      onClick={() => handleWarnUser(tailor)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:bg-amber-500 hover:text-neutral-950 transition-all"
                    >
                      Warn
                    </button>
                    <button
                      onClick={() => void handleDeleteSeller(tailor)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-700/20 text-red-300 border border-red-500/40 hover:bg-red-600 hover:text-white transition-all"
                    >
                      <Trash2 className="mr-1 inline-block h-3.5 w-3.5" /> Delete account
                    </button>
                  </div>
                </div>
              ))}
              </div>
              {visibleSellerCount < filteredModeratableUsers.length && (
                <div className="mt-5 flex flex-col items-center gap-2">
                  <p className="text-xs text-neutral-400">
                    Showing {visibleModeratableUsers.length} of {filteredModeratableUsers.length} sellers
                  </p>
                  <button
                    type="button"
                    onClick={() => setVisibleSellerCount(count => count + 10)}
                    className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-2.5 text-sm font-semibold text-amber-300 transition hover:bg-amber-500 hover:text-neutral-950"
                  >
                    Load 10 more sellers
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB 2: Promotion Plan Templates Editor (3 Cards) */}
      {activeTab === 'promo_plans' && (
        <section className={`p-6 sm:p-8 rounded-3xl border transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 border-b border-neutral-800">
            <div>
              <h2 className="text-xl font-serif font-bold">3 Promotion / Premium Plan Templates</h2>
              <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Paystack terms are fixed at 30, 180, and 365 days for ₦7,500, ₦30,000, and ₦60,000 net, with 75, 400, and 900 purchased credits. The merchant also pays the calculated Paystack checkout fee. Only the card badge and color are customizable.
              </p>
            </div>

            <button
              onClick={handleSavePromoPlans}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-lg hover:shadow-amber-500/20 transition-all flex items-center gap-2 cursor-pointer self-start sm:self-auto"
            >
              <Save className="w-4 h-4" />
              <span>Save Plan Badges</span>
            </button>
          </div>

          {planSaveStatus && (
            <div className="mb-6 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{planSaveStatus}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {editablePlans.map((plan, index) => {
              const planKey = plan.id === 'promo-1'
                ? 'starter'
                : plan.id === 'promo-2'
                  ? 'professional'
                  : plan.id === 'promo-3' ? 'premium' : null;
              const terms = planKey ? PROMOTION_PLANS[planKey] : null;
              return (
              <div
                key={plan.id}
                className="p-5 rounded-2xl border border-neutral-800 bg-neutral-900/40 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-400 font-mono">
                    Template Card #{index + 1}
                  </span>
                  <input
                    type="color"
                    value={plan.accentColor || '#d97706'}
                    onChange={(e) => handlePlanChange(index, 'accentColor', e.target.value)}
                    title="Card Badge Accent Color"
                    className="w-6 h-6 rounded cursor-pointer bg-transparent border-0"
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Badge Label</label>
                  <input
                    type="text"
                    value={plan.badgeLabel}
                    onChange={(e) => handlePlanChange(index, 'badgeLabel', e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-lg bg-neutral-800 border border-neutral-700"
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Card Caption / Title (fixed)</label>
                  <input
                    type="text"
                    value="Promoted Seller Visibility"
                    readOnly
                    className="w-full px-3 py-1.5 text-xs rounded-lg bg-neutral-800 border border-neutral-700 font-serif font-bold opacity-75"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">Duration (fixed)</label>
                    <input
                      type="text"
                      value={terms ? `${terms.durationDays} days` : 'Unavailable'}
                      readOnly
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-neutral-800 border border-neutral-700 font-mono opacity-75"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">Paystack amount (NGN, fixed)</label>
                    <input
                      type="number"
                      value={terms ? terms.amount / 100 : ''}
                      readOnly
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-neutral-800 border border-neutral-700 font-mono opacity-75"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-neutral-700/70 bg-neutral-800/40 p-3 text-[10px] leading-relaxed text-neutral-400">
                  Each active plan includes promoted marketplace discovery, the promoted seller rail, listing/profile badges, 24-hour photo/video stories, 10 collection publications, and purchased credits: Starter 75, Professional 400, Premium 900.
                </div>

              </div>
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'credits' && isSuperAdmin && (
        <section className={`p-6 sm:p-8 rounded-3xl border transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="mb-6 flex flex-col gap-3 border-b border-neutral-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-serif text-xl font-bold">Merchant credit economy</h2>
              <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Configure Paystack packages and action costs. Bonus grants require a reason and are recorded in the append-only ledger.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveCreditConfig()}
              disabled={!creditConfig || creditConfigLoading}
              className="inline-flex items-center gap-2 self-start rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-semibold text-neutral-950 disabled:opacity-50"
            >
              <Save className="h-4 w-4" /> Save economy settings
            </button>
          </div>

          {creditConfigStatus && (
            <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-300">
              {creditConfigStatus}
            </div>
          )}

          {creditConfigLoading && <p className="text-xs text-neutral-400">Loading merchant credit configuration…</p>}
          {creditConfig && (
            <div className="space-y-8">
              <div>
                <h3 className="mb-3 text-sm font-semibold">Credit packages</h3>
                <div className="grid gap-3 lg:grid-cols-2">
                  {creditConfig.packages.map((item, index) => (
                    <div key={item.package_key} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-[10px] text-neutral-400">
                          Package name
                          <input
                            value={item.display_name}
                            onChange={event => setCreditConfig(current => current ? {
                              ...current,
                              packages: current.packages.map((entry, entryIndex) => entryIndex === index
                                ? { ...entry, display_name: event.target.value }
                                : entry),
                            } : current)}
                            className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs text-white"
                          />
                        </label>
                        <label className="text-[10px] text-neutral-400">
                          Net price (NGN)
                          <input
                            type="number"
                            min="1"
                            value={item.price_kobo / 100}
                            onChange={event => setCreditConfig(current => current ? {
                              ...current,
                              packages: current.packages.map((entry, entryIndex) => entryIndex === index
                                ? { ...entry, price_kobo: Math.max(0, Number(event.target.value) * 100) }
                                : entry),
                            } : current)}
                            className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs text-white"
                          />
                          {(() => {
                            const checkout = calculatePaystackCheckoutBreakdown(Math.round(item.price_kobo));
                            return checkout ? (
                              <p className="mt-1 text-[9px] text-neutral-500">
                                Customer pays ₦{(checkout.chargeAmountKobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}: ₦{(item.price_kobo / 100).toLocaleString('en-NG')} net + ₦{(checkout.feeKobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })} Paystack fee
                              </p>
                            ) : null;
                          })()}
                        </label>
                        <label className="text-[10px] text-neutral-400">
                          Credits
                          <input
                            type="number"
                            min="1"
                            value={item.credits}
                            onChange={event => setCreditConfig(current => current ? {
                              ...current,
                              packages: current.packages.map((entry, entryIndex) => entryIndex === index
                                ? { ...entry, credits: Number(event.target.value) }
                                : entry),
                            } : current)}
                            className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs text-white"
                          />
                        </label>
                        <div className="flex items-end gap-4 text-[10px] text-neutral-300">
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={item.recommended}
                              onChange={event => setCreditConfig(current => current ? {
                                ...current,
                                packages: current.packages.map((entry, entryIndex) => entryIndex === index
                                  ? { ...entry, recommended: event.target.checked }
                                  : entry),
                              } : current)}
                            /> Recommended
                          </label>
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={item.active}
                              onChange={event => setCreditConfig(current => current ? {
                                ...current,
                                packages: current.packages.map((entry, entryIndex) => entryIndex === index
                                  ? { ...entry, active: event.target.checked }
                                  : entry),
                              } : current)}
                            /> Active
                          </label>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-sm font-semibold">Action costs</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {creditConfig.costs.map((item, index) => (
                    <label key={item.action} className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-3 text-[10px] text-neutral-400">
                      {item.action.replace(/_/g, ' ')}
                      <input
                        type="number"
                        min="1"
                        value={item.credits}
                        onChange={event => setCreditConfig(current => current ? {
                          ...current,
                          costs: current.costs.map((entry, entryIndex) => entryIndex === index
                            ? { ...entry, credits: Number(event.target.value) }
                            : entry),
                        } : current)}
                        className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs text-white"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                  <h3 className="text-sm font-semibold">Reasoned bonus grant</h3>
                  <p className="mt-1 text-[11px] text-neutral-400">Bonus credits expire and never modify purchased credit balances.</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <input
                      value={bonusGrant.userId}
                      onChange={event => setBonusGrant(current => ({ ...current, userId: event.target.value }))}
                      placeholder="Merchant user UUID"
                      className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min="1"
                      value={bonusGrant.credits}
                      onChange={event => setBonusGrant(current => ({ ...current, credits: event.target.value }))}
                      placeholder="Credits"
                      className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs"
                    />
                    <input
                      type="datetime-local"
                      value={bonusGrant.expiresAt}
                      onChange={event => setBonusGrant(current => ({ ...current, expiresAt: event.target.value }))}
                      className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs"
                    />
                    <input
                      value={bonusGrant.reason}
                      onChange={event => setBonusGrant(current => ({ ...current, reason: event.target.value }))}
                      placeholder="Required audit reason"
                      className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGrantBonusCredits()}
                    className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-300"
                  >
                    Grant expiring bonus
                  </button>
                </div>

                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                  <h3 className="text-sm font-semibold">Recent bonus audit</h3>
                  <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                    {creditConfig.bonusGrants.length ? creditConfig.bonusGrants.map(grant => (
                      <div key={grant.id} className="rounded-lg border border-neutral-800 bg-neutral-950/40 p-3 text-[11px]">
                        <div className="flex justify-between gap-3">
                          <span className="font-mono text-neutral-300">{grant.user_id}</span>
                          <span className="font-bold text-amber-300">+{grant.bonus_delta}</span>
                        </div>
                        <p className="mt-1 text-neutral-400">{String(grant.audit_data.reason || 'No reason recorded')}</p>
                        <p className="mt-1 text-[10px] text-neutral-500">{new Date(grant.created_at).toLocaleString()}</p>
                      </div>
                    )) : <p className="text-xs text-neutral-500">No bonus grants have been recorded.</p>}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Broadcast Announcement */}
      {activeTab === 'broadcast' && (
        <section className={`p-6 sm:p-8 rounded-3xl border transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="mb-6 pb-4 border-b border-neutral-800">
            <h2 className="text-xl font-serif font-bold">Broadcast Center</h2>
            <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Send one-way notifications to everyone, sellers only, or customers only. Recipients cannot reply in the app.
            </p>
          </div>

          {broadcastSentMsg && (
            <div className="mb-6 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{broadcastSentMsg}</span>
            </div>
          )}

          <form onSubmit={handleSendBroadcast} className="max-w-2xl space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                Target Audience *
              </label>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setBroadcastTarget('all')}
                  className={`flex-1 py-2 rounded-xl border font-medium transition-all ${
                    broadcastTarget === 'all'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                      : 'border-neutral-700 text-neutral-400'
                  }`}
                >
                  Public · Everyone
                </button>
                <button
                  type="button"
                  onClick={() => setBroadcastTarget('sellers')}
                  className={`flex-1 py-2 rounded-xl border font-medium transition-all ${
                    broadcastTarget === 'sellers'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                      : 'border-neutral-700 text-neutral-400'
                  }`}
                >
                  Sellers Only
                </button>
                <button
                  type="button"
                  onClick={() => setBroadcastTarget('buyers')}
                  className={`flex-1 py-2 rounded-xl border font-medium transition-all ${
                    broadcastTarget === 'buyers'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                      : 'border-neutral-700 text-neutral-400'
                  }`}
                >
                  Customers Only
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                Announcement Subject *
              </label>
              <input
                type="text"
                required
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="e.g. Upcoming Runway Promotion Spotlight & Bespoke Guidelines"
                className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-neutral-800/40 border border-neutral-700 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                Message Content *
              </label>
              <textarea
                rows={4}
                required
                value={broadcastBody}
                onChange={(e) => setBroadcastBody(e.target.value)}
                placeholder="Write your communication here. All targeted users will receive this notice."
                className="w-full p-3 text-xs rounded-xl bg-neutral-800/40 border border-neutral-700 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-lg hover:shadow-amber-500/20 transition-all flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Broadcast Notice Now</span>
            </button>
          </form>

          {/* Past Broadcast History */}
          {safeBroadcasts.length > 0 && (
            <div className="mt-8 pt-6 border-t border-neutral-800">
              <h3 className="text-sm font-serif font-bold mb-3">Broadcast Log ({safeBroadcasts.length})</h3>
              <div className="space-y-3">
                {safeBroadcasts.map((b) => (
                  <div key={b.id} className="p-3 rounded-xl border border-neutral-800 bg-neutral-900/30 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-neutral-400 font-mono mb-1">
                      <span className="text-amber-400 font-bold uppercase">{b.target}</span>
                      <span>{new Date(b.createdAt).toLocaleString()}</span>
                    </div>
                    <div className="font-semibold text-neutral-200">{b.title}</div>
                    <p className="text-neutral-400 mt-0.5">{b.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

        </section>
      )}

      {activeTab === 'style_references' && (
        <section className={`rounded-3xl border p-4 sm:p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
          <header className="mb-6 flex flex-col gap-3 border-b border-neutral-800/60 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-500">Marketplace inspiration</p>
              <h2 className="mt-1 text-xl font-serif font-bold">Style reference gallery</h2>
              <p className={`mt-1 max-w-2xl text-xs leading-relaxed ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Share fashion or fabric inspiration for customers to discuss with a merchant. Upload up to 10 images per batch; references have no titles or tags.
              </p>
            </div>
            <span className="w-fit rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[10px] font-semibold text-amber-500">Admin publishing only</span>
          </header>

          <div className={`rounded-2xl border p-4 sm:p-5 ${isDarkMode ? 'border-neutral-800 bg-neutral-900/40' : 'border-neutral-200 bg-neutral-50'}`}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 text-xs font-bold text-amber-500 transition hover:bg-amber-500/15">
                  <Camera className="h-4 w-4" />
                  Choose images
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={handleStyleReferenceFilesChange}
                    className="sr-only"
                  />
                </label>
                <p className={`text-[11px] ${isDarkMode ? 'text-neutral-500' : 'text-neutral-600'}`}>JPEG, PNG, or WebP · up to 10 images · 3 MB each</p>
              </div>
              <button
                type="button"
                onClick={() => void uploadStyleReferences()}
                disabled={!adminStyleReferenceFiles.length || adminStyleReferencesUploading}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 text-xs font-bold text-neutral-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {adminStyleReferencesUploading && <LoaderCircle className="h-4 w-4 animate-spin" />}
                {adminStyleReferencesUploading ? `Publishing ${adminStyleReferencesProgress}%` : 'Publish references'}
              </button>
            </div>
            {adminStyleReferenceFiles.length > 0 && (
              <p className={`mt-3 truncate text-xs ${isDarkMode ? 'text-neutral-300' : 'text-neutral-700'}`}>
                {adminStyleReferenceFiles.length} image{adminStyleReferenceFiles.length === 1 ? '' : 's'} selected: {adminStyleReferenceFiles.map(file => file.name).join(', ')}
              </p>
            )}
            {adminStyleReferencesUploading && (
              <div className={`mt-3 h-1.5 overflow-hidden rounded-full ${isDarkMode ? 'bg-neutral-800' : 'bg-neutral-200'}`}>
                <div className="h-full rounded-full bg-amber-400 transition-[width]" style={{ width: `${adminStyleReferencesProgress}%` }} />
              </div>
            )}
            {adminStyleReferenceStatus && (
              <p role="status" className={`mt-3 text-xs ${adminStyleReferenceStatus.toLowerCase().includes('could not') || adminStyleReferenceStatus.toLowerCase().includes('must') || adminStyleReferenceStatus.toLowerCase().includes('choose') || adminStyleReferenceStatus.toLowerCase().includes('use ') ? 'text-red-400' : 'text-emerald-400'}`}>
                {adminStyleReferenceStatus}
              </p>
            )}
          </div>

          <div className="mt-7 flex items-end justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold">Published inspiration</h3>
              <p className={`mt-1 text-[11px] ${isDarkMode ? 'text-neutral-500' : 'text-neutral-600'}`}>Customers can browse these images and share one with a merchant.</p>
            </div>
            {adminStyleReferencePage && <span className="text-[11px] text-neutral-500">{adminStyleReferencePage.items.length} loaded</span>}
          </div>
          {adminStyleReferencesLoading ? (
            <div className={`mt-4 rounded-xl border p-6 text-center text-xs ${isDarkMode ? 'border-neutral-800 text-neutral-400' : 'border-neutral-200 text-neutral-600'}`}>Loading published references…</div>
          ) : adminStyleReferencePage?.items.length ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {adminStyleReferencePage.items.map(reference => (
                <article key={reference.id} className={`overflow-hidden rounded-xl border ${isDarkMode ? 'border-neutral-800 bg-neutral-900/40' : 'border-neutral-200 bg-white'}`}>
                  <div className="group relative aspect-[4/5] bg-[#f3f0e9]">
                    <img src={reference.imageUrl} alt="Published style or material reference" loading="lazy" className="h-full w-full object-contain" />
                    <button
                      type="button"
                      onClick={() => void deleteStyleReference(reference.id)}
                      disabled={Boolean(adminStyleReferenceDeletingId)}
                      aria-label="Remove style reference"
                      className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-neutral-950/80 text-white transition hover:bg-red-600 disabled:opacity-50"
                    >
                      {adminStyleReferenceDeletingId === reference.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className={`mt-4 rounded-xl border p-6 text-center text-xs ${isDarkMode ? 'border-neutral-800 text-neutral-400' : 'border-neutral-200 text-neutral-600'}`}>
              No style references are published yet. Add a few images to give customers a useful starting point.
            </div>
          )}
          {adminStyleReferencePage?.hasMore && (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMoreAdminStyleReferences()}
                disabled={adminStyleReferencesLoadingMore}
                className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 text-xs font-semibold disabled:opacity-50 ${isDarkMode ? 'border-neutral-700 text-neutral-200 hover:border-amber-400' : 'border-neutral-300 text-neutral-700 hover:border-amber-500'}`}
              >
                {adminStyleReferencesLoadingMore && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                {adminStyleReferencesLoadingMore ? 'Loading more' : 'Load more'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: All Marketplace Posts with Timestamps */}
      {activeTab === 'posts' && (
        <section className={`p-6 rounded-3xl border transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-xl font-serif font-bold">All Tailor & Fabric Posts</h2>
              <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Feature published work for up to 90 days, suspend or restore listings, review promotion labels, and monitor engagement.
              </p>
            </div>
          </div>

          {adminMarketplaceStatus && <p role="status" className="mb-4 text-xs text-amber-400">{adminMarketplaceStatus}</p>}
          {adminMarketplaceLoading ? (
            <p className="p-8 text-center text-xs text-neutral-400">Loading the marketplace catalog…</p>
          ) : adminMarketplacePosts.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-400">
              {adminMarketplaceStatus ? 'The marketplace catalog is unavailable.' : 'No garments or fabric items posted yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-neutral-800 text-[11px] text-neutral-400 font-mono">
                    <th className="pb-3 font-medium">Preview</th>
                    <th className="pb-3 font-medium">Title & Author</th>
                    <th className="pb-3 font-medium">Pricing Tiers</th>
                    <th className="pb-3 font-medium">Published</th>
                    <th className="pb-3 font-medium">Engagement</th>
                    <th className="pb-3 font-medium">Featured</th>
                    <th className="pb-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {adminMarketplacePosts.map((post) => (
                    <tr key={post.id} className="hover:bg-neutral-800/20 transition-colors">
                      <td className="py-3">
                        <img
                          src={post.imageUrl}
                          alt=""
                          className="w-12 h-12 rounded-lg object-cover bg-neutral-800"
                        />
                      </td>
                      <td className="py-3">
                        <div className="font-semibold text-neutral-100">{post.title}</div>
                        <div className="text-[11px] text-amber-400 font-mono">{post.authorName} ({post.authorHandle})</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-[9px] uppercase text-neutral-300">{post.status || 'unknown'}</span>
                          {post.isPromoted && <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[9px] uppercase text-amber-300">Promoted</span>}
                        </div>
                      </td>
                      <td className="py-3 font-mono text-[11px]">
                        {post.pricing?.basic > 0 ? `${post.pricing.currency || 'USD'} ${post.pricing.basic}` : 'Negotiable'}
                      </td>
                      <td className="py-3 font-mono text-[11px] text-neutral-400">
                        {post.publishedAt ? new Date(post.publishedAt).toLocaleString() : 'Not published'}
                      </td>
                      <td className="py-3 font-mono text-[11px] text-neutral-400">
                        {post.likeCount ?? post.likes.length} Likes • {post.saveCount ?? post.saves.length} Saves • {post.viewCount7d === null || post.viewCount7d === undefined ? '—' : post.viewCount7d} views (7d)
                      </td>
                      <td className="py-3">
                        {post.isFeatured && post.featuredUntil && Date.parse(post.featuredUntil) > Date.now()
                          ? <span className="text-[10px] font-semibold text-amber-300">Active until {new Date(post.featuredUntil).toLocaleDateString()}</span>
                          : post.isFeatured
                            ? <span className="text-[10px] text-neutral-500">Expired</span>
                            : <span className="text-[10px] text-neutral-500">Not featured</span>}
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex min-w-64 flex-wrap justify-end gap-2">
                          <label className="sr-only" htmlFor={`featured-duration-${post.id}`}>Featured duration for {post.title}</label>
                          <select
                            id={`featured-duration-${post.id}`}
                            value={featuredDurations[post.id] || 14}
                            onChange={event => {
                              const value = Number(event.target.value);
                              const duration = value === 7 ? 7 : value === 30 ? 30 : value === 90 ? 90 : 14;
                              setFeaturedDurations(current => ({ ...current, [post.id]: duration }));
                            }}
                            disabled={post.status !== 'published' || post.moderationStatus !== 'approved' || post.availability === 'unavailable'}
                            className="rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-1 text-[10px] text-neutral-200 disabled:opacity-50"
                          >
                            <option value={7}>7 days</option>
                            <option value={14}>14 days</option>
                            <option value={30}>30 days</option>
                            <option value={90}>90 days</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void toggleFeaturedPost(post)}
                            disabled={!(post.isFeatured && post.featuredUntil && Date.parse(post.featuredUntil) > Date.now())
                              && (post.status !== 'published' || post.moderationStatus !== 'approved' || post.availability === 'unavailable')}
                            className="rounded-lg border border-amber-500/30 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-400/10 disabled:opacity-50"
                          >
                            {post.isFeatured && post.featuredUntil && Date.parse(post.featuredUntil) > Date.now() ? 'Unfeature' : 'Feature'}
                          </button>
                          {(post.status === 'published' || post.status === 'paused') && (
                            <button
                              type="button"
                              onClick={() => void setAdminPostSuspended(post)}
                              className="rounded-lg border border-neutral-700 px-2 py-1 text-[10px] text-neutral-300 hover:border-amber-400"
                            >
                              {post.status === 'published' ? 'Suspend' : 'Restore'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeletePost(post.id)}
                            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-red-400"
                            title="Remove post"
                            aria-label={`Remove ${post.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === 'moderation' && (
        <section className={`rounded-3xl border p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
          <h2 className="text-xl font-serif font-bold">Listing review queue</h2>
          <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>New listings and edits remain private until approved. Approval publishes them to search and the marketplace.</p>
          {moderationStatus && <p role="status" className="mt-3 text-xs text-amber-300">{moderationStatus}</p>}
          {moderationListings.length === 0 ? (
            <p className="py-8 text-center text-xs text-neutral-400">No listings are waiting for review.</p>
          ) : (
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              {moderationListings.map(listing => (
                <article key={listing.id} className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/40">
                  <img src={listing.imageAssets?.[0]?.thumbnailUrl || listing.imageUrl} alt={listing.imageAlt || ''} className="h-52 w-full bg-neutral-950 object-contain" />
                  <div className="space-y-2 p-4">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">{listing.listingType || listing.authorRole}</span>
                    <h3 className="font-serif text-lg font-bold">{listing.title}</h3>
                    <p className="line-clamp-3 whitespace-pre-line text-xs text-neutral-400">{listing.description}</p>
                    <p className="text-[10px] text-neutral-500">Seller: {listing.authorName || listing.authorId}</p>
                    <div className="flex gap-2 pt-2">
                      <button type="button" onClick={() => void moderateListing(listing, 'approve')} className="rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300">Approve & publish</button>
                      <button type="button" onClick={() => void moderateListing(listing, 'reject')} className="rounded-lg bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300">Reject with feedback</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'reports' && (
        <section className={`rounded-3xl border p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
          <h2 className="text-xl font-serif font-bold">Listing reports</h2>
          <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>Review buyer reports and record the resolution.</p>
          {reportStatus && <p role="status" className="mt-3 text-xs text-amber-300">{reportStatus}</p>}
          {listingReports.length === 0 ? (
            <p className="py-8 text-center text-xs text-neutral-400">No open reports.</p>
          ) : (
            <div className="mt-5 space-y-3">
              {listingReports.map(report => (
                <article key={report.id} className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold">{report.listing?.title || 'Listing'}</h3>
                      <p className="mt-1 text-xs text-amber-300">{report.reason}</p>
                      <p className="mt-2 whitespace-pre-line text-xs text-neutral-400">{report.details || 'No additional information supplied.'}</p>
                      <p className="mt-2 text-[10px] text-neutral-500">Reported by {report.reporter?.name || report.reporter?.email || report.reporterId} · {new Date(report.createdAt).toLocaleString()}</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => void resolveListingReport(report, 'reviewed')} className="rounded-lg border border-emerald-500/30 px-3 py-2 text-[10px] font-bold text-emerald-300">Mark reviewed</button>
                      <button type="button" onClick={() => void resolveListingReport(report, 'dismissed')} className="rounded-lg border border-neutral-700 px-3 py-2 text-[10px] font-bold text-neutral-300">Dismiss</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'abuse' && (
        <section className={`rounded-3xl border p-6 ${isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm'}`}>
          <h2 className="text-xl font-serif font-bold">Marketplace abuse signals</h2>
          <p className={`mt-1 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            Signals are review leads, not proof of fraud. Shared networks and repeated patterns are not automatic grounds for blocking or removal.
          </p>
          {abuseQueueStatus && <p role="status" className="mt-3 text-xs text-amber-300">{abuseQueueStatus}</p>}
          {abuseFlags.length === 0 ? <p className="py-8 text-center text-xs text-neutral-400">No open abuse signals.</p> : <div className="mt-5 space-y-3">
            {abuseFlags.map(flag => <article key={flag.id} className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">{flag.flagType.replaceAll('_', ' ')}</strong>
                <span className={`rounded-full px-2 py-1 text-[9px] font-bold uppercase ${flag.severity === 'high' ? 'bg-red-500/15 text-red-300' : flag.severity === 'medium' ? 'bg-amber-500/15 text-amber-300' : 'bg-neutral-700 text-neutral-300'}`}>{flag.severity}</span>
                <span className="text-[10px] text-neutral-500">{flag.action} · {new Date(flag.createdAt).toLocaleString()}</span>
              </div>
              <p className="mt-2 text-[10px] text-neutral-400">Account: {flag.actorId || 'unlinked'} · Target: {flag.targetId || 'not specified'}</p>
              <pre className="mt-2 overflow-auto rounded-lg bg-black/20 p-2 text-[10px] text-neutral-400">{JSON.stringify(flag.evidence, null, 2)}</pre>
              {flag.signalHash && <p className="mt-2 break-all text-[9px] text-neutral-500">Pseudonymous session signal: {flag.signalHash}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void updateAbuseFlag(flag, 'investigating')} className="rounded-lg border border-amber-500/30 px-3 py-2 text-[10px] font-bold text-amber-300">Investigate</button>
                <button type="button" onClick={() => void updateAbuseFlag(flag, 'resolved')} className="rounded-lg border border-emerald-500/30 px-3 py-2 text-[10px] font-bold text-emerald-300">Resolve</button>
                <button type="button" onClick={() => void updateAbuseFlag(flag, 'dismissed')} className="rounded-lg border border-neutral-700 px-3 py-2 text-[10px] font-bold text-neutral-300">Dismiss</button>
              </div>
            </article>)}
          </div>}
        </section>
      )}

      {/* TAB 5: Admin Management (Super Admin & Sub-Admins) */}
      {activeTab === 'admins' && (
        <section className={`p-6 sm:p-8 rounded-3xl border transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'
        }`}>
          <div className="mb-6 pb-4 border-b border-neutral-800">
            <h2 className="text-xl font-serif font-bold">Administrator Roster & Roles</h2>
            <p className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Administrators can moderate sellers, manage posts, send messages, and broadcast notices. Only the Super Admin can remove administrators or change administrator access.
            </p>
          </div>

          {/* Add Admin Form */}
          <form onSubmit={handleAddAdmin} className="max-w-md mb-8">
            <label className="block text-xs font-medium text-neutral-400 mb-1.5">
              Add New Administrator by Email
            </label>
            <div className="flex gap-2">
              <input
                type="email"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="colleague@domain.com"
                className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-neutral-800/40 border border-neutral-700 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-md transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                <span>Grant Admin</span>
              </button>
            </div>
            {adminStatus && (
              <p className="text-xs text-amber-400 mt-2 font-mono">{adminStatus}</p>
            )}
          </form>

          {/* Admin List */}
          <div className="space-y-3">
            <h3 className="text-sm font-serif font-bold mb-2">Active Administrators ({adminUsers.length})</h3>
            {adminUsers.map((adm) => {
              const isPrimary = adm.isSuperAdmin === true;
              return (
                <div
                  key={adm.id}
                  className="p-3.5 rounded-xl border border-neutral-800 bg-neutral-900/40 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs ${
                      isPrimary ? 'bg-amber-500 text-neutral-950' : 'bg-neutral-800 text-amber-400'
                    }`}>
                      {isPrimary ? '★' : 'AD'}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">{adm.name || adm.email}</span>
                        {isPrimary && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500 text-neutral-950 uppercase">
                            Primary Super Admin
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-neutral-400 font-mono">{adm.email}</span>
                    </div>
                  </div>

                  {/* Administrator controls are reserved for the Super Admin. */}
                  {!isPrimary && (
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => void handleToggleAdminBlock(adm)} disabled={!isSuperAdmin} title={isSuperAdmin ? 'Block administrator' : 'Only Super Admin can block admins'} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${isSuperAdmin ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'cursor-not-allowed border-neutral-800 bg-neutral-800 text-neutral-500 opacity-40'}`}>
                        <Ban className="mr-1 inline h-3.5 w-3.5" />{adm.isBlocked ? 'Unblock' : 'Block'}
                      </button>
                      <button
                        onClick={() => handleDeleteAdmin(adm.id)}
                        disabled={!isSuperAdmin}
                        title={isSuperAdmin ? 'Remove administrator' : 'Only Super Admin can delete admins'}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 transition-all ${isSuperAdmin ? 'bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500 hover:text-white cursor-pointer' : 'opacity-40 cursor-not-allowed bg-neutral-800 text-neutral-500'}`}
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
