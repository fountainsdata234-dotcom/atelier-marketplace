import React, { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { api } from '../services/api';
import { disableWebPushNotifications, enableWebPushNotifications, getWebPushSubscription, persistWebPushSubscription } from '../services/webPush';

type PushStatus = 'checking' | 'ready' | 'enabled' | 'unsupported' | 'unconfigured' | 'error';

interface PushNotificationSettingsProps {
  isDarkMode: boolean;
}

export const PushNotificationSettings: React.FC<PushNotificationSettingsProps> = ({ isDarkMode }) => {
  const [status, setStatus] = useState<PushStatus>('checking');
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const checkSupport = async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setStatus('unsupported');
        return;
      }
      try {
        const { publicKey } = await api.getWebPushVapidPublicKey();
        if (!active) return;
        if (!publicKey) {
          setStatus('unconfigured');
          return;
        }
        const subscription = await getWebPushSubscription();
        if (subscription) await persistWebPushSubscription(subscription);
        if (active) setStatus(subscription ? 'enabled' : 'ready');
      } catch {
        if (active) setStatus('unconfigured');
      }
    };
    void checkSupport();
    return () => { active = false; };
  }, []);

  const toggleNotifications = async () => {
    setIsBusy(true);
    setMessage('');
    try {
      if (status === 'enabled') {
        await disableWebPushNotifications();
        setStatus('ready');
        setMessage('Phone alerts are turned off on this device.');
      } else {
        await enableWebPushNotifications();
        setStatus('enabled');
        setMessage('Phone alerts are enabled on this device.');
      }
    } catch (error) {
      setStatus(status === 'enabled' ? 'enabled' : 'error');
      setMessage(error instanceof Error ? error.message : 'Phone alert settings could not be updated.');
    } finally {
      setIsBusy(false);
    }
  };

  const cardStyle = isDarkMode
    ? 'border-neutral-800 bg-neutral-950/60 text-neutral-300'
    : 'border-neutral-200 bg-white text-neutral-700';
  const buttonStyle = isDarkMode
    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
    : 'border-amber-600/30 bg-amber-50 text-amber-800 hover:bg-amber-100';

  return (
    <section className={`mx-2 mt-2 rounded-2xl border p-3 ${cardStyle}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold">Phone notifications</p>
          <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
            Get alerts from merchants you follow when this site is closed.
          </p>
        </div>
        {status === 'ready' || status === 'enabled' ? (
          <button
            type="button"
            onClick={() => void toggleNotifications()}
            disabled={isBusy}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-[10px] font-bold disabled:opacity-50 ${buttonStyle}`}
          >
            {status === 'enabled' ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
            {isBusy ? 'Saving…' : status === 'enabled' ? 'Turn off' : 'Enable'}
          </button>
        ) : (
          <span className="shrink-0 text-[10px] text-neutral-500">
            {status === 'checking' ? 'Checking…' : status === 'unsupported' ? 'Not supported' : status === 'unconfigured' ? 'Setup required' : 'Unavailable'}
          </span>
        )}
      </div>
      {(message || status === 'unconfigured' || status === 'unsupported') && (
        <p role="status" className="mt-2 text-[10px] leading-relaxed text-neutral-500">
          {message || (status === 'unconfigured'
            ? 'Phone alerts need VAPID keys configured on the server. Inbox alerts will still appear when you open the site.'
            : 'Use a supported browser and allow notifications to receive phone alerts.')}
        </p>
      )}
    </section>
  );
};
