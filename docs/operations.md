# Saplaya operations

One premium storefront for customers. Behind it, every product and order carries a `supplier_id`, so each independent farm tracks only its own orders and stock. Everything lives in this one repo:

```
saplaya/
├─ mobile/     Customer app (Expo, React Native, TypeScript)
├─ web/        Landing page + admin panel (Next.js, Tailwind, Framer Motion, Recharts)
├─ backend/    Node.js + Express API (deploy to Railway)
├─ supabase/   schema and migrations for auth, catalog pricing, checkout and admin operations
└─ scripts/    Dev helpers
```

## Quick start
From the repo root:
```
npm run install:all     # installs web, mobile and backend
npm run dev             # website + admin on http://localhost:3001
npm run dev:mobile:web  # customer app in the browser, usually http://localhost:8081
npm run dev:mobile      # customer app in Expo Go / simulator
npm run dev:backend     # API
```
`npm run dev` frees port 3001 first if an old dev server is still holding it (this prevents `EADDRINUSE`). You can also run `npm run free-port` on its own.

## Development
Configure the Supabase and backend environment variables for the customer app and website before starting local services. Customer products and orders are loaded from the configured API and Supabase project.

### Integration verification and documentation authority

This guide is the setup and deployment source of truth; [PesaPal setup](../backend/PESAPAL.md) provides payment-specific instructions. The older integration summaries and agent-delivery guides are historical proposals, not evidence that the hosted database or their endpoints are production-ready. Do not apply `backend/db-migration.sql` over the existing marketplace schema; review and apply only the required, compatible migrations in the order below.

The current public API is `https://saplaya-backend.up.railway.app`. Set the API service's `PUBLIC_API_URL`, the website's `NEXT_PUBLIC_API_URL`, and mobile builds' `EXPO_PUBLIC_API_URL` to that endpoint. Changing a Railway variable does not update an already-installed mobile app. Next.js public variables are embedded at build time, so rebuild the website after changing its API URL.

The EAS production and preview environments use that same API endpoint and `EXPO_PUBLIC_AUTH_CALLBACK_URL=https://www.saplaya.org/auth/callback`. Preview builds therefore still target production data: do not use them for test writes. The development environment has no API URL configured; explicitly select an isolated development API before building. A new native build and distribution are required for installed apps to receive changed build-time configuration or native error-handling changes. No app-store release is performed by updating these variables.

From PowerShell at the repository root, run these read-only checks after deployment:

```powershell
$env:PUBLIC_API_URL = 'https://saplaya-backend.up.railway.app'
$env:TEAM_WEB_ORIGIN = 'https://www.saplaya.org'
npm run verify:integration
```

The check verifies API/database readiness, the public catalog response, browser CORS, country options, TZS exchange rates, and the website's server-rendered heading. It exits unsuccessfully if any check fails. It does not create test customers, applications, orders or payments, or prove that authenticated checkout and admin operations work. Also verify the deployed website in a browser: products and farm country options must load without network errors, and retail/wholesale and currency controls must retain their behavior.

Keep the existing frontend sections, styles, shopping modes and forms during SEO updates. The public website uses `https://www.saplaya.org` as its canonical host. Separate crawlable routes and structured data improve content discovery but cannot guarantee rankings or Google sitelinks.

The public website has dedicated `/how-it-works`, `/fresh-today`, `/for-farmers` and `/faq` routes, with a `/help` hub for the `Home > Help > Questions` breadcrumb. Public routes have unique titles and descriptions, canonical URLs, and one H1. The homepage retains every original section. Navigation menus and the footer link to the dedicated routes; existing homepage section IDs remain valid for older links. The standalone catalog reuses the same retail/wholesale selector and basket state as the homepage. Structured data describes the organization and site search, public breadcrumbs, and the visible FAQ answers.

To check the routes against a running build, set `TEST_WEB_ORIGIN` to that instance's origin and run `node --test web/test/public-routes.test.mjs`. These read-only tests check rendered content, navigation, SEO metadata, structured data, sitemap/robots output, homepage preservation and a real 404 response. Use a separate development environment before testing any forms, payments or other writes.

### Search indexing after deployment

After deploying the website:

1. Verify `https://www.saplaya.org` loads over HTTPS and the apex `https://saplaya.org` redirects to the canonical `www` host.
2. Check `https://www.saplaya.org/robots.txt` and `https://www.saplaya.org/sitemap.xml`. Confirm the sitemap lists only intended public URLs, uses the `www` host, and includes the priorities; robots.txt must point to that sitemap.
3. In [Google Search Console](https://search.google.com/search-console), add and verify the domain property. Google recommends DNS verification; publish its TXT record in the domain's DNS settings, then complete verification.
4. Open **Sitemaps**, submit `sitemap.xml`, and check that Google reports it as successfully processed.
5. Use **URL Inspection** for the homepage and each public route (`/how-it-works`, `/fresh-today`, `/for-farmers`, `/faq`, `/help`). Confirm the inspected canonical is the matching `www` URL, then request indexing where appropriate.
6. Validate the JSON-LD with Google's available structured-data tools and monitor Search Console's indexing and enhancement reports for errors.
7. Recheck indexing and search performance over time. Sitemap submission and indexing requests do not guarantee crawling, indexing, rankings, or sitelinks.

The preferred Google site name is **Saplaya**. The homepage's `WebSite` structured data, Open Graph site name, title and visible text should consistently use that name. Google selects site names automatically and may take days or weeks to process updates; see its [site-name guidance](https://developers.google.com/search/docs/appearance/site-names). Monitor branded queries in Search Console's Performance report rather than relying on a single personalized search. Google ignores the `meta keywords` tag, so use accurate, useful page content rather than keyword stuffing.

The website's production command, `npm start --prefix web`, uses Next.js's native `PORT` support (3000 when unset), so it works on Windows and Railway without shell-specific variable expansion. Local development remains on port 3001.

The Expo web command uses `http://localhost:8081`. The production API explicitly allows that origin for development; when the app is configured to use production, orders, payments, account changes, and other writes affect real data. Use a separate development environment before testing write operations. If using a local API instead, configure its `WEB_ORIGIN` to allow `http://localhost:8081` and point `EXPO_PUBLIC_API_URL` at that API.

## Roles and restrictions
- **Five roles:** `platform_owner`, `platform_manager`, `supplier_owner`, `supplier_staff`, `driver`.
- Enforced by the backend (`PERMISSIONS` in `backend/src/index.ts`) and the database, mirrored in the UI (`web/src/lib/roles.ts`). Keep both tables identical.
- A farm only ever sees its own orders, products, stock and team.
- Farms see a customer's first name and delivery area only. Phone numbers are for the Saplaya team and drivers.
- Nobody can hand out a role above their own. Farm owners can only add packers.
- The platform Owner approves shared customer prices; farm teams manage their own listings and stock and can request a shared-price change.
- Customer listings require an approved shared price and real active farm stock.
- A customer's location prioritizes nearby farms but does not hide stocked listings from active farms whose coordinates are missing. Checkout still requires farm coordinates to calculate delivery charges; add those coordinates in the farm's admin settings.

### Merging duplicate farms

Platform owners and administrators can review duplicate farms, choose the farm to keep and merge the selected sources together. Changing the retained farm keeps the former target selected as a source; unchecked farms are not merged. After success, only the retained farm stays in the Farms list and merged sources disappear from duplicate warnings. Active stock is transferred, while historical orders, products and inventory movements remain attached to their original records. Open source-farm orders must be completed or cancelled first.

Multi-farm merging requires `20261117200000_merge_multiple_farms.sql` after `20261106120000_pricing_and_record_merge_safety.sql`. Run `supabase/tests/merge_multiple_farms.sql` as `postgres` to verify atomic rollback, stock transfer and RPC access controls without retaining test data. Review and approve the migration before applying it to production; no real farms should be merged as a smoke test.

If merging returns HTTP 409, inspect the backend error before retrying. `Could not find the function public.merge_multiple_farm_records` indicates a missing migration or stale PostgREST schema cache, not conflicting farms. Apply the migration, run the rollback-only test, and execute `NOTIFY pgrst, 'reload schema';` before retrying. The test creates an approved catalog entry so normal catalog triggers keep its stock-transfer fixture active.

## App name and icon
- The app display name, Saplaya icon, Android adaptive icon and splash artwork are configured in `mobile/app.json` and `mobile/assets/`.
- `mobile/android` and `mobile/ios` are generated by Expo (`npx expo prebuild` / `expo run:android`) and are git-ignored.

## 1. Supabase
1. Create a project and run `supabase/schema.sql` in the SQL editor.
2. Run `supabase/mobile_account_payments.sql`. It creates customer profile/address/review storage, supplier applications, avatar storage, and the paid-checkout records and RPC.
3. Run `supabase/002_roles.sql`. It adds team roles, farm status, and makes supplier applications work for both the website and the app.
4. Run `supabase/pesapal_payments.sql`, `supabase/live_web_applications.sql`, `supabase/admin_settings.sql`, and `supabase/admin_operations.sql` to install payment fulfillment, public farm applications, delivery settings, and transactional stock restocking.
5. Run `supabase/central_product_catalog.sql` to seed the shared catalog and enforce owner-approved common prices. It includes 114 indicative reference entries; new entries start unapproved and no farm inventory is created. Existing listings with differing farm prices are held for owner review.
6. Run `supabase/checkout_delivery_windows.sql` to persist delivery slots and enable idempotent, stock-checked cash-on-delivery orders.
7. After the catalog SQL and baseline admin operations SQL, apply `supabase/migrations/20261027170000_shared_catalog_farm_stocking.sql`. The admin Products page then lets authorized users add approved shared products to an active farm. The owner chooses the farm; each action adds 10 units only when the farm does not already have positive stock. Unapproved prices remain unavailable for sale.
8. Apply `supabase/migrations/20261104190000_volume_location_delivery.sql`, then `supabase/migrations/20261106150000_tier_pricing_and_order_modes.sql`. The first adds farm coordinates and the volume-pricing and delivery foundations; the second adds owner-managed 70%/65%/55% default tier percentages, recalculates shared prices when those settings change, and enables quantity-derived bulk order modes. Review both migrations before applying them to production; the customer apps and API must be deployed together with the database changes.
9. Apply `supabase/migrations/20261107100000_management_commissions_regions.sql` after the pricing migrations. It adds worldwide farm/application locations, employee profiles and operation scopes, the scoped dashboard analytics RPC, and weekly assigned-delivered-sales commission data. Commission tiers and the bonus are rates of the configured margin pool (not gross sales); only assigned supplier orders delivered during the Monday–Sunday UTC week qualify, and total incentives are capped by the configured budget. Review the migration before applying it to production; the web and mobile applications and API must be deployed together with the database changes.
10. Auth → Providers → enable **Anonymous sign-ins** and **Email** for Supabase customer guests, email accounts, and web team accounts. The production config enables guest sessions and turns off **Confirm email** so email/password signups can continue immediately; this is a project-wide verification policy. Signed-in customers can request email verification later from Account → Personal details. Firebase phone identity is configured separately below.
11. The mobile app uses the stable `saplaya://auth/callback` deep link for OAuth and email links. Keep it in the Supabase Auth redirect allow-list. The intended canonical website is `https://www.saplaya.org`; the configuration includes its auth callbacks and retains the existing Railway callbacks during the transition. Verify that the domain serves the deployed website before changing the hosted Supabase Site URL or removing the existing callbacks. Applying this local configuration does not itself configure the hosted project.
12. Add real farm listings and stock through the supplier admin panel. Customer listings need approved shared prices and real available stock. Use hosted, properly licensed product photos.
13. For the first Owner: create the user in Auth, then insert a `team_members` row (`role = 'platform_owner'`, `status = 'active'`, `user_id` = that user's id). The owner invites everyone else from the admin panel. Team members receive a secure account-setup link by email and create their own password; passwords are never emailed. Team login uses the invited email address.

### Customer sign-in: Supabase Auth (Firebase bypassed)
All customer sign-in now uses Supabase Auth, on the website and in the mobile app: Google, phone number (SMS code) and email, with anonymous guest sessions for checkout. Firebase is bypassed for sign-in; the notes below on Firebase identity are kept for reference and for a possible return later. Firebase is still used only for optional push notifications.

Setup in Supabase (Dashboard → Authentication):
1. **Providers**: Anonymous, Email, Phone and Google are enabled. Phone uses the configured SMS provider (Twilio); Tanzanian numbers need that provider's +255 sending enabled and funded.
2. **URL Configuration → Redirect URLs**: keep `https://www.saplaya.org/**` (Google sign-in always returns to `https://www.saplaya.org/auth/customer`, also when it starts on app.saplaya.org, because the session is shared through a `.saplaya.org` cookie). Adding `https://app.saplaya.org/**` is optional.
3. **Google provider**: the Google Cloud OAuth client must list `https://<project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI.

When a guest signs in, the guest's token is kept for a few minutes and `POST /me/merge-guest` moves their orders, lists and addresses into the account.

#### Firebase customer identity (bypassed, reference only)
Previously, mobile phone customers used native Firebase Auth; the web team/admin panel and mobile email accounts continue to use Supabase Auth. In Firebase, register Android package `com.saplaya.app` and iOS bundle ID `com.saplaya.app`, then place their client config files at `mobile/google-services.json` and `mobile/GoogleService-Info.plist`. The two files must belong to project `saplaya-v1`; each app ID must match `mobile/app.json`. Use an Expo development/release build because React Native Firebase native modules do not run in Expo Go. Enable Firebase as a third-party provider in the hosted Supabase project with project ID `saplaya-v1`; `supabase/config.toml` contains the matching local setting. Firebase ID tokens must include the `role: authenticated` custom claim before Supabase data requests can pass RLS.

Mobile Supabase sessions use Expo SecureStore on iOS/Android, with one-time migration from the earlier AsyncStorage session key; web auth continues to use browser-compatible storage. The native splash is held until app startup state is ready, then transitions into the branded app splash.

Run the baseline SQL files above first, then apply `supabase/migrations/20261024000000_firebase_auth_identity.sql`. It seeds mappings for existing Supabase users with verified phone numbers or email addresses, replaces customer RLS identity checks with a Firebase-aware UUID resolver, and keeps customer ownership tied to the existing `auth.users` UUID. The API bootstraps verified Firebase users at `POST /auth/firebase/bootstrap`, links by verified phone/email only, and sets the Firebase `authenticated` claim. If verified phone and email point to different existing accounts, linking is rejected for manual resolution.

Set `FIREBASE_PROJECT_ID=saplaya-v1` and `FIREBASE_SERVICE_ACCOUNT_JSON` in Railway. The latter must be the Firebase Admin service-account JSON stored as a Railway secret; never commit it or put it in a client variable. For iOS phone auth, also configure Firebase's APNs/reCAPTCHA requirements for the registered app. Firebase phone verification SMS provider activation and billing are a separate setup step.

Signed-in mobile customers can receive FCM notifications when a supplier changes an order's status. Messaging is included in the native Expo build; a new development/release build is required after adding or changing native Firebase modules. Configure the Firebase Admin service account above and upload an APNs authentication key in Firebase for iOS delivery. Supabase account-verification and password-reset emails are configured under Supabase Auth → Email Templates; Firebase phone OTP does not send those emails.

#### Free phone-auth testing (no real SMS)
To exercise the OTP flow without sending or paying for SMS, open Firebase Console → `saplaya-v1` → Authentication → Sign-in method → Phone, then add a fictional phone number and a fixed six-digit test code under **Phone numbers for testing**. Use only a number reserved for testing, never a customer's real number. Enter that same number and code in the app; Firebase accepts the test credential without sending an SMS. These test accounts validate the sign-in and backend identity flow, not delivery to a handset.

Firebase's current limits document says real phone verification SMS requires the Blaze pay-as-you-go plan and is billed per SMS. Do not enable live SMS or upgrade billing until that spend is approved. For live use later, enable the Phone provider, allow Tanzania (`+255`) in the SMS region policy, and complete native app verification setup (Android signing fingerprints and iOS APNs/reCAPTCHA configuration).

## 2. Backend (Railway)
```
cd backend
Copy-Item .env.example .env
npm install
npm run dev
```
Set `SUPABASE_URL`, the rotated `SUPABASE_SECRET_KEY`, and `SUPABASE_JWKS_URL` in `backend/.env`. Keep the secret key server-side; never add it to an `EXPO_PUBLIC_` variable. Set the API's `WEB_ORIGIN` to a comma-separated list of exact browser origins, without spaces or trailing slashes. Include `https://www.saplaya.org`; otherwise browsers block API requests, including location, products and admin access. Set `TEAM_WEB_ORIGIN` to the single canonical origin `https://www.saplaya.org` for invitation links.

Optional AI features use server-only keys: enable the Cloud Translation API in Google Cloud, create an API key restricted to that API, and set `GOOGLE_TRANSLATE_API_KEY` to enable translated product searches; create an API key in Google AI Studio and set `GEMINI_API_KEY` to enable Saplaya Intelligence, the voice shopping assistant (optional `GEMINI_MODEL`, default `gemini-3.5-flash`; `GEMINI_FALLBACK_MODELS`, a comma-separated list tried when a model is overloaded or slow, default `gemini-3.6-flash,gemini-3.8-flash`). Enable billing on the Gemini key: the free tier's low rate limits make the assistant fail under normal use. Saplaya Intelligence Pro runs on Claude: it needs `ANTHROPIC_API_KEY` and is on unless `ASSISTANT_PRO_ENABLED=false`; only members with a paid Pro pass can use it (see "Saplaya Pro" below). Add them to `backend/.env` for local development or the backend service's Railway Variables, then restart or redeploy the backend. Without a key, the corresponding feature stays disabled. Never put these keys in web/mobile variables or commit real values.

The assistant also needs `supabase/migrations/20261209090000_assistant.sql` applied to the target database. Its voice input uses the browser's speech recognition and requires a supported browser and the user's microphone permission. The storefront permits microphone access for its own origin; it does not grant permission automatically. Verify the migration and test the assistant after deploying the backend and website.

For Railway, deploy `backend/` as a separate service with its root directory set to `/backend`, Node.js 22 or later, build command `npm run build`, start command `npm start`, and health check path `/health`. The backend requires Node 22+ for the native WebSocket support used by the Supabase client. Set `PUBLIC_API_URL` to its own public URL and point `EXPO_PUBLIC_API_URL` (mobile) and `NEXT_PUBLIC_API_URL` (web) to it.

The website domain is not automatically an API endpoint. Point `www.saplaya.org` at the deployed web service using the hosting provider's domain instructions, and redirect the apex `saplaya.org` to it. Verify the website, TLS, auth callbacks, and any API routing before changing hosted configuration. Keep the existing API URL until a replacement is deployed and its health and application routes are verified; otherwise sign-in, checkout, and mobile requests can stop working. After the domain is live, set `WEB_CHECKOUT_CALLBACK_URL` to `https://www.saplaya.org/checkout/payment` and update Supabase Auth's hosted Site URL and allow-list.

Set `PESAPAL_ENV` to `sandbox` during testing or `live` in production, then configure `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET` as server-only secrets. The server also accepts the legacy `PESAPAL_CUSTOMER_KEY` and `PESAPAL_CUSTOMER_SECRET` environment variable names. The official API 3.0 hosts are `https://cybqa.pesapal.com/pesapalv3` (sandbox) and `https://pay.pesapal.com/v3`. Set `PAYMENT_APP_CALLBACK_URL` to `saplaya://payment-callback`; set `WEB_CHECKOUT_CALLBACK_URL` to the exact deployed website URL ending in `/checkout/payment` to enable web Pesapal checkout. Live API and web callback URLs must use HTTPS and a public host; localhost and loopback URLs are rejected. The hosted Pesapal checkout may be redirected to or embedded as an iframe, per Pesapal's SubmitOrderRequest documentation; the current web checkout uses an iframe and never handles card numbers itself.

For live Snippe checkout, set `PAYMENT_ENVIRONMENT=live`, `PAYMENT_PROVIDERS=snippe,pesapal` (or only `snippe`), `SNIPPE_API_KEY`, `SNIPPE_WEBHOOK_SECRET`, `SNIPPE_CURRENCIES=TZS`, and `PUBLIC_API_URL=https://saplaya-backend.up.railway.app`. Generate the API key in the Snippe merchant dashboard and copy the account webhook signing key from Settings → Webhook Secret. Configure the webhook URL as `https://saplaya-backend.up.railway.app/api/v1/payments/snippe-webhook`. Store both secrets only in Railway; never put them in source or browser/mobile variables. `SNIPPE_PROFILE_ID` is optional. Snippe rejects test/sandbox environments.

For PayPal, create a REST app in the PayPal developer dashboard, use sandbox credentials with `PAYMENT_ENVIRONMENT=test` while testing, and live credentials with `PAYMENT_ENVIRONMENT=live` for real charges. Set `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_CURRENCIES` to currencies enabled for the merchant, and include `paypal` in `PAYMENT_PROVIDERS`. Configure the app webhook URL as `${PUBLIC_API_URL}/api/v1/payments/paypal-webhook`, subscribe to `CHECKOUT.ORDER.APPROVED`, `CHECKOUT.ORDER.COMPLETED`, and `PAYMENT.CAPTURE.COMPLETED`, then set `PAYPAL_WEBHOOK_ID` to the webhook ID from that same environment. Keep all PayPal credentials server-side. The API captures approved orders and verifies the captured amount, currency, and checkout reference before creating an order; a browser return alone never marks an order paid. PayPal-supported checkout currencies are configured explicitly (USD by default); TZS is not supported by PayPal.

After the mobile payment browser closes, the app verifies the original checkout with the server even if no callback was received. An unverified payment can be checked again or reopened without creating another transaction; only a server-confirmed order is shown as successful. The current recovery state is kept in memory and needs durable recovery across app restarts before release.

The backend also requires `SUPABASE_SECRET_KEY` (the Supabase server-side secret/service-role key); never put it in mobile or web `NEXT_PUBLIC_` variables. The mobile app requires `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `EXPO_PUBLIC_API_URL`. The website requires `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_API_URL`. Configure a Tanzania-capable SMS provider, production SMTP/email confirmation templates, and the Supabase Auth redirect allow-list.

For a Supabase URL change, preserve existing mobile and admin sessions by setting `EXPO_PUBLIC_SUPABASE_AUTH_STORAGE_KEY` and `NEXT_PUBLIC_SUPABASE_AUTH_STORAGE_KEY` at build time to the old default key, `sb-<project-ref>-auth-token`. For the current Saplaya project this is `sb-gycjliqtcstomzegfcbz-auth-token`. These are storage identifiers, not credentials. The storefront uses its own stable storage key. Do not change the URLs until the custom domain is active and both old and new endpoints have been validated; published mobile builds keep their original URL until users update. Test existing signed-in and anonymous sessions, Google and Apple sign-in, email recovery, invitations, and backend token verification during the cutover. Register both provider callbacks first and coordinate any disruption with users.

For Supabase email, configure SMTP using a verified sender domain and store the provider credential only in the hosted Supabase SMTP settings. A `/auth/v1/recover` HTTP 500 occurs before the recipient opens a callback link; inspect Supabase Auth logs, SMTP credentials and the email template before changing callback handling. Rotate any credentials disclosed in chat or logs.

The member portal offers email/password sign-in; removing its Google button does not disable Google for customer accounts. The `/auth/confirm` page waits for a button press before verifying an invite or recovery token. Deploy and verify this page before changing hosted templates, retain a copy of existing templates, and test freshly generated team and mobile links. The invite template can use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&redirect_to={{ .RedirectTo }}` and recovery can use the equivalent with `type=recovery`. The destination must be `/auth/callback` on the same origin or one of the explicitly supported production website origins; recovery also accepts the exact `saplaya://auth/callback` mobile destination. Team links require `returnTo=%2Flogin`. Test template URL encoding and all supported redirect origins before production cutover. This reduces automatic token consumption by scanners that only follow links; it does not prevent scanners that activate buttons, expired tokens, or SMTP problems. Old one-time links cannot be repaired; issue a fresh invitation or reset link after cutover.

To display a verified place name for a visitor's device location, enable billing and the Google Maps Geocoding API, then set `GOOGLE_MAPS_API_KEY` as a backend-only secret. Restrict the key to the Geocoding API and configure a suitable quota; never expose it through a `NEXT_PUBLIC_` variable. The public `POST /location/reverse-geocode` endpoint returns a neighborhood/locality and country, does not persist coordinates or cache provider content, and the landing page displays Google Maps attribution beside the place name.

After applying the payment SQL, sign in as a `platform_owner` and call `POST /admin/payments/pesapal/register-ipn` once. It registers `PUBLIC_API_URL/api/v1/payments/pesapal-ipn` and stores the returned IPN ID in `payment_provider_config`. Customer routes: `GET /products`, `GET /promos`, `GET /orders`, `POST /payments/initialize`, `POST /payments/confirm`, `POST /supplier-applications`. Pesapal's callback returns the user to the app; payment completion is determined only by a server-to-server status query and the asynchronous IPN.

The storefront catalog accepts `q`, `category`, `minPrice`, `maxPrice`, `fresh=true`, and `sort` (`default`, `price_asc`, `price_desc`, or `nearby`) on `GET /products`. Price filters and price sorting use retail prices in TZS, even when other pricing tiers or display currencies are shown. Fresh means harvested within the preceding 24 hours; nearby sorting requires a valid `lat` and `lng`. Filtering occurs before pagination and the response includes available categories. Deploy the backend before clients that use these filters.

The customer search interface exposes product categories and the harvested-within-24-hours filter. Retail and wholesale are selected by the shopper; bulk and mega-bulk activate automatically at the existing per-product quantity thresholds. Daily delivery windows are 07:00–10:00 and 15:00–18:00 local time. “Payment on delivery” is the customer-facing label for the existing `cash_on_delivery` order value; this label change does not add new payment methods.

The public product catalog returns `null` for bulk and mega-bulk prices. The authenticated checkout quote returns the applicable unit price for a qualifying, in-stock quantity after delivery location and other checkout validation; this is not a guarantee of confidentiality against customers submitting qualifying quotes. Until a quote is available, clients display that the price will be confirmed at checkout. Coordinate the API change with mobile updates and test older installed apps before production deployment.

Web order tracking uses the verified customer session and refreshes the customer's own order list every 30 seconds. Guest orders remain accessible only while that browser retains its guest session; clearing site data or switching browsers loses access to that session. Deploy the backend before enabling the updated web tracking page.

The `20261106120000_pricing_and_record_merge_safety.sql` migration removes confidential bulk/mega-bulk prices from public Supabase reads and adds transactional farm/product merge and archive operations. Apply and verify that migration before deploying the matching backend. The storefront checkout requires Supabase anonymous sign-in to be enabled; web Pesapal payments also require `WEB_CHECKOUT_CALLBACK_URL` and a registered Pesapal IPN. Web cash-on-delivery orders are available without a registered payment provider.

Apply `supabase/migrations/20261117200000_merge_multiple_farms.sql` before deploying the multi-farm merge API and admin page. Platform owners and administrators can review matching active farms, choose the farm to keep and select multiple sources. All selected sources merge atomically; any open source order or other failure prevents the entire batch. Merged sources disappear from the farm list and duplicate warnings, while their historical records remain. The rollback-only `supabase/tests/merge_multiple_farms.sql` checks stock transfer and failure atomicity on a migrated test database.

Farm status, GPS and operation-area edits refresh only suppliers; merges and removals refresh suppliers, products and inventory movements. Initial admin loading still fetches the complete permitted dataset. Shared modals and drawers contain keyboard focus while open, restore it on close when the original control still exists, and become inert during their exit animation.

Public: `POST /apply` (landing page form).
Admin routes (all permission-checked by role): `/admin/me` (view/update the signed-in team profile), `/admin/stockable-catalog`, `/admin/catalog/:id/stock`, `/admin/catalog/:id/publish`, `/admin/orders`, `/admin/supplier-orders/:id/status`, `/admin/products`, `/admin/inventory-movements`, `/admin/restock`, `/admin/suppliers`, `/admin/applications`, `/admin/team`, and `/admin/settings`. Farm/product merge and remove actions are restricted to platform owners and administrators; referenced history is archived, not deleted. Customers can edit their details and change an authenticated account password from the mobile Account screen; web team members can update their profile and password from My account. Phone-only accounts continue to sign in with SMS codes.

## 3. Mobile app
```
cd mobile
Copy-Item .env.example .env
# Set the Supabase URL, publishable key, and backend URL in .env
npm install
npx expo start
```
For Android builds with `npx expo run:android`, install JDK 17 and the Android SDK, and make sure `JAVA_HOME` points to JDK 17.

The basket continues to checkout, where the backend recalculates the total before Pesapal's hosted checkout opens. Customers choose an available payment method there; a mobile-money prompt is initiated by Pesapal after selection. An order is only created after the backend verifies a successful payment.

## 4. Market app (app.saplaya.org), customer accounts and notifications
The Market app is part of the same Next.js project in `web/`. `web/src/middleware.ts` serves the internal `/m` routes at the root of `app.saplaya.org`; shared routes (`/checkout`, `/products`, `/api`, `/auth`, `/farmers`, `/staff`, `/login`, `/401`, `/403`, `/server-error` and static files) pass through unchanged. Locally and on preview hosts the app is at `/m` (for example `http://localhost:3001/m/market`). The www/apex redirect and security headers are unchanged.

### Migrations (apply in this order, after all earlier migrations)
1. `20261203100000_customer_web_accounts.sql`: guest-to-account merge (`merge_guest_customer`, service role only).
2. `20261203110000_shopping_lists.sql`: lists, wishlist, sharing and `save_shopping_list`.
3. `20261203120000_order_plans.sql`: planned and repeat orders.
4. `20261203130000_customer_notifications.sql`: customer columns on `notifications`, `notification_preferences`, `product_watch_snapshots`, and the `web` push platform.
5. `20261203140000_contact_messages.sql`: Contact form messages.
6. `20261203150000_newsletter_subscribers.sql`: footer newsletter sign-ups.

All six are additive (new tables, columns, functions and policies). Deploy the backend after applying them and before the website.

### DNS and hosting
1. Add `app.saplaya.org` to the **same** web service as `www.saplaya.org`, not a separate deployment:
   - **Railway:** web service → Settings → Networking → Custom domain → `app.saplaya.org`, then create the CNAME record Railway shows.
   - **Vercel:** Project → Settings → Domains → add `app.saplaya.org`, then create the `CNAME app → cname.vercel-dns.com` record.
2. Wait for TLS to be issued, then open `https://app.saplaya.org/market`.
3. Set `NEXT_PUBLIC_MARKET_ORIGIN=https://app.saplaya.org` on the web service and **rebuild**. Market links then point at the app host and `www.saplaya.org/m/*` redirects there (308). Leave it empty until the domain works: the Market then keeps working at `www.saplaya.org/m`.

### Web environment (`web/.env`, build time unless noted)
| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_MARKET_ORIGIN` | `https://app.saplaya.org` once DNS is live; empty = `/m` fallback. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase project. Guests and customer accounts (Register / Log in) both use it. |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID` (`saplaya-v1`), `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Optional, **web push only** (sign-in no longer uses Firebase). Empty = no browser push. |
| `NEXT_PUBLIC_FIREBASE_VAPID_KEY` | Web push public key (see below). Empty = no browser push; the bell still works. |
| `WEB_SESSION_SECRET` | Server-only (runtime). Same value as the API's `WEB_SESSION_SECRET`. Generate with `openssl rand -hex 32`. |
| `NEXT_PUBLIC_SAPLAYA_INSTAGRAM_URL`, `_FACEBOOK_URL`, `_LINKEDIN_URL`, `_X_URL` | Footer social icons; empty ones are hidden. Must be `https://` links. |

Public contact details (email, phone, WhatsApp, address, hours, map link) live in `web/src/lib/contact-config.ts`. Values marked TODO stay hidden until filled in.

### API environment (`backend/.env`, Railway)
| Variable | Purpose |
|---|---|
| `WEB_ORIGIN` | Add `https://app.saplaya.org` to the comma-separated list, e.g. `https://www.saplaya.org,https://app.saplaya.org`. Without it, browsers block Market API calls. |
| `WEB_SESSION_SECRET` | Same value as the website's. Protects `/auth/web-session*`. |
| `CRON_SECRET` | Long random string for `POST /internal/cron/run`. |
| `MARKET_ORIGIN` | Optional; defaults to `https://app.saplaya.org`. Used for web push click-through links. |
| `IP_HASH_SALT` | Optional; salt for hashing IPs on Contact and newsletter rows (defaults to a server secret). |
| `EMAIL_USER`, `EMAIL_PASSWORD` | The mail account that sends receipts and invoices. Both must be set, or no receipt emails are sent. |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE` | SMTP server; defaults `smtp.gmail.com`, `587`, `false`. Use `465` with `EMAIL_SECURE=true` for SSL. |
| `EMAIL_FROM` | Optional sender, such as `Saplaya <orders@saplaya.org>`; defaults to `EMAIL_USER`. |

`FIREBASE_PROJECT_ID` and `FIREBASE_SERVICE_ACCOUNT_JSON` (already required for mobile) are also used for web sessions and web push.

### Firebase setup for the web (optional, push notifications only)
Sign-in does not use these steps any more; only step 5 (web push) matters.

1. Firebase Console → `saplaya-v1` → Project settings → **Your apps** → add a **Web** app. Copy its config into the `NEXT_PUBLIC_FIREBASE_*` variables.
2. Authentication → Sign-in method: enable **Google** (set the support email) and **Phone**. Phone SMS billing rules are described under "Free phone-auth testing" above.
3. Authentication → Settings → **Authorized domains**: add `www.saplaya.org`, `saplaya.org` and `app.saplaya.org`. Keep `localhost` for development.
4. Use `saplaya-v1.firebaseapp.com` as `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`. Google redirect sign-in on phones uses it.
5. Project settings → **Cloud Messaging** → Web Push certificates → **Generate key pair**. Put the public key in `NEXT_PUBLIC_FIREBASE_VAPID_KEY`. The service worker is `web/public/firebase-messaging-sw.js` and loads no third-party scripts.

How the shared session works:
- The Supabase session (guest or account) is stored in `.saplaya.org` cookies, so www and app share one sign-in. The older Firebase session-cookie routes (`/api/session`, `/auth/web-session*`) remain but are unused.
- Guest sessions and the basket (`saplaya_basket`, ids and quantities only) are also mirrored in `.saplaya.org` cookies.
- When a guest registers, `POST /me/merge-guest` moves their guest orders and addresses to the new account.

### Scheduled jobs
Call the cron endpoint every 15 minutes:

```
POST ${PUBLIC_API_URL}/internal/cron/run
x-cron-secret: <CRON_SECRET>
```

Each run:
- rolls repeating plans forward;
- reminds customers the day before a planned order (they confirm and pay themselves; nothing is charged automatically);
- compares products on lists and wishlists with the last snapshot, and notifies about back in stock, price changes and harvested today. The first run only records snapshots.

On Railway, add a Cron service, for example schedule `*/15 * * * *` with the command `curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" "$PUBLIC_API_URL/internal/cron/run"`. Any external scheduler works too. Repeated runs are safe, because notifications are deduplicated.

### Notifications
Notifications are created only on the server:
- order placed (cash), payment received, status changes;
- a shared list edited (at most once an hour per list);
- planned-order reminders and wishlist alerts.

Each event is saved in `notifications` (`audience = 'customer'`) and pushed through FCM to the customer's Android, iOS and web tokens, subject to their preferences at `/notifications/settings`. Mobile push keeps the existing `order_id` and `status` data fields. The bell and the `/notifications` page poll `GET /me/notifications` every 30 seconds and on focus.

### Doors
| Door | Who | URL | API |
|---|---|---|---|
| Customers | Shoppers | Register / Log in in the nav | `/me/*` |
| Farmer portal | Farm owners and staff | `/farmers/login` | `/api/farm/*` |
| Employee login | Saplaya staff | `/staff/login` | `/api/admin/*` |

`/login` is a chooser. The old `/admin/*` pages and API routes keep working.

## Product families, options, packs and minimum orders

Products can be grouped like a cabinet with drawers:

- **Family (cabinet):** the base product, for example Apple / Tufaha. Searching "apples", "apple" or "tufaha" shows the family first, then each option. Every family has a page at `/products/family/<id>`.
- **Option (drawer):** each catalog product in the family. Staff set its variety, class (Essential, Classic, Premium), grade (A, B, C), size, origin, farming (organic or conventional) and state (fresh or dried).
- **Packs:** the sizes shoppers pick, in the product's own unit, for example "1 apple" = 1, "Pack of 5" = 5, "2 kg" = 2. Without packs, the standard sizes for the unit are shown.
- **Minimum order:** the smallest quantity per order line, in the product's unit (for example 10 pieces or 2 kg). There is also an optional minimum line value in TZS for each class.

Set these in **Admin → Catalog → Options** on any product. Class minimums are in the same window and need the settings permission.

Minimums are checked by the API before any payment starts (quote, online payment, cash on delivery and staff-assisted orders). The website, the app and the Saplaya assistant also apply them. Farm stock, prices and order records work exactly as before: quantities stay in each product's unit.

The class of an option describes the product. The Essential, Classic and Premium *package* chosen at checkout is how it is packed, and it is still priced by the package percentages.

The migration `20261216090000_product_families_and_variants.sql` added the tables and set up apples as the first family.

## Units, packaging, the TZS 500 rule (was TZS 1,000), custom and emergency delivery

- **Units:** listings are sold per kg, litre, piece, head, bunch, pack, packet, cob or bucket. Odd units ("1/2kg", "3 Pieces", "2pct") were converted on 17 Dec 2026, with prices rounded up and stock scaled to match. Converted multi-piece listings got "Pack of N" choices. Each order line keeps the unit it was sold in (`order_items.unit`).
- **Half kilos:** kg and litre products offer 100 g to 10 kg; the product page opens on 1 kg, 1 litre or 1 piece when that is worth at least TZS 500; cheaper weighed items start at the smallest quarter kilo or litre worth TZS 500.
- **TZS 500 per item** (lowered from TZS 1,000 on 20 Dec 2026): a basket line worth less stays in the basket, marked "Not in this order", and is left out of the order. The API rejects such lines (`code: 'line_minimum'`).
- **Unit rules (16 Dec 2026):** weighed produce stays per kg; leafy greens (amaranth, Chinese leaves, figiri) are per bunch; cabbages, Chinese cabbage and broccoli are per head; apples, avocados, jackfruit, papaya, butternut and sweet melon are per piece. Prices were not changed by this move, so check that each price suits its new unit.
- **Packaging:** shoppers tap one level, Essential, Classic or Premium, and every detail of that level is included. Essential (white and green): checked by hand, standard bag, labelled with name and weight, carry handles. Classic (green) adds sorted to one size, a second quality check, a sturdy crate, and wet and dry items packed apart. Premium (yellow) adds washed and dried, cushioned and wrapped, harvest-date label, a branded box, and packed first. These are service promises the packing team has to keep. Each product carries its package prices (`package_prices`); the percentages are set in Admin > Settings > Packages and are never shown to shoppers. `GET /packages` no longer returns them.
- **Emergency delivery:** any time, for any basket, besides the morning and evening windows. The charge is base + per km + per kg of estimated load, never below the minimum, rounded up to TZS 500 (`public.emergency_delivery_fee`, rates in Admin > Settings > Emergency delivery). Emergency is the dearest delivery: 24 hours a day, a dedicated rider and extra care. Default rates (since 16 Dec 2026): base TZS 30,000, TZS 2,500 per km, TZS 500 per kg, minimum TZS 35,000. Shoppers see only the total in the quote. Not offered for scheduled plans or assisted orders.
- **Custom time delivery:** the shopper picks a half hour from 07:00 to 18:30 Tanzania time, at least two hours ahead and within seven days. Priced like emergency but cheaper (`public.custom_delivery_fee`; defaults base TZS 10,000, TZS 1,000 per km, TZS 150 per kg, minimum TZS 12,000; Admin > Settings > Custom time delivery). The chosen time is kept on `orders.requested_delivery_at` and shown on the order. The API refuses times outside those hours.
- **Options:** each product family offers Type, Colour, Class, Grade, Origin, Size, Cultivation, Condition and Ripeness as choices. A drawer with an option left empty is shown as "Standard" ("Assorted" for colour). Ripeness (`catalog_products.ripeness`: ripe, ready_soon, green) is set in Admin > Catalog > Options.

## One product, priced by option (18 Dec 2026)

- **One product:** each product family (Banana, Apple, Tomato...) is one product to shoppers: one card, one page and one count in the market, with every option chosen inside it.
- **Base price and option percentages:** a family has a base unit and a base retail price (`product_families.base_unit`, `base_retail_price`). Each option in that unit has a percentage over the base (`catalog_products.price_percent`, -90% to +1000%). Its retail price is the base plus the percentage, rounded to the shilling; wholesale, bulk, mega-bulk and farm listings follow the retail price as before.
- **Conversion:** on 18 Dec 2026 every option's price was turned into a percentage of its family's base (the plain option, or the cheapest one). Prices did not change: all 173 percentage-priced options reproduce their old price exactly.
- **Fixed-price options:** 18 options are sold in a different unit from their family (for example a Tomato pack when Tomato is priced per bucket, Apple per kg when Apple is priced per piece). They keep a fixed price until an admin moves them to the base unit or sets their price directly.
- **Admin:** Admin > Catalog > Options shows the base price (saving it reprices every percentage-priced option, through `set_family_base_price`) and the option's own percentage (`set_option_price`). Editing a price directly updates that option's percentage to match. Both functions are server-only.
- **Any option:** under More options an admin can add up to six named options per product, such as Cut: Sliced (`catalog_products.custom_options`). Options with the same name across a family become one choice row on the product page.
- **Packaging percentages** (Classic, Premium) may now be set from 0% to 1000% for care and logistics. Current values are unchanged.

## Class merged into packaging; options switch in place (18 Dec 2026)

- **Class is now packaging.** Essential, Classic and Premium are the packaging levels shoppers pick for any option, not separate products. On 18 Dec 2026 each "Premium" (or "Classic") option was compared with the closest option still on sale (same unit, colour, type, origin, size and ripeness; the best grade), and the difference became that product's own Premium (or Classic) percentage in `product_families.package_percentages`. Example: Avocado Premium TZS 4,000 against Grade A TZS 3,000 is +33%.
- **Retired, not deleted:** the 15 merged options are hidden (`price_approved = false`) and marked `retired_into_package`. Past orders and reports keep them. Their farm listings held about 24,300 units; farms should move that stock to the matching standard listing.
- **Kept as plain options:** Cucumber, Jackfruit and Shallot "Premium" had nothing in the same unit to compare with, so they lost the Premium label and keep selling at their price. "Essential" labels were removed everywhere (Essential is the normal price).
- **Product percentages:** Admin > Catalog > Options > Packaging levels sets a product's own Classic / Premium percentage (0 to 1000%); empty uses Settings > Packages. Checkout, the cash order function and the paid order function all use `package_unit_price(base, package, product)`, which applies the product's own percentage first.
- **Options switch in place:** on the product page, picking a colour, type, grade or any other option switches the photo, price, stock and details at once, updates the address, and keeps the chosen packaging level. Each option's photo is the one set in Edit product; a row of option photos under the main photo lets shoppers pick by picture.

## Mobile app: option photos and packaging (18 Dec 2026)

- **Same as the website.** On a product, the photo follows the chosen option (it fades from one to the next), the option name shows over the photo, and a row of option photos lets shoppers switch by picture. Options are grouped by heading (Type, Colour with its dot, Grade, Origin, Ripeness and any option admin added); "Standard" stands for an option that is not set.
- **Packaging levels:** Essential (included), Classic and Premium cards show the extra per unit for this product, with the details each level adds. The chosen level stays while switching options and goes into the basket with the item.
- **Basket and checkout:** each line shows Essential / Classic / Premium and can be changed there. Quotes, cash orders and online payments send the level per item (`package`), so the server charges the same price the website does; the order summary names the packaging.
- The product sheet now scrolls, with the quantity and Add to basket kept above the tab bar.

## Product photos: real photos, white backgrounds, low data

- **Real photos only.** Shoppers no longer see stock "look-alike" photos. A product shows its own photo; an option with no photo borrows a sibling's photo (same colour first); with nothing at all, a plain white tile with the product name is shown.
- **Admin > Product photos** (catalog.manage) lists every approved option as Good, Small, Background or Missing.
  - **Clean N photos** copies each photo, trims it, puts it on a white background when the background is already plain and light, and saves 400 / 800 / 1200 px WebP copies in the `catalog-product-images` bucket (`catalog/clean/...`). Busy or dark backgrounds are not repainted, because that would damage the product; they stay flagged as Background so admin can replace them.
  - **Choose from gallery** / **Take photo** on each card adds the admin's own photo from the phone or computer. This is the main way to add photos.
  - **Search online** (only when admin asks for it) searches openly licensed photos (Wikimedia Commons and Openverse, commercial use and changes allowed: CC0, public domain, CC BY, CC BY-SA). Claude ranks the results when `ANTHROPIC_API_KEY` is set (`PHOTO_FINDER_MODEL` overrides the model); otherwise they are ranked by size and background. Nothing changes until admin presses **Use this photo**.
  - **Undo** puts back the photo the option had before (`image_original_url`).
  - Photos credited to their author show a credit line with licence links on the product page (website and app), as those licences require.
- **Adding photos from a phone:** every photo field has **Choose from gallery** (photo library or files) and **Take photo** (camera). Before upload the browser turns the photo upright, makes it at most 2000 px and saves it as JPEG, so large phone photos (5–12 MB) upload quickly and iPhone HEIC photos work wherever the browser can open them. The server then cleans it as above.
- **Low data:** the website sends smaller, lighter photos when the phone has Data Saver on or a slow connection; the app loads the 400 px copy in lists and 800 px on the product page.
- Admin still decides: changing a photo by hand works as before, and the cleaner never replaces a photo on its own.

## English product names

- Shoppers see English only. Option names follow one pattern: `Product - detail` (for example `Avocado - Grade A`, `Bell pepper - Red`).
- A family's Swahili name (`local_name`, shown in admin as "Other name for search") is never displayed; it only helps people who type it (for example *ndizi*) find the product.
- Renaming a catalog option renames its farm listings too, and past orders show the new name (order lines look the name up from the product).

## Location on devices that could not share it

- **Website:** asks for a quick, approximate position first and then a precise one, keeps the previous place if it fails, and says what to do (allow location, or type the address).
- **App:** checks permission and that location services are on (on Android it offers to turn them on), uses the last known position if a fresh one is slow, and times out instead of waiting forever. When blocked, an inline message offers **Open Settings** and **Search my address**.
- **Address search** falls back to OpenStreetMap when Google finds nothing or is unavailable. A nearest match can be chosen; it is marked "Nearest match" and the rider confirms the exact place by phone.

## Basket fixes

- In the app, the quantity stepper no longer runs off narrow screens, and the checkout bar sits above the tab bar instead of under it.

## Checkout: three delivery choices, one Pesapal payment (18 Dec 2026)

- **Delivery** shows three coloured choices on the website and in the app:
  - **Window delivery** (green): the morning and evening windows, the lowest price.
  - **Custom delivery** (blue): the shopper picks the day and half hour.
  - **Emergency delivery** (red-orange): a dedicated rider, any hour.
- Before this, a precedence mistake in the delivery filter hid custom and emergency delivery from the checkout. A choice is greyed out only when it has nothing to offer, for example no window left today.
- **Payment:** Pesapal takes mobile money (M-Pesa, Airtel Money, Mixx by Yas, Halopesa) and Visa or Mastercard on the same secure page. When the same provider handles both, checkout shows one choice, **Mobile money or card**, instead of separate "Mobile money" and "Visa / Mastercard" choices. In the app, the "Mobile money" and "Cards & wallets" tabs merge the same way. If a different card provider (such as Stripe) is switched on later, cards show as their own choice again.

## Emergency time and rider note; receipts and invoices by email (19 Dec 2026)

- **Emergency time (optional):** emergency delivery still leaves as soon as the order is packed. The shopper may instead pick any half hour of the day, at least an hour ahead and within seven days. The API checks the same rules (`emergencySlotProblem`), and the time is saved on `orders.requested_delivery_at`. Admin > Orders, the shopper's orders and the app's tracking screen show it.
- **Note for the rider (optional):** with emergency delivery the shopper can tap quick notes (Call me when you arrive, Leave it at the gate, Ring the bell, Handle with extra care, Hand it to me only) and add their own words, up to 300 characters. It is saved on `orders.special_instructions`; paid orders carry it through `checkout_payments.special_instructions`. Admin > Orders shows it as "Note for the rider".
- **Receipt and invoice email:** every order with an email address gets one email: the receipt in the message and the invoice (`INV-<order number>`) as a PDF. This covers cash orders when placed, online orders when payment is confirmed, and orders staff place for a customer. The invoice shows the items, packaging, delivery and total, marked PAID or DUE ON DELIVERY. `orders.documents_emailed_at` makes sure each order is emailed once; it is cleared again if sending fails.
- **Email must be connected first:** nothing is sent until `EMAIL_USER` and `EMAIL_PASSWORD` are set on the API (see API environment). Orders placed before then do not get an email afterwards.

## Market cards: photos fit, options switch on the card (18 Dec 2026)

- The whole product photo sits on white inside the card. It is never cropped and never spills past the edges.
- A family with several options shows them as small buttons on the card. Tapping one switches the card's photo, price, stock and Add to basket to that option, without opening the details. The card opens on an option that is in stock.

## Duplicate listings merged (18 Dec 2026)

- **African eggplant** (19 Dec 2026) moved from Fruit to Vegetables and now shows one option, per kg. The "African eggplant - Grade B" pack is hidden (`price_approved = false`), not deleted; its farm listing still holds 8 packs.

- **Avocado - Grade B (2)** was merged into **Avocado - Grade B**, and **Beetroot (2)** into **Beetroot**, with `merge_farm_products`. Stock moved to the kept listing (Avocado - Grade B: 11,010; Beetroot: 1,999), and the moves are recorded in `inventory_movements`.
- The two duplicate catalog options are hidden (`price_approved = false`), not deleted. Neither had open orders.

## Photos fill the card when they should (20 Dec 2026)

- **Automatic:** each photo is measured once (`photo_checks.content`: where the picture sits inside any white padding, and how white its own edge is). A photo with its own background, including a rectangle photo padded onto a white square, now fills the shop card edge to edge, with a light colour lift and a soft shade behind the labels. Cut-outs on white stay whole on white; a very small cut-out is zoomed so the product fills the photo area. No new image files are made.
- **By hand:** Admin > Product photos has **Auto / Fill card / On white** on every photo (`photo_display`, migration `20261220110000_photo_display_fit.sql`). Shops pick up a change at once.
- New photos are measured when the Product photos page is opened; older ones were measured on 20 Dec 2026.
- Web and the mobile app both follow it; the mobile app needs a new build.

## Highlights page (20 Dec 2026)

Market > Highlights (before Market in the menu, web and mobile) shows self-moving rows: Recommended, Special for you, Combos, Trending, Picked for you and Budget basics, plus a budget planner.

- **Migration:** `20261220090000_highlights_picks_combos.sql` adds `highlight_picks` and `highlight_combos` (service role only) and seeds the lists and seven combos.
- **Editing:** Admin > Highlights (needs catalog.manage). Picks match a listing name exactly, otherwise a family name; a family shows its best value option (Essential packaging first, then Grade C, then the lowest price). Removed picks are switched off, not deleted.
- **Combos:** the first product is the main one. A combo is hidden when its main product is out of stock, or when fewer than two of its products are available. Quantities are raised so each line is worth at least TZS 500.
- **Trending** uses orders from the last 90 days (cancelled ones left out). **Picked for you** uses the shopper's own orders from the last year; new shoppers see the freshest items.
- **Not yet in the catalog:** Maize flour (sembe) and Whole maize flour (dona). They appear in Recommended once listings with those names are added and priced.
- **API:** `GET /highlights` (public, cached 60 s; private when signed in).

## Saplaya Pro (20 Dec 2026)

Standard is the default and free with daily limits. Pro is a 30-day pass paid through Pesapal (mobile money or card). It does not renew by itself.

- **Migration:** `20261220100000_assistant_pro_subscriptions.sql` adds `assistant_subscriptions`, `subscription_payments`, `assistant_usage` and the functions `claim_assistant_turn` and `activate_pro_payment` (service role only).
- **Pro gives:** unlimited chats and voice, Claude answers, and hands-free "Saplaya" wake word while the app or page is open. Phones do not allow an app to wake the device or take control of it, so that is not offered.
- **Settings (API):** `ASSISTANT_PRO_PRICE_TZS` (default 10000), `ASSISTANT_STANDARD_DAILY_MESSAGES` (default 30), `ASSISTANT_STANDARD_DAILY_VOICE` (default 5), `PRO_RETURN_URL` (default `https://www.saplaya.org/m/market`, which moves to app.saplaya.org by itself once that domain is live), `ASSISTANT_PRO_ENABLED=false` to switch Pro off.
- **Payment flow:** `POST /me/pro/checkout` (signed-in users) opens Pesapal. The Pesapal IPN (`/api/v1/payments/pesapal-ipn`) and the return page `/payments/pro-callback` both verify the payment with Pesapal; the pass starts only once, and only when the amount and currency match. Paying again before the end adds 30 days to the current end date.
- **Limits:** Standard users past the daily limit get a "Get Pro" prompt; days follow Tanzania time.

## Hey Saplaya, any language (18 Dec 2026)

- **Wake word for everyone:** saying "Saplaya" (or "supplier") opens voice mode on any page while a Saplaya page is open and the device is online. It starts by itself once the microphone is allowed; otherwise the chat shows **Turn on "Hey Saplaya"**. It needs a browser with speech recognition (Chrome, Edge, Safari). Firefox can still talk with the microphone button. Standard users keep 5 free voice messages a day; Pro is unlimited.
- **Any language:** after the wake word or the microphone, the browser records the sentence and stops when the person stops talking. It sends 16 kHz WAV to `POST /assistant/transcribe`, and Gemini writes it down as spoken, without translating, with its language. The answer comes in that language and is read aloud in it where the device has a voice for it. On computers the browser shows live words while the person speaks. If the recording fails, the browser's own recogniser is used.
- **Mobile app:** the same, using the phone's saved recording (Android 13+ and iOS). The wake word works while the Saplaya screen is open; phones do not let apps listen in the background. Needs a new app build.
- **Speed:** listening ends about 0.9 s after the person stops. When the device's own recogniser is confident (score 0.8 or more, usually the person's normal language), the words go straight to Saplaya. Otherwise the recording is transcribed first, which adds about 3 to 5 s (measured 18 Dec 2026), because the model takes care to get unclear speech right. Speech starts at the first sentence, or at a comma in a long one.
- **Maize flour:** Maize flour (Sembe) TSh 2,200/kg and Whole maize flour (Dona) TSh 1,900/kg added on 18 Dec 2026, 100 kg each from the main supplier. Wholesale, bulk and mega-bulk prices are 70%, 65% and 55% of retail. Dona needs a photo.

## Budget and meal planning (18 Dec 2026)

- **Budget:** any amount, in the shopper's chosen currency (kept in shillings), with quick amounts. **Fill my budget** adds budget basics, then tops up amounts until the money is used.
- **Plan meals with Saplaya** (Highlights > Budget basics, web and app): the shopper picks their kitchen tools, the meals they like, anything to avoid, the number of people and the days. `POST /highlights/plan` asks Gemini (`GEMINI_API_KEY`, same models as the assistant) for meals and a shopping list. Only live products are used. Unknown items are dropped, amounts are rounded to what can be sold, and the list is cut until it fits the budget. Limit: 8 plans per 10 minutes per address. It does not count against assistant limits and saves nothing.
- **Photo approval** now also moves farm listings that still show the old catalog photo.

## Assistant voice mode and page control (18 Dec 2026)

- **Opening:** the Saplaya button opens the chat. Voice starts only from the microphone, the **Voice mode** button, or the wake word.
- **Voice mode:** a dark full-screen view with a moving orb (Listening, Thinking, Speaking), live words and spoken captions. The conversation keeps going until **End**. **Minimize** turns it into a small bar so the person can keep browsing while Saplaya talks. **Chat** goes back to text.
- **Chat panel:** **Make larger** (tablet and computer) and **Minimize**. Minimizing keeps a reply streaming and speaking. The conversation stays on screen when the page changes (sessionStorage, last 60 entries).
- **Page control:** two new assistant tools work on Standard (Gemini) and Pro (Claude). `open_page` opens home, market (with an optional search), highlights, basket, orders, lists, help, contact, account or how it works. `show_product` opens a product. The mobile app opens its own screens, and the website for pages it does not have.
- **Pro wake word:** on by default for Pro members unless they switched it off. It starts by itself only when the microphone is already allowed, so no browser prompt appears unasked. Saying Saplaya opens voice mode on any page of the site. It works only while a Saplaya page is open; a browser cannot open the site or wake the device by itself.
- **Standard voice:** 5 voice messages a day (`ASSISTANT_STANDARD_DAILY_VOICE`). After that, the voice screen offers Pro.

## Error pages (18 Dec 2026)

Plain, professional pages for 400, 401, 402, 403, 404, 408, 429, 500, 502, 503 and 504. Each one has the error code, a short explanation, a main action, Go back, a search box and links to Market, orders, help and contact. The text lives in `web/src/lib/error-pages.ts`. Next.js keeps `/500` for itself, so `next.config.mjs` rewrites `/500` to `/server-error`.

## Home page film, Highlights link, category icons (18 Dec 2026)

- The hero shows a looping film of ordering on a phone browser, a computer or tablet, and the app: browse, add, basket, pay, order placed. It pauses on hover and shows a still frame when reduced motion is on. It uses live products.
- Highlights is in the main site menu, before Market.
- Market categories have their own icons (`web/src/lib/category-icons.ts`).
- The Market tab row shows from 1280 px wide; narrower screens use the bottom tab bar.
- The sparkle icon is no longer used anywhere.

## Wrong product photos: hide and approve (18 Dec 2026)

- **Migration:** `20261220120000_photo_review.sql` adds `photo_display.hidden` and `hidden_reason`, and the table `photo_proposals` (service role only).
- **Hidden photos** are not shown anywhere. The product falls back to its family photo, or to no photo.
- **Admin > Product photos:** **Wrong product** hides a photo and **Show again** brings it back. The **Awaiting approval** filter lists proposed photos with **Approve** and **Reject**. Approving sets the catalog photo and keeps the original address.
- **Hidden on 18 Dec 2026:** Chinese greens, Pigeon peas - Essential, Ethiopian kale and Pumpkin leaves.
- **Awaiting approval:** a bok choy photo (Wikimedia Commons, CC BY 2.5, credit saved) for Chinese greens, and the Pigeon peas photo for Pigeon peas - Essential.
- **Still needed:** Ethiopian kale and Pumpkin leaves need photos uploaded.

## Saplaya Intelligence: photos, settings and Pro (18 Dec 2026)

- **Photos:** shoppers can attach up to 3 photos per message (shopping lists, a fridge, a dish, produce). The app shrinks them to about 1024 px JPEG first. Standard allows 5 photos a day (`ASSISTANT_STANDARD_DAILY_PHOTOS`); Pro has no limit. Photos are used for that answer only: the stored conversation keeps a note that a photo was sent, never the photo. Counted in `assistant_usage.images` by `claim_assistant_images`.
- **Settings** (gear in the chat header, or Account > Saplaya Intelligence): Plan (usage today, Pro card, payment history), Voice (device voice with preview, speed, pitch, read aloud, Hey Saplaya, keep the conversation going, listening sound, vibration, keep screen on), Personal (name, what Saplaya should know, answer length, reply language, memory) and Privacy (bin icons: this conversation, chat history, each saved preference, everything). Settings live on the device; name, about, style and language are sent with each message.
- **Pro members** see only Pro: no model menu, gold header, gold voice screen and launcher.
- **New tools:** get_highlights (offers, trending, picks, combos), plan_meals (budget meal plans from real products), clear_basket.
- **Voice screen:** market produce orbits the orb over a farm-field horizon; the screen stays on, the tab title shows the state, and phones vibrate on listening and answers (each can be turned off in settings).

## How the "secret supplier" design works
- Customers read `storefront_products` (a view without `supplier_id`). The app's types have no supplier fields.
- The mobile account migration revokes direct client execution of the legacy `place_order()` RPC. The backend verifies Pesapal status, then creates the order using the server-priced checkout snapshot in one transaction.
- When a farm changes its `supplier_orders.status`, a trigger recomputes `orders.status` (the least advanced farm wins; cancelled farms are ignored). Supabase Realtime delivers that UPDATE to the Tracking screen.
- Cancelling returns stock and logs a `cancel_return` movement.

## Notes
- Replace any remaining stock product imagery with properly licensed, production product photography.
- Delivery tiers are stored in `platform_settings`; the backend is authoritative for checkout pricing.
- Use Pesapal sandbox mode until the full IPN and server verification flow has been tested in the target deployment.

## Mixed baskets and Mixed mode (19 Dec 2026)
- One basket may hold retail, wholesale, bulk and mega-bulk lines. Each line is priced by its own quantity; the highest tier only decides the delivery options (morning/evening for retail and wholesale, timeframes for bulk).
- Migration `20261222090000_mixed_baskets.sql` makes the database agree with the API: `volume_unit_price` no longer forces the wholesale price on small lines and falls back like the API when a bulk price is missing; `place_paid_order` and `place_cash_on_delivery_order` no longer reject small lines in a wholesale basket.
- The API picks the delivery band from the distance rounded to two decimals, as stored, so the database check agrees at band edges. When the database refuses an order, the shopper now sees the reason instead of "Could not place your order".
- Shoppers can choose Retail, Wholesale or Mixed on the website and in the app. Mixed shows retail and wholesale prices together; checkout and the app basket label a basket "Mixed" with a chip for each tier in it. Saved plans store Mixed as Retail.
- The app now has Saplaya photos (up to 3 per message; Standard 5 a day) and the same settings as the website (Plan, Voice, Personal, Privacy). It needs a new app build.

## Holidays, logo and new catalog options (19 Dec 2026)

- **Holidays:** Christmas (1 to 26 Dec), the New Year and Tanzania's fixed public holidays show automatically
  (greeting ribbon; falling gold stars at Christmas; confetti once at the New Year). Days with changing dates
  (Eid, Easter, Maulid) are announced in Admin > Settings > Holidays and special days (table `site_occasions`,
  hide instead of delete). Effects never show on staff pages or for people who ask for less motion.
- **Logo:** master drawings in `web/public/saplaya-mark.svg`; favicons `favicon-16/32.png`, `apple-touch-icon.png`,
  site logo `saplaya-logo.png`; app icon `mobile/assets/icon.png`, Android `adaptive-icon.png` on #246F2A.
  Invoices and receipts carry the mark (`backend/src/brand-logo.ts`, `web/public/email-logo.png`).
- **Catalog proposals:** 27 options (Sembe/Dona by maker, rice by origin, sugar by mill, cooking oils, beans,
  and dried foods including a new Dried sardines / Dagaa family) were added as "Needs approval" with recommended
  prices; they show in the shop only after approval and once a farm adds stock. Matching open-licence photos
  wait in Photo review.

## Saplaya e-Office

Staff office at /e-office (footer link "Saplaya e-Office"): Smart intake (paste, photo or by hand), quotations,
the morning market run with buy-vs-sell margins and supervisor approval, packing slips and delivery queues,
and the ledger with a tamper-evident audit trail. Works offline on a phone and sends saved changes when the
signal returns. Who can do what is set by the six e-Office permissions in Admin, Team, Roles; which malls a person
sees follows their work areas (operation scope). Malls, their location and rules (margin floor, morning
cutoff, usual delivery fee) are managed in e-Office, Settings, by people with e-Office manage. Orders can be
in any language; replies to customers go out as plain text (SMS), WhatsApp or copy, in the customer's language. Full details: eoffice/README.md.

## Logo

The Saplaya logo is never redrawn. Inside the platform it is the square logo; browser tabs and the app icon use the
same logo in a round frame. On holidays a small accessory (for example a Santa hat) sits beside the logo, never in it.
Motto: You order, We deliver.


## Highlights promo deck (hero)

- Slides are typed in `web/src/lib/hero-deck.ts` (`HeroSlide`). The first slide is the brand promise; the rest are built from live Highlights data (harvest, picks, baskets, budget).
- `parseHeroDeck()` validates a deck sent from the API, so staff-managed banners, videos and announcements can be added later without a release. Bad entries are dropped; slides outside `startsAt`/`endsAt` are skipped.
- Video is shown only on fast connections without Data Saver or reduced motion; otherwise the poster photo with a slow Ken Burns move is used.
- The market clip in `web/public/hero/` is "Tomato at Bakin Dogo Market" by Inyor4mr, CC BY-SA 4.0 (Wikimedia Commons). The credit shows on the stage while the video plays; keep it if the clip is reused.
