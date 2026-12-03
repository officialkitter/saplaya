# Farmer portal (route group)

Everything a farmer sees on the public site lives here. The `(farmer)` folder is a
Next.js route group, so it does **not** appear in URLs.

| Path | URL | What it is |
|---|---|---|
| `farmers/login/` | `/farmers/login` | Farmer portal sign-in (farm owners and farm staff). API calls go to `/api/farm/*`. |
| `for-farmers/` | `/for-farmers` | Public page and application form for farmers who want to join. |

After sign-in, farmers use the shared team panel in `src/app/admin/`, limited to their
own farms. Staff use `/staff/login` (`src/app/staff/`). The login form shared by both
doors is `src/components/team/TeamLoginForm.tsx`.
