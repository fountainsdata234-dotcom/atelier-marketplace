import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ChevronLeft, ChevronRight, Scissors, Sparkles } from 'lucide-react';
import { ClothPost, User } from '../types';
import { PostImage } from './PostImage';

interface MarketplaceInterludeProps {
  posts: ClothPost[];
  users: User[];
  isDarkMode: boolean;
  onSelectSeller: (user: User) => void;
}

export const MarketplaceInterlude: React.FC<MarketplaceInterludeProps> = ({ posts, users, isDarkMode, onSelectSeller }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedAvatarUrls, setFailedAvatarUrls] = useState<Set<string>>(() => new Set());
  const userById = useMemo(() => new Map(users.map(user => [user.id, user])), [users]);
  const featuredSellers = useMemo(() => {
    const bySeller = new Map<string, { user: User; post: ClothPost }>();
    [...posts]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .forEach(post => {
        const user = userById.get(post.authorId);
        if (!user || user.isBlocked || (user.role !== 'tailor' && user.role !== 'fabric_seller')) return;
        if (!bySeller.has(user.id)) bySeller.set(user.id, { user, post });
      });
    return Array.from(bySeller.values()).slice(0, 5);
  }, [posts, userById]);

  useEffect(() => {
    if (featuredSellers.length < 2) return;
    const timer = window.setInterval(() => setActiveIndex(index => (index + 1) % featuredSellers.length), 5200);
    return () => window.clearInterval(timer);
  }, [featuredSellers.length]);

  useEffect(() => {
    if (activeIndex >= featuredSellers.length) setActiveIndex(0);
  }, [activeIndex, featuredSellers.length]);

  if (featuredSellers.length === 0) return null;
  const active = featuredSellers[activeIndex];
  const activeAvatarUrl = active.user.avatarUrl;

  return (
    <motion.section
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
      className={`relative isolate overflow-hidden rounded-[1.75rem] border ${isDarkMode ? 'border-amber-500/25 bg-gradient-to-br from-[#1b160d] via-[#15130f] to-[#111215]' : 'border-amber-200 bg-gradient-to-br from-[#fff8eb] via-white to-[#fff3d8]'}`}
    >
      <div className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(ellipse_at_10%_0%,rgba(245,158,11,0.15),transparent_45%),repeating-linear-gradient(90deg,transparent_0,transparent_31px,rgba(245,158,11,0.04)_32px)]" />
      <div className="relative grid items-center gap-5 p-4 sm:gap-7 sm:p-8 lg:grid-cols-[0.85fr_1.15fr]">
        <div className="text-center lg:text-left">
          <div className="mb-3 flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-500 lg:justify-start">
            <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/10"><Scissors className="h-3.5 w-3.5" /></span>
            The atelier edit
          </div>
          <h2 className={`mx-auto max-w-md font-serif text-[clamp(1.5rem,5vw,2.25rem)] font-bold leading-tight lg:mx-0 ${isDarkMode ? 'text-amber-50' : 'text-neutral-900'}`}>
            Craft has a human touch.
          </h2>
          <p className={`mx-auto mt-2 max-w-lg text-xs leading-relaxed sm:text-sm ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'} lg:mx-0`}>
            Meet the tailors and fabric sellers behind each piece.
          </p>
          <div className="mt-4 flex items-center justify-center gap-2 lg:justify-start">
            {featuredSellers.map((seller, index) => (
              <button key={seller.user.id} type="button" aria-label={`Show ${seller.user.name}`} aria-pressed={index === activeIndex} onClick={() => setActiveIndex(index)} className={`h-2 rounded-full transition-all ${index === activeIndex ? 'w-8 bg-amber-400' : 'w-2 bg-amber-500/30 hover:bg-amber-400/70'}`} />
            ))}
          </div>
        </div>

        <motion.div key={active.user.id} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35 }} className={`relative overflow-hidden rounded-2xl border shadow-xl ${isDarkMode ? 'border-white/10 bg-black/20 shadow-black/20' : 'border-amber-200 bg-white/80 shadow-amber-900/5'}`}>
          <div className="flex min-h-[176px] items-stretch sm:min-h-[210px]">
            <div className="relative w-[34%] shrink-0 overflow-hidden bg-neutral-900 sm:w-[38%]">
              <PostImage src={active.post.imageUrl} fallbackSrc={active.post.imageAssets?.[0]?.thumbnailUrl} alt={active.post.title} className="absolute inset-0 h-full w-full" imageClassName="brightness-110 saturate-110" loading="lazy" />
              <div className="absolute inset-0 bg-gradient-to-r from-transparent to-black/35" />
            </div>
            <div className="min-w-0 flex-1 p-3 pb-12 sm:p-5 sm:pb-12">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => onSelectSeller(active.user)} aria-label={`Visit ${active.user.shopName || active.user.name}`} className="flex min-w-0 items-center gap-2 text-left">
                  {activeAvatarUrl && !failedAvatarUrls.has(activeAvatarUrl) ? <img src={activeAvatarUrl} alt="" onError={() => setFailedAvatarUrls(urls => new Set(urls).add(activeAvatarUrl))} className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-amber-400/60 sm:h-9 sm:w-9" /> : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-xs font-bold text-amber-300 sm:h-9 sm:w-9">{active.user.name.slice(0, 2).toUpperCase()}</span>}
                  <div className="min-w-0"><p className="truncate text-xs font-bold sm:text-sm">{active.user.shopName || active.user.name}</p><p className="truncate text-[9px] capitalize text-amber-400 sm:text-[10px]">{active.user.role.replace('_', ' ')}</p></div>
                </button>
                <span className="shrink-0 text-[8px] font-semibold uppercase tracking-wide text-amber-400 sm:text-[10px] sm:tracking-wider">Recent work</span>
              </div>
              <p className={`mt-3 line-clamp-2 font-serif text-base font-bold sm:mt-5 sm:text-xl ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>{active.post.title}</p>
              <p className={`mt-1 line-clamp-2 text-[10px] leading-relaxed sm:text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>{active.user.bio || "Explore this seller's latest work."}</p>
              <button type="button" onClick={() => onSelectSeller(active.user)} className="absolute bottom-3 left-[calc(34%+0.75rem)] inline-flex items-center gap-1 text-[10px] font-bold text-amber-500 transition hover:gap-2 sm:left-[calc(38%+1.25rem)] sm:text-xs">Visit atelier <ArrowRight className="h-3 w-3 sm:h-3.5 sm:w-3.5" /></button>
            </div>
          </div>
          {featuredSellers.length > 1 && <div className="absolute bottom-2 right-2 flex gap-1"><button type="button" aria-label="Previous featured merchant" onClick={() => setActiveIndex(index => (index - 1 + featuredSellers.length) % featuredSellers.length)} className="grid h-8 w-8 place-items-center rounded-full border border-amber-500/30 bg-black/20 text-amber-400 hover:bg-amber-500/10"><ChevronLeft className="h-3.5 w-3.5" /></button><button type="button" aria-label="Next featured merchant" onClick={() => setActiveIndex(index => (index + 1) % featuredSellers.length)} className="grid h-8 w-8 place-items-center rounded-full border border-amber-500/30 bg-black/20 text-amber-400 hover:bg-amber-500/10"><ChevronRight className="h-3.5 w-3.5" /></button></div>}
        </motion.div>
      </div>
      <Sparkles className="pointer-events-none absolute right-6 top-5 h-4 w-4 text-amber-400/40" />
    </motion.section>
  );
};