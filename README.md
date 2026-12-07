# Motorhouse dealer sign-in, invoice register, and account management

Responsive dealer workspace backed by Express and Neon PostgreSQL. Features session-based authentication, an account-scoped invoice register, administrator-only account creation, and email-based password reset.

## Requirements and setup

- Node.js 20 or newer
- Neon PostgreSQL connection string
- SMTP credentials for password-reset emails

1. Run `npm install`.
2. Copy `.env.example` to `.env`. Set `DATABASE_URL` to the Neon connection string with `sslmode=verify-full`, and set `SESSION_SECRET` to a random secret of at least 32 characters. Never commit or share `.env`.
3. Set `ADMIN_EMAIL` to the email address that will administer this workspace. Set `APP_BASE_URL` to the app's public origin (HTTPS in production).
4. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `MAIL_FROM` using your mail provider credentials for password reset. Port 465 uses implicit TLS; other configured ports use STARTTLS through Nodemailer.
5. Create the initial admin account from a trusted terminal: `npm run create-user -- admin@example.com`. The email must match `ADMIN_EMAIL`; enter a password of at least 12 characters.
6. Run `npm run dev` and open `http://localhost:3000`.

The server creates the users, invoices, password reset token, and PostgreSQL session tables as needed. `db/schema.sql` contains the data tables. For first-time user creation you can use the existing `npm run create-user -- person@example.com` command, then sign in as the configured admin and visit `/users.html` to manage dealer accounts. Admin account creation is not exposed to regular users.

## Account management and password reset

- `/users.html` is restricted server-side to the account matching `ADMIN_EMAIL`. The page supports listing accounts and creating a user with an initial password. Share initial passwords securely.
- `/reset-password.html` accepts reset requests by email when SMTP is configured. The response does not reveal whether an email belongs to an account. Reset tokens are random, stored only as SHA-256 hashes, expire after one hour, are rate-limited, and can be used once. Passwords are bcrypt-hashed and must be 12–128 characters.
- If SMTP or `APP_BASE_URL` is missing, password reset requests return a setup error; use the trusted CLI/admin route to help the user until email is configured.

## Invoice register

Each account's register stores category, description, quantity, optional quote reference, invoice period, amount, currency, fiscal year, quarter, invoice number, invoice date, due date, and settlement flag. Users can create, view, search, filter, edit, and delete their own invoices. Invoice numbers are unique per account; due date cannot precede invoice date. Amounts are not tax-calculated or converted between currencies.

## API

Auth: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`.

Admin (configured administrator session required): `GET /api/admin/status`, `GET /api/admin/users`, `POST /api/admin/users`.

Invoices (signed-in session required): `GET /api/invoices`, `POST /api/invoices`, `PUT /api/invoices/:id`, `DELETE /api/invoices/:id`.

Cookies are HTTP-only, SameSite Strict, and secure automatically over HTTPS. In production set `NODE_ENV=production`; set `TRUST_PROXY=1` only behind a trusted reverse proxy.
