import React, { useState } from 'react';
import { LogOut, MessageSquareWarning, ShieldAlert } from 'lucide-react';
import type { User } from '../types';
import { FABSATTIRE_WHATSAPP_NUMBER, buildWhatsAppUrl } from '../utils/whatsapp';

interface BlockedAccountPageProps {
  currentUser: User;
  isDarkMode: boolean;
  onLogout: () => void;
}

export const BlockedAccountPage: React.FC<BlockedAccountPageProps> = ({ currentUser, isDarkMode, onLogout }) => {
  const [petition, setPetition] = useState('');
  const message = [
    'Hello FABSATTIRE Admin,',
    `I am ${currentUser.name || 'a FABSATTIRE member'}${currentUser.handle ? ` (${currentUser.handle})` : ''}. My account has been blocked, and I would like to respectfully petition for a review.`,
    `My reason for requesting a review: ${petition.trim()}`,
  ].join('\n\n');
  const whatsappUrl = petition.trim().length >= 10
    ? buildWhatsAppUrl(FABSATTIRE_WHATSAPP_NUMBER, message)
    : null;

  return (
    <main className={`mx-auto flex min-h-[65vh] w-full max-w-3xl items-center px-4 py-12 sm:px-6 ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>
      <section className={`w-full rounded-3xl border p-6 shadow-xl sm:p-10 ${isDarkMode ? 'border-amber-500/25 bg-neutral-950' : 'border-amber-200 bg-white'}`}>
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-500">
            <ShieldAlert className="h-6 w-6" />
          </span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-600">Account access restricted</p>
            <h1 className="mt-2 font-serif text-3xl font-semibold">Your account is blocked</h1>
            <p className={`mt-3 text-sm leading-6 ${isDarkMode ? 'text-neutral-300' : 'text-neutral-600'}`}>
              Your seller profile and listings are hidden from the marketplace while this restriction is in place. You cannot publish, message, or manage marketplace activity. If you believe this is a mistake, send the administrator a petition for review.
            </p>
          </div>
        </div>

        <label className="mt-8 block text-sm font-semibold" htmlFor="blocked-account-petition">
          Petition details
          <textarea
            id="blocked-account-petition"
            required
            minLength={10}
            maxLength={1500}
            value={petition}
            onChange={event => setPetition(event.target.value)}
            placeholder="Explain why you are requesting a review. Please do not include passwords or payment details."
            className={`mt-2 min-h-36 w-full resize-y rounded-xl border px-4 py-3 text-sm leading-6 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 ${isDarkMode ? 'border-neutral-700 bg-neutral-900 text-white placeholder:text-neutral-500' : 'border-neutral-200 bg-neutral-50 text-neutral-900 placeholder:text-neutral-400'}`}
          />
        </label>
        <p className={`mt-2 text-xs ${isDarkMode ? 'text-neutral-500' : 'text-neutral-500'}`}>
          WhatsApp will open with your petition filled in. Review it and press Send to contact the administrator.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 py-3 text-sm font-bold text-[#062b16] transition hover:bg-[#31e875]"
            >
              <MessageSquareWarning className="h-4 w-4" /> Open WhatsApp petition
            </a>
          ) : (
            <button type="button" disabled className="inline-flex min-h-12 cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-neutral-500/20 px-5 py-3 text-sm font-bold text-neutral-500">
              <MessageSquareWarning className="h-4 w-4" /> Enter at least 10 characters
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border px-5 py-3 text-sm font-semibold transition ${isDarkMode ? 'border-neutral-700 text-neutral-200 hover:bg-neutral-900' : 'border-neutral-300 text-neutral-700 hover:bg-neutral-100'}`}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </section>
    </main>
  );
};
