# FABSATTIRE

## Android app (Trusted Web Activity)

Fabsattire's Android app is a Trusted Web Activity (TWA). It opens the live site using the Fabsattire app name and icon, preserves the existing web sign-in flow, and targets Android API 36. Its stable Android application ID is `com.fabsattire.app`. The Android build is a small native launcher; marketplace features and data continue to load from the website. Release code shrinking is disabled because Android Browser Helper resolves launcher components dynamically. Its manage-space activity must also be declared in the app manifest, as required by Android Browser Helper.

You do not need Android Studio or an Android SDK on your computer. GitHub Actions can build the signed APK in the cloud. The only one-time local requirement is creating a private signing key with a lightweight JDK 17 (no Android Studio required):

1. On Windows, install a JDK 17 (for example, `winget install EclipseAdoptium.Temurin.17.JDK`) and open a new PowerShell window. Run `keytool -genkeypair -v -keystore "$HOME\fabsattire-upload-key.keystore" -alias fabsattire -keyalg RSA -keysize 2048 -validity 10000`. Record the passwords you choose and securely back up the keystore.
2. In PowerShell, encode the key and copy it directly to your clipboard: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\fabsattire-upload-key.keystore")) | Set-Clipboard`. Do not paste the key into chat, source code, or logs.
3. In the GitHub repository, open **Settings > Secrets and variables > Actions > New repository secret**. Add `ANDROID_KEYSTORE_BASE64` (paste the clipboard value), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`fabsattire`), and `ANDROID_KEY_PASSWORD`.
4. Open **Actions > Build Fabsattire Android APK > Run workflow**. When it completes, download the `fabsattire-android-*` artifact. It contains the signed APK and the public `assetlinks.json` domain-verification file.
5. Unzip the artifact. In GitHub's repository page, open `public/.well-known/`, choose **Add file > Upload files**, upload the artifact's `assetlinks.json`, and commit it to `main` so Vercel deploys it. The verified file must be live at `https://www.fabsattire.com/.well-known/assetlinks.json` for the app to open without Chrome's browser bar.
6. Install the APK on your Android phone (allow installation from your download source when Android asks). Install/reinstall after the verification file has deployed.

After a signed APK is published, Android visitors can use the website's **Install app** button to download it. Android will still require the user to open the downloaded APK and approve the installation; websites cannot silently install Android packages. The button is hidden when Chrome can confirm that the native app is already installed. The workflow publishes each successful APK build as the latest GitHub Release, which is the download used by that button.

The signing key is permanent for app updates and domain verification. Never generate a replacement after publishing unless you intend to migrate the Android app signing identity. The checked-in `android/` project is built directly by the GitHub Actions workflow; the web application's dependency install does not include Android project-generation tooling.

FABSATTIRE is a fashion and textile marketplace built to help shoppers discover real tailors, fabric sellers, and makers in their area. The app is designed around a practical problem: people often struggle to find reliable local artisans, compare services, and buy custom clothing or fabric without dealing with fragmented WhatsApp-only chains.

This project combines a premium storefront experience with a functional directory, location-aware discovery, and direct seller communication. Whether someone is searching for a tailor for a wedding outfit, a fabric merchant for a new collection, or a maker with a strong local presence, the platform is meant to make that discovery easier and more trustworthy.

## What the app does

- Lets buyers browse tailor and fabric-seller profiles with their public portfolios
- Shows seller locations on an interactive globe and directory view
- Supports search by name, handle, city, state, and country
- Displays seller profiles, portfolios, and live posts
- Allows direct messaging and buyer-to-seller contact
- Gives every merchant 30 welcome bonus credits once, with no free active-listing allowance. Publications, stories, collections, and boosts are server-enforced by credits.
- Keeps client requests, merchant replies, and permanent purchase receipts in a server-protected mailbox
- Gives admins moderation tools for marketplace quality control
- Works as a modern, mobile-friendly fashion marketplace experience

## Real project stack

This project is built with:

- React + Vite for the frontend experience
- TypeScript for safer production code
- Supabase Auth, Postgres, and Storage for user and marketplace data
- Express backend routes for admin and API operations
- Three.js / React Three Fiber for the interactive globe view

## Why this exists

This is not a fake startup pitch. It is a real practical marketplace for the kind of everyday fashion work that happens around tailoring houses, fabric stalls, and custom clothing studios. The goal is simple: bring buyers and sellers into one visible, searchable network where trust, locality, and direct access matter.

It is especially useful for communities where shoppers want to:

- find nearby tailors and dressmakers
- compare fabric sellers by location and product range
- find artisans with clear portfolio and firsthand-feedback evidence
- communicate directly with sellers before ordering

## Local setup

1. Install dependencies:
   `npm install`
2. Copy [.env.example](.env.example) to `.env.local` and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`.
3. Run `supabase/schema.sql` and then `supabase/storage.sql` in the Supabase SQL editor. Keep the service-role key server-only.
   For an existing Supabase project, also run `supabase/migrations/20261013_admin_role_policy.sql` to prevent users from granting themselves administrator privileges through profile updates.
   Run `supabase/migrations/20261014_seller_data_cleanup.sql` as well to persist seller collections and cascade-delete seller data.
   After the base schema, apply any migrations not already present in this order: `supabase/migrations/20261014_production_listings.sql`, `supabase/migrations/20261015_marketplace_feed.sql`, `supabase/migrations/20261015135000_explainable_trending.sql`, `supabase/migrations/20261017120000_trustworthy_reviews.sql`, `supabase/migrations/20261017130000_remove_commerce_claim_signals.sql`, `supabase/migrations/20261017140000_marketplace_search.sql`, `supabase/migrations/20261017150000_marketplace_intelligence_models.sql`, `supabase/migrations/20261017160000_layered_abuse_prevention.sql`, `supabase/migrations/20261017170000_customer_journey_connections.sql`, `supabase/migrations/20261017180000_atomic_reaction_toggle.sql`, `supabase/migrations/20261101060000_review_rate_limit_adjustment.sql`, `supabase/migrations/20261103170000_promotion_targeting.sql`, `supabase/migrations/20261104014500_paystack_payments.sql`, `supabase/migrations/20261104023000_collection_slots.sql`, `supabase/migrations/20261105120000_tailor_story_composer.sql`, `supabase/migrations/20261105123000_tailor_story_schema_hardening.sql`, `supabase/migrations/20261107190000_accurate_tailor_story_engagement.sql`, `supabase/migrations/20261113010000_marketplace_style_references.sql`, `supabase/migrations/20261113020000_marketplace_featured_sections.sql`, `supabase/migrations/20261121000000_secure_payment_fulfillment.sql`, `supabase/migrations/20261201000000_merchant_post_slots_and_promotion_renewals.sql`, `supabase/migrations/20261210000000_merchant_credits_economy.sql`, and `supabase/migrations/20261212000000_permanent_mailbox_and_premium_credits.sql`. The featured-sections migration adds columns required by `/api/marketplace/featured`; apply it to existing Supabase deployments before expecting the featured endpoint to work. The merchant credits migration preserves old payment history and existing listings, converts remaining legacy slot entitlements once, and adds atomic credit spend/purchase RPCs. The mailbox migration protects direct message/payment fields, adds permanent transaction receipts, and adds promotion-plan credit grants. Run each complete migration as one script in the Supabase SQL Editor; they are transactional. The search document is maintained by database triggers rather than a generated column to support PostgreSQL immutability restrictions. This project uses Supabase SQL migrations as its database source of truth; it does not currently use Prisma or generate a Prisma client.
4. Start the backend:
   `npm run server`
5. Start the frontend in another terminal:
   `npm run dev`
6. Run checks:
   `npm run lint`
   `npm run server:check`
   `npm test`

For the Render API deployment, set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `GEMINI_API_KEY`, and `GEMINI_MODEL` in the service environment. The Vercel frontend uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; its `/api` rewrite forwards API requests to Render. If the Vercel project uses a direct API URL, set the production-only `VITE_API_URL` to the Render service URL and redeploy the frontend.

## Search indexing

The public sitemap is generated by the Render API and includes public tailor/fabric-seller profiles plus approved, published, available listing pages. Vercel proxies `/sitemap.xml` and sitemap parts to that API. Profile pages expose `ProfilePage` structured data; priced clothing and fabric listings expose `Product` and `Offer` data. Keep profile, listing, price, and currency details accurate. Submit `https://www.fabsattire.com/sitemap.xml` in Google Search Console after deployment and use URL Inspection for priority pages.

The public Contact form sends messages through Resend to `fountainsdata234@gmail.com`. Configure the server-only `RESEND_API_KEY` and `CONTACT_FROM_EMAIL` Render environment variables; the sender address must belong to a domain verified in Resend. These credentials must never use a `VITE_` prefix or be placed in frontend configuration.

## Merchant credits and Paystack

Approved merchants receive 30 welcome bonus credits once. These credits expire after 30 days and are spent before purchased credits. All active listings, collection creations, stories, and boosts use credits: listings cost 5 credits, stories cost 2 credits, collections cost 10 credits, and 24-hour listing boosts cost 10 credits. Purchased credits never expire.

Credit packages are configurable by a Super Admin. The initial packages are Starter ₦1,000/50 credits, Growth ₦2,500/140 credits, Business ₦5,000/300 credits, and Enterprise ₦10,000/650 credits. Mission rewards are one-time and expire after 30 days. Premium promotion plans remain separate and include:

- Starter: ₦7,500 for 30 days, 75 purchased credits, 10 included collection publications, promoted discovery/profile/listing badges, and story publishing.
- Professional: ₦30,000 for 180 days, 400 purchased credits, and the same promotion benefits.
- Premium: ₦60,000 for 365 days, 900 purchased credits, and the same promotion benefits.

All plan benefits are activated atomically only after verified Paystack payment. Credits and promotion expiry are stored server-side, and each successful purchase receives a permanent mailbox receipt.

Before deploying the credit economy, apply `supabase/migrations/20261210000000_merchant_credits_economy.sql` after the existing payment and abuse-prevention migrations. Configure `PAYSTACK_SECRET_KEY` only on the API server, and register the API's `/api/paystack/webhook` endpoint in Paystack. Credit purchases are verified server-side and fulfilled through an idempotent database RPC. Existing listings and historical payment records are preserved.

New accounts are directed to the sign-in form after creation. To allow immediate sign-in without an email confirmation step, turn off **Confirm email** in the Supabase project's Authentication email-provider settings. This is a Supabase project setting and cannot be changed safely by the public client application.

To import legacy Firebase records once, place the Firebase Admin service-account JSON at the ignored path `server/firebase-service-account.json`, confirm the Supabase SQL files have been applied, and run `npm run migrate:firebase-to-supabase`. The migration is additive and safe to rerun. Firebase passwords cannot be exported as plain text, so migrated users must reset their password before signing in. Firebase is not required for normal app startup or Supabase-backed marketplace operations.

All new user, listing, story, and admin style-reference uploads are stored in Cloudinary. Regular photos are resized and recompressed by the server before they are sent; story videos are limited in size and transformed by Cloudinary during upload. Configure the server-only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` values before enabling uploads.

To migrate existing objects from the Supabase `uploads` bucket, first run `npm run migrate:supabase-media-to-cloudinary -- --details` to inventory object counts, media types, sizes, and references. Then run `npm run migrate:supabase-media-to-cloudinary -- --apply` to compress/copy the files and rewrite database references; this keeps the Supabase originals. After reviewing the results, pause uploads and run `npm run migrate:supabase-media-to-cloudinary -- --apply --delete-supabase` to re-verify references and remove the copied objects from Supabase. Cleanup stops if references or bucket contents changed unexpectedly.

## Scripts

- `npm run dev` — start the frontend
- `npm run build` — create a production build
- `npm run server` — run the backend API server
- `npm run migrate:firebase-to-supabase` — import legacy Firebase data once
- `npm run migrate:supabase-media-to-cloudinary` — inventory legacy Supabase uploads; add `-- --apply` to migrate them or `-- --apply --delete-supabase` to migrate, verify, and remove source objects
- `npm run lint` — type-check the app
- `npm run server:check` — type-check the server code

## Security and deployment notes

- Keep Supabase service-role keys server-only and never commit them.
- New listings and edits are private drafts or enter the admin review queue; only approved, published listings are searchable and publicly displayed.
- Firebase credentials are needed only for the one-time legacy data migration.
- Deploy with proper hosting and backend settings before exposing the app publicly.
- Apply and review the Supabase RLS and Storage policies before exposing the app publicly.
- Marketplace trend events are server-recorded, session identifiers are hashed, and raw events expire after the configured retention window. Product checkout and purchase tracking are not part of the current product; the cleanup migration removes legacy unsupported cart/purchase event claims.
- The intelligence-model migration adds normalized seller/listing/media data, versioned aggregates, private preference and exposure records, moderation/audit models, and order/order-item tables. Order tables remain schema-only: Paystack is used only for merchant promotions and capacity slots, not customer orders or product purchases. Do not treat an order status or a generated model as proof of an actual customer purchase until a trusted order workflow exists.
- The abuse-prevention migration adds atomic account/session action limits, pseudonymous risk signals, admin investigation and resolution tools, seller block controls, listing eligibility checks, and durable event qualification. It does not collect IP addresses or use shared-network/IP matching to label people as fraudulent. Risk patterns are review leads and never automatically ban accounts. Failed/duplicate attempts consume rate-limit buckets but are not engagement events; only server-validated, deduplicated interactions are qualified. Views and impressions are counted once per actor/session/listing within the configured 30-minute/24-hour windows; like/save events remain in the event history for 24 hours even if the current reaction is removed. Enquiries and shares are deduplicated for 30 minutes. Promotion and merchant-capacity payments are not product orders and are not included in marketplace purchase metrics.
- Listing/review writes, reactions, reports, uploads, and block-list changes are server-authorized and rate-limited using account identity and a hashed browser session where available. The API uses bearer authorization headers rather than cookie authentication, so browser CSRF is not used as an authentication mechanism; production CORS only allows explicitly configured origins. Uploaded listing images are decoded, validated, re-encoded, and size-limited by the server. Review and report moderation outcomes and block changes are audited; report/review appeals remain available through the existing trust workflow. The admin “Abuse signals” queue requires human investigation and a reasoned resolution.
- The customer-journey migration connects `GET/PUT/DELETE /api/me/recommendation-preferences`, `PUT /api/me/recommendation-feedback/:listingId`, and recommendation impression recording to the private preference, interaction, and impression tables. Preferences are account-synced only after sign-in; anonymous settings and behavior remain on the device. Signed-in “not interested” feedback is stored server-side and hidden listings are excluded from that viewer’s feed and trending results. Reset removes the account preference and feedback rows; the raw qualified event ledger follows its separate configured retention policy. The client ranks a bounded server page using recent activity, followed sellers, saved search terms, optional profile settings, and server trend aggregates; this is not a server-side per-user ranking RPC, and server-derived personalized scoring remains future work.
- For You ranking combines normalized personal relevance (25%), qualified trend strength (25%), Bayesian confidence-adjusted listing feedback (20%), freshness (15%), and Bayesian confidence-adjusted seller feedback (15%). Listings/sellers without reviews use the 3.5/5 neutral prior for rank fairness, but cards show only the raw average and actual eligible review count, or “No reviews yet”. Seller feedback is not a completed-job metric, identity verification, or skill certification. Sponsored labels remain separate from organic trend scores.
- The Express service refreshes marketplace trend snapshots at startup and every 10 minutes; homepage/trending requests read the persisted snapshot instead of rescanning the event ledger. Schedule `refresh_marketplace_listing_aggregates(window_start, window_end, formula_version)`, `refresh_marketplace_seller_metrics(window_start, window_end, formula_version)`, and `purge_marketplace_intelligence_data()` using a trusted server-side scheduler with the service-role credential. The migration deliberately does not enable `pg_cron` or create database jobs automatically. Trend/search/recommendation records have separate retention windows.
- Anonymous public GETs for feeds, trends, reviews, sellers, and promotion plans are deduplicated in-flight and cached briefly in the browser; authenticated responses are not shared or cached. Feed pages default to 16 listings. Reaction changes use a server-only atomic RPC and maintained counters instead of separate reaction and exact-count requests. Seller listing image uploads are limited to 8 MB per source image, transformed to a 1400-pixel JPEG and a 480-pixel thumbnail, and stored at content-addressed paths for long-lived browser caching. Apply the atomic reaction migration before deploying code that calls the new RPC.
- Seller evidence is kept distinct: firsthand review summaries are feedback, portfolio tags are seller-listed specializations, and featured placement is not a verification badge. The app does not currently track job completion, response-time ranges, identity verification, or skill certification; none are presented as established facts.
- Listing and seller reviews are separate, firsthand-feedback records. They are explicitly **not purchase verified** because platform checkout is not implemented. New reviews require firsthand attestation and admin approval; authors can edit for 14 days and appeal rejected/removed feedback. Rating summaries show only published reviews, use raw average/count transparently, and store a versioned Bayesian confidence score separately. Existing star-only `ratings` rows are retained privately but are not copied into reviews or counted in the new summaries, because those rows cannot establish firsthand attestation. Burst and repeated-text patterns create low/medium risk flags for review and do not automatically hide reviews or block reviewers.
- Review submissions are capped at five per reviewer per 24 hours, reports at five per reporter per 24 hours, and each target has one review per reviewer. Review/report/appeal actions are server-authorized and recorded in the audit log. Review text is currently text-only (no evidence images are accepted).
- For You personalization is on by default and can be paused or reset in Profile > Discovery settings. Bounded interaction history expires after 180 days; anonymous activity stays in session storage, and signed-in settings/activity are scoped to that account on the device. Qualified views are weak signals; likes, saves, shares, enquiries, searches, and followed sellers provide additional decayed or soft ranking signals, while explicit “Not interested” feedback suppresses that listing temporarily. Optional price, location, category, and style settings influence ranking but never filter listings out. Feed ranking runs on server-paginated candidate pages, uses recent trend snapshots where available, applies seller/category diversity and limited recent-listing exploration, and keeps sponsored listings distinct. Rating-confidence and seller-reliability scores are not added until eligible review aggregates and verified performance data are available; the ranker does not infer them from legacy stars, paid promotion, or follower counts.
- Search uses indexed PostgreSQL full-text documents containing listing title, description, category, structured listing details, merchant-added tags, seller name/business name, and seller location. In Relevance sort, the server applies typed eligibility and attribute filters before ranking with weighted text relevance, exact title/category matches, typo similarity, and a modest requested-area boost, then returns keyset-paginated results. Search aliases are maintained in `src/utils/marketplaceSearch.ts`; recent searches for suggestions are stored for the current browser session, while a bounded account/device search history contributes to For You ranking. A place in the query boosts matching seller locations but does not exclude other areas; selecting a location filter restricts results. Delivery service and rating-confidence filtering are not claimed where the underlying data is unavailable.
- Search audit events capture query impressions (including zero-result pages), listing clicks, saves, and enquiries. Raw query text is available only to the server-side audit table and is pruned after 30 days when new search events are written; anonymous sessions are represented by a server-side hash. Completed-order conversions are not recorded because checkout and orders are not implemented.

- Seller discovery separates tailor and fabric-seller views and searches public profile fields, eligible listing descriptions/tags, listing specializations, materials, locations, and declared availability. Results prioritize requested service and location before a small confidence-adjusted firsthand-review and distance contribution; newer sellers receive a small exploration contribution. Seller review averages/counts are fetched in batches from eligible published reviews and shown as raw feedback transparently. Portfolio quantity is shown only as visible listing/image evidence, not certification. Response times, identity checks, skill credentials, delivery areas, and completed-job history are not recorded and are not represented as facts.

## Marketplace model

The app is designed for a real-world marketplace workflow:

- buyers discover sellers
- sellers publish their work and stock
- admins oversee content quality and trust
- messaging supports direct business conversations
- profiles and posts build a clear digital presence for artisans
- the marketplace feed offers separate discovery views with server-side filters, stable cursor pagination, and clearly labeled sponsored listings
- Trending categories use recent, exposure-adjusted activity and persisted explainable score components; the API refreshes snapshots at most every 10 minutes. Weights and half-life are stored in `marketplace_trend_config`.

This is a useful foundation for a local or regional fashion commerce platform, especially in markets where artisans are highly distributed and buyers want a respectful, searchable way to find them.
