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

const { app, db, nairobiDateString } = require('../backend/app');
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
  for (const route of ['/report', '/register', '/login', '/admin/login', '/privacy']) {
    await supertest(app).get(route).expect(200);
  }
  await supertest(app).get('/not-a-real-page').expect(404);
});

test('incident date limits use the Kenya local calendar date', () => {
  assert.equal(nairobiDateString(new Date('2026-06-01T22:00:00.000Z')), '2026-06-02');
});

test('mutations require a session CSRF token', async () => {
  await supertest(app).post('/api/v1/reports').send({}).expect(403);
  await supertest(app).post('/preferences').send({ language: 'sw' }).expect(403);
});

test('malformed JSON is a client error and dynamic pages are not cached', async () => {
  const home = await supertest(app).get('/').expect(200);
  assert.equal(home.headers['cache-control'], 'no-store');
  await supertest(app).post('/api/v1/auth/login')
    .set('Content-Type', 'application/json')
    .send('{')
    .expect(400);
});

test('preferences only redirect to same-origin paths', async () => {
  const browser = supertest.agent(app);
  const page = await browser.get('/').expect(200);
  const csrf = page.text.match(/name="_csrf" value="([^"]+)"/)[1];
  await browser.post('/preferences')
    .type('form')
    .send({ _csrf: csrf, language: 'en', returnTo: '/' + '\\\\evil.example' })
    .expect(302)
    .expect('Location', '/');
});

test('Kiswahili preference is applied to the public homepage and incident form', async () => {
  const browser = supertest.agent(app);
  const initial = await browser.get('/').expect(200);
  assert.match(initial.text, /name="language" data-language-select/);
  const csrf = initial.text.match(/name="_csrf" value="([^"]+)"/)[1];
  await browser.post('/preferences')
    .type('form')
    .send({ _csrf: csrf, language: 'sw', returnTo: '/' })
    .expect(302)
    .expect('Location', '/');

  const home = await browser.get('/').expect(200);
  assert.match(home.text, /<html lang="sw"/);
  assert.match(home.text, /Ripoti tukio/);
  assert.doesNotMatch(home.text, /Report an incident/);

  const reportForm = await browser.get('/report').expect(200);
  assert.match(reportForm.text, /Andika ulichoshuhudia/);
  assert.match(reportForm.text, /Latitudo/);
  assert.match(reportForm.text, /Wasilisha kwa uhakiki/);
  assert.doesNotMatch(reportForm.text, /Submit for review/);

  const trackingPage = await browser.get('/track-report').expect(200);
  assert.match(trackingPage.text, /Fuatilia ripoti iliyowasilishwa bila jina/);
  assert.match(trackingPage.text, /Namba ya ripoti/);

  const registrationCsrf = await tokenFor(browser);
  await browser.post('/register')
    .type('form')
    .send({
      _csrf: registrationCsrf,
      name: 'Kiswahili Reporter',
      email: 'kiswahili-reporter@example.test',
      password: 'kiswahili-test-password-123',
      language: 'sw'
    })
    .expect(302)
    .expect('Location', '/dashboard');
  const dashboard = await browser.get('/dashboard').expect(200);
  assert.match(dashboard.text, /<html lang="sw"/);
  assert.match(dashboard.text, /Ripoti zangu/);
  assert.match(dashboard.text, /Ripoti mpya/);
  assert.doesNotMatch(dashboard.text, /My reports/);
});

test('unsupported evidence media types return a client error', async () => {
  const browser = supertest.agent(app);
  await browser.post('/api/v1/reports')
    .attach('evidence', Buffer.from('not an allowed evidence format'), {
      filename: 'notes.txt',
      contentType: 'text/plain'
    })
    .expect(400);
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
  await server.get('/dashboard').expect(200);
  await server.get('/settings').expect(200);
  await server.get('/privacy/requests').expect(200);
  await server.get('/privacy/request').expect(200);
  await server.get(`/reports/${submitted.body.report.id}`).expect(200);

  const ownReport = await server.get(`/api/v1/reports/${submitted.body.report.id}`).expect(200);
  assert.equal(ownReport.body.report.status, 'pending_review');
  assert.equal(ownReport.body.report.latitude, undefined);
  await server.get('/admin/reports/export.csv').expect(403);
  const tokenAfterRead = await tokenFor();
  await server.post(`/api/v1/reports/${submitted.body.report.id}/verify`)
    .set('x-csrf-token', tokenAfterRead)
    .send({ status: 'verified', notes: 'This reporter cannot make a verification decision.' })
    .expect(403);
});

test('anonymous reporters can privately check their report and later status with a tracking key', async () => {
  const reporter = supertest.agent(app);
  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Other'").get().id;
  const reportToken = await tokenFor(reporter);
  const submitted = await reporter.post('/api/v1/reports')
    .set('x-csrf-token', reportToken)
    .send(validReport(categoryId, { anonymous: true }))
    .expect(201);
  const reportId = submitted.body.report.id;
  const trackingToken = submitted.body.trackingToken;
  assert.match(trackingToken, /^[a-f\d]{64}$/);
  assert.equal(db.prepare('SELECT reporter_ref FROM reports WHERE public_id = ?').get(reportId).reporter_ref,
    crypto.createHash('sha256').update(trackingToken).digest('hex'));

  const adminPassword = 'superadmin-password-used-for-status-test';
  const adminHash = await bcrypt.hash(adminPassword, 4);
  db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('Status Review Admin', 'status-review-admin@example.test', adminHash, 'super_admin');
  const admin = supertest.agent(app);
  const adminToken = await tokenFor(admin);
  await admin.post('/api/v1/auth/login')
    .set('x-csrf-token', adminToken)
    .send({ email: 'status-review-admin@example.test', password: adminPassword })
    .expect(200);
  const verifyToken = await tokenFor(admin);
  await admin.post(`/api/v1/reports/${reportId}/verify`)
    .set('x-csrf-token', verifyToken)
    .send({ status: 'rejected', notes: 'The available material does not support this report.' })
    .expect(200);

  const lookupToken = await tokenFor(reporter);
  const statusPage = await reporter.post('/track-report')
    .type('form')
    .send({ _csrf: lookupToken, reportId, trackingToken })
    .expect(200);
  assert.match(statusPage.text, /YOUR SUBMISSION/);
  assert.match(statusPage.text, /rejected/);
  assert.match(statusPage.text, /A reviewer recorded an update/);
  assert.doesNotMatch(statusPage.text, /Decision rationale/);
  await reporter.post('/track-report')
    .type('form')
    .send({ _csrf: lookupToken, reportId, trackingToken: '0'.repeat(64) })
    .expect(404);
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
  await server.get('/admin/dashboard').expect(200);
  await server.get('/review').expect(200);
  await server.get(`/review/${reportId}`).expect(200);
  await server.get('/api/v1/dashboard/statistics').expect(200);
  await server.get('/api/v1/dashboard/map').expect(200);
});

test('organization staff pages, invitation acceptance, and status validation work', async () => {
  const password = 'org-admin-password-should-be-long';
  const passwordHash = await bcrypt.hash(password, 4);
  const organization = db.prepare('INSERT INTO organizations (name) VALUES (?)').run('Staff workflow organization');
  const admin = db.prepare(`INSERT INTO users (organization_id, name, email, password_hash, role)
    VALUES (?, ?, ?, ?, 'org_admin')`)
    .run(Number(organization.lastInsertRowid), 'Workflow Admin', 'workflow-admin@example.test', passwordHash);
  const browser = supertest.agent(app);
  const loginToken = await tokenFor(browser);
  await browser.post('/api/v1/auth/login')
    .set('x-csrf-token', loginToken)
    .send({ email: 'workflow-admin@example.test', password })
    .expect(200);
  await browser.get('/admin/dashboard').expect(200);
  await browser.get('/review').expect(200);
  await browser.get('/admin/privacy-requests').expect(200);

  const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Other'").get().id;
  const submitToken = await tokenFor(browser);
  const staffSubmitted = await browser.post('/api/v1/reports')
    .set('x-csrf-token', submitToken)
    .send(validReport(categoryId))
    .expect(201);
  const detailPage = await browser.get(`/review/${staffSubmitted.body.report.id}`).expect(200);
  assert.match(detailPage.text, /data-print-report/);
  const unviewedReport = await browser.post('/api/v1/reports')
    .set('x-csrf-token', await tokenFor(browser))
    .send(validReport(categoryId, { description: 'This report remains in scope but has not been opened for export.' }))
    .expect(201);
  const exportResponse = await browser.get('/admin/reports/export.csv').expect(200);
  assert.match(exportResponse.headers['content-disposition'], /civicwatch-viewed-reports\.csv/);
  assert.match(exportResponse.text, new RegExp(staffSubmitted.body.report.id));
  assert.doesNotMatch(exportResponse.text, new RegExp(unviewedReport.body.report.id));
  assert.match(exportResponse.text, /Review history/);

  const staffPage = await browser.get('/admin/staff').expect(200);
  const staffCsrf = staffPage.text.match(/name="_csrf" value="([^"]+)"/)[1];
  await browser.post('/admin/staff/invite')
    .type('form')
    .send({ _csrf: staffCsrf, name: 'Invited Officer', email: 'invited-officer@example.test', role: 'field_officer' })
    .expect(302);
  const invitationPage = await browser.get('/admin/staff').expect(200);
  const inviteToken = invitationPage.text.match(/\/staff\/invite\/([A-Za-z0-9_-]+)/)[1];
  const inviteeBrowser = supertest.agent(app);
  const acceptPage = await inviteeBrowser.get(`/staff/invite/${inviteToken}`).expect(200);
  const inviteCsrf = acceptPage.text.match(/name="_csrf" value="([^"]+)"/)[1];
  await inviteeBrowser.post(`/staff/invite/${inviteToken}`)
    .type('form')
    .send({ _csrf: inviteCsrf, password: 'invited-officer-password-long', confirmPassword: 'invited-officer-password-long' })
    .expect(302);

  const invitee = db.prepare('SELECT id, is_active FROM users WHERE email = ?').get('invited-officer@example.test');
  const acceptanceAudit = db.prepare(`SELECT actor_id, details FROM audit_logs
    WHERE action = 'staff.invitation_accepted' AND object_id = ?`).get(String(invitee.id));
  assert.equal(acceptanceAudit.actor_id, invitee.id);
  assert.equal(JSON.parse(acceptanceAudit.details).invitedBy, Number(admin.lastInsertRowid));

  const statusCsrf = await tokenFor(browser);
  await browser.post(`/admin/staff/${invitee.id}/status`)
    .type('form')
    .send({ _csrf: statusCsrf, active: 'invalid' })
    .expect(400);
  assert.equal(db.prepare('SELECT is_active FROM users WHERE id = ?').get(invitee.id).is_active, 1);
  await browser.post(`/admin/staff/${invitee.id}/status`)
    .type('form')
    .send({ _csrf: statusCsrf, active: 'false' })
    .expect(302);
  assert.equal(db.prepare('SELECT is_active FROM users WHERE id = ?').get(invitee.id).is_active, 0);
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
