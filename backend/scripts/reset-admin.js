require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { audit } = require('../../security/security');

function readHidden(prompt) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('Run this command in an interactive terminal so the new password stays hidden.');
  }

  return new Promise((resolve, reject) => {
    let secret = '';
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();

    const finish = (error) => {
      input.removeListener('data', onData);
      input.setRawMode(false);
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(secret);
    };

    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === '\u0003') return finish(new Error('Password reset cancelled.'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') {
          secret = Array.from(secret).slice(0, -1).join('');
        } else if (character >= ' ' && character !== '\u007f') {
          secret += character;
        }
      }
    };

    input.on('data', onData);
  });
}

async function main() {
  const email = process.argv[2]?.trim();
  if (!email) throw new Error('Usage: npm run reset-admin -- admin@example.org');

  const admin = db.prepare(`
    SELECT id, email FROM users
    WHERE email = ? COLLATE NOCASE AND role = 'super_admin' AND is_active = 1
  `).get(email);
  if (!admin) throw new Error('No active super-admin account matches that email.');

  const password = await readHidden('New password (12–128 characters): ');
  if (password.length < 12 || password.length > 128) {
    throw new Error('The new password must contain 12 to 128 characters.');
  }
  const confirmation = await readHidden('Confirm new password: ');
  if (password !== confirmation) throw new Error('Passwords do not match. Nothing was changed.');

  const hash = await bcrypt.hash(password, 12);
  const reset = db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND role = ? AND is_active = 1')
      .run(hash, admin.id, 'super_admin');
    audit(admin.id, 'user.admin_password_reset', 'user', admin.id, { method: 'local-cli' });
  });
  reset();
  console.log(`Password reset for ${admin.email}. Sign in at http://localhost:3000/admin/login.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.close());
