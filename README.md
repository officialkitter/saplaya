<div align="center">

<!-- Replace with your logo: docs/screenshots/logo.png -->
<img src="docs/screenshots/logo.png" alt="Saplaya logo" width="120" />

# Saplaya

**Farm-fresh produce and pantry essentials, one marketplace.**

Connecting customers with farmers, for your home or your business.

[![Website](https://img.shields.io/badge/Website-saplaya.org-2e7d32?style=for-the-badge&logo=googlechrome&logoColor=white)](https://www.saplaya.org)
[![Google Play](https://img.shields.io/badge/Google%20Play-Coming%20Soon-01875f?style=for-the-badge&logo=googleplay&logoColor=white)](#get-the-app)
[![Farmers](https://img.shields.io/badge/For%20Farmers-Apply%20Now-f9a825?style=for-the-badge&logo=leaflet&logoColor=white)](https://www.saplaya.org/for-farmers)

[Visit the website](https://www.saplaya.org) · [How it works](https://www.saplaya.org/how-it-works) · [Help & FAQ](https://www.saplaya.org/faq)

</div>

---

## Screenshots

<div align="center">

| Home | Fresh today | Product details |
|:---:|:---:|:---:|
| <img src="docs/screenshots/01-home.png" width="220" alt="Home screen" /> | <img src="docs/screenshots/02-fresh-today.png" width="220" alt="Fresh today" /> | <img src="docs/screenshots/03-product.png" width="220" alt="Product details" /> |

| Basket | Checkout & delivery | Farmer panel |
|:---:|:---:|:---:|
| <img src="docs/screenshots/04-basket.png" width="220" alt="Basket" /> | <img src="docs/screenshots/05-checkout.png" width="220" alt="Checkout and delivery" /> | <img src="docs/screenshots/06-farmer-panel.png" width="220" alt="Farmer panel" /> |

</div>

> Add your images to `docs/screenshots/` using the file names above. Phone screenshots look best at 1080 × 1920 px (portrait).

---

## Get the app

| Platform | Status |
|---|---|
| <img src="https://api.iconify.design/lucide/globe.svg?color=%232e7d32" height="18" align="top" alt="" /> Web | Live at [www.saplaya.org](https://www.saplaya.org) |
| <img src="https://api.iconify.design/simple-icons/googleplay.svg?color=%2301875f" height="18" align="top" alt="" /> Android (Google Play) | Coming soon, link will be added at launch |
| <img src="https://api.iconify.design/simple-icons/apple.svg?color=%23555555" height="18" align="top" alt="" /> iOS (App Store) | Coming soon |

<!-- When live, replace the Google Play badge above with:
[![Get it on Google Play](https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png)](YOUR_PLAY_STORE_LINK)
-->

---

## What you can do with Saplaya

- <img src="https://api.iconify.design/lucide/leaf.svg?color=%232e7d32" height="18" align="top" alt="" /> **Browse fresh stock**: see what is available today from farms near you.
- <img src="https://api.iconify.design/lucide/shopping-cart.svg?color=%232e7d32" height="18" align="top" alt="" /> **Retail or wholesale**: shop for your home or your business, with volume pricing on eligible products.
- <img src="https://api.iconify.design/lucide/truck.svg?color=%232e7d32" height="18" align="top" alt="" /> **Choose a delivery time**: pick a slot that suits you and see delivery charges before you confirm.
- <img src="https://api.iconify.design/lucide/credit-card.svg?color=%232e7d32" height="18" align="top" alt="" /> **Clear checkout**: final prices and any delivery charge are shown before you place an order, and available payment methods appear at checkout.
- <img src="https://api.iconify.design/lucide/map-pin.svg?color=%232e7d32" height="18" align="top" alt="" /> **Nearby farms first**: optional location access helps prioritize farms close to you.

## Saplaya Market (app.saplaya.org)

The Market (*Sokoni*) is Saplaya's shopping app in the browser, at [app.saplaya.org](https://app.saplaya.org). It shares your basket and sign-in with www.saplaya.org.

- <img src="https://api.iconify.design/lucide/store.svg?color=%232e7d32" height="18" align="top" alt="" /> **Market**: search and filter everything in stock, at retail or wholesale prices.
- <img src="https://api.iconify.design/lucide/list-checks.svg?color=%232e7d32" height="18" align="top" alt="" /> **My List**: shopping lists and a wishlist that you can share with family or staff, reorder by dragging, and turn into a basket in one tap.
- <img src="https://api.iconify.design/lucide/calendar-clock.svg?color=%232e7d32" height="18" align="top" alt="" /> **Orders**: track deliveries, plan orders for later or every week, get a reminder the day before, and reorder from your history.
- <img src="https://api.iconify.design/lucide/bell.svg?color=%232e7d32" height="18" align="top" alt="" /> **Notifications**: order updates, planned-order reminders, and alerts when wishlist items are back in stock, cheaper or harvested today.
- <img src="https://api.iconify.design/lucide/user-round.svg?color=%232e7d32" height="18" align="top" alt="" /> **One account**: register with Google or your phone number, or keep shopping as a guest. Anything you did as a guest moves into your new account.

Farmers sign in at [www.saplaya.org/farmers/login](https://www.saplaya.org/farmers/login) and Saplaya staff at [www.saplaya.org/staff/login](https://www.saplaya.org/staff/login).

> Running Saplaya yourself? Setup, environment variables, migrations and scheduled jobs are in [docs/operations.md](docs/operations.md#4-market-app-appsaplayaorg-customer-accounts-and-notifications).

## Shopping with Saplaya

1. Browse [Fresh today](https://www.saplaya.org/fresh-today), search for products, and choose retail or wholesale.
2. Select products and quantities for your basket. Wholesale minimums and volume prices depend on the product and quantity.
3. Choose a delivery time and provide your contact details. A precise delivery location is required to calculate availability and delivery charges.
4. Review the final prices and any delivery charge before confirming. Available payment methods are shown at checkout.

Location access is optional when browsing and helps prioritize nearby farms. Search for a delivery address (including city and country), select a map result, check the destination on Google Maps and confirm it to recalculate availability and delivery charges. Checkout can use a separate recipient name and international phone number without changing the buyer's account.

The selected currency is used throughout the web storefront and admin, including monetary entry fields; the mobile app offers a searchable currency picker. Admin inputs are converted to whole TZS for accounting and pricing storage without changing saved values just by switching currencies. Online checkout charges the selected currency only when it is enabled for the merchant; it shows the exact server-quoted amount before payment. Cash on delivery remains payable in TZS.

Deployment: apply the latest Supabase migration before deploying the API, enable Google Geocoding API for the server's `GOOGLE_MAPS_API_KEY`, and configure each enabled provider's currency allow-list (`PESAPAL_CURRENCIES`, `PAYPAL_CURRENCIES`, `STRIPE_CURRENCIES`, or `SNIPPE_CURRENCIES`). An exchange rate alone does not mean a currency can be charged; PayPal does not support TZS.

```mermaid
flowchart LR
    A[Browse Fresh today] --> B[Add to basket]
    B --> C[Choose delivery time & location]
    C --> D[Review prices & delivery charge]
    D --> E[Confirm order]
    E --> F[Farm prepares & delivers]
```

## For farmers

Farmers can [apply to join Saplaya](https://www.saplaya.org/for-farmers). Approved farms can manage their listings, stock, and orders through their farm panel. Team access is restricted to the responsibilities assigned to each member.

```mermaid
flowchart LR
    A[Apply] --> B[Approval]
    B --> C[List products & stock]
    C --> D[Receive orders]
    D --> E[Fulfil & deliver]
```

---

## Learn more

- [How it works](https://www.saplaya.org/how-it-works)
- [Questions and help](https://www.saplaya.org/faq)
- [Privacy policy](https://www.saplaya.org/privacy)

<div align="center">

<img src="https://api.iconify.design/lucide/sprout.svg?color=%232e7d32" height="22" alt="" /> Made for farmers and the people who eat their food.

© Saplaya · [www.saplaya.org](https://www.saplaya.org)

</div>
