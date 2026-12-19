# Saplaya e-Office

The staff office for taking orders, buying at the market, packing and keeping the books.
Staff open it at **www.saplaya.org/e-office** (also linked as "Saplaya e-Office" in the site footer).
It installs on a phone like an app and keeps working with no signal.

## How it fits together

```
 Phone / browser  ──►  /e-office (Next.js page, web/src/eoffice)
                          │  employee login (Supabase), offline cache + outbox (IndexedDB)
                          ▼
 Gateway  /eoffice/*  (Express, backend/src/eoffice)   ── role and mall checks, audit trail
    │            │              │
    ▼            ▼              ▼
 procurement-go  intake-py     ledger-java          (optional services in this folder)
 runner list,    reads orders  daily ledger,
 price matrix,   with Claude   audit-chain check
 packing slips
                          ▼
                 Supabase Postgres  (regional_hubs, eoffice_quotes, eoffice_quote_lines,
                                     procurement_batches, procurement_batch_items,
                                     market_price_logs, audit_trails)
```

The gateway does every job itself when a service is not configured or does not answer, using the
same rules (`backend/src/eoffice/logic.ts` and `intake.ts`). The services are there to split the
work across separate, small programs; the office never stops because one of them is down.

Swift is not used: the e-Office is a web app (PWA) that runs on Android and iPhone browsers, and
Swift could not be built or tested here. A native iPhone app can be added later on top of the same API.

## The rules

- **Access.** Employee email and password only; nobody can sign up. Six permissions:
  `eoffice.intake`, `eoffice.procure`, `eoffice.approve`, `eoffice.dispatch`, `eoffice.ledger`,
  `eoffice.manage`. They are added to the existing roles (owner, administrator and supervisor get all;
  operations manager, sales officer, inventory manager, finance officer and driver get what their
  job needs) and to a new **Market runner** role. Change them in Admin → Team → Roles.
- **Malls.** Dodoma mall and Dar es Salaam mall to start. Each mall sits on the platform's country /
  region / district codes. A member sees the malls their work areas (Admin, Team) cover; a global member
  sees all. Each person has a primary mall (from their assigned area, the device location, or chosen in
  Settings). In the database a mall is a row of `regional_hubs`.
- **Smart intake.** Paste a message or take a photo. Claude extracts the order into a fixed JSON
  schema; the gateway matches the catalog and flags anything to check (yellow). A person confirms
  every field before saving. Lines of 100 TZS and up are accepted, including micro orders below the
  shop's minimum and items not in the catalog. All of them go to the ledger.
- **Morning run.** Accepted orders for the day are grouped by market zone and category. Orders
  that arrive after the mall's cutoff (10:00 East Africa Time by default) are flagged as late.
- **Buying.** The runner enters the price actually paid. Margin = (selling value − market cost) ÷
  selling value. Delivery fees are shown separately and never count as product margin.
  Below the mall's margin floor (15% by default) the item cannot be marked bought until a supervisor
  approves it with a reason. Within 5 points above the floor it is shown as a warning.
- **Split.** When every item is bought, the run splits into one packing slip per customer and a
  delivery queue per area, with the cash to collect.
- **Audit trail.** Every change is written to `audit_trails`. Rows cannot be changed or deleted
  (database triggers), and each row is sealed with the hash of the one before it, so any tampering
  shows up in Ledger → "Check the seals".

## Folders

| Folder | Language | What it does |
| --- | --- | --- |
| `procurement-go/` | Go (standard library) | `POST /consolidate`, `/matrix`, `/split`, `GET /health` |
| `intake-py/` | Python (anthropic, pydantic) | `POST /extract`, `GET /health` |
| `ledger-java/` | Java 17+ (JDK only) | `POST /ledger`, `/verify`, `GET /health` |
| `contracts/` | JSON | Shared test cases and the intake schema and prompt all languages are checked against |
| `scripts/` | Shell | `test-all.sh`, `run-local.sh`, `health.sh`, `verify-audit.sh` |

Each service only answers requests that carry the shared `x-eoffice-key` header.

## Running and testing

```sh
eoffice/scripts/test-all.sh          # Go, Java, Python and gateway tests
eoffice/scripts/run-local.sh         # start all three services on ports 8081-8083
eoffice/scripts/health.sh            # check them
```

After changing a rule in `backend/src/eoffice/logic.ts` or the intake prompt or schema, regenerate
the shared contract and run the tests again:

```sh
cd backend && npx tsx ../eoffice/contracts/make-fixtures.ts
```

## Gateway settings (backend environment)

| Setting | Meaning |
| --- | --- |
| `EOFFICE_PROCUREMENT_URL` | Go service address (optional) |
| `EOFFICE_INTAKE_URL` | Python service address (optional) |
| `EOFFICE_LEDGER_URL` | Java service address (optional) |
| `EOFFICE_SERVICE_KEY` | Shared key; set the same value on each service |
| `EOFFICE_INTAKE_MODEL` | Claude model for intake (default `claude-opus-5-5`) |

Smart intake also needs `ANTHROPIC_API_KEY` (already set for Saplaya Pro). Each service has a
Dockerfile for hosting, for example as its own Railway service.
