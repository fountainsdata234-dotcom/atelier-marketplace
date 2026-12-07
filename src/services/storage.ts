import { User, ClothPost, AdminPromoPlan, DirectMessage, BroadcastMessage, SavedPhoto, SellerCollection, UserRole, FabricRequest, FabricRequestStatus, DiscoveryEvent, DiscoveryEventType, AppNotification, RecommendationPreferences, RecommendationEventType } from '../types';

const STORAGE_KEYS = {
  USERS: 'atelier_users_v2',
  CURRENT_USER: 'atelier_active_user_v2',
  POSTS: 'atelier_cloth_posts_v2',
  PROMO_PLANS: 'atelier_promo_plans_v2',
  MESSAGES: 'atelier_messages_v2',
  BROADCASTS: 'atelier_broadcasts_v2',
  DARK_MODE: 'atelier_dark_mode_v2',
  SAVED_PHOTOS: 'atelier_saved_photos_v2',
  COLLECTION_PACKAGES: 'atelier_collection_packages_v2',
  SELLER_COLLECTIONS: 'atelier_seller_collections_v1',
  FABRIC_REQUESTS: 'atelier_fabric_requests_v1',
  DISCOVERY_EVENTS: 'atelier_discovery_events_v1',
  SEARCH_HISTORY: 'atelier_search_history_v1',
  NOTIFICATIONS: 'atelier_notifications_v1',
  REVIEW_RATING_CACHE_MIGRATION: 'atelier_review_rating_cache_migration_v1',
};

const DEFAULT_RECOMMENDATION_PREFERENCES: RecommendationPreferences = {
  enabled: true,
  categories: [],
  styles: [],
  minimumPrice: null,
  maximumPrice: null,
  currency: '',
  country: '',
  state: '',
};
const RECOMMENDATION_PREFERENCES_KEY = 'atelier_recommendation_preferences_v1';
const RECOMMENDATION_EVENTS_KEY = 'atelier_recommendation_events_v1';
const RECOMMENDATION_RETENTION_MS = 180 * 86_400_000;
const RECOMMENDATION_EVENT_LIMIT = 500;

const clearSearchHistoryForScope = (scope: string): void => {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.SEARCH_HISTORY);
    const history: Record<string, unknown> = stored ? JSON.parse(stored) : {};
    const key = scope.startsWith('user:') ? scope.slice('user:'.length) : 'guest';
    delete history[key];
    localStorage.setItem(STORAGE_KEYS.SEARCH_HISTORY, JSON.stringify(history));
  } catch {
    localStorage.removeItem(STORAGE_KEYS.SEARCH_HISTORY);
  }
};

const DEFAULT_PROMO_PLANS: AdminPromoPlan[] = [
  {
    id: 'promo-1',
    caption: 'Promoted Tailor Visibility',
    timeRange: '7 Days Active',
    description: 'More frequent marketplace visibility, a featured tailor portrait, promoted badges, stories, and up to 10 collection slots.',
    amount: 25,
    currency: 'USD',
    whatsappNumber: '+2348000000001',
    badgeLabel: 'Rising Atelier',
    accentColor: '#d97706',
    isActive: true,
  },
  {
    id: 'promo-2',
    caption: 'Promoted Tailor Visibility',
    timeRange: '30 Days Priority',
    description: 'More frequent marketplace visibility, a featured tailor portrait, promoted badges, stories, and up to 10 collection slots.',
    amount: 75,
    currency: 'USD',
    whatsappNumber: '+2348000000001',
    badgeLabel: 'Master Tailor',
    accentColor: '#059669',
    isActive: true,
  },
  {
    id: 'promo-3',
    caption: 'Promoted Tailor Visibility',
    timeRange: '90 Days VIP',
    description: 'More frequent marketplace visibility, a featured tailor portrait, promoted badges, stories, and up to 10 collection slots.',
    amount: 190,
    currency: 'USD',
    whatsappNumber: '+2348000000001',
    badgeLabel: 'Premier Maison',
    accentColor: '#8b5cf6',
    isActive: true,
  },
];

// Initial empty posts array as user strictly requested:
// "note i dnt want to see demo all cloths seen should be added by any tailors or seller that creates account and posts a cloth."
const INITIAL_POSTS: ClothPost[] = [];

export const storageService = {
  // Initialization
  init(): void {
    if (!localStorage.getItem(STORAGE_KEYS.PROMO_PLANS)) {
      localStorage.setItem(STORAGE_KEYS.PROMO_PLANS, JSON.stringify(DEFAULT_PROMO_PLANS));
    }
    if (!localStorage.getItem(STORAGE_KEYS.POSTS)) {
      localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(INITIAL_POSTS));
    }
    if (!localStorage.getItem(STORAGE_KEYS.MESSAGES)) {
      localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify([]));
    }
    if (!localStorage.getItem(STORAGE_KEYS.BROADCASTS)) {
      localStorage.setItem(STORAGE_KEYS.BROADCASTS, JSON.stringify([]));
    }
    if (!localStorage.getItem(STORAGE_KEYS.FABRIC_REQUESTS)) {
      localStorage.setItem(STORAGE_KEYS.FABRIC_REQUESTS, JSON.stringify([]));
    }
    if (!localStorage.getItem(STORAGE_KEYS.DISCOVERY_EVENTS)) {
      localStorage.setItem(STORAGE_KEYS.DISCOVERY_EVENTS, JSON.stringify([]));
    }
    if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify([]));
    }
  },

  getNotifications(userId?: string): AppNotification[] {
    try {
      const items: AppNotification[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS) || '[]');
      const sorted = [...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return userId ? sorted.filter(item => item.userId === userId) : sorted;
    } catch {
      return [];
    }
  },

  mergeNotifications(remoteNotifications: AppNotification[]): void {
    const existing = this.getNotifications();
    const existingById = new Map<string, AppNotification>(existing.map(item => [item.id, item]));
    const remoteIds = new Set(remoteNotifications.map(item => item.id));
    const merged: AppNotification[] = [
      ...remoteNotifications.map(item => ({ ...item, isRead: item.isRead || existingById.get(item.id)?.isRead || false })),
      ...existing.filter(item => !remoteIds.has(item.id)),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 200);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent('atelier_notifications_updated'));
  },

  addNotification(userId: string, title: string, body: string, type: AppNotification['type'], actionUrl?: string): AppNotification | null {
    try {
      const all = this.getNotifications();
      const notification: AppNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        userId,
        title: title.trim() || 'Atelier update',
        body: body.trim() || 'You have a new update.',
        type,
        createdAt: new Date().toISOString(),
        isRead: false,
        actionUrl,
      };
      const next = [notification, ...all.filter(item => item.id !== notification.id)].slice(0, 200);
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('atelier_notifications_updated', { detail: notification }));

      if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        try {
          new Notification(notification.title, {
            body: notification.body,
            icon: '/logo.png',
            tag: `atelier-${notification.type}-${notification.id}`,
          });
        } catch {
          // Browser notifications are optional and must never interrupt the app flow.
        }
      }

      return notification;
    } catch {
      return null;
    }
  },

  markNotificationsRead(userId: string): void {
    try {
      const all = this.getNotifications();
      const updated = all.map(item => item.userId === userId ? { ...item, isRead: true } : item);
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('atelier_notifications_updated'));
    } catch {
      // Notifications are best-effort state only.
    }
  },

  markNotificationRead(userId: string, notificationId: string): void {
    try {
      const all = this.getNotifications();
      const updated = all.map(item => item.userId === userId && item.id === notificationId
        ? { ...item, isRead: true }
        : item);
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('atelier_notifications_updated'));
    } catch {
      // Notifications are best-effort state only.
    }
  },

  recordDiscoveryEvent(itemId: string, eventType: DiscoveryEventType, userId?: string): void {
    try {
      const scope = this.getRecommendationScope(userId);
      if (!this.getRecommendationPreferences(scope).enabled) return;
      const stored = localStorage.getItem(STORAGE_KEYS.DISCOVERY_EVENTS);
      const events: DiscoveryEvent[] = stored ? JSON.parse(stored) : [];
      events.push({
        itemId,
        eventType,
        userId,
        timestamp: new Date().toISOString(),
        sessionId: scope.startsWith('session:') ? scope.slice('session:'.length) : sessionStorage.getItem('atelier_session_id') || '',
      });
      localStorage.setItem(STORAGE_KEYS.DISCOVERY_EVENTS, JSON.stringify(events.slice(-5000)));
    } catch {
      // Discovery signals are optional and must never block browsing.
    }
  },

  getRecommendationScope(userId?: string): string {
    if (userId) return `user:${userId}`;
    let sessionId = sessionStorage.getItem('atelier_recommendation_session_id');
    if (!sessionId) {
      sessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('atelier_recommendation_session_id', sessionId);
    }
    return `session:${sessionId}`;
  },

  getRecommendationPreferences(scope: string): RecommendationPreferences {
    try {
      const storage = scope.startsWith('session:') ? sessionStorage : localStorage;
      const raw = storage.getItem(`${RECOMMENDATION_PREFERENCES_KEY}:${scope}`);
      if (!raw) return { ...DEFAULT_RECOMMENDATION_PREFERENCES };
      const value = JSON.parse(raw) as Partial<RecommendationPreferences>;
      return {
        enabled: value.enabled !== false,
        categories: Array.isArray(value.categories) ? value.categories.filter(item => typeof item === 'string').slice(0, 20) : [],
        styles: Array.isArray(value.styles) ? value.styles.filter(item => typeof item === 'string').slice(0, 20) : [],
        minimumPrice: typeof value.minimumPrice === 'number' && Number.isFinite(value.minimumPrice) && value.minimumPrice >= 0 ? value.minimumPrice : null,
        maximumPrice: typeof value.maximumPrice === 'number' && Number.isFinite(value.maximumPrice) && value.maximumPrice >= 0 ? value.maximumPrice : null,
        currency: typeof value.currency === 'string' ? value.currency.slice(0, 3).toUpperCase() : '',
        country: typeof value.country === 'string' ? value.country.slice(0, 80) : '',
        state: typeof value.state === 'string' ? value.state.slice(0, 80) : '',
      };
    } catch {
      return { ...DEFAULT_RECOMMENDATION_PREFERENCES };
    }
  },

  saveRecommendationPreferences(scope: string, preferences: RecommendationPreferences): void {
    const storage = scope.startsWith('session:') ? sessionStorage : localStorage;
    storage.setItem(`${RECOMMENDATION_PREFERENCES_KEY}:${scope}`, JSON.stringify(preferences));
    if (!preferences.enabled) {
      storage.removeItem(`${RECOMMENDATION_EVENTS_KEY}:${scope}`);
      clearSearchHistoryForScope(scope);
      try {
        const legacyEvents: DiscoveryEvent[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.DISCOVERY_EVENTS) || '[]');
        const owner = scope.startsWith('user:') ? scope.slice('user:'.length) : undefined;
        const session = scope.startsWith('session:') ? scope.slice('session:'.length) : undefined;
        localStorage.setItem(STORAGE_KEYS.DISCOVERY_EVENTS, JSON.stringify(legacyEvents.filter(event =>
          owner ? event.userId !== owner : event.sessionId !== session,
        )));
      } catch {
        localStorage.removeItem(STORAGE_KEYS.DISCOVERY_EVENTS);
      }
    }
    window.dispatchEvent(new CustomEvent('atelier_recommendations_updated', { detail: scope }));
  },

  getRecommendationEvents(scope: string): DiscoveryEvent[] {
    try {
      const storage = scope.startsWith('session:') ? sessionStorage : localStorage;
      const stored = storage.getItem(`${RECOMMENDATION_EVENTS_KEY}:${scope}`);
      if (!stored) return [];
      const cutoff = Date.now() - RECOMMENDATION_RETENTION_MS;
      const events = (JSON.parse(stored) as DiscoveryEvent[]).filter(event => {
        const timestamp = Date.parse(event.timestamp);
        return typeof event.itemId === 'string'
          && Number.isFinite(timestamp)
          && timestamp >= cutoff
          && ['IMPRESSION', 'VIEW', 'LIKE', 'SAVE', 'SHARE', 'ENQUIRY', 'HIDE', 'DISMISS', 'NOT_INTERESTED'].includes(event.eventType);
      }).slice(-RECOMMENDATION_EVENT_LIMIT);
      return events;
    } catch {
      return [];
    }
  },

  recordRecommendationEvent(
    itemId: string,
    eventType: RecommendationEventType,
    scope: string,
    listing?: Pick<ClothPost, 'categoryId' | 'listingType' | 'tags'>,
    recommendationReason?: string,
  ): void {
    if (!itemId || !this.getRecommendationPreferences(scope).enabled) return;
    const storage = scope.startsWith('session:') ? sessionStorage : localStorage;
    const key = `${RECOMMENDATION_EVENTS_KEY}:${scope}`;
    const events = this.getRecommendationEvents(scope);
    const now = Date.now();
    const deduplicationWindow = eventType === 'VIEW' ? 30 * 60_000 : 5 * 60_000;
    const isDuplicate = events.some(event =>
      event.itemId === itemId
      && event.eventType === eventType
      && now - Date.parse(event.timestamp) < deduplicationWindow,
    );
    if (isDuplicate) return;
    events.push({
      itemId,
      eventType,
      timestamp: new Date(now).toISOString(),
      sessionId: scope,
      categoryId: listing?.categoryId,
      listingType: listing?.listingType,
      tags: listing?.tags?.slice(0, 20),
      recommendationReason: recommendationReason?.slice(0, 120),
    });
    storage.setItem(key, JSON.stringify(events.slice(-RECOMMENDATION_EVENT_LIMIT)));
    window.dispatchEvent(new CustomEvent('atelier_recommendations_updated', { detail: scope }));
  },

  resetRecommendationData(scope: string): void {
    this.saveRecommendationPreferences(scope, { ...DEFAULT_RECOMMENDATION_PREFERENCES });
    clearSearchHistoryForScope(scope);
  },

  getDiscoveryEvents(): DiscoveryEvent[] {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.DISCOVERY_EVENTS);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  },

  recordSearchTerm(term: string, userId?: string): void {
    const normalizedTerm = term.trim().toLowerCase();
    if (normalizedTerm.length < 2) return;
    if (!this.getRecommendationPreferences(this.getRecommendationScope(userId)).enabled) return;
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.SEARCH_HISTORY);
      const history: Record<string, { term: string; count: number; lastSearched: string }[]> = stored ? JSON.parse(stored) : {};
      const key = userId || 'guest';
      const userHistory = history[key] || [];
      const existing = userHistory.find(item => item.term === normalizedTerm);
      if (existing) {
        existing.count += 1;
        existing.lastSearched = new Date().toISOString();
      } else {
        userHistory.push({ term: normalizedTerm, count: 1, lastSearched: new Date().toISOString() });
      }
      history[key] = userHistory
        .sort((a, b) => new Date(b.lastSearched).getTime() - new Date(a.lastSearched).getTime())
        .slice(0, 30);
      localStorage.setItem(STORAGE_KEYS.SEARCH_HISTORY, JSON.stringify(history));
    } catch {
      // Search personalization is optional and must never block browsing.
    }
  },

  getSearchHistory(userId?: string): string[] {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.SEARCH_HISTORY);
      const history: Record<string, { term: string; count: number; lastSearched: string }[]> = stored ? JSON.parse(stored) : {};
      return (history[userId || 'guest'] || []).map(item => item.term);
    } catch {
      return [];
    }
  },

  // USERS
  getUsers(): User[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.USERS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  getSavedPhotos(): SavedPhoto[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SAVED_PHOTOS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveSavedPhotos(photos: SavedPhoto[]): void {
    localStorage.setItem(STORAGE_KEYS.SAVED_PHOTOS, JSON.stringify(photos));
    window.dispatchEvent(new CustomEvent('atelier_saved_photos_updated'));
  },

  addSavedPhoto(photo: Omit<SavedPhoto, 'id' | 'savedAt'>): SavedPhoto | null {
    const currentUser = this.getCurrentUser();
    if (!currentUser) return null;

    const photos = this.getSavedPhotos().filter(item => item.url !== photo.url);
    const added: SavedPhoto = {
      ...photo,
      id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      savedAt: new Date().toISOString(),
    };

    const updated = [added, ...photos].slice(0, 120);
    this.saveSavedPhotos(updated);
    return added;
  },

  removeSavedPhoto(id: string): void {
    this.saveSavedPhotos(this.getSavedPhotos().filter(photo => photo.id !== id));
  },

  saveUsers(users: User[]): void {
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
    window.dispatchEvent(new CustomEvent('atelier_users_updated'));
  },

  upsertUser(user: User): User {
    const users = this.getUsers();
    const index = users.findIndex(existing => existing.id === user.id);
    if (index >= 0) users[index] = { ...users[index], ...user };
    else {
      users.push(user);
    }
    this.saveUsers(users);
    this.setCurrentUser(index >= 0 ? users[index] : user);
    return index >= 0 ? users[index] : user;
  },

  getCurrentUser(): User | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  setCurrentUser(user: User | null): void {
    if (user) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    }
    window.dispatchEvent(new CustomEvent('atelier_auth_changed', { detail: user }));
  },

  createUser(userData: Omit<User, 'id' | 'createdAt' | 'followers' | 'isPromoted' | 'isBlocked'>): User {
    const users = this.getUsers();
    const newUser: User = {
      ...userData,
      id: `usr-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      createdAt: new Date().toISOString(),
      followers: [],
      isPromoted: false,
      isBlocked: false
    };
    users.push(newUser);
    this.saveUsers(users);
    this.setCurrentUser(newUser);
    return newUser;
  },

  updateUser(id: string, updates: Partial<User>): User | null {
    const users = this.getUsers();
    const index = users.findIndex(u => u.id === id);
    if (index === -1) return null;
    
    users[index] = { ...users[index], ...updates };
    this.saveUsers(users);

    // Update active user if self
    const current = this.getCurrentUser();
    if (current && current.id === id) {
      this.setCurrentUser(users[index]);
    }

    // Keep saved listings aligned with the merchant's current public profile details.
    if (updates.name || updates.avatarUrl || updates.handle || updates.isPromoted !== undefined || updates.whatsappNumber !== undefined) {
      const posts = this.getPosts();
      let changed = false;
      const updatedPosts = posts.map(p => {
        if (p.authorId === id) {
          changed = true;
          return {
            ...p,
            authorName: updates.name || p.authorName,
            authorAvatar: updates.avatarUrl !== undefined ? updates.avatarUrl : p.authorAvatar,
            authorHandle: updates.handle || p.authorHandle,
            authorWhatsapp: updates.whatsappNumber !== undefined ? updates.whatsappNumber : p.authorWhatsapp,
            isPromoted: updates.isPromoted !== undefined ? updates.isPromoted : p.isPromoted
          };
        }
        return p;
      });
      if (changed) {
        this.savePosts(updatedPosts);
      }
    }

    return users[index];
  },

  deleteUser(id: string): void {
    const deletingCurrentUser = this.getCurrentUser()?.id === id;
    const deletedPostIds = new Set(this.getPosts().filter(post => post.authorId === id).map(post => post.id));
    this.saveUsers(this.getUsers()
      .filter(user => user.id !== id)
      .map(user => ({
        ...user,
        followers: Array.isArray(user.followers) ? user.followers.filter(followerId => followerId !== id) : [],
      })));
    this.savePosts(this.getPosts().filter(post => post.authorId !== id));
    const collections = this.getSellerCollections().filter(collection => collection.sellerId !== id);
    localStorage.setItem(STORAGE_KEYS.SELLER_COLLECTIONS, JSON.stringify(collections));
    if (deletedPostIds.size > 0) {
      this.saveSavedPhotos(this.getSavedPhotos().filter(photo => !photo.postId || !deletedPostIds.has(photo.postId)));
    }
    const messages = this.getAllMessages().filter(message => message.senderId !== id && message.recipientId !== id);
    localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(messages));
    const requests = this.getFabricRequests().filter(request => request.buyerId !== id && request.sellerId !== id);
    localStorage.setItem(STORAGE_KEYS.FABRIC_REQUESTS, JSON.stringify(requests));
    const discoveryEvents = this.getDiscoveryEvents().filter(event => event.userId !== id);
    localStorage.setItem(STORAGE_KEYS.DISCOVERY_EVENTS, JSON.stringify(discoveryEvents));
    const notifications = this.getNotifications().filter(notification => notification.userId !== id);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifications));
    const searchHistory = localStorage.getItem(STORAGE_KEYS.SEARCH_HISTORY);
    if (searchHistory) {
      try {
        const parsed = JSON.parse(searchHistory) as Record<string, unknown>;
        delete parsed[id];
        localStorage.setItem(STORAGE_KEYS.SEARCH_HISTORY, JSON.stringify(parsed));
      } catch {
        localStorage.removeItem(STORAGE_KEYS.SEARCH_HISTORY);
      }
    }
    localStorage.removeItem(`${RECOMMENDATION_PREFERENCES_KEY}:user:${id}`);
    localStorage.removeItem(`${RECOMMENDATION_EVENTS_KEY}:user:${id}`);
    if (deletingCurrentUser) {
      localStorage.removeItem(STORAGE_KEYS.SAVED_PHOTOS);
      localStorage.removeItem(STORAGE_KEYS.COLLECTION_PACKAGES);
    }
    window.dispatchEvent(new CustomEvent('atelier_posts_updated'));
    window.dispatchEvent(new CustomEvent('atelier_collections_updated'));
    window.dispatchEvent(new CustomEvent('atelier_saved_photos_updated'));
    window.dispatchEvent(new CustomEvent('atelier_notifications_updated'));
  },

  addSecondaryAdmin(email: string): { success: boolean; message: string; user?: User } {
    const users = this.getUsers();
    const existing = users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (existing) {
      if (existing.role === 'admin') {
        return { success: false, message: 'This email is already registered as an administrator.' };
      }
      // Upgrade existing user to admin
      existing.role = 'admin';
      existing.addedByEmail = 'supabase-admin';
      this.saveUsers(users);
      return { success: true, message: `Upgraded ${existing.name} (${email}) to Administrator.`, user: existing };
    }

    // Create fresh sub-admin
    const newAdmin: User = {
      id: `admin-sub-${Date.now()}`,
      email,
      name: email.split('@')[0],
      role: 'admin',
      phone: '+1 000 000 0000',
      countryCode: '+1',
      location: { country: 'United States', state: 'New York', city: 'New York City' },
      handle: `@${email.split('@')[0].replace(/[^a-zA-Z0-9]/g, '')}_admin`,
      isPromoted: false,
      isBlocked: false,
      followers: [],
      createdAt: new Date().toISOString(),
      isSuperAdmin: false,
      addedByEmail: 'supabase-admin'
    };
    users.push(newAdmin);
    this.saveUsers(users);
    return { success: true, message: `Added ${email} as Administrator successfully.`, user: newAdmin };
  },

  deleteSecondaryAdmin(adminId: string, actingUser: User): { success: boolean; message: string } {
    if (!actingUser.isSuperAdmin) {
      return { success: false, message: 'Only the Super Administrator can remove administrators.' };
    }
    const users = this.getUsers();
    const target = users.find(u => u.id === adminId);
    if (!target) return { success: false, message: 'Administrator not found.' };
    const filtered = users.filter(u => u.id !== adminId);
    this.saveUsers(filtered);
    return { success: true, message: `Administrator ${target.email} was removed.` };
  },

  warnUser(userId: string, note: string): { success: boolean; message: string } {
    const users = this.getUsers();
    const target = users.find(u => u.id === userId);
    if (!target) return { success: false, message: 'User not found.' };

    target.isWarned = true;
    target.warningNote = note.trim().slice(0, 500) || 'Warning issued by administrator.';
    this.saveUsers(users);

    this.sendGeneralMessage({
      recipientId: userId,
      recipientName: target.name,
      senderId: 'atelier-system',
      senderName: 'Atelier Team',
      senderRole: 'admin',
      title: 'Account Notice',
      content: `Hello ${target.name}, this is an official notice from Atelier Marketplace. ${target.warningNote}`,
    });

    return { success: true, message: `Warning sent to ${target.name}.` };
  },

  // POSTS
  getPosts(): ClothPost[] {
    try {
      if (localStorage.getItem(STORAGE_KEYS.REVIEW_RATING_CACHE_MIGRATION) !== 'complete') {
        const stored = localStorage.getItem(STORAGE_KEYS.POSTS);
        if (stored) {
          const legacyPosts = JSON.parse(stored) as ClothPost[];
          if (!Array.isArray(legacyPosts)) throw new Error('Stored listing cache has an invalid format.');
          localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(legacyPosts.map(post => ({
            ...post,
            rating: 0,
            ratingCount: 0,
            ratingsByUser: undefined,
          }))));
        }
        localStorage.setItem(STORAGE_KEYS.REVIEW_RATING_CACHE_MIGRATION, 'complete');
      }
      const data = localStorage.getItem(STORAGE_KEYS.POSTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  savePosts(posts: ClothPost[]): void {
    localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(posts));
    window.dispatchEvent(new CustomEvent('atelier_posts_updated'));
  },

  getCollectionPackageState(): { freeSlots: number; unlockedSlots: number } {
    const stored = localStorage.getItem(STORAGE_KEYS.COLLECTION_PACKAGES);
    const parsed = stored ? JSON.parse(stored) : null;
    const current = parsed || { freeSlots: 5, unlockedSlots: 5 };
    return {
      freeSlots: Math.max(0, Number(current.freeSlots) || 5),
      unlockedSlots: Math.max(0, Number(current.unlockedSlots) || 5),
    };
  },

  updateCollectionPackageState(unlockedSlots: number): { freeSlots: number; unlockedSlots: number } {
    const next = {
      freeSlots: 5,
      unlockedSlots: Math.max(5, Math.min(50, Number(unlockedSlots) || 5)),
    };
    localStorage.setItem(STORAGE_KEYS.COLLECTION_PACKAGES, JSON.stringify(next));
    return next;
  },

  getSellerCollections(sellerId?: string): SellerCollection[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SELLER_COLLECTIONS);
      const collections: SellerCollection[] = data ? JSON.parse(data) : [];
      return sellerId ? collections.filter(collection => collection.sellerId === sellerId) : collections;
    } catch {
      return [];
    }
  },

  replaceSellerCollections(sellerId: string, sellerCollections: SellerCollection[]): void {
    const otherCollections = this.getSellerCollections().filter(collection => collection.sellerId !== sellerId);
    localStorage.setItem(STORAGE_KEYS.SELLER_COLLECTIONS, JSON.stringify([...sellerCollections, ...otherCollections]));
    window.dispatchEvent(new CustomEvent('atelier_collections_updated'));
  },

  saveSellerCollection(collection: Omit<SellerCollection, 'id' | 'createdAt'>): SellerCollection {
    const next: SellerCollection = {
      ...collection,
      id: `collection-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    };
    const collections = this.getSellerCollections();
    localStorage.setItem(STORAGE_KEYS.SELLER_COLLECTIONS, JSON.stringify([next, ...collections]));
    window.dispatchEvent(new CustomEvent('atelier_collections_updated'));
    return next;
  },

  createPost(postData: Omit<ClothPost, 'id' | 'likes' | 'saves' | 'createdAt'>): { success: boolean; post?: ClothPost; message?: string } {
    const author = this.getUsers().find(u => u.id === postData.authorId);
    if (author?.isBlocked) {
      return { success: false, message: 'Your account has been restricted by an administrator. You cannot create new posts.' };
    }

    const posts = this.getPosts();
    const newPost: ClothPost = {
      ...postData,
      id: `post-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      likes: [],
      saves: [],
      rating: 0,
      ratingCount: 0,
      createdAt: new Date().toISOString()
    };
    posts.unshift(newPost);
    this.savePosts(posts);
    return { success: true, post: newPost };
  },

  deletePost(postId: string, userId: string, isAdmin: boolean): boolean {
    const posts = this.getPosts();
    const post = posts.find(p => p.id === postId);
    if (!post) return false;
    if (post.authorId !== userId && !isAdmin) return false;
    
    const filtered = posts.filter(p => p.id !== postId);
    this.savePosts(filtered);
    return true;
  },

  toggleLikePost(postId: string, userId: string): { likesCount: number; isLiked: boolean } {
    const posts = this.getPosts();
    const post = posts.find(p => p.id === postId);
    if (!post) return { likesCount: 0, isLiked: false };

    const likedIndex = post.likes.indexOf(userId);
    let isLiked = false;
    if (likedIndex >= 0) {
      post.likes.splice(likedIndex, 1);
      isLiked = false;
    } else {
      post.likes.push(userId);
      isLiked = true;
      const liker = this.getUsers().find(user => user.id === userId);
      if (userId !== post.authorId && liker) {
        const handle = liker.handle || liker.name;
        this.addNotification(post.authorId, 'New like', `@${handle.replace(/^@/, '')} liked your ${post.title || 'post'}.`, 'like', `/@${encodeURIComponent(handle.replace(/^@/, ''))}/post/${encodeURIComponent(post.id)}`);
      }
    }
    this.savePosts(posts);
    return { likesCount: post.likes.length, isLiked };
  },

  toggleSavePost(postId: string, userId: string): { savesCount: number; isSaved: boolean } {
    const posts = this.getPosts();
    const post = posts.find(p => p.id === postId);
    if (!post) return { savesCount: 0, isSaved: false };

    const savedIndex = post.saves.indexOf(userId);
    let isSaved = false;
    if (savedIndex >= 0) {
      post.saves.splice(savedIndex, 1);
      isSaved = false;
    } else {
      post.saves.push(userId);
      isSaved = true;
    }
    this.savePosts(posts);
    return { savesCount: post.saves.length, isSaved };
  },

  reconcilePostEngagement(postId: string, updates: Partial<Pick<ClothPost, 'likes' | 'saves' | 'rating' | 'ratingCount'>>): void {
    const posts = this.getPosts();
    const post = posts.find(item => item.id === postId);
    if (!post) return;
    Object.assign(post, updates);
    this.savePosts(posts);
  },

  toggleFollowUser(targetUserId: string, currentUserId: string): { followersCount: number; isFollowing: boolean } {
    if (targetUserId === currentUserId) return { followersCount: 0, isFollowing: false };
    const users = this.getUsers();
    const target = users.find(u => u.id === targetUserId);
    if (!target) return { followersCount: 0, isFollowing: false };

    target.followers = Array.isArray(target.followers) ? target.followers : [];
    const index = target.followers.indexOf(currentUserId);
    let isFollowing = false;
    if (index >= 0) {
      target.followers.splice(index, 1);
      isFollowing = false;
    } else {
      target.followers.push(currentUserId);
      isFollowing = true;
      const follower = users.find(u => u.id === currentUserId);
      const handle = follower?.handle || follower?.name || 'Someone';
      this.addNotification(targetUserId, 'New follower', `@${handle.replace(/^@/, '')} is now following you.`, 'follow');
    }
    this.saveUsers(users);
    return { followersCount: target.followers.length, isFollowing };
  },

  // PROMOTION PLANS
  getPromoPlans(): AdminPromoPlan[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PROMO_PLANS);
      return data ? JSON.parse(data) : DEFAULT_PROMO_PLANS;
    } catch {
      return DEFAULT_PROMO_PLANS;
    }
  },

  savePromoPlans(plans: AdminPromoPlan[]): void {
    localStorage.setItem(STORAGE_KEYS.PROMO_PLANS, JSON.stringify(plans));
    window.dispatchEvent(new CustomEvent('atelier_plans_updated'));
  },

  updatePromoPlan(id: string, updates: Partial<AdminPromoPlan>): AdminPromoPlan[] {
    const plans = this.getPromoPlans();
    const updated = plans.map(p => p.id === id ? { ...p, ...updates } : p);
    this.savePromoPlans(updated);
    return updated;
  },

  // STRUCTURED FABRIC REQUESTS
  getFabricRequests(): FabricRequest[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.FABRIC_REQUESTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveFabricRequests(requests: FabricRequest[]): void {
    localStorage.setItem(STORAGE_KEYS.FABRIC_REQUESTS, JSON.stringify(requests));
    window.dispatchEvent(new CustomEvent('atelier_requests_updated'));
  },

  createFabricRequest(request: Omit<FabricRequest, 'id' | 'status' | 'createdAt' | 'updatedAt'>): FabricRequest {
    const now = new Date().toISOString();
    const created: FabricRequest = {
      ...request,
      id: `request-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      status: 'new',
      createdAt: now,
      updatedAt: now,
    };
    this.saveFabricRequests([created, ...this.getFabricRequests()]);
    return created;
  },

  updateFabricRequestStatus(id: string, status: FabricRequestStatus): FabricRequest | null {
    const requests = this.getFabricRequests();
    const index = requests.findIndex(request => request.id === id);
    if (index < 0) return null;
    requests[index] = { ...requests[index], status, updatedAt: new Date().toISOString() };
    this.saveFabricRequests(requests);
    return requests[index];
  },

  // DIRECT MESSAGING
  getMessages(user1Id: string, user2Id?: string): DirectMessage[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.MESSAGES);
      const msgs: DirectMessage[] = data ? JSON.parse(data) : [];
      if (!user2Id) {
        return msgs.filter(m => m.senderId === user1Id || m.recipientId === user1Id);
      }
      return msgs.filter(
        m => (m.senderId === user1Id && m.recipientId === user2Id) ||
             (m.senderId === user2Id && m.recipientId === user1Id)
      );
    } catch {
      return [];
    }
  },

  sendMessage(message: Omit<DirectMessage, 'id' | 'timestamp' | 'isRead'> & { type?: 'chat' | 'general' }): DirectMessage {
    const all = this.getAllMessages();
    const newMsg: DirectMessage = {
      ...message,
      type: message.type || 'chat',
      id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      timestamp: new Date().toISOString(),
      isRead: false
    };
    all.push(newMsg);
    localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('atelier_message_received', { detail: newMsg }));

    if (newMsg.recipientId !== newMsg.senderId) {
      const preview = newMsg.content.trim();
      this.addNotification(
        newMsg.recipientId,
        `${newMsg.senderName} sent a message`,
        preview.length > 110 ? `${preview.slice(0, 107)}...` : preview,
        'message',
      );
    }

    return newMsg;
  },

  sendGeneralMessage(message: {
    recipientId: string;
    recipientName: string;
    senderId?: string;
    senderName: string;
    senderRole?: UserRole;
    title?: string;
    content: string;
  }): DirectMessage {
    return this.sendMessage({
      senderId: message.senderId || 'atelier-system',
      senderName: message.senderName,
      senderRole: message.senderRole || 'admin',
      recipientId: message.recipientId,
      recipientName: message.recipientName,
      postId: '',
      postTitle: message.title || 'General Inbox',
      content: message.content,
      type: 'general',
    });
  },

  getAllMessages(): DirectMessage[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.MESSAGES);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  markMessagesRead(userId: string): void {
    const messages = this.getAllMessages();
    let changed = false;
    const updated = messages.map(message => {
      if (message.recipientId !== userId || message.isRead) return message;
      changed = true;
      return { ...message, isRead: true };
    });
    if (changed) {
      localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('atelier_messages_read'));
    }
  },

  // BROADCASTS
  getBroadcasts(): BroadcastMessage[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.BROADCASTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  sendBroadcast(broadcast: Omit<BroadcastMessage, 'id' | 'createdAt'>): BroadcastMessage {
    const all = this.getBroadcasts();
    const newBroadcast: BroadcastMessage = {
      ...broadcast,
      id: `bcast-${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    all.unshift(newBroadcast);
    localStorage.setItem(STORAGE_KEYS.BROADCASTS, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('atelier_broadcast_received', { detail: newBroadcast }));
    return newBroadcast;
  }
};
