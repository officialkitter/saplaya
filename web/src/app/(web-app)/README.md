# Market web app (route group)

The Saplaya Market app served at **app.saplaya.org**. The `(web-app)` folder is a
Next.js route group, so it does **not** appear in URLs.

- Pages live in `m/`. On `app.saplaya.org` the middleware (`src/middleware.ts`) serves
  them at the root (`/market`, `/list`, `/orders`, ...). Locally and on www they are
  at `/m/...`.
- UI components: `src/components/web-app/`.
- Shared with www: basket and checkout (`/checkout`), product pages, sign-in session.
