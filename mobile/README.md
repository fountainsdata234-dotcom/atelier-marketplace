# Fabsattire Android app

This folder is the native Android application, built with React Native and Expo. It renders native Android views; it does not embed the Fabsattire website.

## Run on an Android emulator

1. Install Node.js 22 or newer, JDK 17, and the Android SDK. Create an Android Virtual Device in Android Studio's Device Manager.
2. Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_SUPABASE_URL` plus `EXPO_PUBLIC_SUPABASE_ANON_KEY` using the project's URL and publishable/anon key. Set `EXPO_PUBLIC_API_URL` to the API origin you intend to test.
3. Install dependencies with `npm install` from this folder.
4. Start the native app with `npm run android`.

The marketplace feed uses the existing public API and saves public listing pages in an on-device SQLite database. A cached page is shown with an offline label when the API cannot be reached. The cache is not the source of truth for seller or account actions.

The merchant wallet uses the same Supabase Auth account as the website. Auth sessions are stored with Android's encrypted Keystore-backed storage. Wallet balances and history are cached per account for offline viewing only; purchases and reward claims always require a live API response.

Tap a listing to open its native details screen. Listing details are cached with feed pages and remain readable offline; links for listings not yet present in the device cache cannot be loaded until the listing appears in Explore.

The native client contains no server credentials. Release signing must use the existing Play Store app-signing arrangement; do not generate or commit a replacement signing key.
