import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import {
  cacheCreditWallet,
  claimCreditMission,
  fetchCreditWallet,
  getCachedCreditWallet,
  initializeCreditPurchase,
  verifyCreditPurchase,
  type CreditWalletSnapshot,
} from '../services/merchantCredits';
import { isSupabaseConfigured, supabase } from '../services/supabase';

const COLORS = {
  background: '#0C0D10',
  surface: '#17181B',
  border: '#292A2E',
  text: '#F6F1E8',
  muted: '#A6A09A',
  gold: '#D5A45C',
  offline: '#E8B96E',
  error: '#F2A29A',
  success: '#A9D6B0',
};

function formatNaira(amount: number) {
  return `₦${amount.toLocaleString('en-NG')}`;
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed. Please try again.';
}

function isPaystackCheckoutUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && (url.hostname === 'paystack.com' || url.hostname.endsWith('.paystack.com'));
  } catch {
    return false;
  }
}

export default function WalletScreen() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [snapshot, setSnapshot] = useState<CreditWalletSnapshot | null>(null);
  const [syncedAt, setSyncedAt] = useState('');
  const [isOffline, setIsOffline] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [pendingReference, setPendingReference] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState('');
  const hasSnapshot = useRef(false);
  hasSnapshot.current = Boolean(snapshot);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let active = true;
    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) throw error;
        if (active) setSession(data.session);
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(friendlyError(error));
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setErrorMessage('');
      setNotice('');
      if (!nextSession) {
        setSnapshot(null);
        setSyncedAt('');
        setIsOffline(false);
        setPendingReference('');
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const refreshWallet = useCallback(async (showSpinner = true) => {
    if (!session?.access_token) return;
    if (showSpinner) setIsRefreshing(true);
    setErrorMessage('');
    try {
      const cached = await getCachedCreditWallet(session.user.id);
      if (cached) {
        setSnapshot(cached.snapshot);
        setSyncedAt(cached.syncedAt);
      }
    } catch (error) {
      setErrorMessage(friendlyError(error));
    }

    try {
      const fresh = await fetchCreditWallet(session.access_token);
      await cacheCreditWallet(session.user.id, fresh);
      setSnapshot(fresh);
      setSyncedAt(new Date().toISOString());
      setIsOffline(false);
    } catch (error) {
      setIsOffline(true);
      if (!hasSnapshot.current) setErrorMessage(friendlyError(error));
    } finally {
      setIsRefreshing(false);
      setIsLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    setIsLoading(true);
    void refreshWallet(false);
  }, [refreshWallet, session]);

  const signIn = async () => {
    if (!supabase) return;
    setBusyAction('signin');
    setErrorMessage('');
    setNotice('');
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
    } catch (error) {
      setErrorMessage(friendlyError(error));
    } finally {
      setBusyAction('');
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    setBusyAction('signout');
    setErrorMessage('');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      setErrorMessage(friendlyError(error));
    } finally {
      setBusyAction('');
    }
  };

  const startPurchase = async (packageId: string) => {
    if (!session?.access_token || isOffline) return;
    setBusyAction(packageId);
    setErrorMessage('');
    setNotice('');
    try {
      const purchase = await initializeCreditPurchase(session.access_token, packageId);
      if (!purchase.reference || !isPaystackCheckoutUrl(purchase.authorizationUrl)) {
        throw new Error('The payment service returned an invalid checkout link.');
      }
      setPendingReference(purchase.reference);
      await Linking.openURL(purchase.authorizationUrl);
      setNotice('Complete payment in the secure Paystack page, return here, then verify it.');
    } catch (error) {
      setErrorMessage(friendlyError(error));
      if (/connection|unavailable|network|respond/i.test(friendlyError(error))) setIsOffline(true);
    } finally {
      setBusyAction('');
    }
  };

  const verifyPurchase = async () => {
    if (!session?.access_token || !pendingReference || isOffline) return;
    setBusyAction('verify');
    setErrorMessage('');
    setNotice('');
    try {
      const result = await verifyCreditPurchase(session.access_token, pendingReference);
      if (result.status === 'pending') {
        setNotice('Payment is not confirmed yet. If you have just paid, wait a moment and verify again.');
        return;
      }
      setPendingReference('');
      setNotice(`${result.credits ?? 'Your'} credits are confirmed and ready to use.`);
      await refreshWallet(false);
    } catch (error) {
      setErrorMessage(friendlyError(error));
      if (/connection|unavailable|network|respond/i.test(friendlyError(error))) setIsOffline(true);
    } finally {
      setBusyAction('');
    }
  };

  const loadOlderHistory = async () => {
    if (!session?.access_token || !snapshot?.historyNextCursor || historyLoading || isOffline) return;
    setHistoryLoading(true);
    setErrorMessage('');
    try {
      const older = await fetchCreditWallet(session.access_token, snapshot.historyNextCursor);
      const merged = {
        ...snapshot,
        history: [...snapshot.history, ...older.history.filter(item =>
          !snapshot.history.some(existing => existing.id === item.id),
        )],
        historyNextCursor: older.historyNextCursor,
      };
      setSnapshot(merged);
      await cacheCreditWallet(session.user.id, merged);
    } catch (error) {
      setErrorMessage(friendlyError(error));
    } finally {
      setHistoryLoading(false);
    }
  };

  const claimMission = async (missionId: string) => {
    if (!session?.access_token || isOffline) return;
    setBusyAction(`mission:${missionId}`);
    setErrorMessage('');
    setNotice('');
    try {
      const result = await claimCreditMission(session.access_token, missionId);
      setNotice(`${result.creditsAwarded} bonus credits were added.`);
      await refreshWallet(false);
    } catch (error) {
      setErrorMessage(friendlyError(error));
      if (/connection|unavailable|network|respond/i.test(friendlyError(error))) setIsOffline(true);
    } finally {
      setBusyAction('');
    }
  };

  if (authLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centered}><ActivityIndicator color={COLORS.gold} /></View>
      </SafeAreaView>
    );
  }

  if (!isSupabaseConfigured || !supabase) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.title}>Wallet sign-in is not configured</Text>
          <Text style={styles.body}>
            Add the Supabase project URL and publishable/anon key to the mobile app environment, then rebuild.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}
        >
          <ScrollView contentContainerStyle={styles.authContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.eyebrow}>MERCHANT CREDITS</Text>
            <Text style={styles.title}>Sign in to your account</Text>
            <Text style={styles.body}>
              Use your existing Fabsattire account. Your wallet and purchases stay linked to the same merchant profile.
            </Text>
            <TextInput
              accessibilityLabel="Email address"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="Email address"
              placeholderTextColor={COLORS.muted}
              value={email}
              onChangeText={setEmail}
              style={styles.input}
            />
            <TextInput
              accessibilityLabel="Password"
              autoCapitalize="none"
              autoComplete="current-password"
              placeholder="Password"
              placeholderTextColor={COLORS.muted}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              style={styles.input}
            />
            {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
            <Pressable
              accessibilityRole="button"
              disabled={busyAction === 'signin' || !email.trim() || !password}
              onPress={() => void signIn()}
              style={[styles.primaryButton, (busyAction === 'signin' || !email.trim() || !password) && styles.disabled]}
            >
              {busyAction === 'signin'
                ? <ActivityIndicator color={COLORS.background} />
                : <Text style={styles.primaryButtonText}>Sign in securely</Text>}
            </Pressable>
            <Text style={styles.footnote}>Wallet balances and payments require an internet connection.</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={(
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void refreshWallet()}
            tintColor={COLORS.gold}
            colors={[COLORS.gold]}
            progressBackgroundColor={COLORS.surface}
          />
        )}
      >
        <View style={styles.topRow}>
          <View>
            <Text style={styles.eyebrow}>MERCHANT CREDITS</Text>
            <Text style={styles.title}>Your wallet</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={busyAction === 'signout'}
            onPress={() => void signOut()}
            style={styles.textButton}
          >
            <Text style={styles.textButtonLabel}>Sign out</Text>
          </Pressable>
        </View>

        {isOffline ? (
          <View style={styles.offlineBanner}>
            <Text style={styles.offlineText}>
              Offline · Showing saved data from {syncedAt ? new Date(syncedAt).toLocaleString() : 'your last sync'}.
              Purchases and rewards are unavailable until you reconnect.
            </Text>
          </View>
        ) : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
        {notice ? <Text accessibilityRole="status" style={styles.notice}>{notice}</Text> : null}

        {isLoading && !snapshot ? (
          <View style={styles.loading}><ActivityIndicator color={COLORS.gold} /></View>
        ) : snapshot ? (
          <>
            <View style={styles.balanceCard}>
              <Text style={styles.balanceLabel}>AVAILABLE CREDITS</Text>
              <Text style={styles.balanceAmount}>{snapshot.wallet.totalCredits.toLocaleString()}</Text>
              <View style={styles.balanceDetails}>
                <Text style={styles.balanceDetail}>Purchased {snapshot.wallet.purchasedCredits.toLocaleString()}</Text>
                <Text style={styles.balanceDetail}>Bonus {snapshot.wallet.bonusCredits.toLocaleString()}</Text>
              </View>
            </View>

            {pendingReference ? (
              <View style={styles.pendingCard}>
                <Text style={styles.cardTitle}>Payment awaiting verification</Text>
                <Text style={styles.body}>
                  Reference {pendingReference}. Return from Paystack after payment and verify to refresh your balance.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={Boolean(busyAction) || isOffline}
                  onPress={() => void verifyPurchase()}
                  style={[styles.secondaryButton, (Boolean(busyAction) || isOffline) && styles.disabled]}
                >
                  {busyAction === 'verify'
                    ? <ActivityIndicator color={COLORS.gold} />
                    : <Text style={styles.secondaryButtonText}>Verify payment</Text>}
                </Pressable>
              </View>
            ) : null}

            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Buy credits</Text>
              <Text style={styles.sectionCaption}>Secure checkout with Paystack</Text>
            </View>
            {snapshot.packages.filter((item) => item.isActive).map((item) => (
              <View key={item.id} style={styles.packageCard}>
                <View style={styles.packageTop}>
                  <View>
                    <Text style={styles.packageName}>{item.name}</Text>
                    <Text style={styles.packageCredits}>{item.credits.toLocaleString()} credits</Text>
                  </View>
                  {item.label ? <Text style={styles.packageLabel}>{item.label}</Text> : null}
                </View>
                <View style={styles.packageBottom}>
                  <Text style={styles.packagePrice}>{formatNaira(item.priceNgn)}</Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={Boolean(busyAction) || isOffline}
                    onPress={() => void startPurchase(item.id)}
                    style={[styles.buyButton, (Boolean(busyAction) || isOffline) && styles.disabled]}
                  >
                    {busyAction === item.id
                      ? <ActivityIndicator color={COLORS.background} />
                      : <Text style={styles.buyButtonText}>Choose pack</Text>}
                  </Pressable>
                </View>
              </View>
            ))}

            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Earn bonus credits</Text>
              <Text style={styles.sectionCaption}>Verified progress only</Text>
            </View>
            {snapshot.missions.map((mission) => {
              const claimable = mission.status === 'claimable';
              const claimed = mission.status === 'claimed';
              return (
                <View key={mission.id} style={styles.missionCard}>
                  <View style={styles.missionHeading}>
                    <Text style={styles.cardTitle}>{mission.name}</Text>
                    <Text style={styles.missionReward}>+{mission.rewardCredits}</Text>
                  </View>
                  <Text style={styles.body}>{mission.description}</Text>
                  <View style={styles.missionFooter}>
                    <Text style={styles.missionProgress}>
                      {claimed ? 'Reward claimed' : `${mission.progress} / ${mission.target}`}
                    </Text>
                    {claimable ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={Boolean(busyAction) || isOffline}
                        onPress={() => void claimMission(mission.id)}
                        style={[styles.missionButton, (Boolean(busyAction) || isOffline) && styles.disabled]}
                      >
                        {busyAction === `mission:${mission.id}`
                          ? <ActivityIndicator color={COLORS.gold} />
                          : <Text style={styles.missionButtonText}>Claim</Text>}
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}

            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Recent activity</Text>
            </View>
            {snapshot.history.length ? snapshot.history.map((entry) => (
              <View key={entry.id} style={styles.historyRow}>
                <View style={styles.historyCopy}>
                  <Text style={styles.historyTitle}>{entry.description}</Text>
                  <Text style={styles.historyDate}>{new Date(entry.createdAt).toLocaleDateString()}</Text>
                </View>
                <Text style={[styles.historyAmount, entry.credits > 0 ? styles.creditIn : styles.creditOut]}>
                  {entry.credits > 0 ? '+' : ''}{entry.credits}
                </Text>
              </View>
            )) : (
              <Text style={styles.body}>Credit activity will appear here after your first wallet transaction.</Text>
            )}
            {snapshot.historyNextCursor ? (
              <Pressable
                accessibilityRole="button"
                disabled={historyLoading || isOffline}
                onPress={() => void loadOlderHistory()}
                style={[styles.secondaryButton, (historyLoading || isOffline) && styles.disabled]}
              >
                {historyLoading
                  ? <ActivityIndicator color={COLORS.gold} />
                  : <Text style={styles.secondaryButtonText}>Load older activity</Text>}
              </Pressable>
            ) : null}
          </>
        ) : !isLoading ? (
          <View style={styles.emptyState}>
            <Text style={styles.cardTitle}>Wallet details are not available</Text>
            <Text style={styles.body}>Reconnect and refresh to load the latest balance from the server.</Text>
            <Pressable accessibilityRole="button" onPress={() => void refreshWallet()} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  authContent: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  content: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 36 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  eyebrow: { color: COLORS.gold, fontSize: 10, fontWeight: '700', letterSpacing: 2 },
  title: { color: COLORS.text, fontSize: 30, fontWeight: '600', marginTop: 8 },
  body: { color: COLORS.muted, fontSize: 13, lineHeight: 20, marginTop: 8 },
  input: {
    minHeight: 50,
    marginTop: 14,
    paddingHorizontal: 14,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
  },
  primaryButton: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
    backgroundColor: COLORS.gold,
    borderRadius: 10,
  },
  primaryButtonText: { color: COLORS.background, fontSize: 14, fontWeight: '700' },
  footnote: { color: COLORS.muted, fontSize: 12, lineHeight: 18, marginTop: 16 },
  textButton: { paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: COLORS.border, borderRadius: 9 },
  textButtonLabel: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
  balanceCard: { padding: 20, backgroundColor: '#282217', borderWidth: 1, borderColor: '#5C4729', borderRadius: 16 },
  balanceLabel: { color: COLORS.offline, fontSize: 10, fontWeight: '700', letterSpacing: 1.8 },
  balanceAmount: { color: COLORS.text, fontSize: 42, fontWeight: '600', marginTop: 7 },
  balanceDetails: { flexDirection: 'row', gap: 18, marginTop: 10 },
  balanceDetail: { color: '#D2C5AF', fontSize: 12 },
  offlineBanner: { marginBottom: 14, padding: 12, backgroundColor: '#35291A', borderRadius: 9 },
  offlineText: { color: COLORS.offline, fontSize: 12, lineHeight: 18 },
  error: { color: COLORS.error, fontSize: 13, lineHeight: 19, marginVertical: 10 },
  notice: { color: COLORS.success, fontSize: 13, lineHeight: 19, marginVertical: 10 },
  loading: { paddingVertical: 48 },
  sectionHeading: { marginTop: 26, marginBottom: 11 },
  sectionTitle: { color: COLORS.text, fontSize: 21, fontWeight: '600' },
  sectionCaption: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  packageCard: { marginBottom: 10, padding: 15, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12 },
  packageTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  packageName: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  packageCredits: { color: COLORS.muted, fontSize: 12, marginTop: 4 },
  packageLabel: { overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5, color: COLORS.gold, backgroundColor: '#302719', borderRadius: 12, fontSize: 10, fontWeight: '700' },
  packageBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 15 },
  packagePrice: { color: COLORS.text, fontSize: 17, fontWeight: '600' },
  buyButton: { minWidth: 112, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: COLORS.gold, borderRadius: 8 },
  buyButtonText: { color: COLORS.background, fontSize: 12, fontWeight: '700' },
  pendingCard: { marginTop: 14, padding: 14, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.gold, borderRadius: 12 },
  cardTitle: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  secondaryButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', marginTop: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: COLORS.gold, borderRadius: 8 },
  secondaryButtonText: { color: COLORS.gold, fontSize: 12, fontWeight: '700' },
  missionCard: { marginBottom: 9, padding: 14, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 11 },
  missionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  missionReward: { color: COLORS.gold, fontSize: 13, fontWeight: '700' },
  missionFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  missionProgress: { color: COLORS.muted, fontSize: 11 },
  missionButton: { minWidth: 68, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: COLORS.gold, borderRadius: 7 },
  missionButtonText: { color: COLORS.gold, fontSize: 11, fontWeight: '700' },
  historyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  historyCopy: { flex: 1 },
  historyTitle: { color: COLORS.text, fontSize: 12, lineHeight: 17 },
  historyDate: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  historyAmount: { fontSize: 13, fontWeight: '700' },
  creditIn: { color: COLORS.success },
  creditOut: { color: COLORS.error },
  emptyState: { paddingVertical: 28 },
  disabled: { opacity: 0.45 },
});
