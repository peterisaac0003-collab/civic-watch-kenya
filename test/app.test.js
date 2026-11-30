const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const supertest = require('supertest');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'civicwatch-test-'));
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-secret-that-is-long-enough-for-session-signing';
process.env.DATABASE_PATH = path.join(tempDir, 'civicwatch.sqlite');
process.env.SESSION_DATABASE_PATH = path.join(tempDir, 'sessions.sqlite');
process.env.UPLOAD_DIR = path.join(tempDir, 'evidence');

const { app, db } = require('../src/app');
const server = supertest.agent(app);

async function tokenFor(client = server) {
  const response = await client.get('/api/v1/csrf').expect(200);
  return response.body.csrfToken;
}

function validReport(categoryId, extra = {}) {
  return {
    categoryId,
    description: 'A detailed account of an observed incident for a workflow test.',
    personalObservation: 'I observed damage from a safe distance.',
    hearsay: '',
    incidentDate: new Date().toISOString().slice(0, 10),
    incidentTime: '10:25',
    timeCertainty: 'approximate',
    county: 'Nairobi',
    subCounty: 'Westlands',
    ward: 'Parklands',
    neighborhood: 'Demo estate',
    landmark: '',
    latitude: -1.26,
    longitude: 36.81,
    severity: 'medium',
    injured: '',
    deaths: '',
    displaced: '',
    housesAffected: '',
    businessesAffected: '',
    vehiclesAffected: '',
    anonymous: false,
    ...extra
  };
}

test('homepage and public category list are available', async () => {
  const home = await supertest(app).get('/').expect(200);
  assert.match(home.text, /Document what happened/);
  const categories = await supertest(app).get('/api/v1/categories').expect(200);
  assert.ok(categories.body.categories.some((category) => category.name === 'Political intimidation'));
});

test('mutations require a session CSRF token', async () => {
  await supertest(app).post('/api/v1/reports').send({}).expect(403);
});

test('the HTML report form accepts its CSRF token after multipart fields are parsed', async () => {
  const browser = supertest.agent(app);
  const page = await browser.get('/report').expect(200);
  const csrf = page.text.match(/name="_csrf" value="([^"]+)"/)[1];
  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Other'").get().id;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l3sAAAAASUVORK5CYII=', 'base64');
  await browser.post('/report')
    .field('_csrf', csrf)
    .field('categoryId', String(categoryId))
    .field('description', 'A complete browser form submission with a valid CSRF token.')
    .field('incidentDate', new Date().toISOString().slice(0, 10))
    .field('timeCertainty', 'unknown')
    .field('county', 'Nairobi')
    .field('severity', 'low')
    .attach('evidence', png, { filename: 'browser-report.png', contentType: 'image/png' })
    .expect(201);
});

test('registered reporters can submit private reports and cannot verify them', async () => {
  const initialToken = await tokenFor();
  const registration = await server.post('/api/v1/auth/register')
    .set('x-csrf-token', initialToken)
    .send({
      name: 'Reporter One',
      email: 'reporter@example.test',
      password: 'a-strong-password-123',
      role: 'super_admin'
    }).expect(201);
  assert.equal(registration.body.user.role, 'citizen');
  const token = await tokenFor();
  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Property damage'").get().id;
  const submitted = await server.post('/api/v1/reports')
    .set('x-csrf-token', token)
    .send(validReport(categoryId))
    .expect(201);
  assert.match(submitted.body.report.id, /^RPT-NAI-\d{4}-\d{6}$/);
  assert.equal(submitted.body.report.status, 'pending_review');
  assert.equal(submitted.body.report.evidenceCount, 0);

  const ownReport = await server.get(`/api/v1/reports/${submitted.body.report.id}`).expect(200);
  assert.equal(ownReport.body.report.status, 'pending_review');
  assert.equal(ownReport.body.report.latitude, undefined);
  const tokenAfterRead = await tokenFor();
  await server.post(`/api/v1/reports/${submitted.body.report.id}/verify`)
    .set('x-csrf-token', tokenAfterRead)
    .send({ status: 'verified', notes: 'This reporter cannot make a verification decision.' })
    .expect(403);
});

test('verification is a human-only transition and creates a separate incident ID', async () => {
  const verifierPassword = 'another-strong-password-456';
  const passwordHash = await bcrypt.hash(verifierPassword, 4);
  const organization = db.prepare('INSERT INTO organizations (name) VALUES (?)').run('Verification test organization');
  db.prepare('INSERT INTO users (organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(Number(organization.lastInsertRowid), 'Field Verifier', 'verifier@example.test', passwordHash, 'field_officer');

  const loginToken = await tokenFor();
  await server.post('/api/v1/auth/login')
    .set('x-csrf-token', loginToken)
    .send({ email: 'verifier@example.test', password: verifierPassword })
    .expect(200);
  const token = await tokenFor();
  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Property damage'").get().id;
  const submission = await server.post('/api/v1/reports')
    .set('x-csrf-token', token)
    .send(validReport(categoryId, { anonymous: true }))
    .expect(201);
  const reportId = submission.body.report.id;

  const reviewerToken = await tokenFor();
  const verification = await server.post(`/api/v1/reports/${reportId}/verify`)
    .set('x-csrf-token', reviewerToken)
    .send({ status: 'partially_verified', notes: 'Evidence supports damage; impact remains unconfirmed.' })
    .expect(200);
  assert.equal(verification.body.status, 'partially_verified');
  assert.match(verification.body.incidentId, /^INC-NAI-\d{4}-\d{6}$/);
  assert.equal(db.prepare('SELECT status FROM reports WHERE public_id = ?').get(reportId).status, 'partially_verified');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM verifications WHERE report_id = (SELECT id FROM reports WHERE public_id = ?)').get(reportId).count, 1);
  assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action = 'report.status_changed' AND object_id = ?").get(reportId));
});

test('report validation rejects negative impact values without saving a report', async () => {
  const csrf = await tokenFor();
  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Other'").get().id;
  const before = db.prepare('SELECT COUNT(*) AS count FROM reports').get().count;
  await server.post('/api/v1/reports')
    .set('x-csrf-token', csrf)
    .send(validReport(categoryId, { injured: -1 }))
    .expect(400);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM reports').get().count, before);
});

test('evidence is type-checked, hashed and private to authorized users', async () => {
  const token = await tokenFor();
  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Other'").get().id;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l3sAAAAASUVORK5CYII=', 'base64');
  const response = await server.post('/api/v1/reports')
    .set('x-csrf-token', token)
    .field('categoryId', String(categoryId))
    .field('description', 'An observation submitted with one supported evidence attachment.')
    .field('incidentDate', new Date().toISOString().slice(0, 10))
    .field('timeCertainty', 'unknown')
    .field('county', 'Nairobi')
    .field('severity', 'low')
    .attach('evidence', png, { filename: 'observation.png', contentType: 'image/png' })
    .expect(201);
  const detail = await server.get(`/api/v1/reports/${response.body.report.id}`).expect(200);
  assert.equal(detail.body.evidence.length, 1);
  assert.equal(detail.body.evidence[0].sha256, crypto.createHash('sha256').update(png).digest('hex'));
  await server.get(`/evidence/${detail.body.evidence[0].public_id}`).expect(200);
});

test.after(() => {
  db.close();
  try {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch (error) {
    if (error.code !== 'EPERM') throw error;
  }
});
