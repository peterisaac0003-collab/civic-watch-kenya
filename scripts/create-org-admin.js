require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db } = require('../src/db');

async function main() {
  const organizationName = process.env.ORG_NAME?.trim();
  const name = process.env.ORG_ADMIN_NAME?.trim();
  const email = process.env.ORG_ADMIN_EMAIL?.trim();
  const password = process.env.ORG_ADMIN_PASSWORD;
  if (!organizationName || !name || !email || !password || password.length < 12) {
    throw new Error('Set ORG_NAME, ORG_ADMIN_NAME, ORG_ADMIN_EMAIL, and ORG_ADMIN_PASSWORD (at least 12 characters).');
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(email)) {
    throw new Error('A user with that email already exists.');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const create = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO organizations (name) VALUES (?)').run(organizationName);
    const organization = db.prepare('SELECT id FROM organizations WHERE name = ?').get(organizationName);
    const user = db.prepare('INSERT INTO users (organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
      .run(organization.id, name, email, passwordHash, 'org_admin');
    db.prepare(`INSERT INTO audit_logs (actor_id, organization_id, action, object_type, object_id)
      VALUES (?, ?, 'user.organization_admin_created', 'user', ?)`)
      .run(Number(user.lastInsertRowid), organization.id, String(user.lastInsertRowid));
    return organization.id;
  });
  const organizationId = create();
  console.log(`Created organization admin ${email} for organization ${organizationName} (ID ${organizationId}).`);
  console.log(`Set PUBLIC_REPORT_ORGANIZATION_ID=${organizationId} to route public reports to this organization.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.close());
