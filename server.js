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

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateInvoice(body) {
  const invoice = {
    category: typeof body.category === 'string' ? body.category.trim() : '',
    description: typeof body.description === 'string' ? body.description.trim() : '',
    quantity: typeof body.quantity === 'string' || typeof body.quantity === 'number' ? String(body.quantity).trim() : '',
    quoteRef: typeof body.quoteRef === 'string' ? body.quoteRef.trim() : '',
    invoicePeriod: typeof body.invoicePeriod === 'string' ? body.invoicePeriod.trim() : '',
    amount: typeof body.amount === 'string' || typeof body.amount === 'number' ? String(body.amount).trim() : '',
    currency: typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : '',
    fiscalYear: Number(body.fiscalYear),
    quarter: typeof body.quarter === 'string' ? body.quarter.trim().toUpperCase() : '',
    invoiceNo: typeof body.invoiceNo === 'string' ? body.invoiceNo.trim() : '',
    invoiceDate: body.invoiceDate,
    dueDate: body.dueDate,
    settled: body.settled
  };
  const errors = [];
  if (!invoice.category || invoice.category.length > 80) errors.push('Category is required and must be 80 characters or fewer.');
  if (!invoice.description || invoice.description.length > 1000) errors.push('Description is required and must be 1,000 characters or fewer.');
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(invoice.quantity) || Number(invoice.quantity) <= 0) errors.push('Quantity must be greater than zero, with up to two decimal places.');
  if (invoice.quoteRef.length > 100) errors.push('Quote reference must be 100 characters or fewer.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(invoice.invoicePeriod)) errors.push('Invoice period must use YYYY-MM format.');
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(invoice.amount) || Number(invoice.amount) <= 0) errors.push('Amount must be greater than zero, with up to two decimal places.');
  if (!/^[A-Z]{3}$/.test(invoice.currency)) errors.push('Currency must be a three-letter code, such as USD.');
  if (!Number.isInteger(invoice.fiscalYear) || invoice.fiscalYear < 2000 || invoice.fiscalYear > 9999) errors.push('Enter a valid fiscal year.');
  if (!/^Q[1-4]$/.test(invoice.quarter)) errors.push('Select a fiscal quarter.');
  if (!invoice.invoiceNo || invoice.invoiceNo.length > 80) errors.push('Invoice number is required and must be 80 characters or fewer.');
  if (!isRealDate(invoice.invoiceDate) || !isRealDate(invoice.dueDate)) errors.push('Enter valid invoice and due dates.');
  if (isRealDate(invoice.invoiceDate) && isRealDate(invoice.dueDate) && invoice.dueDate < invoice.invoiceDate) errors.push('Due date cannot be earlier than the invoice date.');
  if (typeof invoice.settled !== 'boolean') errors.push('Settlement status must be true or false.');
  return { invoice, errors };
}

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 1 || password.length > 128) {
      return res.status(400).json({ error: 'Enter a valid email and password.' });
    }
    const result = await pool.query('SELECT id, email, password_hash FROM users WHERE email = $1 LIMIT 1', [email]);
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
    if (!result.rowCount) return req.session.destroy(() => res.status(401).json({ error: 'Not signed in.' }));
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

app.get('/api/invoices', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, category, description, quantity, quote_ref AS "quoteRef",
        invoice_period AS "invoicePeriod", amount, currency, fiscal_year AS "fiscalYear",
        quarter, invoice_no AS "invoiceNo", invoice_date AS "invoiceDate",
        due_date AS "dueDate", settled, created_at AS "createdAt", updated_at AS "updatedAt"
       FROM invoices WHERE user_id = $1 ORDER BY invoice_date DESC, id DESC`,
      [req.session.userId]
    );
    res.json({ invoices: result.rows });
  } catch (error) {
    next(error);
  }
});

app.post('/api/invoices', requireAuth, async (req, res, next) => {
  const { invoice, errors } = validateInvoice(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  try {
    const result = await pool.query(
      `INSERT INTO invoices
        (user_id, category, description, quantity, quote_ref, invoice_period, amount, currency,
         fiscal_year, quarter, invoice_no, invoice_date, due_date, settled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id`,
      [req.session.userId, invoice.category, invoice.description, invoice.quantity, invoice.quoteRef || null,
        invoice.invoicePeriod, invoice.amount, invoice.currency, invoice.fiscalYear, invoice.quarter,
        invoice.invoiceNo, invoice.invoiceDate, invoice.dueDate, invoice.settled]
    );
    res.status(201).json({ id: result.rows[0].id });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That invoice number is already in your register.' });
    next(error);
  }
});

app.put('/api/invoices/:id', requireAuth, async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id) || req.params.id === '0') return res.status(400).json({ error: 'Invalid invoice ID.' });
  const { invoice, errors } = validateInvoice(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  try {
    const result = await pool.query(
      `UPDATE invoices SET category=$1, description=$2, quantity=$3, quote_ref=$4,
        invoice_period=$5, amount=$6, currency=$7, fiscal_year=$8, quarter=$9,
        invoice_no=$10, invoice_date=$11, due_date=$12, settled=$13, updated_at=NOW()
       WHERE id=$14 AND user_id=$15 RETURNING id`,
      [invoice.category, invoice.description, invoice.quantity, invoice.quoteRef || null,
        invoice.invoicePeriod, invoice.amount, invoice.currency, invoice.fiscalYear, invoice.quarter,
        invoice.invoiceNo, invoice.invoiceDate, invoice.dueDate, invoice.settled, req.params.id, req.session.userId]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
    res.json({ id: result.rows[0].id });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That invoice number is already in your register.' });
    next(error);
  }
});

app.delete('/api/invoices/:id', requireAuth, async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id) || req.params.id === '0') return res.status(400).json({ error: 'Invalid invoice ID.' });
  try {
    const result = await pool.query('DELETE FROM invoices WHERE id=$1 AND user_id=$2 RETURNING id', [req.params.id, req.session.userId]);
    if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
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
  await pool.query(`CREATE TABLE IF NOT EXISTS invoices (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category VARCHAR(80) NOT NULL,
    description VARCHAR(1000) NOT NULL,
    quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
    quote_ref VARCHAR(100),
    invoice_period CHAR(7) NOT NULL,
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL,
    fiscal_year INTEGER NOT NULL,
    quarter CHAR(2) NOT NULL CHECK (quarter IN ('Q1','Q2','Q3','Q4')),
    invoice_no VARCHAR(80) NOT NULL,
    invoice_date DATE NOT NULL,
    due_date DATE NOT NULL,
    settled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, invoice_no),
    CHECK (due_date >= invoice_date)
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS invoices_user_date_idx ON invoices(user_id, invoice_date DESC)');
  app.listen(port, () => console.log(`Motorhouse is listening on port ${port}`));
}

start().catch((error) => {
  console.error('Could not start Motorhouse. Check DATABASE_URL and Neon connectivity.', error.message);
  process.exit(1);
});
