require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db } = require('../src/db');

async function main() {
  const name = process.env.ADMIN_NAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!name || !email || !password || password.length < 12) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD (at least 12 characters) in the environment.');
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
  if (existing) throw new Error('A user with that email already exists.');
  const result = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run(
    name, email, await bcrypt.hash(password, 12), 'super_admin'
  );
  db.prepare('INSERT INTO audit_logs (actor_id, action, object_type, object_id) VALUES (?, ?, ?, ?)')
    .run(Number(result.lastInsertRowid), 'user.admin_created', 'user', String(result.lastInsertRowid));
  console.log(`Created super administrator ${email}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
