const path = require('node:path');
const crypto = require('node:crypto');
require('dotenv').config();

const express = require('express');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const { Pool } = require('pg');

for (const name of ['DATABASE_URL', 'SESSION_SECRET']) {
  if (!process.env[name]) throw new Error(`${name} must be set in the environment.`);
}
if (process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
const PgSessionStore = connectPgSimple(session);
const isProduction = process.env.NODE_ENV === 'production';
const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"],
  upgradeInsecureRequests: isProduction ? [] : null
} } }));
app.use(express.json({ limit: '10kb', type: 'application/json' }));
app.use(session({ store: new PgSessionStore({ pool, createTableIfMissing: true }), name: 'motorhouse.sid', secret: process.env.SESSION_SECRET,
  resave: false, saveUninitialized: false, cookie: { httpOnly: true, secure: 'auto', sameSite: 'strict', maxAge: 8 * 60 * 60 * 1000 } }));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' } });
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many password reset requests. Try again later.' } });
function requireAuth(req, res, next) { if (!req.session.userId) return res.status(401).json({ error: 'Please sign in to continue.' }); next(); }
async function requireAdmin(req, res, next) {
  if (!req.session.userId || !adminEmail) return res.status(403).json({ error: 'Administrator access is not available.' });
  try {
    const result = await pool.query('SELECT email FROM users WHERE id=$1', [req.session.userId]);
    if (!result.rowCount || result.rows[0].email.toLowerCase() !== adminEmail) return res.status(403).json({ error: 'Administrator access required.' });
    next();
  } catch (error) { next(error); }
}
const validEmail = (email) => typeof email === 'string' && email.length <= 254 && /^\S+@\S+\.\S+$/.test(email);
function realDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function validateInvoice(body) {
  const invoice = {
    invoice_number: typeof body.invoice_number === 'string' ? body.invoice_number.trim() : '',
    customer_id: typeof body.customer_id === 'string' ? body.customer_id.trim() : '',
    customer_name: typeof body.customer_name === 'string' ? body.customer_name.trim() : '',
    invoice_date: body.invoice_date,
    due_date: body.due_date,
    invoice_period_start: body.invoice_period_start,
    invoice_period_end: body.invoice_period_end,
    fiscal_year: body.fiscal_year === '' || body.fiscal_year == null ? null : Number(body.fiscal_year),
    quarter: body.quarter === '' || body.quarter == null ? null : Number(body.quarter),
    status: typeof body.status === 'string' ? body.status.trim().toLowerCase() : 'draft',
    total_amount: typeof body.total_amount === 'string' || typeof body.total_amount === 'number' ? String(body.total_amount).trim() : '',
    quote_id: body.quote_id === '' || body.quote_id == null ? null : Number(body.quote_id),
    notes: typeof body.notes === 'string' ? body.notes.trim() : null,
    url: typeof body.url === 'string' ? body.url.trim() : null
  };
  const errors = [];
  if (!invoice.invoice_number || invoice.invoice_number.length > 200) errors.push('Invoice number is required (maximum 200 characters).');
  if (!invoice.customer_id || invoice.customer_id.length > 200) errors.push('Customer ID is required (maximum 200 characters).');
  if (!invoice.customer_name || invoice.customer_name.length > 300) errors.push('Customer name is required (maximum 300 characters).');
  for (const field of ['invoice_date', 'due_date', 'invoice_period_start', 'invoice_period_end']) if (!realDate(invoice[field])) errors.push(`Enter a valid ${field.replaceAll('_', ' ')}.`);
  if (realDate(invoice.invoice_date) && realDate(invoice.due_date) && invoice.due_date < invoice.invoice_date) errors.push('Due date cannot be earlier than invoice date.');
  if (realDate(invoice.invoice_period_start) && realDate(invoice.invoice_period_end) && invoice.invoice_period_end < invoice.invoice_period_start) errors.push('Invoice period end cannot be earlier than its start.');
  if (invoice.fiscal_year !== null && (!Number.isInteger(invoice.fiscal_year) || invoice.fiscal_year < 2000 || invoice.fiscal_year > 9999)) errors.push('Fiscal year must be a year between 2000 and 9999.');
  if (invoice.quarter !== null && (!Number.isInteger(invoice.quarter) || invoice.quarter < 1 || invoice.quarter > 4)) errors.push('Quarter must be 1, 2, 3, or 4.');
  if (!['draft', 'sent', 'paid', 'overdue', 'cancelled'].includes(invoice.status)) errors.push('Status must be draft, sent, paid, overdue, or cancelled.');
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(invoice.total_amount)) errors.push('Total amount must be zero or more, with up to two decimal places.');
  if (invoice.quote_id !== null && (!Number.isSafeInteger(invoice.quote_id) || invoice.quote_id < 1 || invoice.quote_id > 2147483647)) errors.push('Quote ID must be a positive integer.');
  if (invoice.notes && invoice.notes.length > 10000) errors.push('Notes must be 10,000 characters or fewer.');
  if (invoice.url) {
    try { const url = new URL(invoice.url); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); }
    catch { errors.push('URL must be a valid http or https address.'); }
  }
  return { invoice, errors };
}
function mailTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !process.env.MAIL_FROM) return null;
  return nodemailer.createTransport({ host: SMTP_HOST, port: Number(SMTP_PORT), secure: Number(SMTP_PORT) === 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD } });
}

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!validEmail(email) || password.length < 1 || password.length > 128) return res.status(400).json({ error: 'Enter a valid email and password.' });
    const result = await pool.query('SELECT id,email,password_hash FROM users WHERE email=$1 LIMIT 1', [email]);
    const user = result.rows[0];
    if (!(user && await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.userId = user.id;
      req.session.save((saveError) => saveError ? next(saveError) : res.json({ user: { email: user.email } }));
    });
  } catch (error) { next(error); }
});
app.get('/api/auth/me', async (req, res, next) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not signed in.' });
  try {
    const result = await pool.query('SELECT email FROM users WHERE id=$1', [req.session.userId]);
    if (!result.rowCount) return req.session.destroy(() => res.status(401).json({ error: 'Not signed in.' }));
    res.json({ user: { email: result.rows[0].email, isAdmin: Boolean(adminEmail && result.rows[0].email.toLowerCase() === adminEmail) } });
  } catch (error) { next(error); }
});
app.post('/api/auth/logout', (req, res, next) => req.session.destroy((error) => {
  if (error) return next(error);
  res.clearCookie('motorhouse.sid', { httpOnly: true, sameSite: 'strict', secure: 'auto' }); res.status(204).end();
}));
app.post('/api/auth/forgot-password', resetLimiter, async (req, res, next) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!validEmail(email)) return res.json({ message: 'If that email belongs to an account, password reset instructions will be sent.' });
  const transport = mailTransport(); const baseUrl = process.env.APP_BASE_URL;
  if (!transport || !baseUrl) return res.status(503).json({ error: 'Password reset email is not configured. Please contact your administrator.' });
  try {
    const result = await pool.query('SELECT id,email FROM users WHERE email=$1 LIMIT 1', [email]);
    if (result.rowCount) {
      const token = crypto.randomBytes(32).toString('hex');
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      await pool.query("INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL '1 hour')", [result.rows[0].id, digest]);
      const link = `${baseUrl.replace(/\/$/, '')}/reset-password.html?token=${token}`;
      await transport.sendMail({ from: process.env.MAIL_FROM, to: result.rows[0].email, subject: 'Reset your Motorhouse password', text: `Reset your password within one hour: ${link}`, html: `<p>Reset your password within one hour:</p><p><a href="${link}">Reset password</a></p>` });
    }
    res.json({ message: 'If that email belongs to an account, password reset instructions will be sent.' });
  } catch (error) { next(error); }
});
app.post('/api/auth/reset-password', resetLimiter, async (req, res, next) => {
  const token = typeof req.body.token === 'string' ? req.body.token : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'This reset link is invalid or expired. Request a new one.' });
  if (password.length < 12 || password.length > 128) return res.status(400).json({ error: 'Password must be between 12 and 128 characters.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const digest = crypto.createHash('sha256').update(token).digest('hex');
    const found = await client.query('SELECT id,user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>NOW() FOR UPDATE', [digest]);
    if (!found.rowCount) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'This reset link is invalid or expired. Request a new one.' }); }
    await client.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(password, 12), found.rows[0].user_id]);
    await client.query('UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=$1 AND used_at IS NULL', [found.rows[0].user_id]);
    await client.query('COMMIT');
    res.json({ message: 'Password updated. You can now sign in with your new password.' });
  } catch (error) { await client.query('ROLLBACK'); next(error); }
  finally { client.release(); }
});
app.get('/api/admin/status', requireAdmin, (_req, res) => res.json({ enabled: true }));
app.get('/api/admin/users', requireAdmin, async (_req, res, next) => {
  try { const result = await pool.query('SELECT id,email,created_at AS "createdAt" FROM users ORDER BY created_at DESC LIMIT 200'); res.json({ users: result.rows }); }
  catch (error) { next(error); }
});
app.post('/api/admin/users', requireAdmin, async (req, res, next) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 12 || password.length > 128) return res.status(400).json({ error: 'Password must be between 12 and 128 characters.' });
  try {
    const result = await pool.query('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id,email,created_at AS "createdAt"', [email, await bcrypt.hash(password, 12)]);
    res.status(201).json({ user: result.rows[0] });
  } catch (error) { if (error.code === '23505') return res.status(409).json({ error: 'An account with that email already exists.' }); next(error); }
});

const invoiceSelect = `SELECT id,invoice_number,customer_id,customer_name,invoice_date,due_date,invoice_period_start,invoice_period_end,fiscal_year,quarter,status,total_amount,quote_id,notes,url,created_at,updated_at FROM invoices WHERE user_id=$1 ORDER BY invoice_date DESC,id DESC`;
app.get('/api/invoices', requireAuth, async (req, res, next) => {
  try { const result = await pool.query(invoiceSelect, [req.session.userId]); res.json({ invoices: result.rows }); }
  catch (error) { next(error); }
});
app.post('/api/invoices', requireAuth, async (req, res, next) => {
  const { invoice, errors } = validateInvoice(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  try {
    const result = await pool.query(`INSERT INTO invoices(user_id,invoice_number,customer_id,customer_name,invoice_date,due_date,invoice_period_start,invoice_period_end,fiscal_year,quarter,status,total_amount,quote_id,notes,url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [req.session.userId,invoice.invoice_number,invoice.customer_id,invoice.customer_name,invoice.invoice_date,invoice.due_date,invoice.invoice_period_start,invoice.invoice_period_end,invoice.fiscal_year,invoice.quarter,invoice.status,invoice.total_amount,invoice.quote_id,invoice.notes,invoice.url]);
    res.status(201).json({ id: result.rows[0].id });
  } catch (error) { next(error); }
});
app.put('/api/invoices/:id', requireAuth, async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id) || req.params.id === '0') return res.status(400).json({ error: 'Invalid invoice ID.' });
  const { invoice, errors } = validateInvoice(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  try {
    const result = await pool.query(`UPDATE invoices SET invoice_number=$1,customer_id=$2,customer_name=$3,invoice_date=$4,due_date=$5,invoice_period_start=$6,invoice_period_end=$7,fiscal_year=$8,quarter=$9,status=$10,total_amount=$11,quote_id=$12,notes=$13,url=$14,updated_at=NOW() WHERE id=$15 AND user_id=$16 RETURNING id`,
      [invoice.invoice_number,invoice.customer_id,invoice.customer_name,invoice.invoice_date,invoice.due_date,invoice.invoice_period_start,invoice.invoice_period_end,invoice.fiscal_year,invoice.quarter,invoice.status,invoice.total_amount,invoice.quote_id,invoice.notes,invoice.url,req.params.id,req.session.userId]);
    if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
    res.json({ id: result.rows[0].id });
  } catch (error) { next(error); }
});
app.delete('/api/invoices/:id', requireAuth, async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id) || req.params.id === '0') return res.status(400).json({ error: 'Invalid invoice ID.' });
  try {
    const result = await pool.query('DELETE FROM invoices WHERE id=$1 AND user_id=$2 RETURNING id', [req.params.id,req.session.userId]);
    if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.use(express.static(path.join(__dirname), { index: 'index.html', dotfiles: 'deny' }));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((error, _req, res, _next) => { console.error(error); if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' }); });

async function initializeSchema() {
  await pool.query(`CREATE TABLE IF NOT EXISTS users(id BIGSERIAL PRIMARY KEY,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const relation = await pool.query("SELECT to_regclass('public.invoices') AS relation");
  if (relation.rows[0].relation) {
    const columns = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='invoices'");
    const names = new Set(columns.rows.map((row) => row.column_name));
    if (names.has('invoice_no') && !names.has('invoice_number')) {
      const backup = await pool.query("SELECT to_regclass('public.invoices_legacy_archive') AS relation");
      if (backup.rows[0].relation) throw new Error('Legacy invoices exist and invoices_legacy_archive already exists. Back up or rename the legacy table before migration.');
      await pool.query('ALTER TABLE invoices RENAME TO invoices_legacy_archive');
      console.warn('Previous invoice table preserved as invoices_legacy_archive; add/migrate legacy data deliberately because its customer fields have no direct equivalents.');
    }
  }
  await pool.query(`CREATE TABLE IF NOT EXISTS invoices(
    id SERIAL PRIMARY KEY,
    invoice_number TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date DATE NOT NULL,
    invoice_period_start DATE NOT NULL DEFAULT CURRENT_DATE,
    invoice_period_end DATE NOT NULL DEFAULT CURRENT_DATE,
    fiscal_year INTEGER,
    quarter INTEGER,
    status TEXT NOT NULL DEFAULT 'draft',
    total_amount NUMERIC NOT NULL DEFAULT 0,
    quote_id INTEGER,
    notes TEXT,
    url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_id BIGINT REFERENCES users(id) ON DELETE CASCADE
  )`);
  // Keep the supplied invoice fields intact while adding ownership needed to isolate dealer accounts.
  await pool.query('ALTER TABLE invoices ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE CASCADE');
  await pool.query('CREATE INDEX IF NOT EXISTS invoices_user_date_idx ON invoices(user_id,invoice_date DESC)');
  await pool.query(`CREATE TABLE IF NOT EXISTS password_reset_tokens(id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash CHAR(64) NOT NULL UNIQUE,expires_at TIMESTAMPTZ NOT NULL,used_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
}
const port = Number(process.env.PORT) || 3000;
initializeSchema().then(() => app.listen(port, () => console.log(`Motorhouse is listening on port ${port}`)))
  .catch((error) => { console.error('Could not start Motorhouse. Check DATABASE_URL, schema, and Neon connectivity.', error.message); process.exit(1); });
