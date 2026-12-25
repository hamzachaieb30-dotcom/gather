# GATHER - shared sports community app (Round 8)

GATHER is the local sports community site for **Msaken, Tunisia**: a one-page marketing front door (opening film, hero, sports, how it works, host form) plus a **working shared schedule** where real accounts publish games, join with friends, wait for a place, edit or cancel their own games, and request the host guide by email.

Round 8 turned the static prototype into a full-stack app:

- **Static frontend** at the project root (`index.html`, `assets/`) - no build step.
- **One Node API** (`api/index.js` -> `api/_server/app.js`) that runs both as a Vercel Function and inside the local dev server.
- **Postgres (including Supabase)** for accounts, sessions, games, places and email-request records. Local development without a database connection string uses an embedded Postgres (PGlite) that behaves the same way. Supabase URLs are detected explicitly: see [Using Supabase](#using-supabase).
- **Server-side email notifications** through [Resend](https://resend.com). Every request is stored first, then delivered, then marked `sent`, `captured` or `failed`. The API key never reaches the browser.

> **No sample games and no fake accounts are shipped.** A fresh database shows the empty state ("No games on the board yet") until someone registers and publishes a game.

---

## 1. What is in this folder

| Path | Purpose |
| --- | --- |
| `index.html` | Page markup: intro film, hero (with the decorative GridMotion tile wall), sports accordion, weekly games shell, how it works, host form, organizer builder, footer, login/registration dialog, event sheet. Loads `assets/boot.js`, `assets/i18n.js`, `assets/app.js`. |
| `assets/styles.css` | Design tokens, layout, responsive breakpoints, RTL, hero tile-wall / GridMotion styles, 3D motion layer and all Round 8 styles (event states, auth dialog tabs/roles, edit mode, owner tools, toast, etc.). |
| `assets/app.js` | Whole frontend: API client, live schedule from `/api/events`, auth dialog (log in / create account), join menu, waitlist, event sheet with owner tools, demo chats, organizer builder (create/edit/cancel), host email form, language switch, motion layer, and the hero GridMotion tile-wall animation. |
| `assets/i18n.js` | EN / FR / AR dictionaries (`window.I18N`). On first visit the page follows the browser language when it is French or Arabic, otherwise English; the chosen language is kept in `localStorage` under `gather-lang`. |
| `assets/boot.js` | Tiny external script that adds the `js` class to `<html>` so the CSP can stay `script-src 'self'` with no inline scripts. |
| `assets/fonts.css`, `assets/*.jpg` | Embedded fonts and Pexels photography (credits at the bottom). |
| `api/index.js` | Vercel Function entry point: exports the Node `(req, res)` handler. |
| `api/_server/app.js` | API router: auth, events, join/waitlist, email request, health. |
| `api/_server/config.js` | Environment-driven settings (database URL chain including `SUPABASE_DB_URL`, Supabase provider detection and URL validation, email mode, limits, moderator list). |
| `api/_server/db.js` | Database handle: Postgres through `pg` when `DATABASE_URL` / `SUPABASE_DB_URL` / `POSTGRES_URL` / `POSTGRES_PRISMA_URL` is set (reports `provider: "supabase"` for Supabase hosts); PGlite locally; 503 `db_not_configured` in a deployed runtime without a database URL. |
| `api/_server/auth.js` | scrypt password hashing, hashed session tokens, cookie helpers, `requireAuth`. |
| `api/_server/events.js` | Shared events service: list, get, create, update, delete, join (transaction with row lock), waitlist, leave. |
| `api/_server/email.js` | Notification builder, capture mode, Resend delivery, request audit rows. |
| `api/_server/http.js`, `validate.js`, `rate.js`, `migrations.js` | JSON responses/errors, body limit, same-origin check, field validation, in-memory rate limits, SQL migration runner. |
| `db/migrations/001_init.sql` | Initial schema: `users`, `sessions`, `events`, `event_participants`, `email_requests`. |
| `scripts/dev-server.js` | Local server: static files + `/api/*` through the same handler Vercel uses. Blocks private paths, adds CSP/security headers. |
| `scripts/migrate.js` | `npm run db:migrate` - applies `db/migrations/*.sql` to the database in `DATABASE_URL` / `SUPABASE_DB_URL` / `POSTGRES_URL` / `POSTGRES_PRISMA_URL`. |
| `scripts/load-env.js` | Minimal `.env` loader for local dev and migration (real environment variables always win). |
| `tests/api.test.js`, `tests/config.test.js`, `tests/helpers.js` | 26 tests: 20 API tests running against in-memory PGlite and a local mock Resend server, plus 6 Supabase/Postgres configuration tests (no network). |
| `vercel.json`, `.vercelignore`, `.env.example`, `.gitignore` | Deployment config and environment template. |
| `gather.html` | Optional single-file offline snapshot of the site (CSS, fonts, scripts and photos inlined). **It has no API**: open it to preview the design; accounts, games and email requests need the server. |

---

## 2. Quick start (local development)

Requirements: **Node.js 20 or newer** (developed and tested on Node 26.15) and npm. No global installs, no database server needed.

```bash
npm install
npm run dev
# GATHER running at http://localhost:3000
```

What happens by default:

- The site and the API are served from the same origin on port `3000` (change with `PORT`).
- With no Postgres connection string (`DATABASE_URL`, `SUPABASE_DB_URL`, `POSTGRES_URL` or `POSTGRES_PRISMA_URL`), the API uses **PGlite**, a real Postgres engine compiled to WebAssembly, stored in `.data/pglite/`. Migrations run automatically on first use, so you can register and publish games immediately.
- With no `RESEND_API_KEY`, email requests run in **capture mode**: the request is stored in `email_requests` (status `captured`), the full notification is written to the in-process outbox and logged as `[gather:email] captured notification <id>`. **No real email leaves the machine.**
- Emails listed in `MODERATOR_EMAILS` become moderators when they register. Everyone else can only be `member` or `host`.

Useful commands:

```bash
npm test              # 26 tests (in-memory PGlite, mock Resend, Supabase config; no network)
npm run db:migrate    # apply db/migrations/*.sql to SUPABASE_DB_URL / DATABASE_URL (needs .env or env vars)
npm run dev           # start server on PORT (default 3000)
```

To connect the site to a real **Supabase** database locally or in production, see [Using Supabase](#using-supabase). To try the real Postgres driver or the Resend transport locally, copy `.env.example` to `.env` and fill in values; the dev server loads `.env` automatically.

### Test with two accounts in two browser windows

1. Open `http://localhost:3000` in a normal window and in a private window.
2. Register account A (for example as **Host**), go to *Organize a game*, publish a game.
3. Register account B (as **Member**): the game appears in *This week* for B too. Press **Join**, pick how many people are joining, and watch the places go down.
4. As A, press **Edit** on the card to change the game, or open **Details -> Cancel game** (tap twice) to remove it. Window B updates on its next refresh (automatic every 20 seconds, or immediately when the tab regains focus, reloads, or comes back online).

---

## 3. Environment variables

All variables are **server-side only**. Never copy any of them into `index.html` or `assets/*` and never prefix them for client bundlers.

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | (none) | Highest-priority Postgres connection string. Use the **pooled** URL on serverless (for example Neon's `-pooler` host, Vercel Marketplace Postgres pooled URL, or Supabase pooler). |
| `SUPABASE_DB_URL` | (none) | Supabase Postgres connection string (the `postgresql://...` string from Supabase Connect, normally the pooler on port 6543 or 5432). Read right after `DATABASE_URL`. `POSTGRES_URL` and `POSTGRES_PRISMA_URL` (set by the Vercel Supabase integration) are accepted as further fallbacks. Precedence: `DATABASE_URL` -> `SUPABASE_DB_URL` -> `POSTGRES_URL` -> `POSTGRES_PRISMA_URL`. |
| `PGSSL` | auto | Force TLS: `require` or `disable`. Auto-detection: TLS is used for any non-local host (including Supabase) unless the URL says `sslmode=disable`, and always when `PGSSL=require`. |
| `PGLITE_DATA_DIR` | `.data/pglite` | Local PGlite directory when no database URL is set. `memory://` gives a throw-away in-memory database. Ignored when a database URL is set. |
| `RESEND_API_KEY` | (none) | Resend API key. When set (and `EMAIL_TRANSPORT` is not `capture`), notifications are sent through Resend. When missing: local dev/test captures them; a **deployed runtime** (Vercel or `NODE_ENV=production`) answers `503 email_not_configured`. |
| `EMAIL_FROM` | `GATHER <onboarding@resend.dev>` | Sender shown on notification emails. For real mail, use an address on a domain verified in Resend. |
| `NOTIFY_EMAILS` | `hamzachaieb30@gmail.com,addedahmed0@gmail.com` | Comma-separated cofounder inboxes that receive website email requests. Defined only in `api/_server/config.js`, never in client files. |
| `MODERATOR_EMAILS` | (none) | Comma-separated emails that are promoted to the invite-only `moderator` role at registration. |
| `EMAIL_TRANSPORT` | (none) | Set to `capture` to force capture mode even when `RESEND_API_KEY` is present (local dev and tests). |
| `RESEND_API_BASE_URL` | `https://api.resend.com` | Override the Resend API base URL (tests and local mocks). |
| `EMAIL_TIMEOUT_MS` | `8000` | Timeout for the provider request (clamped 1000-30000). After it the API answers `502 email_send_failed`. |
| `SESSION_TTL_DAYS` | `30` | Session and cookie lifetime in days (clamped 1-365). |
| `COOKIE_SECURE` | auto | `1`/`true` or `0`/`false` forces (or suppresses) the `Secure` attribute on the session cookie. In auto mode the cookie is `Secure` on HTTPS requests (including Vercel's `x-forwarded-proto: https`). |
| `RATE_LIMIT_SCALE` | `1` | Multiplies the in-memory rate limits (0.1-100). Useful for tests; `20` was used in browser checks. |
| `PORT` | `3000` | Local dev server port only. |
| `NODE_ENV`, `VERCEL`, `VERCEL_ENV` | set by the platform | Used to recognise a deployed runtime (no PGlite fallback; no silent email capture). |

Local `.env` loading: `scripts/dev-server.js` and `scripts/migrate.js` read `.env` from the project root. Already-exported environment variables take precedence.

---

## 4. Email notifications

The public host form ("Get the guide", sent to the GATHER team) is handled entirely on the server:

1. `POST /api/email-request` validates the body: `kind` (currently `host-guide`), a valid `email` (max 254 chars), optional `note` (max 500), `lang` (`en|fr|ar`), `page` (max 300).
2. A row is written to `email_requests` with status `pending`, the requester email, the optional signed-in user id, and a JSON `details` object (`kind`, `lang`, `page`, `note`, `account: {id,name,email}` or `null`, `requestedAt`, `source: "website"`).
3. Delivery depends on the environment:
   - **Resend** (`RESEND_API_KEY` set, not capture): `POST {RESEND_API_BASE_URL}/emails` with `Authorization: Bearer <key>`, `from`, `to` (the cofounder inboxes), `reply_to` (the requester's email), `subject`, `text` and `html`. The HTML is fully escaped. The provider response id is stored. Provider rejection, timeout or network failure -> row marked `failed` and the API answers `502 email_send_failed` (with `reason: timeout|network` for network-level failures); the Resend key is never echoed.
   - **Capture** (`EMAIL_TRANSPORT=capture`, or no key outside a deployed runtime): no network call. The message is pushed to `globalThis.__gatherEmailOutbox` and logged as `captured notification <id>`; the row is marked `captured`.
   - **Unconfigured** (deployed runtime without a key): row is stored as `failed`; the API answers `503 email_not_configured`.
4. The browser shows a clear success ("Thanks - your request is on its way..."), pending or failure message and always re-enables the button for another try.

What the notification contains: request type, the requester's email address, language, page, time (UTC ISO), account name/email when signed in, and the optional note. `reply_to` is set to the requester so cofounders can reply directly.

Deliverability notes (important for going live):

- The default sender `GATHER <onboarding@resend.dev>` is only good for a quick test to your own Resend account address. To email `hamzachaieb30@gmail.com` and `addedahmed0@gmail.com`, verify a domain at <https://resend.com/domains> and set `EMAIL_FROM` to an address on that domain (for example `GATHER <hello@yourdomain>`).
- Without `RESEND_API_KEY` in production, the form honestly reports that email requests are unavailable - it never pretends the message was sent.
- The endpoint is public by design (visitors are not logged in). It is protected by validation, a 12-per-10-minutes-per-IP rate limit and the `kind` allow-list. For a high-traffic public launch, put a CAPTCHA or edge rate limit in front of it.

---

## 5. Database

Schema in `db/migrations/001_init.sql`:

| Table | Key points |
| --- | --- |
| `users` | UUID id, display name, original email, `email_normalized` (unique, lower-case), `password_hash` (`scrypt$N$r$p$salt$hash`), role `member|host|moderator`, timestamps. |
| `sessions` | UUID id, user id (cascade delete), unique `token_hash` (SHA-256 of the raw token), `expires_at`, `created_at`. |
| `events` | UUID id, owner id, `sport`, `sport_key` (slug for filter chips), `title`, `description`, `day` 0-6, `time_label`, `place`, `capacity` 2-200, `contact_name` (the "organizer" line shown on the card), timestamps. |
| `event_participants` | Primary key `(event_id, user_id)`, `seats` 0-12, `status` `joined|waitlist`, timestamps. Waitlist rows use `seats = 0`. |
| `email_requests` | Audit trail: kind, requester email, optional user id, `details` JSONB, `status` `pending|sent|captured|failed`, provider, provider id, error, timestamps. |

### Using Supabase

The API talks to Supabase through its Postgres connection string (server-side only). No Supabase anon/service key, no Supabase JS client and no browser database access are needed. Supabase hosts (`*.supabase.co` and `*.pooler.supabase.com`) are recognised automatically, and `/api/health` reports `"databaseProvider":"supabase"`.

1. **Create a Supabase project** at <https://supabase.com> and open **Connect** (top bar) -> **Connection string** -> **Postgres**.
2. **Copy a pooler connection string**, not the direct host:
   - **Transaction pooler** (port `6543`): recommended for the Vercel Function / serverless traffic.
   - **Session pooler** (port `5432`): also works and is a safe fallback.
   - The direct `db.<project-ref>.supabase.co` host is IPv6-only by default and often unreachable from IPv4-only networks and Vercel. The API logs a warning when it detects that host; locally it may work if your network supports IPv6.
3. **Replace the password placeholder** with your database password and **URL-encode special characters** (`@` -> `%40`, `#` -> `%23`, `/` -> `%2F`, and so on). The URL looks like `postgresql://postgres.<project-ref>:<encoded-password>@aws-0-<region>.pooler.supabase.com:6543/postgres`. SSL is enabled automatically.
4. **Set it locally** in `.env` (copy `.env.example` first), leaving `DATABASE_URL` empty:

   ```dotenv
   SUPABASE_DB_URL=postgresql://postgres.<project-ref>:<encoded-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
   ```

   Alternatively set `DATABASE_URL` to the same value; it takes precedence. On Vercel, adding Supabase through the Marketplace integration also works without copying anything: the app picks up its `POSTGRES_URL` (or `POSTGRES_PRISMA_URL`) automatically.
5. **Create the tables** with `npm run db:migrate` (or paste `db/migrations/001_init.sql` into the Supabase SQL Editor).
6. **Start locally** with `npm run dev` and open <http://localhost:3000/api/health>. A successful Supabase connection answers:

   ```json
   { "ok": true, "database": "postgres", "databaseProvider": "supabase", "email": "capture" }
   ```

7. **For production on Vercel**, add `SUPABASE_DB_URL` (or `DATABASE_URL`) in Project -> Settings -> Environment Variables for Production/Preview, then redeploy. The password and connection string stay in server environment variables; they are never sent to the browser.

Notes:

- The API enforces its own auth, validation and ownership rules (see sections 7-8). It connects as the Supabase database user; if you later expose tables through Supabase's auto-generated REST API, enable Row Level Security there separately, because this server-side connection does not depend on RLS.
- `SUPABASE_URL` (the `https://<ref>.supabase.co` project URL) is intentionally not accepted as a database URL. Using it by mistake returns a clear `db_not_configured` message telling you to copy the Postgres connection string.
- On serverless, the `pg` pool is capped at 3 connections and uses the pooler; prepared statement names are not used, so PgBouncer transaction pooling on port 6543 works.

Migrations:

```bash
# with SUPABASE_DB_URL or DATABASE_URL in .env or the environment
npm run db:migrate
```

- Applies `db/migrations/*.sql` in filename order, tracks completed files in `schema_migrations`, and wraps the run in a transaction with a Postgres advisory lock so two concurrent runs cannot double-apply.
- Safe to re-run.
- Locally with PGlite, no command is needed: the dev server and tests apply migrations automatically.
- If the schema has not been applied to a Postgres database, `/api/health` still answers (it only runs `SELECT 1`), but auth and event routes return `500 internal_error` and log the underlying Postgres error. Run the migration before first use.

---

## 6. Deploying to Vercel

The repository is already configured for Vercel (`vercel.json`):

- `framework: null`, `installCommand: npm install` - static files are served as-is; no frontend build.
- One Node Function: `api/index.js` (`maxDuration: 15`, `memory: 512`). `api/_server/*` files start with `_`, so Vercel does not turn them into separate endpoints; they are bundled as dependencies. `api/index.js` requires `app.js`, which reads the env at request time.
- Rewrites send `/api` and `/api/:path*` to `/api/index`.
- Headers:
  - `/api/*`: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
  - everything else: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, and a strict CSP:
    `default-src 'self'; img-src 'self' data: https://images.pexels.com https://videos.pexels.com; media-src 'self' https://videos.pexels.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'`.
    `style-src` allows inline styles because the page sets CSS custom properties for motion and a few generated style attributes; scripts are external files only.
- `.vercelignore` keeps `tests/`, `db/`, `scripts/`, `node_modules/`, `.data/`, `.env*`, `*.rar`, `gather.html`, `BRIEF.md` and `design-system-output.txt` out of the upload.

### Step by step

1. **Create a Postgres database.** Any of these works: Supabase, Neon, Vercel Marketplace Postgres, or any Postgres 13+. Copy the **pooled** connection string (serverless functions open short-lived connections; the driver pool is capped at 3). For Supabase, follow [Using Supabase](#using-supabase) above so you use the pooler host rather than the IPv6-only direct host.
2. **Apply the schema.** From your machine with the production connection string set as `SUPABASE_DB_URL` or `DATABASE_URL` (locally in `.env` or inline):

   ```bash
   npm install
   npm run db:migrate
   ```

   Or paste `db/migrations/001_init.sql` into the provider's SQL editor. The SQL is idempotent (`CREATE TABLE IF NOT EXISTS`).
3. **Push the project to a Git provider and import it in Vercel** (or run `vercel` from the Vercel CLI with the project root as the directory). Keep the default root directory. Do not set a framework preset or build command.
4. **Add environment variables** in Vercel -> Project -> Settings -> Environment Variables (Production, and Preview if you use previews):

   | Name | Value |
   | --- | --- |
   | `SUPABASE_DB_URL` or `DATABASE_URL` | pooled Postgres connection string (for Supabase use the pooler URL) |
   | `RESEND_API_KEY` | Resend API key (secret) |
   | `EMAIL_FROM` | verified sender, e.g. `GATHER <hello@yourdomain>` |
   | `NOTIFY_EMAILS` | optional; defaults to the two cofounder Gmail inboxes |
   | `MODERATOR_EMAILS` | optional; comma-separated emails for moderators |
   | `SESSION_TTL_DAYS` | optional; default 30 |
   | `PGSSL`, `COOKIE_SECURE`, `RATE_LIMIT_SCALE` | optional; leave unset for automatic behaviour |

   Do not add `EMAIL_TRANSPORT=capture` in production unless you deliberately want to suppress real email. Do not add `PGLITE_DATA_DIR`; without a database URL the deployed API answers `503 db_not_configured` on purpose.
5. **Redeploy** after adding variables (Vercel only exposes new env vars to new deployments).
6. **Smoke-test the deployment:**
   - `GET https://<your-app>/api/health` -> `{"ok":true,"database":"postgres","databaseProvider":"supabase","email":"configured"}` (with a Supabase URL and all variables set). `databaseProvider` is `supabase` for Supabase hosts and `postgres` for other Postgres providers. `email` is `not_configured` when `RESEND_API_KEY` is missing; `database` is `postgres` when a Postgres URL is in use.
   - `GET https://<your-app>/api/events` -> `{"events":[],"stats":{"games":0,"players":0}}` on a fresh database.
   - Register an account in the browser, publish a game, check it appears in an incognito window, join it, edit it, cancel it.
   - Submitting the host form and confirming the message arrives in both inboxes and the `email_requests` row is `sent`.

Notes:

- Rate limiting is in-memory per serverless instance (`register` 20/h, `login` 30/15 min, `email-request` 12/10 min, `create-event` 40/h per user, multiplied by `RATE_LIMIT_SCALE`). It slows casual abuse but is **not** a global/distributed limiter; use Vercel Firewall / Upstash or similar if you need hard guarantees.
- Cold starts create a new `pg` pool per instance (max 3 connections). Always use a pooled connection string on serverless Postgres.
- Sessions are stored in Postgres, so logins survive deployments and work across instances.

---

## 7. API reference

Base: same origin, under `/api`. Bodies and responses are JSON (`Content-Type: application/json`, body limit 64 KB). Every API response sends `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

Errors always use the shape:

```json
{ "error": { "code": "validation", "message": "Please check the highlighted fields.", "fields": { "email": "invalid" } } }
```

`sessions` cookie: `gather_session` - `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=<SESSION_TTL_DAYS>`, `Secure` on HTTPS (or forced with `COOKIE_SECURE`). The raw token is random (256 bits); only its SHA-256 digest is stored. Each login/signup creates a new session; logout deletes it server-side and clears the cookie.

State-changing requests (`POST`, `PATCH`, `DELETE`) must:

- use `Content-Type: application/json` (else `415 unsupported_media_type`),
- pass the same-origin check: if an `Origin` header is present its host must equal the serving host (`Host` / `x-forwarded-host`), and `Sec-Fetch-Site` must be `same-origin`, `same-site` or `none` (else `403 bad_origin`).

| Method & path | Auth | Body / notes | Success | Main errors |
| --- | --- | --- | --- | --- |
| `GET /api/health` | none | - | `200 {ok:true, database:"postgres"|"pglite-local", databaseProvider:"supabase"|"postgres"|"pglite", email:"configured"|"capture"|"not_configured"}` | `503 db_not_configured` |
| `POST /api/auth/register` | none | `{name (2-60), email, password (8-200), role?: "member"|"host"}`. `role` defaults to `member`. `moderator` is rejected. An email in `MODERATOR_EMAILS` becomes moderator automatically. | `201 {user:{id,name,email,role,createdAt}}` + session cookie | `400 validation` (`fields`), `409 email_taken`, `429 rate_limited`, `403 bad_origin`, `415` |
| `POST /api/auth/login` | none | `{email, password}` (email is case-insensitive) | `200 {user}` + session cookie | `400 validation`, `401 invalid_credentials`, `429 rate_limited` |
| `POST /api/auth/logout` | optional | `{}` | `200 {ok:true}` + cookie cleared; session row deleted | `403`, `415` |
| `GET /api/auth/me` | optional | - | `200 {user}` or `{user:null}` | - |
| `GET /api/events` | optional | viewer-aware | `200 {events:[...], stats:{games, players}}`. `players` is the number of registered accounts; `games` is the number of published games. | `503` |
| `GET /api/events/:id` | optional | id must be a UUID | `200 {event}` | `404 event_not_found` |
| `POST /api/events` | required | `{sport (2-40), title (2-80), desc? (<=140), day (0-6), time (1-16), place (2-60), org (2-40), cap (2-200)}` | `201 {event}` | `401 auth_required`, `400 validation`, `409 limit_reached` (max 12 games per account), `429` |
| `PATCH /api/events/:id` | owner | Any subset of the create fields; merged with the stored row, then re-validated. | `200 {event}` | `401`, `403 not_owner`, `404 event_not_found`, `400 validation` |
| `DELETE /api/events/:id` | owner | - | `200 {ok:true, id}` | `401`, `403 not_owner`, `404 event_not_found` |
| `POST /api/events/:id/join` | required | `{seats: 1-12}` to join with friends, or `{waitlist:true}` to join the waitlist. Joining is refused for an owner on their own card in the UI (the API does not block it; games booked by everyone count towards the same capacity). | `200 {event}` | `401`, `404`, `409 not_enough_spots {available}`, `409 already_joined`, `409 already_waitlisted`, `400 validation` |
| `DELETE /api/events/:id/join` | required | Releases all seats or leaves the waitlist. | `200 {event}` | `401`, `404 event_not_found` |
| `POST /api/email-request` | optional | `{kind?: "host-guide", email, note? (<=500), lang?: "en"|"fr"|"ar", page? (<=300)}` | `200 {ok:true}` | `400 validation`, `429 rate_limited`, `503 email_not_configured`, `502 email_send_failed {reason}` |

Event object (as returned by the API and consumed by the frontend):

```json
{
  "id": "uuid", "sport": "Tennis", "sportKey": "tennis",
  "title": "Sunday doubles - finals night", "desc": "Bring a racket; balls provided.",
  "day": 6, "time": "17:30", "place": "Municipal courts, Msaken", "org": "Salma B",
  "cap": 6, "taken": 2, "waitlistCount": 0,
  "isMine": false, "mine": { "joinedSeats": 0, "waitlisted": false },
  "createdAt": "ISO", "updatedAt": "ISO"
}
```

- `taken` = sum of `seats` for `joined` rows; `waitlistCount` = number of waitlist rows.
- `isMine` is true only for the owner of the game; `mine` describes the signed-in viewer's booking (`joinedSeats` or `waitlisted`).
- Events are ordered by `day` then creation time. `day` is `0` = Monday ... `6` = Sunday (the card labels come from the dictionary).
- Join, waitlist and leave run in a transaction that locks the event row (`SELECT ... FOR UPDATE`), so concurrent requests cannot overbook a game.
- Other error codes you may see: `404 not_found` (unknown route), `405 method_not_allowed` (+ `Allow` header), `413 payload_too_large`, `400 invalid_json`, `503 db_not_configured`, `500 internal_error` (details only in server logs).
- `OPTIONS` on a known route answers `204` with `Allow`.

---

## 8. Accounts, roles and security notes

- **Registration** creates a `member` or `host` account. The "Moderator" role is disabled in the *Create account* tab of the dialog (it stays available in *Log in* for invited moderators), and the API rejects `role: "moderator"` from clients. Only emails in `MODERATOR_EMAILS` are promoted at registration time.
- **Passwords** are hashed with scrypt (`N=16384, r=8, p=1, keylen=64`, 16-byte random salt, `maxmem=64 MB`) and compared in constant time. Unknown emails still run a dummy scrypt verification so timing does not reveal whether an account exists. Passwords are never stored or logged in clear text, and `publicUser()` only returns `id`, `name`, `email`, `role`, `createdAt`.
- **Ownership:** only the account that created a game can edit or cancel it (`not_owner` otherwise). Each account can have at most 12 games.
- **No account or game data is kept in browser storage.** The only `localStorage` entries are `gather-lang` (language choice) and `gather-chats` (the clearly labelled demo chats). The session lives in the HttpOnly cookie and cannot be read by page scripts.
- **Demo chats are browser-local:** group and host chats are a UI demonstration. Their seeds, replies, and messages live only in this browser; the sheet labels them "Demo chat - messages stay in this browser." They are keyed by the game's database UUID and are pruned whenever their game is no longer on the board. Chat text is always inserted as plain text (`textContent`), never as HTML.
- **Frontend safety:** the CSP forbids inline and third-party scripts; there is no inline `<script>` in `index.html` (`assets/boot.js` is external and inlined as an external-style block in `gather.html`). All user-entered text (names, game fields, chat, notifications) is escaped or inserted with `textContent` before display.
- **Email HTML** is escaped; subjects and plain-text bodies include the requester address only after validation. Resend keys and database URLs are read only on the server (`api/_server/config.js`) and never included in responses; error messages shown to users are generic.
- **Secrets:** copy `.env.example` to `.env` locally (`.env` is git- and Vercel-ignored). Set production secrets only in the Vercel dashboard. `.env.example` contains no real credentials.
- **Rate limits** (per process/instance, in-memory): register 20/h per IP, login 30/15 min per IP, email request 12/10 min per IP, create game 40/h per user. Exceeding one returns `429 rate_limited` with `retryAfter` seconds.
- **Moderators** currently get the role and the moderator-specific copy in the account dialog; no extra moderation endpoints are exposed yet.

---

## 9. Frontend behaviour (what changed in Round 8)

- **Schedule comes from the server.** `GET /api/events` fills `#list`; there are no hard-coded games. Distinct states are shown in `#evState`: loading spinner, error with **Try again** (`#evRetry`), empty board ("No games on the board yet" + *Host the first game*), and empty filter ("No Running games yet" + *Show all sports*). Counters (`#evCount`, `#statGames`, `#statPlayers`) are live.
- **Auto-refresh:** the board refreshes silently every 20 seconds while the tab is visible, and immediately on `focus`, `visibilitychange` and `online`. Updated cards pulse briefly; removed games disappear; an open sheet re-renders or closes if its game is gone. Your own in-flight action is never overwritten mid-request.
- **Accounts dialog (`#loginModal`):** "Log in" / "Create account" tabs, role choice (Member / Host; Moderator disabled), inline field validation, a banner for wrong credentials / duplicate email / offline / rate limit, and a personalised "You're in, <first name>" done view with a link to *This week*. On short desktop windows the form column scrolls inside the card with a visible thin scrollbar, so the password field, submit button and fine print are never cropped; the close button and art panel stay put. After sign-in the header button becomes the user's avatar chip (initials + first name); pressing it opens the account dialog with a friendly summary, the role hint and a Log out button. Footer links open the dialog on the right role/mode (Host log in, Log in, Create account, Moderator log in).
- **Event cards:** title, description, organizer/place line, day badge, time, places bar, party-size **Join** menu ("Just me - 1 place" up to places left, max 12 shown), "You're in" / "On the waitlist" toggle behaviour, joined-seat pill ("You're in - N"), owner badge ("YOUR GAME"), **Edit** chip for owners, and the Details / Chat with host / Join event chat / Open event chat action links. Signed-out visitors who press Join are sent to the login dialog with an explanation.
- **Event sheet (`#evSheet`):** facts (Host, Where, Places, Your place), About this event, and a "Demo chat" note in chat modes. Owners additionally see a "You host this game" block with **Edit** and **Cancel game**; Cancel needs a second confirming tap within 4 seconds ("Tap again to cancel") and shows an inline error if the request fails. After a successful cancel the sheet closes, the card disappears, a bottom-centre toast (`#evFlash`) announces "Game cancelled. It has been removed from the board for everyone.", and the board refreshes. The sheet is a focus-trapped dialog with `Esc` to close; chat logs are `role="log"` live regions; language switches re-render it in place.
- **Organizer builder (`#evForm`):** publish a game in any sport (datalist suggestions plus custom names create extra filter chips), with client-side validation that mirrors the server. While signed out, a lock note explains you need an account and a submit attempt shows a banner with an inline **Log in** action (which opens the dialog on the Host role without losing your draft). When signed in as an owner, pressing **Edit** on a card fills the builder, switches the button to **Save changes**, reveals **Cancel edit**, scrolls to the builder and focuses the title. Saving updates the card and shows "Your Tennis game was updated. See it in This week" with a link back; failures (e.g. `limit_reached`, `not_owner`, `event_not_found`, network) show clear translated messages in `#orgMsg` and keep your input.
- **Host form (`#form`):** asks only for an email, posts to `/api/email-request`, and shows Sending / success / error states in `#thanks` (class `thanks is-pending` / `thanks` / `thanks err`). Errors are translated per cause: missing server config, provider failure, rate limit, offline. The button is always re-enabled after a failure.
- **Languages:** EN / FR / AR with `dir="rtl"` for Arabic. Round 8 strings (auth dialog, sheet owner tools, cancel toast, builder edit mode, errors) exist in all three dictionaries. User-generated content (game title, description, about text, chat bubbles) uses `dir="auto"` so Latin titles stay readable inside RTL layouts.
- **Motion and accessibility:** Round 6/7 3D motion layer plus the restored hero background: a decorative "GridMotion" wall of six tilted rows of photos (reused from the page's existing images) and copy tiles drifts behind the wordmark, shaded by a paper wash so the hero stays readable. The pointer adds a spotlight/parallax nudge, the loop pauses when the hero scrolls out of view, and tile labels follow EN / FR / AR with RTL alignment. It is `aria-hidden`, `pointer-events:none` and uses no game data. `prefers-reduced-motion` disables the intro film, reveals, parallax, tilt, the tile wall and animations (including the toast); touch devices skip hover-only effects; dialogs keep `inert` background, focus return, 44 px touch targets, visible focus rings, and `@media print` keeps content visible while hiding the tile wall.
- **Small extras:** footer link "Create account" (`data-open-mode="signup"`), Round 8 CSS lives in its own block in `assets/styles.css` before the responsive section; `.field .err` is the field-error rule (a bare `.err` rule is reserved for the host-form error state and toast).

Text and structure editing: `data-i18n="key"` / `data-i18n-attr="attr:key"` with matching entries in the `en`, `fr`, `ar` blocks of `assets/i18n.js`; colours, radii, shadows and fonts in the `:root` block of `assets/styles.css`; intro timing in `SHOT_LEN`, `MORPH_DUR`, `REVEAL_DUR` in `assets/app.js`. Display = Big Shoulders (Arabic: Kufi), body = Figtree (Arabic: Naskh Sans), all embedded in `assets/fonts.css`. Icons are inline SVG symbols in `index.html`.

### Static / offline preview

- Opening `index.html` or `gather.html` straight from disk (or any static host without the API) shows the site with an explicit error state: "The schedule did not load" + **Try again** in the weekly games area, and account actions report "We cannot reach the server. Check your connection and try again." Nothing pretends to work.
- `gather.html` is a self-contained snapshot for sharing the design offline (CSS, fonts, scripts and photos inlined). It is rebuilt from `index.html` + `assets/` after source changes; it is not the deployable app (Vercel ignores it).

---

## 10. What has been verified - and what has not

### Automated tests: 26 / 26 passing

`npm test` (or `node --test tests/`) uses an in-memory PGlite database, a local mock Resend HTTP server, and `NODE_ENV=production` for the unconfigured-email case. No network or external credentials are required. Covered:

- health check and email/database mode reporting;
- a fresh database starts with zero sample games;
- registration validation, scrypt hash storage, HttpOnly session cookie, duplicate emails regardless of case, self-serve moderator rejection;
- login failures/success, second account seeing the first account's shared data;
- login required for creating games, field validation, owner-only update/delete, shared listing;
- join with seats, waitlist, leave, seat safety (including concurrent joins), per-owner limit of 12 games;
- cross-site and non-JSON state-changing requests refused;
- email request in capture mode (both cofounders addressed, requester address in subject/text/HTML, stored row), signed-in request recording the account and escaping HTML, Resend transport (mock provider: URL, Bearer key, from/to/reply_to, provider rejection -> 502 without leaking the key), deployed runtime without key -> 503;
- logout destroys the session server-side; moderator role only via `MODERATOR_EMAILS`; unknown routes -> 404 JSON and wrong methods -> 405 JSON;
- Supabase/Postgres configuration: `SUPABASE_DB_URL` and the Vercel Supabase integration fallbacks (`POSTGRES_URL`, `POSTGRES_PRISMA_URL`) resolve in precedence order; Supabase pooler and direct hosts are detected without matching lookalikes; API/project URLs and malformed values are rejected without echoing secrets; TLS is selected for Supabase hosts unless explicitly disabled; `getDb` takes the `pg` path and reports `provider: "supabase"` without exposing the URL; local health reports `databaseProvider: "pglite"`.

### Browser checks performed locally (headless Chrome against `npm run dev`, PGlite, capture email)

These were exercised end-to-end on the running app and looked right in screenshots as well:

- Fresh account sees 0 cards, stats 0/0, empty-state copy; only `gather-lang` in `localStorage`; session cookie is HttpOnly (`document.cookie` is empty).
- Sign-up dialog validation, Host sign-up "Salma Ben Ali", done view and header chip; organizer builder validation; publishing "Sunday doubles at the club" (Tennis, cap 6); owner-only badge, Edit chip and Edit/Cancel in the sheet.
- Edit mode: cancel edit restores "Publish game" without changing the card; saving "Sunday doubles - finals night" updates the board and shows the success message with a link.
- Logout hides owner tools and returns the card to the visitor view; wrong password shows the inline error; a duplicate email (different letter case) is rejected with a field error and a single banner.
- Second account ("Amine Trabelsi"): sees Salma's game as a normal member card (no owner tools in card or sheet); Join menu lists 1-6 places; joining 2 seats shows "You're in - 2", 4 of 6 places left, the joined pill, the group-chat action and the stats update; leaving releases all seats ("You left the game..."); rejoining 6 fills the game ("Full, 6 playing").
- Third account ("Karim Ben Youssef") on the full game: button becomes "Join waitlist", one click puts him "On the waitlist"; the sheet shows "1 on the waitlist"; clicking again leaves the waitlist.
- Owner cancel flow: first tap only arms "Tap again to cancel" (nothing deleted, focus and card intact); the second tap closes the sheet, removes the card, shows the "Game cancelled. It has been removed from the board for everyone." toast, and updates stats to 0 games. Another signed-in account after reload sees the empty state (3 players, 0 games) and no leftover browser data.
- Live sync without reload: the 20-second poll picked up an owner's title edit after 17.0 s; a remote cancellation removed the card and closed the open sheet after 15.2 s. Demo chat in the event sheet worked (seeded welcome, sent message, auto-reply) and its `gather-chats` entry was pruned once the game was removed; the sheet was labelled "Demo chat - messages stay in this browser."
- Host email form: capture mode returned the success message and recorded the request; against an unreachable provider URL (`EMAIL_TIMEOUT_MS=1500`, fake key) the form showed "We could not send your request right now. Please try again in a moment." (the API answered 502 `email_send_failed`) and the button was re-enabled for a retry, which failed the same clear way.
- Static single-file `gather.html` opened via `file://`: error state + Try again, the retry fails again cleanly, and attempting to register offline shows "We cannot reach the server. Check your connection and try again." with the form re-enabled.
- Arabic RTL at 1440 px with three cards: `dir=rtl`, zero horizontal overflow, Arabic labels, Latin game titles readable via `dir=auto`, owner badge and Edit chip in Arabic.
- Login / create-account dialog at 1280 x 720, 1366 x 768 and 1440 x 900 in EN, FR and AR (RTL): the card never exceeds the viewport; when the form is taller than the card (e.g. create-account at 720-768 px high), the form column (`overflow-y: auto`) scrolls, focusing the submit button scrolls it fully into view, the bottom fine print is reachable, the close button stays fixed, and there is zero horizontal overflow.
- Mobile 390 x 844: anonymous board, join menu (fits the viewport, zero horizontal overflow), member details sheet and owner sheet (all inside the viewport, 44 px buttons, zero horizontal overflow), login and create-account dialog (scrollable, all fields, button and fine print reachable in EN/FR/AR, zero horizontal overflow).
- Reduced motion emulation: `prefers-reduced-motion: reduce` matched; cards visible with `animation: none`, `transition: 0s`, no transform, no canvas, intro skipped instantly; the hero tile wall is hidden and not built (no rows/tiles in the DOM, 0 animations), leaving the plain hero as before. In normal motion the hero wall built 6 rows / 144 tiles at 1440 x 1000 (90 tiles at 390 x 844), row transforms advanced each second, pointer spotlight lit tiles, the loop paused with the hero scrolled away and resumed on return, and the page had zero horizontal overflow; EN, AR RTL and mobile screenshots were checked. `gather.html` was also checked when opened via `file://`.
- Repository scans: `index.html`, `assets/*`, and `gather.html` contain none of the cofounder addresses, env variable names, cookie names, DB URLs or API-key patterns; no token- or connection-string-like values exist anywhere in the project.

### Not verified in this environment (needs real accounts/credentials)

- **Real Resend delivery** to `hamzachaieb30@gmail.com` and `addedahmed0@gmail.com` - no Resend key was available. Delivery was verified against a local mock Resend server and the failure path against an unreachable endpoint; the capture path stored the request.
- **Real Supabase / hosted Postgres connection** - no Supabase project or database URL was available, so an actual Supabase login, TLS handshake, pooler connection and `npm run db:migrate` against a hosted database have not been exercised. What was verified locally: URL resolution/precedence, Supabase pooler/direct host detection, clear invalid-URL handling, TLS selection, and all SQL semantics via PGlite (Postgres-compatible). Provide `SUPABASE_DB_URL` to test the live connection.
- **Actual Vercel deployment** - no Vercel account/CLI or deployment was used, so `vercel.json` rewrites, static/API routing, function bundling of `api/_server` and header application were not observed live.
- **Email deliverability** from the default `onboarding@resend.dev` sender to third-party inboxes (Resend requires a verified domain for that; see section 4).
- **Distributed rate limiting** - the limiter is per process; multi-instance behaviour on Vercel was not tested.

---

## 11. Photo credits

All photographs are from [Pexels](https://www.pexels.com) and used under the [Pexels License](https://www.pexels.com/license/) (free to use, attribution not required - listed here as a courtesy):

| File | Pexels photo ID |
| --- | --- |
| `bg-texture.jpg` | 12464170 |
| `hero-football.jpg` | 31533172 |
| `hero-padel.jpg` | 38413157 |
| `hero-basketball.jpg` | 5384612 |
| `hero-running.jpg` | 36717054 |
| `intro-soccer.jpg` | 38039938 |
| `login-art.jpg` | 8693795 |
| `sport-football.jpg` | 38024060 |
| `sport-padel.jpg` | 38223408 |
| `sport-running.jpg` | 18408902 |
| `sport-cycling.jpg` | 5807627 |
