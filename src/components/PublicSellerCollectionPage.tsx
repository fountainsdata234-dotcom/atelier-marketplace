import { useEffect, useState } from 'react';
import type { FC } from 'react';
import { ArrowLeft, Layers } from 'lucide-react';
import { PublicSellerCollection } from '../types';
import { api } from '../services/api';
import { buildSellerShareUrl } from '../utils/profile';

interface PublicSellerCollectionPageProps {
  isDarkMode: boolean;
}

function decodeRoutePart(value: string | undefined): string {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

export const PublicSellerCollectionPage: FC<PublicSellerCollectionPageProps> = ({ isDarkMode }) => {
  const routeMatch = window.location.pathname.match(/^\/@([^/]+)\/collection\/([^/]+)$/i);
  const handle = decodeRoutePart(routeMatch?.[1]).replace(/^@/, '');
  const collectionId = decodeRoutePart(routeMatch?.[2]);
  const [page, setPage] = useState<PublicSellerCollection | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'not-found' | 'error'>('loading');

  useEffect(() => {
    if (!handle || !collectionId) {
      setStatus('not-found');
      return;
    }

    let active = true;
    setPage(null);
    setStatus('loading');
    void api.getPublicSellerCollection(handle, collectionId)
      .then(result => {
        if (!active) return;
        setPage(result);
        setStatus('ready');
      })
      .catch(error => {
        if (!active) return;
        setStatus(error instanceof Error && /404|not found|no longer available/i.test(error.message) ? 'not-found' : 'error');
      });

    return () => { active = false; };
  }, [handle, collectionId]);

  const surface = isDarkMode
    ? 'border-neutral-800 bg-[#121316] text-white'
    : 'border-neutral-200 bg-white text-neutral-950 shadow-sm';

  if (status !== 'ready' || !page) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <section className={`rounded-3xl border p-8 text-center ${surface}`}>
          <h1 className="font-serif text-2xl font-bold">
            {status === 'loading' ? 'Loading collection…' : status === 'error' ? 'Collection temporarily unavailable' : 'Collection not found'}
          </h1>
          <p className="mt-2 text-sm text-neutral-500">
            {status === 'loading'
              ? 'Fetching this public merchant collection.'
              : status === 'error'
                ? 'Please try again in a moment.'
                : 'This collection may have been removed or its merchant profile is no longer public.'}
          </p>
          <a href="/marketplace" className="mt-5 inline-flex items-center gap-2 rounded-xl border border-amber-500/40 px-4 py-2 text-sm font-semibold text-amber-500">
            <ArrowLeft className="h-4 w-4" /> Back to marketplace
          </a>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <a href={buildSellerShareUrl(window.location.origin, page.seller.handle)} className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-amber-500 hover:text-amber-400">
        <ArrowLeft className="h-4 w-4" /> {page.seller.name}
      </a>
      <article className={`overflow-hidden rounded-3xl border ${surface}`}>
        <header className="border-b border-neutral-800/60 px-5 py-6 sm:px-8 sm:py-8">
          <div className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-500">
            <Layers className="h-3.5 w-3.5" /> Merchant collection
          </div>
          <h1 className="mt-2 font-serif text-3xl font-bold sm:text-4xl">{page.collection.title}</h1>
          <p className="mt-2 text-sm font-semibold text-neutral-500">{page.seller.name}</p>
          {page.collection.description && (
            <p className="mt-4 max-w-3xl whitespace-pre-line text-sm leading-7 text-neutral-500">{page.collection.description}</p>
          )}
        </header>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {page.collection.imageUrls.map((imageUrl, index) => (
            <img
              key={`${imageUrl}-${index}`}
              src={imageUrl}
              alt={`${page.collection.title} by ${page.seller.name}, image ${index + 1}`}
              className="aspect-[4/5] h-full w-full bg-neutral-950 object-cover"
              loading={index === 0 ? 'eager' : 'lazy'}
              decoding="async"
            />
          ))}
        </div>
      </article>
    </main>
  );
};
