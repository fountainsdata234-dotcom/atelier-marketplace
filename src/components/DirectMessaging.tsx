import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Send, MessageSquare, Phone, User as UserIcon, Scissors, ArrowLeft, Check, CheckCheck, Megaphone, ReceiptText, Inbox } from 'lucide-react';
import { User, DirectMessage, ClothPost, AppNotification } from '../types';
import { storageService } from '../services/storage';
import { api } from '../services/api';
import { buildGuidedInquiryMessage } from '../utils/guidedInquiry';
import { safeCustomerErrorMessage } from '../utils/customerMessages';

const renderMessageContent = (content: string): React.ReactNode[] => content.split(/(https:\/\/[^\s]+)/g).map((part, index) => {
  if (!part.startsWith('https://')) return part;
  try {
    const url = new URL(part);
    if (url.protocol !== 'https:') return part;
    return <a key={`${index}-${url.href}`} href={url.href} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">{part}</a>;
  } catch {
    return part;
  }
});

interface DirectMessagingProps {
  currentUser: User;
  recipientUser?: User | null;
  selectedPost?: ClothPost | null;
  onClose: () => void;
  isDarkMode: boolean;
}

export const DirectMessaging: React.FC<DirectMessagingProps> = ({
  currentUser,
  recipientUser: initialRecipient,
  selectedPost,
  onClose,
  isDarkMode
}) => {
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [activePartner, setActivePartner] = useState<User | null>(initialRecipient || null);
  const [inputText, setInputText] = useState('');
  const isMerchant = currentUser.role === 'tailor' || currentUser.role === 'fabric_seller';
  const [activeTab, setActiveTab] = useState<'requests' | 'conversations' | 'transactions' | 'announcements'>(
    initialRecipient ? 'conversations' : isMerchant ? 'requests' : 'conversations',
  );
  const [guidedRequest, setGuidedRequest] = useState('');
  const [guidedInspiration, setGuidedInspiration] = useState('');
  const [guidedTiming, setGuidedTiming] = useState('');
  const [guidedBudget, setGuidedBudget] = useState('');
  const [sendError, setSendError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [inboxError, setInboxError] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Load all user conversations
  const [allMessages, setAllMessages] = useState<DirectMessage[]>([]);
  const [mailboxNextCursor, setMailboxNextCursor] = useState<string | null>(null);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [allUsers, setAllUsers] = useState<User[]>([]);

  useEffect(() => {
    let active = true;
    const loadInbox = async () => {
      try {
        const [remoteMessages, remoteUsers, remoteNotifications] = await Promise.all([
          api.getMessages(),
          api.getUsers(),
          api.getNotifications(),
        ]);
        if (!active) return;
        setAllMessages(remoteMessages.items);
        setMailboxNextCursor(remoteMessages.nextCursor);
        setAllUsers(remoteUsers);
        setNotifications(remoteNotifications);
      } catch (error) {
        console.warn('The inbox could not be refreshed from the server.', error);
        if (!active) return;
        setInboxError('The latest inbox messages could not be loaded. Showing saved messages where available.');
        setAllMessages(storageService.getMessages(currentUser.id));
        setAllUsers(storageService.getUsers());
        setNotifications(storageService.getNotifications(currentUser.id));
        return;
      }

      try {
        await Promise.all([api.markMessagesRead(), api.markNotificationsRead()]);
        storageService.markMessagesRead(currentUser.id);
        storageService.markNotificationsRead(currentUser.id);
        setAllMessages(previous => previous.map(message => (
          message.recipientId === currentUser.id ? { ...message, isRead: true } : message
        )));
        setNotifications(previous => previous.map(notification => ({ ...notification, isRead: true })));
        window.dispatchEvent(new CustomEvent('atelier_messages_read'));
        window.dispatchEvent(new CustomEvent('atelier_notifications_updated'));
      } catch (error) {
        console.warn('Inbox messages could not all be marked as read.', error);
        if (active) setInboxError('Some messages could not be marked as read. Please reopen your inbox to try again.');
      }
    };
    void loadInbox();
    return () => { active = false; };
  }, [currentUser.id]);

  const loadOlderMessages = async () => {
    if (!mailboxNextCursor || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    try {
      const page = await api.getMessages(mailboxNextCursor);
      setAllMessages(previous => {
        const existingIds = new Set(previous.map(message => message.id));
        return [...previous, ...page.items.filter(message => !existingIds.has(message.id))];
      });
      setMailboxNextCursor(page.nextCursor);
    } catch (error) {
      setInboxError(safeCustomerErrorMessage(error, 'Older mailbox messages could not be loaded.'));
    } finally {
      setLoadingOlderMessages(false);
    }
  };

  const announcementMessages = allMessages.filter(message => message.recipientId === currentUser.id && (message.type === 'general' || message.senderId === 'atelier-system'));
  const hasUnreadAnnouncements = announcementMessages.some(message => !message.isRead) || notifications.some(notification => !notification.isRead);
  const transactionMessages = allMessages
    .filter(message => message.recipientId === currentUser.id && message.type === 'transaction')
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const requestMessages = allMessages.filter(message =>
    message.recipientId === currentUser.id
    && message.type === 'client_request',
  );
  const visiblePartnerMessages = allMessages.filter(message =>
    activeTab === 'requests'
      ? message.type === 'client_request' || (message.type === 'chat' && message.recipientId === currentUser.id)
      : message.type === 'chat' || !message.type,
  );
  const conversationPartnerIds = new Set(visiblePartnerMessages
    .filter(message => message.type !== 'general' && message.senderId !== 'atelier-system')
    .flatMap(message => [message.senderId, message.recipientId])
    .filter(id => id !== currentUser.id));
  const latestMessageByPartner = new Map<string, string>();
  visiblePartnerMessages.forEach(message => {
    if (message.type === 'general' || message.senderId === 'atelier-system') return;
    const partnerId = message.senderId === currentUser.id ? message.recipientId : message.senderId;
    const currentLatest = latestMessageByPartner.get(partnerId) || '';
    if (message.timestamp > currentLatest) latestMessageByPartner.set(partnerId, message.timestamp);
  });
  const conversationPartners = allUsers
    .filter(u => u.id !== currentUser.id && !u.isBlocked && conversationPartnerIds.has(u.id))
    .sort((a, b) => (latestMessageByPartner.get(b.id) || '').localeCompare(latestMessageByPartner.get(a.id) || ''));

  // If initial recipient is supplied, keep it pinned to the top of the list.
  if (initialRecipient && !initialRecipient.isBlocked) {
    const initialIndex = conversationPartners.findIndex(p => p.id === initialRecipient.id);
    if (initialIndex >= 0) {
      conversationPartners.splice(initialIndex, 1);
    }
    conversationPartners.unshift(initialRecipient);
  }

  // Refresh messages for active partner
  useEffect(() => {
    if (activePartner) {
      setMessages(allMessages.filter(message =>
        (message.senderId === currentUser.id && message.recipientId === activePartner.id) ||
        (message.senderId === activePartner.id && message.recipientId === currentUser.id)
      ));
    }
  }, [activePartner, currentUser.id, allMessages]);

  // Set default partner if none
  useEffect(() => {
    if (!activePartner && conversationPartners.length > 0 && (activeTab === 'conversations' || activeTab === 'requests')) {
      setActivePartner(conversationPartners[0]);
    }
  }, [conversationPartners.length, activeTab]);

  // Auto scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Send message handler
  const handleSendMessage = async (textToSend?: string) => {
    const text = textToSend || inputText;
    if (!text.trim() || !activePartner || isSending) return;
    setSendError('');
    setIsSending(true);
    try {
      const newMsg = await api.sendMessage({
        recipientId: activePartner.id,
        postId: selectedPost?.id,
        postTitle: selectedPost?.title,
        content: text.trim(),
      });

      setAllMessages(prev => [...prev, newMsg]);
      setInputText('');
    } catch (error) {
      setSendError(safeCustomerErrorMessage(error, "Your message couldn't be sent. Please try again."));
    } finally {
      setIsSending(false);
    }
  };

  const handleDraftGuidedMessage = (event: React.FormEvent) => {
    event.preventDefault();
    if (!activePartner || !guidedRequest.trim()) return;
    setInputText(buildGuidedInquiryMessage({
      recipientName: activePartner.shopName || activePartner.name,
      listingTitle: selectedPost?.title,
      request: guidedRequest,
      inspiration: guidedInspiration,
      timing: guidedTiming,
      budget: guidedBudget,
    }));
  };

  const guideSurface = isDarkMode
    ? 'border-neutral-700/70 bg-neutral-900/40'
    : 'border-neutral-200 bg-neutral-50';
  const guideLabel = isDarkMode ? 'text-neutral-300' : 'text-neutral-700';
  const guideField = isDarkMode
    ? 'border-neutral-700 bg-neutral-950/70 text-neutral-100 placeholder:text-neutral-500'
    : 'border-neutral-300 bg-white text-neutral-900 placeholder:text-neutral-400';

  const openPartnerWhatsApp = () => {
    if (!activePartner?.whatsappNumber) return;
    const phone = activePartner.whatsappNumber.replace(/\D/g, '');
    const text = encodeURIComponent(`Hello ${activePartner.name}, I am messaging you from FABSATTIRE.`);
    if (activePartner.role === 'tailor' || activePartner.role === 'fabric_seller') {
      void api.recordWhatsAppContact(activePartner.id, 'direct_message').catch(error => {
        console.error('Direct-message WhatsApp contact could not be recorded.', error);
      });
    }
    window.open(`https://wa.me/${phone}?text=${text}`, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className={`relative w-full max-w-4xl h-[85vh] rounded-3xl border shadow-2xl flex flex-col md:flex-row overflow-hidden transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
        }`}
      >
        {/* Left: Conversations Sidebar */}
        <div className={`w-full md:w-80 border-r flex flex-col ${
          isDarkMode ? 'border-neutral-800 bg-neutral-950/40' : 'border-neutral-200 bg-neutral-50/50'
        } ${activePartner ? 'hidden md:flex' : 'flex'}`}>
          <div className="p-4 border-b border-neutral-800/60 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-amber-500" />
              <h3 className="font-serif font-bold text-base">Atelier Messages</h3>
            </div>
            <button onClick={onClose} aria-label="Close messages" title="Close messages" className="p-2 rounded-xl text-neutral-400 hover:bg-neutral-800/50 hover:text-white transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>

          {inboxError && <p role="status" className="border-b border-amber-500/20 px-4 py-2 text-[11px] text-amber-300">{inboxError}</p>}
          <div className="grid grid-cols-2 gap-1 border-b border-neutral-800/60 p-2">
            {isMerchant && (
              <button type="button" onClick={() => { setActiveTab('requests'); setActivePartner(null); }} className={`rounded-xl px-2 py-2 text-[10px] font-bold uppercase tracking-wider ${activeTab === 'requests' ? 'bg-amber-500/15 text-amber-300' : 'text-neutral-400 hover:bg-neutral-800/40'}`}>
                <Inbox className="mr-1 inline h-3 w-3" />Requests
                {requestMessages.some(message => !message.isRead) && <span className="ml-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[8px] text-neutral-950">{requestMessages.filter(message => !message.isRead).length}</span>}
              </button>
            )}
            <button type="button" onClick={() => { setActiveTab('conversations'); setActivePartner(null); }} className={`rounded-xl px-2 py-2 text-[10px] font-bold uppercase tracking-wider ${activeTab === 'conversations' ? 'bg-amber-500/15 text-amber-300' : 'text-neutral-400 hover:bg-neutral-800/40'}`}>Messages</button>
            <button type="button" onClick={() => { setActiveTab('transactions'); setActivePartner(null); }} className={`rounded-xl px-2 py-2 text-[10px] font-bold uppercase tracking-wider ${activeTab === 'transactions' ? 'bg-amber-500/15 text-amber-300' : 'text-neutral-400 hover:bg-neutral-800/40'}`}><ReceiptText className="mr-1 inline h-3 w-3" />Transactions</button>
            <button type="button" onClick={() => { setActiveTab('announcements'); setActivePartner(null); }} className={`relative rounded-xl px-2 py-2 text-[10px] font-bold uppercase tracking-wider ${activeTab === 'announcements' ? 'bg-amber-500/15 text-amber-300' : 'text-neutral-400 hover:bg-neutral-800/40'}`}><Megaphone className="mr-1 inline h-3 w-3" />Announcements{hasUnreadAnnouncements && <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-amber-400" />}</button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {activeTab === 'transactions' ? transactionMessages.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-400">Purchase receipts will appear here permanently.</div>
            ) : (
              transactionMessages.map(message => (
                <article key={message.id} className="rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-500/10 to-neutral-950/40 p-4">
                  <div className="flex items-center gap-2 text-amber-300">
                    <ReceiptText className="h-4 w-4" />
                    <strong className="text-xs">{String(message.metadata?.kind === 'premium_plan' ? 'Promotion plan' : 'Credit purchase')}</strong>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-neutral-300">{message.content}</p>
                  <p className="mt-3 text-[10px] text-neutral-500">{new Date(message.timestamp).toLocaleString()}</p>
                </article>
              ))
            ) : activeTab === 'announcements' ? announcementMessages.length === 0 && notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-400">No announcements yet.</div>
            ) : (
              <>
                {notifications.map(notification => (
                  <article key={notification.id} className={`rounded-2xl border p-3 ${notification.isRead ? 'border-neutral-800 bg-neutral-900/30' : 'border-amber-500/30 bg-amber-500/5'}`}>
                    <div className="flex items-center gap-2 text-amber-300"><Megaphone className="h-4 w-4" /><strong className="text-xs">{notification.title}</strong></div>
                    <p className="mt-2 text-xs leading-relaxed text-neutral-300">{notification.body}</p>
                    <p className="mt-2 text-[10px] text-neutral-500">{new Date(notification.createdAt).toLocaleDateString()}</p>
                  </article>
                ))}
                {announcementMessages.map(message => (
                  <article key={message.id} className={`rounded-2xl border p-3 ${message.isRead ? 'border-neutral-800 bg-neutral-900/30' : 'border-amber-500/30 bg-amber-500/5'}`}>
                    <div className="flex items-center gap-2 text-amber-300"><Megaphone className="h-4 w-4" /><strong className="text-xs">{message.postTitle || 'Atelier announcement'}</strong></div>
                    <p className="mt-2 text-xs leading-relaxed text-neutral-300">{message.content}</p>
                    <p className="mt-2 text-[10px] text-neutral-500">From {message.senderName} · {new Date(message.timestamp).toLocaleDateString()}</p>
                  </article>
                ))}
              </>
            ) : conversationPartners.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-400">
                {activeTab === 'requests'
                  ? 'No client requests yet. New buyer inquiries will appear here.'
                  : 'No conversations yet. Inquire about a seller’s work to start chatting.'}
              </div>
            ) : (
              conversationPartners.map((partner) => {
                const isSelected = activePartner?.id === partner.id;
                return (
                  <button
                    key={partner.id}
                    onClick={() => setActivePartner(partner)}
                    className={`w-full p-3 rounded-2xl text-left flex items-center gap-3 transition-colors ${
                      isSelected
                        ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300'
                        : 'hover:bg-neutral-800/30 text-neutral-300'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center font-bold text-xs shrink-0">
                      {partner.name.charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-xs truncate">{partner.shopName || partner.name}</div>
                      <div className="text-[11px] text-neutral-400 truncate capitalize font-mono">
                        {partner.role.replace('_', ' ')} • {partner.location.city}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
            {mailboxNextCursor && (
              <button
                type="button"
                disabled={loadingOlderMessages}
                onClick={() => void loadOlderMessages()}
                className="mt-2 w-full rounded-xl border border-neutral-700 px-3 py-2 text-[10px] font-semibold text-neutral-400 hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-50"
              >
                {loadingOlderMessages ? 'Loading older messages…' : 'Load older messages'}
              </button>
            )}
          </div>
        </div>

        {/* Right: Active Chat Area */}
        {activePartner && (activeTab === 'conversations' || activeTab === 'requests') ? (
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Chat Header */}
            <div className="p-4 border-b border-neutral-800/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActivePartner(null)}
                  className="md:hidden p-1.5 rounded-lg text-neutral-400"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <div className="w-9 h-9 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center font-bold text-xs">
                  {activePartner.name.charAt(0)}
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-serif font-bold text-base leading-tight">
                      {activePartner.shopName || activePartner.name}
                    </h4>
                    {activePartner.isPromoted && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-neutral-950">
                        ★ VIP
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-neutral-400 font-mono">
                    {activePartner.handle} • {[activePartner.location.city, activePartner.location.state, activePartner.location.country].filter(Boolean).join(', ')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {activePartner.whatsappNumber && (
                  <button
                    onClick={openPartnerWhatsApp}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 transition-colors shadow-xs"
                    title="Switch to WhatsApp"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">WhatsApp</span>
                  </button>
                )}

                <button
                  onClick={onClose}
                  className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-neutral-800/40 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Post reference if initiated from a post */}
            {selectedPost && (
              <div className="p-2.5 px-4 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <img
                    src={selectedPost.imageUrl}
                    alt=""
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                  <div>
                    <span className="font-semibold text-neutral-200 block truncate max-w-xs sm:max-w-md">
                      Regarding: {selectedPost.title}
                    </span>
                    <span className="text-[10px] text-amber-400 font-mono">
                      Seller Price: {selectedPost.pricing.basic > 0 ? `${selectedPost.pricing.currency || selectedPost.authorLocation.currency || 'USD'} ${selectedPost.pricing.basic}` : 'Negotiable'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 ? (
                <div className="mx-auto w-full max-w-xl py-6 text-xs text-neutral-400">
                  <Scissors className="w-8 h-8 text-amber-500/50 mx-auto" />
                  <p className="mt-3 text-center">Start a private conversation with {activePartner.shopName || activePartner.name}. Share only what you are comfortable discussing.</p>
                  <form onSubmit={handleDraftGuidedMessage} className={`mt-5 space-y-3 rounded-2xl border p-4 ${guideSurface}`}>
                    <p className={isDarkMode ? 'font-semibold text-neutral-200' : 'font-semibold text-neutral-800'}>Plan your first message <span className="font-normal text-neutral-500">(optional)</span></p>
                    <label className="block space-y-1">
                      <span className={`text-[11px] ${guideLabel}`}>What are you looking for? <span className="text-amber-400">*</span></span>
                      <input
                        required
                        value={guidedRequest}
                        onChange={event => setGuidedRequest(event.target.value)}
                        maxLength={300}
                        placeholder="For example, a fitted dress, suit, or a particular fabric"
                        className={`w-full rounded-xl border px-3 py-2 text-xs focus:border-amber-500 focus:outline-none ${guideField}`}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className={`text-[11px] ${guideLabel}`}>Design or inspiration <span className="text-neutral-500">(optional)</span></span>
                      <textarea
                        value={guidedInspiration}
                        onChange={event => setGuidedInspiration(event.target.value)}
                        maxLength={500}
                        rows={2}
                        placeholder="Describe the style, fabric, or details; you can also paste a shareable image link"
                        className={`w-full resize-y rounded-xl border px-3 py-2 text-xs focus:border-amber-500 focus:outline-none ${guideField}`}
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block space-y-1">
                        <span className={`text-[11px] ${guideLabel}`}>When do you need it? <span className="text-neutral-500">(optional)</span></span>
                        <input
                          value={guidedTiming}
                          onChange={event => setGuidedTiming(event.target.value)}
                          maxLength={120}
                          placeholder="A date or general timeframe"
                          className={`w-full rounded-xl border px-3 py-2 text-xs focus:border-amber-500 focus:outline-none ${guideField}`}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className={`text-[11px] ${guideLabel}`}>Approximate budget <span className="text-neutral-500">(optional)</span></span>
                        <input
                          value={guidedBudget}
                          onChange={event => setGuidedBudget(event.target.value)}
                          maxLength={80}
                          placeholder="For example, $100–150"
                          className={`w-full rounded-xl border px-3 py-2 text-xs focus:border-amber-500 focus:outline-none ${guideField}`}
                        />
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={!guidedRequest.trim()}
                      className="rounded-xl bg-amber-400 px-3 py-2 text-[11px] font-bold text-neutral-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Draft message for review
                    </button>
                    <p className="text-[10px] leading-relaxed text-neutral-500">The draft goes into the message box so you can edit it before sending. Only paste image links you are comfortable sharing. You can also just write your own message.</p>
                  </form>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-4">
                    <button
                      onClick={() => handleSendMessage('Hello! Can you provide your measurement guidelines and turnaround time?')}
                      className="px-2.5 py-1 rounded-full text-[11px] bg-neutral-800 hover:bg-neutral-700 text-amber-300 border border-neutral-700"
                    >
                      "Measurement guide?"
                    </button>
                    <button
                      onClick={() => handleSendMessage('Hello! I would like to discuss a bespoke outfit using premium fabric.')}
                      className="px-2.5 py-1 rounded-full text-[11px] bg-neutral-800 hover:bg-neutral-700 text-amber-300 border border-neutral-700"
                    >
                      "Bespoke outfit?"
                    </button>
                    <button
                      onClick={() => handleSendMessage('Hi, do you offer expedited delivery for weddings or special occasions?')}
                      className="px-2.5 py-1 rounded-full text-[11px] bg-neutral-800 hover:bg-neutral-700 text-amber-300 border border-neutral-700"
                    >
                      "Rush delivery inquiry"
                    </button>
                  </div>
                </div>
              ) : (
                messages.map((m) => {
                  const isMe = m.senderId === currentUser.id;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[78%] px-4 py-2.5 rounded-2xl text-xs leading-relaxed ${
                          isMe
                            ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-neutral-950 font-medium rounded-tr-xs shadow-sm'
                            : isDarkMode
                            ? 'bg-neutral-800 text-neutral-100 rounded-tl-xs border border-neutral-700/60'
                            : 'bg-neutral-100 text-neutral-900 rounded-tl-xs border border-neutral-200'
                        }`}
                      >
                        {renderMessageContent(m.content)}
                      </div>
                      <span className="text-[9px] text-neutral-500 mt-1 font-mono px-1">
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div className="p-3 sm:p-4 border-t border-neutral-800/60 bg-neutral-900/40">
              {sendError && <p role="status" className="mb-2 text-[11px] text-red-300">{sendError}</p>}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className="flex items-end gap-2"
              >
                <textarea
                  rows={2}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  aria-label={`Message ${activePartner.name}`}
                  placeholder={`Message ${activePartner.name} about what you need...`}
                  className="max-h-32 min-h-11 flex-1 resize-y px-4 py-2.5 text-xs rounded-xl bg-neutral-800/60 border border-neutral-700 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim() || isSending}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-neutral-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:shadow-md disabled:opacity-40 transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isSending ? 'Sending' : 'Send'}</span>
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="flex-1 hidden md:flex items-center justify-center p-8 text-center text-neutral-400 text-xs">
            Select a conversation partner from the left to start direct messaging.
          </div>
        )}
      </motion.div>
    </div>
  );
};
