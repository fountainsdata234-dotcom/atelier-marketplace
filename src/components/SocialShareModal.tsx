import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Copy, Check, Share2, Phone } from 'lucide-react';

type ShareType = 'profile' | 'post';

interface SocialShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  shareType: ShareType;
  handle: string;
  name: string;
  isDarkMode: boolean;
  shareUrl?: string;
}

export const SocialShareModal: React.FC<SocialShareModalProps> = ({
  isOpen,
  onClose,
  shareType,
  handle,
  name,
  isDarkMode,
  shareUrl: providedShareUrl,
}) => {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error' | 'shared'>('idle');

  if (!isOpen) return null;

  const shareUrl = providedShareUrl || window.location.origin;
  const shareTitle = shareType === 'post' ? 'Share this post' : 'Share this profile';
  const shareText = shareType === 'post'
    ? `See ${name} on FABSATTIRE.`
    : `Meet ${name} (${handle}) on FABSATTIRE.`;
  const shareSubtitle = shareType === 'post' ? name : `${name} · ${handle}`;

  const handleCopyLink = async () => {
    setCopyStatus('idle');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API is unavailable.');
      await navigator.clipboard.writeText(shareUrl);
      setCopyStatus('copied');
    } catch {
      const input = document.createElement('textarea');
      input.value = shareUrl;
      input.setAttribute('readonly', '');
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      const copied = document.execCommand('copy');
      input.remove();
      setCopyStatus(copied ? 'copied' : 'error');
    }
    window.setTimeout(() => setCopyStatus('idle'), 2500);
  };

  const shareToWhatsApp = () => {
    const text = `${shareText}\n${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const shareToTwitter = () => {
    const url = new URL('https://twitter.com/intent/tweet');
    url.searchParams.set('text', shareText);
    url.searchParams.set('url', shareUrl);
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
  };

  const shareToFacebook = () => {
    const url = new URL('https://www.facebook.com/sharer/sharer.php');
    url.searchParams.set('u', shareUrl);
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
  };

  const shareToMoreApps = async () => {
    if (!navigator.share) {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({ title: shareSubtitle, text: shareText, url: shareUrl });
      setCopyStatus('shared');
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') setCopyStatus('error');
    }
    window.setTimeout(() => setCopyStatus('idle'), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className={`relative w-full max-w-md rounded-3xl border shadow-2xl p-6 transition-colors ${
          isDarkMode ? 'bg-[#121316] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
        }`}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-full text-neutral-400 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto mb-3">
            <Share2 className="w-6 h-6" />
          </div>
          <h3 className="font-serif font-bold text-xl">{shareTitle}</h3>
          <p className="text-xs text-neutral-400 mt-1">{shareSubtitle}</p>
        </div>

        {/* Copy Link Field */}
        <div className="mb-6">
          <label className="block text-[11px] text-neutral-400 mb-1.5 font-mono">{shareType === 'post' ? 'Post Link' : 'Public Profile Link'}</label>
          <div className="flex items-center gap-2 p-1.5 rounded-xl border border-neutral-700 bg-neutral-800/40">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onClick={event => event.currentTarget.select()}
              className="flex-1 bg-transparent px-2 text-xs text-neutral-300 font-mono focus:outline-none"
            />
            <button
              onClick={handleCopyLink}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-neutral-950 hover:bg-amber-400 flex items-center gap-1.5 transition-colors"
            >
              {copyStatus === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copyStatus === 'copied' ? 'Copied' : copyStatus === 'error' ? 'Try again' : 'Copy'}</span>
            </button>
          </div>
          {copyStatus === 'error' && <p role="status" className="mt-2 text-[11px] text-amber-400">Sharing failed. Copy the link above and paste it into your app.</p>}
          {copyStatus === 'shared' && <p role="status" className="mt-2 text-[11px] text-emerald-400">Choose an app in the share sheet to continue.</p>}
        </div>

        {/* Direct Social Networks Grid */}
        <div className="space-y-2">
          <button
            onClick={shareToWhatsApp}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Phone className="w-4 h-4" />
            <span>Share on WhatsApp</span>
          </button>

          <button
            onClick={shareToTwitter}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Share on X</span>
          </button>

          <button
            onClick={shareToFacebook}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Share to Facebook</span>
          </button>

          <button
            onClick={() => void shareToMoreApps()}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-neutral-950 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>{navigator.share ? 'More sharing options' : 'Copy link for other apps'}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
