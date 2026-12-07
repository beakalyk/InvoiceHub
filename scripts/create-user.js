const path = require('node:path');
require('dotenv').config();

const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
    console.error('Usage: npm run create-user -- dealer@example.com');
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');

  const terminal = readline.createInterface({ input: stdin, output: stdout });
  let password;
  try {
    password = await terminal.question('New password (minimum 12 characters): ');
  } finally {
    terminal.close();
  }
  if (password.length < 12 || password.length > 128) {
    console.error('Password must be between 12 and 128 characters.');
    process.exitCode = 1;
    return;
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const hash = await bcrypt.hash(password, 12);
    await pool.query('INSERT INTO users (email, password_hash) VALUES ($1, $2)', [email, hash]);
    console.log(`Created dealer account for ${email}`);
  } catch (error) {
    if (error.code === '23505') {
      console.error('An account with that email already exists.');
      process.exitCode = 1;
    } else {
      throw error;
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || 'Could not create account.');
  process.exitCode = 1;
});
