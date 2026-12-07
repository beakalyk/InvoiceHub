const path = require('node:path');
require('dotenv').config();

const express = require('express');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const required = ['DATABASE_URL', 'SESSION_SECRET'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`${name} must be set in the environment.`);
}
if (process.env.SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET must contain at least 32 characters.');
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
const PgSessionStore = connectPgSimple(session);
const isProduction = process.env.NODE_ENV === 'production';

if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  }
}));
app.use(express.json({ limit: '10kb', type: 'application/json' }));
app.use(session({
  store: new PgSessionStore({ pool, createTableIfMissing: true }),
  name: 'motorhouse.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: 'auto',
    sameSite: 'strict',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' }
});

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 1 || password.length > 128) {
      return res.status(400).json({ error: 'Enter a valid email and password.' });
    }

    const result = await pool.query(
      'SELECT id, email, password_hash FROM users WHERE email = $1 LIMIT 1',
      [email]
    );
    const user = result.rows[0];
    const passwordMatches = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!passwordMatches) return res.status(401).json({ error: 'Email or password is incorrect.' });

    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.userId = user.id;
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.json({ user: { email: user.email } });
      });
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/auth/me', async (req, res, next) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not signed in.' });
  try {
    const result = await pool.query('SELECT email FROM users WHERE id = $1', [req.session.userId]);
    if (!result.rowCount) {
      return req.session.destroy(() => res.status(401).json({ error: 'Not signed in.' }));
    }
    res.json({ user: { email: result.rows[0].email } });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('motorhouse.sid', { httpOnly: true, sameSite: 'strict', secure: 'auto' });
    res.status(204).end();
  });
});

app.use(express.static(path.join(__dirname), { index: 'index.html', dotfiles: 'deny' }));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

const port = Number(process.env.PORT) || 3000;
async function start() {
  await pool.query(`CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  app.listen(port, () => console.log(`Motorhouse is listening on port ${port}`));
}

start().catch((error) => {
  console.error('Could not start Motorhouse. Check DATABASE_URL and Neon connectivity.', error.message);
  process.exit(1);
});
