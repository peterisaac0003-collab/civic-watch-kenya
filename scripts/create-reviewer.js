require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db } = require('../src/db');

async function main() {
  const organizationName = process.env.ORG_NAME?.trim();
  const name = process.env.STAFF_NAME?.trim();
  const email = process.env.STAFF_EMAIL?.trim();
  const password = process.env.STAFF_PASSWORD;
  const role = process.env.STAFF_ROLE || 'field_officer';
  if (!organizationName || !name || !email || !password || password.length < 12 || !['field_officer', 'analyst'].includes(role)) {
    throw new Error('Set ORG_NAME, STAFF_NAME, STAFF_EMAIL, STAFF_PASSWORD (at least 12 characters), and STAFF_ROLE (field_officer or analyst).');
  }
  const organization = db.prepare('SELECT id FROM organizations WHERE name = ?').get(organizationName);
  if (!organization) throw new Error('Organization not found. Create its administrator first.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(email)) throw new Error('A user with that email already exists.');
  const user = db.prepare('INSERT INTO users (organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(organization.id, name, email, await bcrypt.hash(password, 12), role);
  db.prepare(`INSERT INTO audit_logs (actor_id, organization_id, action, object_type, object_id)
    VALUES (?, ?, 'user.reviewer_created', 'user', ?)`)
    .run(Number(user.lastInsertRowid), organization.id, String(user.lastInsertRowid));
  console.log(`Created ${role} ${email} for ${organizationName}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.close());
