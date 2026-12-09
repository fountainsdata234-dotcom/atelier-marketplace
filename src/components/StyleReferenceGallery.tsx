import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronDown, ChevronRight, LoaderCircle, Search, Send, X } from 'lucide-react';
import { LocationCountry, MarketplaceStyleReference, User } from '../types';
import { api } from '../services/api';
import { buildWhatsAppUrl, normalizeWhatsAppNumber } from '../utils/whatsapp';
import type { CountryCode } from 'libphonenumber-js';

interface StyleReferenceGalleryProps {
  references: MarketplaceStyleReference[];
  users: User[];
  isDarkMode: boolean;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  isOpen: boolean;
  targetReferenceId?: string | null;
  onLoadMore: () => void;
  onRetry: () => void;
  onOpen: () => void;
  onClose: () => void;
}

interface StyleReferenceCardProps {
  reference: MarketplaceStyleReference;
  merchants: User[];
  countries: LocationCountry[];
  countryCode: string;
  onCountryCodeChange: (countryCode: string) => void;
  countryOptionsError: boolean;
  isDarkMode: boolean;
  cardId?: string;
}

const merchantName = (merchant: User) => merchant.shopName || merchant.name || 'Merchant';

interface CountryCallingCodePickerProps {
  countries: LocationCountry[];
  countryCode: string;
  onCountryCodeChange: (countryCode: string) => void;
  isDarkMode: boolean;
}

const CountryCallingCodePicker: React.FC<CountryCallingCodePickerProps> = ({
  countries,
  countryCode,
  onCountryCodeChange,
  isDarkMode,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const pickerId = useId();
  const pickerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectedCountry = countries.find(country => country.code === countryCode);
  const filteredCountries = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return countries;
    return countries.filter(country =>
      `${country.name} ${country.code} ${country.dialCode}`.toLocaleLowerCase().includes(query),
    );
  }, [countries, search]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setMenuPosition(null);
      return;
    }

    const updatePosition = () => {
      const bounds = buttonRef.current?.getBoundingClientRect();
      if (!bounds) return;

      const viewportPadding = 8;
      const width = Math.min(320, window.innerWidth - viewportPadding * 2);
      const maxHeight = Math.min(360, window.innerHeight - viewportPadding * 2);
      const spaceBelow = window.innerHeight - bounds.bottom - viewportPadding;
      const showBelow = spaceBelow >= Math.min(maxHeight, 180) || bounds.top < maxHeight + viewportPadding * 2;
      const top = showBelow
        ? Math.min(bounds.bottom + 4, window.innerHeight - viewportPadding)
        : Math.max(viewportPadding, bounds.top - maxHeight - 4);
      const availableHeight = showBelow
        ? window.innerHeight - top - viewportPadding
        : bounds.top - top - 4;

      setMenuPosition({
        left: Math.max(viewportPadding, Math.min(bounds.left, window.innerWidth - width - viewportPadding)),
        top,
        width,
        maxHeight: Math.max(0, Math.min(maxHeight, availableHeight)),
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && menuPosition) searchRef.current?.focus();
  }, [isOpen, menuPosition]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !pickerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setIsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  return (
    <div ref={pickerRef} className="shrink-0">
      <button
        ref={buttonRef}
        type="button"
        disabled={!countries.length}
        aria-label={selectedCountry
          ? `Country calling code: ${selectedCountry.name} ${selectedCountry.dialCode}`
          : 'Select country calling code'}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={pickerId}
        title={selectedCountry ? `${selectedCountry.name} (${selectedCountry.dialCode})` : 'Select country'}
        onClick={() => setIsOpen(open => !open)}
        className={`style-reference-country-button inline-flex min-h-11 min-w-[5rem] max-w-[5.5rem] items-center justify-center gap-1 rounded-xl border px-1.5 text-sm font-medium disabled:cursor-wait disabled:opacity-60 sm:min-w-[6.5rem] sm:max-w-[8rem] sm:gap-1.5 sm:px-2 ${
          isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-900'
        }`}
      >
        <span aria-hidden="true">{selectedCountry?.flag || '🌐'}</span>
        <span className="truncate">{selectedCountry?.dialCode || 'Country'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {isOpen && menuPosition && createPortal(
        <div
          id={pickerId}
          ref={menuRef}
          role="dialog"
          aria-label="Choose a country calling code"
          style={{
            position: 'fixed',
            left: menuPosition.left,
            top: menuPosition.top,
            width: menuPosition.width,
            maxHeight: menuPosition.maxHeight,
          }}
          className={`z-[130] flex flex-col overflow-hidden rounded-xl border shadow-2xl ${
            isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-200 bg-white text-neutral-900'
          }`}
        >
          <div className={`relative border-b p-2 ${isDarkMode ? 'border-neutral-800' : 'border-neutral-200'}`}>
            <Search className="absolute left-4 top-[18px] h-4 w-4 text-neutral-500" />
            <input
              ref={searchRef}
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Search country or code"
              aria-label="Search countries and calling codes"
              className={`min-h-10 w-full rounded-lg border py-2 pl-9 pr-3 text-sm outline-none focus:border-amber-400 ${
                isDarkMode ? 'border-neutral-700 bg-neutral-950 text-white placeholder:text-neutral-500' : 'border-neutral-200 bg-white text-neutral-900 placeholder:text-neutral-500'
              }`}
            />
          </div>
          <div role="listbox" aria-label="Countries" className="overflow-y-auto p-1">
            {filteredCountries.map(country => (
              <button
                key={country.code}
                type="button"
                role="option"
                aria-selected={country.code === countryCode}
                onClick={() => {
                  onCountryCodeChange(country.code);
                  setIsOpen(false);
                  setSearch('');
                }}
                className={`flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-sm ${
                  country.code === countryCode
                    ? 'bg-amber-400/15'
                    : isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-amber-50'
                }`}
              >
                <span aria-hidden="true" className="shrink-0">{country.flag}</span>
                <span className="min-w-0 flex-1 truncate">{country.name}</span>
                <span className="shrink-0 text-xs text-neutral-500">{country.dialCode}</span>
              </button>
            ))}
            {!filteredCountries.length && <p className="px-3 py-4 text-sm text-neutral-500">No countries found.</p>}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

const StyleReferenceCard: React.FC<StyleReferenceCardProps> = ({
  reference,
  merchants,
  countries,
  countryCode,
  onCountryCodeChange,
  countryOptionsError,
  isDarkMode,
  cardId,
}) => {
  const [query, setQuery] = useState('');
  const [selectedMerchant, setSelectedMerchant] = useState<User | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [status, setStatus] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [suggestionPosition, setSuggestionPosition] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const instanceId = useId();
  const suggestionListId = `style-reference-merchants-${instanceId}`;
  const suggestions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery || selectedMerchant) return [];
    return merchants.filter(merchant =>
      `${merchantName(merchant)} ${merchant.handle || ''} ${merchant.phone || ''} ${merchant.whatsappNumber || ''}`
        .toLocaleLowerCase()
        .includes(normalizedQuery),
    ).slice(0, 5);
  }, [merchants, query, selectedMerchant]);
  const isPhoneLikeQuery = /^\+?[\d\s().-]+$/.test(query.trim());

  useLayoutEffect(() => {
    if (!showSuggestions || !query.trim() || selectedMerchant) {
      setSuggestionPosition(null);
      return;
    }

    const updatePosition = () => {
      const inputBounds = inputRef.current?.getBoundingClientRect();
      if (!inputBounds) return;

      const viewportPadding = 8;
      const maxHeight = Math.min(208, window.innerHeight - viewportPadding * 2);
      const spaceBelow = window.innerHeight - inputBounds.bottom - viewportPadding;
      const showBelow = spaceBelow >= Math.min(maxHeight, 140) || inputBounds.top < maxHeight + viewportPadding * 2;
      const top = showBelow
        ? Math.min(inputBounds.bottom + 4, window.innerHeight - viewportPadding)
        : Math.max(viewportPadding, inputBounds.top - maxHeight - 4);
      const availableHeight = showBelow
        ? window.innerHeight - top - viewportPadding
        : inputBounds.top - top - 4;

      setSuggestionPosition({
        left: Math.max(viewportPadding, Math.min(inputBounds.left, window.innerWidth - inputBounds.width - viewportPadding)),
        top,
        width: Math.min(inputBounds.width, window.innerWidth - viewportPadding * 2),
        maxHeight: Math.max(0, Math.min(maxHeight, availableHeight)),
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [query, selectedMerchant, showSuggestions]);

  const chooseMerchant = (merchant: User) => {
    setSelectedMerchant(merchant);
    setQuery(merchantName(merchant));
    setShowSuggestions(false);
    setActiveSuggestionIndex(-1);
    setStatus('');
    setFallbackUrl('');
  };

  const sendReference = () => {
    if (!selectedMerchant && !query.trim()) return;
    const phone = selectedMerchant
      ? selectedMerchant.whatsappNumber || selectedMerchant.phone
      : normalizeWhatsAppNumber(query, countryCode ? countryCode as CountryCode : undefined);
    if (!phone) {
      setStatus(selectedMerchant
        ? 'This merchant has not added a valid WhatsApp number yet.'
        : countryCode
          ? 'Enter a valid WhatsApp number for the selected country.'
          : 'Choose a country and enter a local WhatsApp number, or include the country code.');
      setFallbackUrl('');
      return;
    }

    const inspirationUrl = new URL(`/inspiration/${encodeURIComponent(reference.id)}`, window.location.origin);
    inspirationUrl.searchParams.set('share', 'v2');
    const message = `Hi! I found this style on Fabsattire. Can you make something like it?\n${inspirationUrl.toString()}`;
    const whatsappUrl = buildWhatsAppUrl(phone, message);
    if (!whatsappUrl) {
      setStatus('This contact does not have a valid WhatsApp number.');
      setFallbackUrl('');
      return;
    }

    if (selectedMerchant) {
      void api.recordWhatsAppContact(selectedMerchant.id, 'style_reference').catch(error => {
        console.error('Style-reference WhatsApp contact could not be recorded.', error);
      });
    }
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    setStatus('WhatsApp opened with a link to this inspiration. Review and send your message there.');
    setFallbackUrl(whatsappUrl);
  };

  return (
    <article id={cardId} className={`flex h-full flex-col overflow-hidden rounded-2xl border ${
      isDarkMode ? 'border-neutral-800 bg-[#141416]' : 'border-neutral-200 bg-white shadow-sm'
    }`}>
      <div className="aspect-[4/5] overflow-hidden bg-[#f3f0e9]">
        <img
          src={reference.imageUrl}
          alt="Fashion style or material inspiration"
          loading="lazy"
          className="style-reference-image h-full w-full object-contain"
        />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
        <div className="style-reference-contact-controls flex min-w-0 items-center gap-1.5">
          <CountryCallingCodePicker
            countries={countries}
            countryCode={countryCode}
            onCountryCodeChange={onCountryCodeChange}
            isDarkMode={isDarkMode}
          />
          <div className="relative min-w-0 flex-1">
            <label className="sr-only" htmlFor={`${suggestionListId}-input`}>Choose a merchant or enter a local WhatsApp number</label>
            <input
              id={`${suggestionListId}-input`}
              ref={inputRef}
              type="tel"
              inputMode="tel"
              name={`inspiration-contact-${instanceId}`}
              autoComplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showSuggestions && suggestions.length > 0}
              aria-controls={suggestionListId}
              aria-activedescendant={activeSuggestionIndex >= 0 ? `${suggestionListId}-option-${activeSuggestionIndex}` : undefined}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setSelectedMerchant(null);
                setShowSuggestions(true);
                setActiveSuggestionIndex(-1);
                setStatus('');
                setFallbackUrl('');
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => window.setTimeout(() => setShowSuggestions(false), 120)}
              onKeyDown={event => {
                if (!suggestions.length) {
                  if (event.key === 'Escape') setShowSuggestions(false);
                  return;
                }
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const direction = event.key === 'ArrowDown' ? 1 : -1;
                  setActiveSuggestionIndex(index => index < 0
                    ? (direction > 0 ? 0 : suggestions.length - 1)
                    : (index + direction + suggestions.length) % suggestions.length);
                } else if (event.key === 'Enter' && activeSuggestionIndex >= 0) {
                  event.preventDefault();
                  chooseMerchant(suggestions[activeSuggestionIndex]);
                } else if (event.key === 'Escape') {
                  setShowSuggestions(false);
                  setActiveSuggestionIndex(-1);
                }
              }}
              placeholder="Name/phone"
              className={`style-reference-contact-input min-h-11 w-full rounded-xl border px-2 text-sm outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 sm:px-3 ${
                isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white placeholder:text-neutral-500' : 'border-neutral-300 bg-white text-neutral-900 placeholder:text-neutral-500'
              }`}
            />
            {showSuggestions && query.trim() && !selectedMerchant && suggestionPosition
              && (suggestions.length > 0 || !isPhoneLikeQuery) && createPortal(
            suggestions.length > 0 ? (
              <ul
                id={suggestionListId}
                role="listbox"
                style={{
                  position: 'fixed',
                  left: suggestionPosition.left,
                  top: suggestionPosition.top,
                  width: suggestionPosition.width,
                  maxHeight: suggestionPosition.maxHeight,
                }}
                className={`z-[120] overflow-y-auto rounded-xl border p-1 shadow-xl ${
                  isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white' : 'border-neutral-200 bg-white text-neutral-900'
                }`}
              >
                {suggestions.map((merchant, index) => (
                  <li key={merchant.id} role="presentation">
                    <button
                      type="button"
                      id={`${suggestionListId}-option-${index}`}
                      role="option"
                      aria-selected={index === activeSuggestionIndex}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => chooseMerchant(merchant)}
                      className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm ${
                        index === activeSuggestionIndex
                          ? 'bg-amber-400/15'
                          : isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-amber-50'
                      }`}
                    >
                      {merchant.avatarUrl ? (
                        <img src={merchant.avatarUrl} alt="" loading="lazy" className="h-7 w-7 rounded-full object-cover" />
                      ) : (
                        <span className="grid h-7 w-7 place-items-center rounded-full bg-amber-400/15 text-xs font-bold text-amber-500">{merchantName(merchant).slice(0, 1).toUpperCase()}</span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{merchantName(merchant)}</span>
                      {merchant.handle && <span className="max-w-[35%] truncate text-xs text-neutral-500">@{merchant.handle.replace(/^@/, '')}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p
                style={{
                  position: 'fixed',
                  left: suggestionPosition.left,
                  top: suggestionPosition.top,
                  width: suggestionPosition.width,
                  maxHeight: suggestionPosition.maxHeight,
                }}
                className={`z-[120] rounded-xl border px-3 py-2 text-xs shadow-lg ${
                  isDarkMode ? 'border-neutral-700 bg-neutral-900 text-neutral-400' : 'border-neutral-200 bg-white text-neutral-600'
                }`}
              >No tailor or fabric merchant found.</p>
            ),
            document.body,
          )}
          </div>
        </div>
        {countryOptionsError && (
          <p className={`text-[11px] leading-relaxed ${isDarkMode ? 'text-neutral-500' : 'text-neutral-600'}`}>
            Country codes could not be loaded. You can still enter the full number with its country code.
          </p>
        )}
        <button
          type="button"
          disabled={!selectedMerchant && !query.trim()}
          onClick={sendReference}
          className="style-reference-share-button inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-400 px-3 text-sm font-bold text-neutral-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Share on WhatsApp
        </button>
        {status && (
          <p role="status" className={`text-xs leading-relaxed ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            {status}
            {fallbackUrl && <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="ml-1 font-semibold text-amber-500 underline underline-offset-2">Open WhatsApp</a>}
          </p>
        )}
      </div>
    </article>
  );
};

export const StyleReferenceGallery: React.FC<StyleReferenceGalleryProps> = ({
  references,
  users,
  isDarkMode,
  hasMore,
  isLoading,
  isLoadingMore,
  error,
  isOpen,
  targetReferenceId,
  onLoadMore,
  onRetry,
  onOpen,
  onClose,
}) => {
  const merchants = useMemo(
    () => users.filter(user => !user.isBlocked && (user.role === 'tailor' || user.role === 'fabric_seller')),
    [users],
  );
  const [countries, setCountries] = useState<LocationCountry[]>([]);
  const [countryOptionsError, setCountryOptionsError] = useState(false);
  const [phoneCountryCode, setPhoneCountryCode] = useState(() => {
    if (typeof navigator === 'undefined') return '';
    const localeRegion = navigator.language.match(/(?:^|-)([A-Za-z]{2})$/)?.[1];
    return localeRegion?.toUpperCase() || '';
  });
  const panelClass = isDarkMode ? 'border-neutral-800 bg-[#121316]' : 'border-neutral-200 bg-white shadow-sm';
  const highlightedReferenceId = useRef<string | null>(null);
  const closeGalleryRef = useRef(onClose);
  closeGalleryRef.current = onClose;

  useEffect(() => {
    let isCurrent = true;
    api.getLocationCountries()
      .then(countryOptions => {
        if (isCurrent) setCountries(countryOptions);
      })
      .catch(error => {
        console.error('Inspiration country calling codes could not be loaded.', error);
        if (isCurrent) setCountryOptionsError(true);
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGalleryRef.current();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !targetReferenceId) return;
    const target = document.getElementById(`style-reference-${targetReferenceId}`);
    if (!target || highlightedReferenceId.current === targetReferenceId) return;

    const scrollContainer = target.closest<HTMLElement>('[data-style-references-dialog]');
    if (!scrollContainer) return;

    const image = target.querySelector('.style-reference-image');
    const imageBounds = image?.getBoundingClientRect();
    const containerBounds = scrollContainer.getBoundingClientRect();
    const headerBounds = scrollContainer.querySelector('[data-style-references-header]')?.getBoundingClientRect();
    const visibleTop = Math.max(containerBounds.top, headerBounds?.bottom ?? containerBounds.top);
    const imageIsVisible = imageBounds
      && imageBounds.bottom > visibleTop
      && imageBounds.top < containerBounds.bottom
      && imageBounds.right > containerBounds.left
      && imageBounds.left < containerBounds.right;
    if (!imageIsVisible) {
      const targetBounds = target.getBoundingClientRect();
      const targetCenter = (targetBounds.top + targetBounds.bottom) / 2;
      const visibleCenter = (visibleTop + containerBounds.bottom) / 2;
      scrollContainer.scrollTo({
        top: Math.max(0, scrollContainer.scrollTop + targetCenter - visibleCenter),
        behavior: 'smooth',
      });
    }
    highlightedReferenceId.current = targetReferenceId;
    target.classList.remove('style-reference-highlight');
    void target.offsetWidth;
    target.classList.add('style-reference-highlight');
  }, [isOpen, references, targetReferenceId]);

  if (!references.length) {
    return (
      <section aria-labelledby="style-reference-heading" className={`rounded-[1.75rem] border p-4 sm:p-6 ${panelClass}`}>
        <p className="whitespace-nowrap text-[9px] font-bold uppercase tracking-[0.16em] text-amber-500 sm:text-[10px]">Style inspiration</p>
        <h2 id="style-reference-heading" className="mt-1 whitespace-nowrap font-serif text-base font-bold sm:text-2xl">Find your look.</h2>
        <p className={`mt-1 whitespace-nowrap text-[clamp(0.5625rem,2.8vw,0.75rem)] leading-relaxed ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
          Choose a look. Share it with a maker.
        </p>
        {isLoading ? (
          <p role="status" className={`mt-3 flex items-center gap-2 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading style inspiration…
          </p>
        ) : error ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p role="alert" className="text-xs text-red-500">{error}</p>
            <button type="button" onClick={onRetry} className="min-h-9 rounded-lg border border-amber-500/40 px-3 text-xs font-semibold text-amber-500">Try again</button>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <>
      <section aria-labelledby="style-reference-heading" className={`overflow-hidden rounded-[1.75rem] border ${panelClass}`}>
        <div className="flex items-center justify-between gap-2 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="whitespace-nowrap text-[9px] font-bold uppercase tracking-[0.16em] text-amber-500 sm:text-[10px]">Style inspiration</p>
            <h2 id="style-reference-heading" className="mt-1 whitespace-nowrap font-serif text-base font-bold sm:text-2xl">Find your look.</h2>
            <p className={`mt-1 whitespace-nowrap text-[clamp(0.5625rem,2.8vw,0.75rem)] leading-relaxed ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Choose a look. Share it with a maker.
            </p>
          </div>
          {hasMore && (
            <button type="button" onClick={onOpen} className="inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/40 px-2.5 text-[10px] font-semibold text-amber-500 transition hover:bg-amber-400/10 sm:px-3 sm:text-xs">
              View all <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 [scrollbar-width:thin] sm:px-6">
          {references.map(reference => (
            <div key={reference.id} className="w-[82vw] max-w-[280px] shrink-0 snap-start sm:w-[260px]">
              <StyleReferenceCard
                reference={reference}
                merchants={merchants}
                countries={countries}
                countryCode={phoneCountryCode}
                onCountryCodeChange={setPhoneCountryCode}
                countryOptionsError={countryOptionsError}
                isDarkMode={isDarkMode}
              />
            </div>
          ))}
        </div>
      </section>

      {isOpen && createPortal(
        <div data-style-references-dialog className="fixed inset-0 z-[90] overflow-y-auto bg-black/75 p-2 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true" aria-labelledby="all-style-references-heading" onClick={onClose}>
          <div className={`mx-auto min-h-full max-w-7xl rounded-2xl border p-4 sm:p-6 ${panelClass}`} onClick={event => event.stopPropagation()}>
            <div data-style-references-header className={`sticky top-0 z-20 -mx-4 -mt-4 mb-5 flex items-center justify-between gap-3 border-b px-4 py-3 backdrop-blur sm:-mx-6 sm:-mt-6 sm:px-6 ${
              isDarkMode ? 'border-neutral-800 bg-[#121316]/95' : 'border-neutral-200 bg-white/95'
            }`}>
              <div className="flex min-w-0 items-center gap-3">
                <button type="button" aria-label="Close style references" onClick={onClose} className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${isDarkMode ? 'border-neutral-700 hover:bg-neutral-800' : 'border-neutral-200 hover:bg-neutral-100'}`}>
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h2 id="all-style-references-heading" className="truncate font-serif text-lg font-bold sm:text-xl">All style references</h2>
                  <p className={`truncate text-[11px] ${isDarkMode ? 'text-neutral-400' : 'text-neutral-600'}`}>Choose a look and send it to a merchant.</p>
                </div>
              </div>
              <button type="button" aria-label="Close gallery" onClick={onClose} className={`hidden h-10 w-10 place-items-center rounded-full border sm:grid ${isDarkMode ? 'border-neutral-700 hover:bg-neutral-800' : 'border-neutral-200 hover:bg-neutral-100'}`}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {references.map(reference => (
                <StyleReferenceCard
                  key={reference.id}
                  reference={reference}
                  merchants={merchants}
                  countries={countries}
                  countryCode={phoneCountryCode}
                  onCountryCodeChange={setPhoneCountryCode}
                  countryOptionsError={countryOptionsError}
                  isDarkMode={isDarkMode}
                  cardId={reference.id === targetReferenceId ? `style-reference-${reference.id}` : undefined}
                />
              ))}
            </div>
            {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">{error}</p>}
            {hasMore && (
              <div className="mt-6 flex justify-center">
                <button type="button" onClick={onLoadMore} disabled={isLoadingMore} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-400 px-5 text-sm font-bold text-neutral-950 disabled:opacity-60">
                  {isLoadingMore && <LoaderCircle className="h-4 w-4 animate-spin" />}
                  {isLoadingMore ? 'Loading references' : 'Load more'}
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};
