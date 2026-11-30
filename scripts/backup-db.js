require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('../src/db');

async function main() {
  const backupDir = path.resolve(process.env.BACKUP_DIR || './backups');
  const dataDir = path.resolve(process.env.DURABLE_DATA_DIR || './data');
  const relative = path.relative(dataDir, backupDir);
  if (process.env.NODE_ENV === 'production' && (relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)))) {
    throw new Error('BACKUP_DIR must be outside DURABLE_DATA_DIR so it can be copied to separate storage.');
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const date = new Date().toISOString().replaceAll(':', '-');
  const destination = path.join(backupDir, `civicwatch-${date}.sqlite`);
  await db.backup(destination);
  const check = new (require('better-sqlite3'))(destination, { readonly: true });
  const integrity = check.pragma('integrity_check', { simple: true });
  check.close();
  if (integrity !== 'ok') {
    fs.rmSync(destination, { force: true });
    throw new Error('Backup integrity check failed; the backup was removed.');
  }
  console.log(`Database backup created and checked: ${destination}`);
  console.log('Copy this backup to a separate, access-controlled location.');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.close());
