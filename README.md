# Motorhouse dealer sign-in

A responsive dealer login page backed by a small Express API, PostgreSQL user records, and PostgreSQL-backed sessions. Neon PostgreSQL is supported through its standard connection string.

## Requirements

- Node.js 20 or newer
- A Neon project and its pooled or direct PostgreSQL connection string

## Run locally

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to the connection string from Neon. Keep `?sslmode=require` in the URL. Set `SESSION_SECRET` to a random secret of at least 32 characters (for example, generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
3. Start the server: `npm run dev` (or `npm start`)
4. Create the first dealer account: `npm run create-user -- dealer@example.com`, then enter a password of at least 12 characters when prompted.
5. Open `http://localhost:3000`.

The server creates the `users` table on startup. The session store creates its own `user_sessions` table. `db/schema.sql` contains the user table definition for manual setup. There is deliberately no public registration route; create accounts from a trusted terminal after deployment.

## API

- `POST /api/auth/login` — JSON `{ "email": "...", "password": "..." }`; establishes a server-side session.
- `GET /api/auth/me` — returns the current signed-in user's email, or `401`.
- `POST /api/auth/logout` — destroys the current session.

Passwords are hashed with bcrypt; login attempts are rate-limited; session cookies are HTTP-only, `SameSite=Strict`, and secure automatically when served over HTTPS. Set `NODE_ENV=production` in deployment and set `TRUST_PROXY=1` only when the app is behind a trusted reverse proxy. Keep `.env` and all credentials out of Git.

Password reset and organization SSO are visual placeholders and are not implemented. The current app has no dealership dashboard yet.
