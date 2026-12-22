# Publishing Saplaya on Google Play

App: **Saplaya**, package `com.saplaya.app`, version **1.0.0**. Expo sets the build number (versionCode) and raises it on every production build.

## Already set up in the code

- **Firebase**:
  - The project is `saplaya-v1`. `mobile/google-services.json` holds the config, which includes the Android sign-in clients.
  - Firebase knows the fingerprints of both the debug key and the Expo upload key:
    - SHA-1 `A5:5B:63:7C:E4:3A:9F:D1:CC:D6:82:8D:38:67:B1:25:DF:BB:D3:5D`
    - SHA-256 `73:30:31:E2:F9:FF:F7:FD:01:20:B1:56:04:32:97:4C:48:CB:4B:FE:34:ED:50:7A:1E:D0:2B:A1:84:89:1F:8A`
  - The backend sends push notifications through `FIREBASE_SERVICE_ACCOUNT_JSON`, which is set on Railway.
- **Notifications**: the app declares the notification permission and asks for it on Android 13 and newer.
- **Account deletion**, which Google Play requires:
  - In the app: Account → Delete account.
  - On the web: https://www.saplaya.org/account/delete
- **Privacy policy**: https://www.saplaya.org/privacy
- **Upload settings**: `eas.json` → `submit.production` uploads to the **internal testing** track as a **draft**.

## One-time steps in your Google accounts

1. **Create a developer account** at https://play.google.com/console. It costs a one-time USD 25. Choose an organisation account if Saplaya is a registered company, because organisation accounts skip the 12-tester, 14-day closed test that new personal accounts must run.
2. **Create the app**:
   - Name: Saplaya
   - Default language: English (United Kingdom)
   - Type: App, Free
3. **Upload the first build by hand.** Google requires the first upload to be manual.
   - Build it: `cd mobile && npx eas-cli build -p android --profile production`
   - In Play Console, go to Testing → Internal testing → Create release and upload the `.aab`.
   - Accept **Play App Signing** when Play Console asks.
4. **Add Google's signing key to Firebase.** Without this, phone sign-in fails for people who install from the Play Store.
   - In Play Console, open Setup → App signing and copy the **App signing key** SHA-1 and SHA-256.
   - Add them in Firebase Console → Project settings → Saplaya (Android) → Add fingerprint.
   - Download the new `google-services.json` into `mobile/` and build again.
5. **Set up automatic uploads** for every later version:
   - In Google Cloud Console (same Google account), create a service account and download its JSON key.
   - In Play Console, go to Users and permissions → Invite the service account's email → grant **Release** permissions for Saplaya.
   - Save the key as `mobile/play-service-account.json`. Git ignores this file; never commit it.
   - From then on, run `npx eas-cli build -p android --profile production --auto-submit`.

## Store listing (ready to paste)

**Short description** (80 characters at most):
> Fresh farm produce and groceries delivered to your door. You order, We deliver.

**Full description:**
> Saplaya brings fresh produce from local farms and everyday groceries to your door.
>
> - Shop fruit, vegetables, grains, flour, oils, spices and more, with clear prices on every option, size and grade.
> - Choose an option on a product card and the photo and price change to match it.
> - Pay online or on delivery, and follow your order from packing to your door.
> - Buy in small amounts or wholesale, and save shopping lists for next time.
> - Use promo codes and seasonal offers at checkout.
> - Ask the Saplaya assistant by text or voice to help you find what you need.
>
> Questions? Contact info@saplaya.org or +255 752 444 010.

**Graphics:**
- App icon (512 × 512): export it from `mobile/assets/icon.png`.
- Feature graphic (1024 × 500).
- At least two phone screenshots. You can start with `docs/screenshots/phone-*.jpg`.

**Category:** Shopping. **Contact email:** info@saplaya.org. **Website:** https://www.saplaya.org

## App content answers (from what the app actually does)

- **Privacy policy URL**: https://www.saplaya.org/privacy
- **Ads**: none.
- **App access**: most screens work without signing in, and guest checkout works. To review the account screens, Google needs a test login. Give them a phone number that is set up as a Firebase test number (Firebase → Authentication → Sign-in method → Phone → Phone numbers for testing).
- **Target audience**: 18 and over.
- **Content rating**: complete the questionnaire. Saplaya is a shopping app with no violence, gambling or user-to-user chat.
- **Data safety**: everything is encrypted in transit, and people can delete their account. Collected data:

| Data | Collected | Why |
|---|---|---|
| Name, email, phone number | Yes | Account, order contact, delivery |
| Precise and approximate location | Yes | Delivery destination and the device location required to place an order |
| Purchase history | Yes | Orders, receipts, order tracking |
| Photos | Optional | Profile photo, photo shown to the assistant |
| Voice | Optional | Turned into text for the assistant through the phone's speech service |
| Messages to the assistant or support | Optional | Answering the customer |
| Device ID (push token) | Yes | Order notifications |
| Payment info | Mobile money number only (optional, saved by the customer) | Card and mobile money payments are processed by Pesapal; Saplaya does not store card numbers |

Data is not sold. It is shared with delivery riders and farms only as needed to fulfil an order, and farms see a first name and rough area only.
