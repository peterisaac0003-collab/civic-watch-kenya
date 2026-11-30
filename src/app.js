require('dotenv').config();
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { db } = require('./db');
const {
  VERIFIER_ROLES,
  audit,
  canAccessReport,
  cleanupUploads,
  csrfProtection,
  csrfTokenMiddleware,
  requireAuth,
  requireRole,
  validateAndStoreUploads
} = require('./security');

const app = express();
const dataDir = path.resolve('./data');
const uploadDir = path.resolve(process.env.UPLOAD_DIR || './data/evidence');
const tempDir = path.join(dataDir, 'tmp');
const maxUploadBytes = Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 25) * 1024 * 1024;
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(tempDir, { recursive: true });

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be configured in production.');
}
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.use(helmet());
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use('/assets', express.static(path.join(__dirname, '..', 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true
}));
app.use(session({
  name: 'civicwatch.sid',
  secret: process.env.SESSION_SECRET || 'development-only-change-this-session-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 8
  }
}));
app.use(csrfTokenMiddleware);
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.csrfToken = req.session.csrfToken;
  next();
});

const upload = multer({
  dest: tempDir,
  limits: { fileSize: maxUploadBytes, files: 5 },
  fileFilter: (req, file, callback) => {
    const allowed = new Set([
      'image/jpeg', 'image/png', 'image/webp',
      'video/mp4', 'video/quicktime', 'application/pdf'
    ]);
    callback(allowed.has(file.mimetype) ? null : new Error('Unsupported evidence file type.'), allowed.has(file.mimetype));
  }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' }
});
const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many reports submitted. Please try again later.' }
});

const blankToUndefined = (schema) => z.preprocess((value) => {
  if (value === '' || value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? value : parsed;
}, schema.optional());

const reportSchema = z.object({
  categoryId: z.coerce.number().int().positive(),
  description: z.string().trim().min(20).max(10000),
  personalObservation: z.string().trim().max(10000).optional().default(''),
  hearsay: z.string().trim().max(10000).optional().default(''),
  incidentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value &&
      value <= new Date().toISOString().slice(0, 10);
  }, 'Enter a valid incident date that is not in the future.'),
  incidentTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().or(z.literal('')),
  timeCertainty: z.enum(['exact', 'approximate', 'unknown']),
  county: z.string().trim().min(2).max(100),
  subCounty: z.string().trim().max(100).optional().default(''),
  ward: z.string().trim().max(100).optional().default(''),
  neighborhood: z.string().trim().max(150).optional().default(''),
  landmark: z.string().trim().max(200).optional().default(''),
  latitude: blankToUndefined(z.number().min(-90).max(90)),
  longitude: blankToUndefined(z.number().min(-180).max(180)),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  injured: blankToUndefined(z.number().int().min(0)),
  deaths: blankToUndefined(z.number().int().min(0)),
  displaced: blankToUndefined(z.number().int().min(0)),
  housesAffected: blankToUndefined(z.number().int().min(0)),
  businessesAffected: blankToUndefined(z.number().int().min(0)),
  vehiclesAffected: blankToUndefined(z.number().int().min(0)),
  anonymous: z.preprocess((value) => value === true || value === 'true' || value === 'on', z.boolean()).default(false)
}).superRefine((value, context) => {
  if ((value.latitude === undefined) !== (value.longitude === undefined)) {
    context.addIssue({ code: 'custom', message: 'Enter both GPS coordinates or leave both blank.' });
  }
});

const userByEmail = db.prepare(`
  SELECT id, name, email, password_hash, role, organization_id
  FROM users WHERE email = ? COLLATE NOCASE
`);
const categoriesQuery = db.prepare('SELECT id, name FROM categories WHERE active = 1 ORDER BY name');

function countyCode(county) {
  const normalized = county.toLowerCase();
  if (normalized.includes('nairobi')) return 'NAI';
  return county.normalize('NFKD').replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'KEN';
}

function reportPublicId(id, county, incidentDate) {
  return `RPT-${countyCode(county)}-${incidentDate.slice(0, 4)}-${String(id).padStart(6, '0')}`;
}

function getReport(publicId) {
  return db.prepare(`
    SELECT r.*, c.name AS category, u.name AS reporter_name
    FROM reports r
    JOIN categories c ON c.id = r.category_id
    LEFT JOIN users u ON u.id = r.reporter_id
    WHERE r.public_id = ?
  `).get(publicId);
}

function reportSummary(report) {
  return {
    id: report.public_id,
    reporterReference: report.reporter_ref,
    category: report.category,
    description: report.description,
    incidentDate: report.incident_date,
    county: report.county,
    status: report.status,
    severity: report.severity,
    createdAt: report.created_at,
    evidenceCount: db.prepare('SELECT COUNT(*) AS count FROM evidence WHERE report_id = ?').get(report.id).count
  };
}

function dashboardData(user) {
  const reports = STAFF_ROLES.has(user.role)
    ? db.prepare(`
      SELECT r.public_id, r.reporter_ref, r.category_id, r.county, r.incident_date, r.status, r.severity, r.created_at,
             c.name AS category, COUNT(e.id) AS evidence_count
      FROM reports r
      JOIN categories c ON c.id = r.category_id
      LEFT JOIN evidence e ON e.report_id = r.id
      GROUP BY r.id ORDER BY r.created_at DESC LIMIT 50
    `).all()
    : db.prepare(`
      SELECT r.public_id, r.reporter_ref, r.category_id, r.county, r.incident_date, r.status, r.severity, r.created_at,
             c.name AS category, COUNT(e.id) AS evidence_count
      FROM reports r
      JOIN categories c ON c.id = r.category_id
      LEFT JOIN evidence e ON e.report_id = r.id
      WHERE r.reporter_id = ?
      GROUP BY r.id ORDER BY r.created_at DESC LIMIT 50
    `).all(user.id);
  const stats = STAFF_ROLES.has(user.role)
    ? db.prepare(`
      SELECT COUNT(*) AS total,
        SUM(status IN ('verified', 'partially_verified')) AS verified,
        SUM(status = 'pending_review') AS pending,
        SUM(status IN ('unverified', 'under_verification')) AS unverified,
        SUM(date(created_at) = date('now')) AS today,
        COALESCE(SUM(injured), 0) AS injured,
        COALESCE(SUM(deaths), 0) AS deaths,
        COALESCE(SUM(displaced), 0) AS displaced
      FROM reports
    `).get()
    : db.prepare(` 
      SELECT COUNT(*) AS total,
        SUM(status IN ('verified', 'partially_verified')) AS verified,
        SUM(status = 'pending_review') AS pending,
        SUM(status IN ('unverified', 'under_verification')) AS unverified,
        SUM(date(created_at) = date('now')) AS today,
        COALESCE(SUM(injured), 0) AS injured,
        COALESCE(SUM(deaths), 0) AS deaths,
        COALESCE(SUM(displaced), 0) AS displaced
      FROM reports WHERE reporter_id = ?
    `).get(user.id);
  return { reports, stats: Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, value || 0])) };
}

function createReportRecord(data, user, storedEvidence) {
  const create = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO reports (
        reporter_id, reporter_ref, anonymous, category_id, description,
        personal_observation, hearsay, incident_date, incident_time,
        time_certainty, county, sub_county, ward, neighborhood, landmark,
        latitude, longitude, severity, injured, deaths, displaced,
        houses_affected, businesses_affected, vehicles_affected
      ) VALUES (
        ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `).run(
      data.anonymous ? null : (user?.id || null),
      data.anonymous ? 1 : 0,
      data.categoryId,
      data.description,
      data.personalObservation || '',
      data.hearsay || '',
      data.incidentDate,
      data.incidentTime || null,
      data.timeCertainty,
      data.county,
      data.subCounty || '',
      data.ward || '',
      data.neighborhood || '',
      data.landmark || '',
      data.latitude ?? null,
      data.longitude ?? null,
      data.severity,
      data.injured ?? null,
      data.deaths ?? null,
      data.displaced ?? null,
      data.housesAffected ?? null,
      data.businessesAffected ?? null,
      data.vehiclesAffected ?? null
    );
    const id = Number(result.lastInsertRowid);
    const publicId = reportPublicId(id, data.county, data.incidentDate);
    db.prepare('UPDATE reports SET public_id = ?, reporter_ref = ? WHERE id = ?')
      .run(publicId, publicId, id);
    const addEvidence = db.prepare(`
      INSERT INTO evidence (public_id, report_id, uploaded_by, storage_name, original_name, media_type, size_bytes, sha256)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    storedEvidence.forEach((item) => {
      const evidenceId = addEvidence.run(
        `pending-${crypto.randomUUID()}`, id, data.anonymous ? null : (user?.id || null),
        item.storageName, item.originalName, item.mediaType, item.sizeBytes, item.sha256
      );
      db.prepare('UPDATE evidence SET public_id = ? WHERE id = ?')
        .run(`EVD-${countyCode(data.county)}-${data.incidentDate.slice(0, 4)}-${String(evidenceId.lastInsertRowid).padStart(6, '0')}`, evidenceId.lastInsertRowid);
    });
    audit(user?.id, 'report.created', 'report', publicId, {
      anonymous: Boolean(data.anonymous),
      evidenceCount: storedEvidence.length
    });
    return getReport(publicId);
  });
  return create();
}

async function submitReport(req, res, asJson) {
  let storedEvidence = [];
  try {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) {
      await cleanupUploads(req.files);
      const message = parsed.error.issues[0]?.message || 'Check the report details and try again.';
      if (asJson) return res.status(400).json({ error: message, details: parsed.error.issues });
      return res.status(400).render('report-form', {
        title: 'Report an incident',
        categories: categoriesQuery.all(),
        error: message
      });
    }
    const data = parsed.data;
    if (!req.session.user) data.anonymous = true;
    if (!db.prepare('SELECT 1 FROM categories WHERE id = ? AND active = 1').get(data.categoryId)) {
      await cleanupUploads(req.files);
      if (asJson) return res.status(400).json({ error: 'Choose a valid incident category.' });
      return res.status(400).render('report-form', {
        title: 'Report an incident',
        categories: categoriesQuery.all(),
        error: 'Choose a valid incident category.'
      });
    }
    storedEvidence = await validateAndStoreUploads(req.files, uploadDir, maxUploadBytes);
    const report = createReportRecord(data, req.session.user, storedEvidence);
    if (asJson) return res.status(201).json({ report: reportSummary(report) });
    return res.status(201).render('report-received', {
      title: 'Report received',
      reportId: report.public_id,
      anonymous: Boolean(report.anonymous)
    });
  } catch (error) {
    await cleanupUploads(req.files);
    await Promise.all(storedEvidence.map((item) =>
      fs.promises.rm(path.join(uploadDir, item.storageName), { force: true })));
    if (error.message.startsWith('Unsupported or oversized evidence file:')) {
      if (asJson) return res.status(400).json({ error: error.message });
      return res.status(400).render('report-form', {
        title: 'Report an incident',
        categories: categoriesQuery.all(),
        error: error.message
      });
    }
    throw error;
  }
}

function verificationAction(req, res, report) {
  const schema = z.object({
    status: z.enum(['under_verification', 'verified', 'partially_verified', 'unverified', 'rejected', 'duplicate']),
    notes: z.string().trim().min(10).max(5000)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A valid status and verification note of at least 10 characters are required.' });
  const { status, notes } = parsed.data;
  const apply = db.transaction(() => {
    let incidentId = report.incident_id;
    if (['verified', 'partially_verified'].includes(status) && !incidentId) {
      const inserted = db.prepare('INSERT INTO incidents (public_id, status) VALUES (?, ?)')
        .run('pending', status);
      incidentId = Number(inserted.lastInsertRowid);
      const incidentPublicId = `INC-${countyCode(report.county)}-${report.incident_date.slice(0, 4)}-${String(incidentId).padStart(6, '0')}`;
      db.prepare('UPDATE incidents SET public_id = ? WHERE id = ?').run(incidentPublicId, incidentId);
    }
    db.prepare('UPDATE reports SET status = ?, incident_id = COALESCE(?, incident_id) WHERE id = ?')
      .run(status, incidentId, report.id);
    db.prepare(`
      INSERT INTO verifications (report_id, reviewer_id, previous_status, new_status, notes)
      VALUES (?, ?, ?, ?, ?)
    `).run(report.id, req.session.user.id, report.status, status, notes);
    audit(req.session.user.id, 'report.status_changed', 'report', report.public_id, {
      from: report.status,
      to: status
    });
    return db.prepare('SELECT public_id FROM incidents WHERE id = ?').get(incidentId)?.public_id || null;
  });
  const incidentId = apply();
  if (req.is('application/x-www-form-urlencoded')) {
    req.session.notice = `Review decision saved: ${status.replaceAll('_', ' ')}.`;
    return res.redirect(`/review/${encodeURIComponent(report.public_id)}`);
  }
  return res.json({ ok: true, reportId: report.public_id, status, incidentId });
}

app.use(csrfProtection);

app.get('/', (req, res) => {
  const summary = db.prepare(`
    SELECT COUNT(*) AS reports,
      SUM(status IN ('verified', 'partially_verified')) AS verified,
      SUM(status = 'pending_review') AS pending
    FROM reports
  `).get();
  res.render('home', {
    title: 'CivicWatch Kenya',
    summary: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, value || 0]))
  });
});

app.get('/report', (req, res) => res.render('report-form', {
  title: 'Report an incident',
  categories: categoriesQuery.all(),
  error: null
}));
app.post('/report', reportLimiter, upload.array('evidence', 5), (req, res) => submitReport(req, res, false));

app.get('/register', (req, res) => res.render('register', { title: 'Create account', error: null }));
app.post('/register', authLimiter, async (req, res) => {  7 
  const parsed = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).render('register', {
    title: 'Create account',
    error: 'Enter a name, valid email, and password with at least 12 characters.'
  });
  const { name, email, password } = parsed.data;
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const inserted = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run(name, email, passwordHash, 'citizen');
    const user = { id: Number(inserted.lastInsertRowid), name, email, role: 'citizen' };
    req.session.regenerate((error) => {
      if (error) return res.status(500).render('error', { title: 'Account error', message: 'Your account was created, but your session could not be started. Please log in.' });
      req.session.user = user;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      audit(user.id, 'user.registered', 'user', user.id);
      res.redirect('/dashboard');
    });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).render('register', { title: 'Create account', error: 'An account with that email already exists.' });
    }
    throw error;
  }
});

app.get('/login', (req, res) => res.render('login', { title: 'Sign in', error: null }));
app.post('/login', authLimiter, async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = userByEmail.get(email);
  const valid = user && password.length <= 128 && await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).render('login', { title: 'Sign in', error: 'Email or password is incorrect.' });
  req.session.regenerate((error) => {
    if (error) return res.status(500).render('error', { title: 'Sign in error', message: 'Unable to start a secure session. Please try again.' });
    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      organizationId: user.organization_id
    };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    audit(user.id, 'user.login', 'user', user.id);
    res.redirect('/dashboard');
  });
});
app.post('/logout', (req, res, next) => {
  const actorId = req.session.user?.id;
  if (actorId) audit(actorId, 'user.logout', 'user', actorId);
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('civicwatch.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    res.redirect('/');
  });
});

app.get('/dashboard', requireAuth, (req, res) => {
  res.render('dashboard', {
    title: 'Dashboard',
    ...dashboardData(req.session.user),
    canReview: VERIFIER_ROLES.has(req.session.user.role)
  });
});

app.get('/review', requireRole(VERIFIER_ROLES), (req, res) => {
  const reports = db.prepare(`
    SELECT r.public_id, r.county, r.incident_date, r.status, r.severity, r.created_at,
      c.name AS category, COUNT(e.id) AS evidence_count
    FROM reports r JOIN categories c ON c.id = r.category_id
    LEFT JOIN evidence e ON e.report_id = r.id
    WHERE r.status IN ('pending_review', 'under_verification')
    GROUP BY r.id ORDER BY r.created_at ASC LIMIT 100
  `).all();
  res.render('review', { title: 'Verification queue', reports });
});

app.get('/review/:publicId', requireRole(VERIFIER_ROLES), (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report) return res.status(404).render('error', { title: 'Report not found', message: 'This report could not be found.' });
  const evidence = db.prepare('SELECT public_id, original_name, media_type, size_bytes FROM evidence WHERE report_id = ?').all(report.id);
  const verifications = db.prepare(`
    SELECT v.new_status, v.notes, v.created_at, u.name AS reviewer_name
    FROM verifications v JOIN users u ON u.id = v.reviewer_id
    WHERE v.report_id = ? ORDER BY v.created_at DESC
  `).all(report.id);
  const notice = req.session.notice;
  delete req.session.notice;
  res.render('review-detail', { title: report.public_id, report, evidence, verifications, notice });
});

app.post('/review/:publicId/verify', requireRole(VERIFIER_ROLES), (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  return verificationAction(req, res, report);
});

app.get('/evidence/:publicId', requireAuth, (req, res) => {
  const item = db.prepare(`
    SELECT e.*, r.public_id AS report_public_id, r.reporter_id
    FROM evidence e JOIN reports r ON r.id = e.report_id WHERE e.public_id = ?
  `).get(req.params.publicId);
  if (!item || !canAccessReport(req.session.user, item)) {
    return res.status(item ? 403 : 404).render('error', {
      title: item ? 'Access denied' : 'Evidence not found',
      message: item ? 'You are not authorized to view this evidence.' : 'This evidence item could not be found.'
    });
  }
  audit(req.session.user.id, 'evidence.downloaded', 'evidence', item.public_id);
  return res.download(path.join(uploadDir, item.storage_name), item.original_name);
});

app.get('/api/v1/csrf', (req, res) => res.json({ csrfToken: req.session.csrfToken }));
app.get('/api/v1/categories', (req, res) => res.json({ categories: categoriesQuery.all() }));
app.post('/api/v1/auth/register', authLimiter, async (req, res) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide a name, valid email, and password with at least 12 characters.' });
  const { name, email, password } = parsed.data;
  try {
    const result = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run(name, email, await bcrypt.hash(password, 12), 'citizen');
    const user = { id: Number(result.lastInsertRowid), name, email, role: 'citizen' };
    req.session.regenerate((error) => {
      if (error) return res.status(500).json({ error: 'Unable to start a secure session.' });
      req.session.user = user;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      audit(user.id, 'user.registered', 'user', user.id);
      return res.status(201).json({ user, csrfToken: req.session.csrfToken });
    });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'An account with that email already exists.' });
    throw error;
  }
});
app.post('/api/v1/auth/login', authLimiter, async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = userByEmail.get(email);
  if (!user || password.length > 128 || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  req.session.regenerate((error) => {
    if (error) return res.status(500).json({ error: 'Unable to start a secure session.' });
    req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role, organizationId: user.organization_id };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    audit(user.id, 'user.login', 'user', user.id);
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  });
});
app.post('/api/v1/auth/logout', requireAuth, (req, res, next) => {
  const actorId = req.session.user.id;
  audit(actorId, 'user.logout', 'user', actorId);
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('civicwatch.sid');
    res.status(204).end();
  });
});
app.get('/api/v1/me', requireAuth, (req, res) => {
  const { id, name, email, role } = req.session.user;
  res.json({ user: { id, name, email, role } });
});
app.post('/api/v1/reports', reportLimiter, upload.array('evidence', 5), (req, res) => submitReport(req, res, true));
app.get('/api/v1/reports', requireAuth, (req, res) => {
  const reports = dashboardData(req.session.user).reports;
  res.json({ reports });
});
app.get('/api/v1/reports/:publicId', requireAuth, (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  if (!canAccessReport(req.session.user, report)) return res.status(403).json({ error: 'You are not authorized to view this report.' });
  const evidence = db.prepare('SELECT public_id, original_name, media_type, size_bytes, sha256, created_at FROM evidence WHERE report_id = ?').all(report.id);
  const verifications = db.prepare('SELECT new_status, notes, created_at FROM verifications WHERE report_id = ? ORDER BY created_at DESC').all(report.id);
  res.json({ report: reportSummary(report), evidence, verifications });
});
app.get('/api/v1/dashboard/statistics', requireAuth, (req, res) => {
  const { stats } = dashboardData(req.session.user);
  res.json({ statistics: stats });
});
app.get('/api/v1/dashboard/map', requireAuth, (req, res) => {
  const markers = db.prepare(`
    SELECT public_id AS incidentId, county, neighborhood, incident_date, status, severity,
      round(latitude, 2) AS latitude, round(longitude, 2) AS longitude
    FROM reports
    WHERE status IN ('verified', 'partially_verified') AND latitude IS NOT NULL
    ORDER BY incident_date DESC LIMIT 500
  `).all();
  res.json({ markers });
});
app.post('/api/v1/reports/:publicId/verify', requireRole(VERIFIER_ROLES), (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  return verificationAction(req, res, report);
});
app.get('/api/v1/audit-logs', requireRole(new Set(['org_admin', 'super_admin'])), (req, res) => {
  const rows = db.prepare(`
    SELECT a.action, a.object_type, a.object_id, a.details, a.created_at, u.name AS actor_name
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 100
  `).all();
  res.json({ auditLogs: rows });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  res.status(404).render('error', { title: 'Page not found', message: 'The page you requested could not be found.' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error instanceof multer.MulterError ? 400 : 500;
  if (status === 500) console.error('Request failed:', error.message);
  const message = status === 400 ? error.message : 'Something went wrong. Please try again.';
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
  return res.status(status).render('error', { title: status === 400 ? 'Invalid request' : 'Server error', message });
});

const STAFF_ROLES = new Set(['field_officer', 'analyst', 'org_admin', 'super_admin']);
module.exports = { app, db };
