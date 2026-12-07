# Motorhouse dealer sign-in and invoice register

A responsive dealer workspace backed by Express, PostgreSQL user records, and PostgreSQL-backed sessions. Neon PostgreSQL works with its standard connection string. The invoice register is account-scoped and supports creating, viewing, searching, filtering, editing, and deleting invoices.

## Requirements

- Node.js 20 or newer
- A Neon project and its pooled or direct PostgreSQL connection string

## Run locally

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to the connection string from Neon. Keep `?sslmode=require` in the URL. Set `SESSION_SECRET` to a random secret of at least 32 characters (for example: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
3. Start the server: `npm run dev` (or `npm start`).
4. Create a dealer account: `npm run create-user -- dealer@example.com`, then enter a password of at least 12 characters when prompted.
5. Open `http://localhost:3000` and sign in. Successful login opens the invoice register.

The server creates the `users` and `invoices` tables at startup. The session store creates its own `user_sessions` table. `db/schema.sql` contains the data schema for manual setup. There is deliberately no public registration route; create accounts from a trusted terminal after deployment.

## Invoice register fields

Each account's register stores category, description, quantity, optional quote reference, invoice period (`YYYY-MM`), amount, three-letter currency, fiscal year, quarter, invoice number, invoice date, due date, and a settled flag. Invoice numbers must be unique within an account. Quantities and amounts are positive and support up to two decimal places. An invoice's due date cannot precede its invoice date. Currency is stored per invoice; totals are not combined across currencies.

## API

Authentication:

- `POST /api/auth/login` — JSON `{ "email": "...", "password": "..." }`; establishes a server-side session.
- `GET /api/auth/me` — current signed-in user's email, or `401`.
- `POST /api/auth/logout` — destroys the current session.

Invoice endpoints (require a signed-in session and only expose that account's records):

- `GET /api/invoices` — list invoices.
- `POST /api/invoices` — create an invoice.
- `PUT /api/invoices/:id` — update an invoice.
- `DELETE /api/invoices/:id` — delete an invoice.

Passwords are hashed with bcrypt; login attempts are rate-limited; sessions use HTTP-only, `SameSite=Strict` cookies, secure automatically over HTTPS. Set `NODE_ENV=production` in deployment and set `TRUST_PROXY=1` only behind a trusted reverse proxy. Keep `.env` and credentials out of Git.

Password reset and organization SSO remain visual placeholders and are not implemented. Invoice amounts are recorded as entered and are not tax-calculated or converted between currencies.
