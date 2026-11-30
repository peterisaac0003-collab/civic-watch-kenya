require('dotenv').config();
const { db } = require('../src/db');

function main() {
  const days = Number(process.env.REPORT_RETENTION_DAYS);
  if (!Number.isInteger(days) || days < 30) {
    throw new Error('Set REPORT_RETENTION_DAYS to an approved whole-number retention period of at least 30 days. This command only reports counts; it never deletes data.');
  }
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const reports = db.prepare('SELECT COUNT(*) AS count FROM reports WHERE created_at < ?').get(`${cutoff} 00:00:00`).count;
  const evidence = db.prepare(`
    SELECT COUNT(*) AS count FROM evidence e JOIN reports r ON r.id = e.report_id
    WHERE r.created_at < ?
  `).get(`${cutoff} 00:00:00`).count;
  const requests = db.prepare('SELECT COUNT(*) AS count FROM privacy_requests WHERE created_at < ?').get(`${cutoff} 00:00:00`).count;
  console.log(`Retention review cutoff: ${cutoff}`);
  console.log(`Reports older than configured period: ${reports}`);
  console.log(`Evidence files attached to those reports: ${evidence}`);
  console.log(`Privacy requests older than configured period: ${requests}`);
  console.log('No records or files were deleted. Review legal holds, pending requests, and policy before any deletion.');
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
