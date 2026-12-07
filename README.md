# Motorhouse dealer workspace

Express and Neon PostgreSQL app with session authentication, administrator-only account creation, email-based password resets, and an account-scoped invoice register.

## Setup

1. Install Node.js 20+ and run `npm install`.
2. Copy `.env.example` to `.env`; set the Neon `DATABASE_URL` and a random `SESSION_SECRET` of at least 32 characters. Do not commit credentials.
3. Set `ADMIN_EMAIL` to the initial admin's email, configure SMTP and `APP_BASE_URL` for password-reset mail.
4. Create the initial account with `npm run create-user -- admin@example.com`, matching `ADMIN_EMAIL`.
5. Run `npm run dev`, then sign in at `http://localhost:3000`.

The server initializes users, invoices, reset tokens, and session tables. The invoice register uses the supplied database fields: `invoice_number`, `customer_id`, `customer_name`, `invoice_date`, `due_date`, `invoice_period_start`, `invoice_period_end`, `fiscal_year`, integer `quarter`, `status`, `total_amount`, `quote_id`, `notes`, `url`, `created_at`, and `updated_at`. `id` is a serial integer primary key. `user_id` is an additional internal foreign key used to preserve per-account data isolation; existing rows in a supplied schema without ownership remain unassigned and are not exposed to users.

The previous app invoice design used different columns. On upgrade, the server renames that old table to `invoices_legacy_archive` and creates the requested schema. It does not guess customer IDs/names or silently discard old data; the archived data is retained for a deliberate migration.

## Invoice register

Visit `/invoices.html` after sign-in. Create, search, edit, and delete invoices. Status options are draft, sent, paid/settled, overdue, and cancelled. Fiscal year and quarter are optional. `total_amount` has no currency column in the requested structure, so the app does not infer a currency; note currency in `notes` if needed. Quote ID is an optional integer; URL must be http(s).

Invoices are isolated by signed-in account. API routes: `GET/POST /api/invoices`, `PUT/DELETE /api/invoices/:id`.

## User accounts and password reset

`/users.html` is restricted to the configured admin. Reset page: `/reset-password.html`. SMTP settings are required for reset emails. Tokens are hashed in storage, expire after one hour, are single-use, and reset requests are rate limited.

Auth routes: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`. Admin routes: `GET /api/admin/status`, `GET /api/admin/users`, `POST /api/admin/users`.

Cookies are HttpOnly and SameSite Strict; set `NODE_ENV=production` in production and use HTTPS. Configure `TRUST_PROXY=1` only behind a trusted reverse proxy.
