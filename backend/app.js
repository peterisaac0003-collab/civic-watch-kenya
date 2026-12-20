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
const { translate } = require('./i18n');
const {
  ADMIN_ROLES,
  VERIFIER_ROLES,
  STAFF_ROLES,
  SQLiteSessionStore,
  audit,
  canAccessReport,
  cleanupUploads,
  csrfProtection,
  csrfTokenMiddleware,
  requireAuth,
  requireRole,
  validateAndStoreUploads
} = require('../security/security');

const app = express();
const dataDir = path.resolve(process.env.DURABLE_DATA_DIR || './data');
const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(dataDir, 'evidence'));
const tempDir = path.join(dataDir, 'tmp');
const maxUploadBytes = Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 25) * 1024 * 1024;
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(tempDir, { recursive: true });

if (process.env.NODE_ENV === 'production' && (
  !process.env.SESSION_SECRET ||
  process.env.SESSION_SECRET.length < 32 ||
  process.env.SESSION_SECRET === 'replace-with-a-long-random-value'
)) {
  throw new Error('Set a unique SESSION_SECRET with at least 32 characters in production.');
}
function isWithinDirectory(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
if (process.env.NODE_ENV === 'production') {
  if (!isWithinDirectory(dataDir, uploadDir)) throw new Error('UPLOAD_DIR must be inside DURABLE_DATA_DIR in production.');
  if (process.env.EVIDENCE_SCANNER !== 'clamscan') throw new Error('Set EVIDENCE_SCANNER=clamscan and install ClamAV before accepting uploads in production.');
}
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

const allowedHosts = new Set((process.env.ALLOWED_HOSTS || '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean));
if (process.env.NODE_ENV === 'production' && !allowedHosts.size) {
  throw new Error('ALLOWED_HOSTS must list the public hostnames in production.');
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'frontend', 'views'));
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'script-src': ["'self'", 'https://cdn.jsdelivr.net'],
      'style-src': ["'self'", 'https://cdn.jsdelivr.net', "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'https://tile.openstreetmap.org'],
      'connect-src': ["'self'"]
    }
  }
}));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use('/assets', express.static(path.join(__dirname, '..', 'frontend', 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true
}));
app.use(session({
  ...(process.env.NODE_ENV === 'production' ? { store: new SQLiteSessionStore(db) } : {}),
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
  if (allowedHosts.size && !allowedHosts.has(req.hostname.toLowerCase())) {
    return res.status(400).send('This host is not allowed.');
  }
  res.locals.user = req.session.user || null;
  res.locals.csrfToken = req.session.csrfToken;
  const preferences = req.session.user
    ? db.prepare('SELECT is_active, email_notifications, preferred_language, data_saver FROM users WHERE id = ?').get(req.session.user.id)
    : null;
  if (req.session.user && (!preferences || !preferences.is_active)) {
    req.session.destroy(() => {});
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Your account is inactive.' });
    return res.redirect(req.path.startsWith('/admin') || req.path.startsWith('/review') ? '/admin/login' : '/login');
  }
  if (req.session.user && preferences) {
    req.session.user.language = preferences.preferred_language;
    req.session.user.dataSaver = Boolean(preferences.data_saver);
  }
  res.locals.language = preferences?.preferred_language || req.session.language || 'en';
  res.locals.dataSaver = preferences ? Boolean(preferences.data_saver) : Boolean(req.session.dataSaver);
  res.locals.t = (text) => translate(res.locals.language, text);
  res.locals.currentPath = req.originalUrl;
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
    if (!allowed.has(file.mimetype)) {
      const error = new Error('Unsupported evidence file type.');
      error.status = 400;
      return callback(error);
    }
    return callback(null, true);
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
const reportLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Too many lookup attempts. Please wait before trying again.'
});
const privacyRequestLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many privacy requests submitted. Please try again later.' }
});

function nairobiDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts
    .filter((part) => ['year', 'month', 'day'].includes(part.type))
    .map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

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
      value <= nairobiDateString();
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
  SELECT id, name, email, password_hash, role, organization_id, is_active, preferred_language, data_saver
  FROM users WHERE email = ? COLLATE NOCASE
`);
const categoriesQuery = db.prepare('SELECT id, name FROM categories WHERE active = 1 ORDER BY name');
if (process.env.PUBLIC_REPORT_ORGANIZATION_ID) {
  const publicOrganizationId = Number(process.env.PUBLIC_REPORT_ORGANIZATION_ID);
  if (!Number.isSafeInteger(publicOrganizationId) || !db.prepare('SELECT 1 FROM organizations WHERE id = ?').get(publicOrganizationId)) {
    throw new Error('PUBLIC_REPORT_ORGANIZATION_ID must reference an existing organization.');
  }
}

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

function reportScope(user, alias = 'r') {
  if (user.role === 'super_admin') return { sql: '1 = 1', params: [] };
  if (STAFF_ROLES.has(user.role) && user.organizationId) {
    return { sql: `${alias}.organization_id = ?`, params: [user.organizationId] };
  }
  return { sql: `${alias}.reporter_id = ?`, params: [user.id] };
}

function canWorkOnReport(user, report) {
  if (!canAccessReport(user, report)) return false;
  if (!report.assigned_reviewer_id || report.assigned_reviewer_id === user.id) return true;
  return user.role === 'super_admin' || user.role === 'org_admin';
}

const violenceCategories = new Set(['Physical assault', 'Fighting', 'Mob violence', 'Armed attack']);
function requiresSecondReview(report) {
  return ['high', 'critical'].includes(report.severity) || violenceCategories.has(report.category);
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function portalDashboardPath(user) {
  return user?.role === 'citizen' ? '/dashboard' : '/admin/dashboard';
}

function safeReturnTo(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  try {
    const base = 'https://civicwatch.invalid';
    const target = new URL(value, base);
    if (target.origin !== base) return '/';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '/';
  }
}

function loginPage(res, portal, error = null, status = 200) {
  return res.status(status).render('login', {
    title: portal === 'admin' ? 'Staff and admin sign in' : 'Reporter sign in',
    portal,
    error
  });
}

async function authenticatePortal(req, res, portal) {
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = userByEmail.get(email);
  const validPassword = user && user.is_active && password.length <= 128 && await bcrypt.compare(password, user.password_hash);
  const allowed = portal === 'admin'
    ? user && STAFF_ROLES.has(user.role)
    : user?.role === 'citizen';
  if (!validPassword || !allowed) {
    return loginPage(res, portal, 'Email or password is incorrect for this sign-in portal.', 401);
  }
  req.session.regenerate((error) => {
    if (error) return res.status(500).render('error', { title: 'Sign in error', message: 'Unable to start a secure session. Please try again.' });
    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      organizationId: user.organization_id,
      language: user.preferred_language,
      dataSaver: Boolean(user.data_saver)
    };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    audit(user.id, 'user.login', 'user', user.id, { portal });
    res.redirect(portalDashboardPath(req.session.user));
  });
}

function reportSummary(report) {
  return {
    id: report.public_id,
    reporterReference: report.public_id,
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

function csvValue(value) {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  if (/^\s*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

async function sendEmail(to, subject, text) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [to],
      subject,
      text
    }),
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) throw new Error(`Status email delivery failed with HTTP ${response.status}`);
  return true;
}

async function sendReporterStatusEmail(recipient, reportId, status, language) {
  const swahili = language === 'sw';
  const readableStatus = status.replaceAll('_', ' ');
  return sendEmail(
    recipient.email,
    swahili ? `Taarifa ya ripoti ${reportId}` : `Update for report ${reportId}`,
    swahili
      ? `Hali ya ripoti yako ${reportId} imebadilika kuwa: ${readableStatus}. Ingia kwenye akaunti yako ya CivicWatch ili kuona ujumbe wa mkaguzi. Ujumbe huu hauna maelezo ya tukio.`
      : `The status of your report ${reportId} is now: ${readableStatus}. Sign in to CivicWatch to view the reviewer's message. This email does not include incident details.`
  );
}

function dashboardData(user) {
  const scope = reportScope(user);
  const reports = db.prepare(`
      SELECT r.public_id, r.reporter_ref, r.category_id, r.county, r.incident_date, r.status, r.severity, r.created_at,
             c.name AS category, COUNT(e.id) AS evidence_count, assignee.name AS assigned_reviewer
      FROM reports r
      JOIN categories c ON c.id = r.category_id
      LEFT JOIN evidence e ON e.report_id = r.id
      LEFT JOIN users assignee ON assignee.id = r.assigned_reviewer_id
      WHERE ${scope.sql}
      GROUP BY r.id ORDER BY r.created_at DESC LIMIT 50
    `).all(...scope.params);
  const stats = db.prepare(`
      SELECT COUNT(*) AS total,
        SUM(status IN ('verified', 'partially_verified')) AS verified,
        SUM(status = 'pending_review') AS pending,
        SUM(status IN ('unverified', 'under_verification')) AS unverified,
        SUM(date(created_at) = date('now')) AS today,
        COALESCE(SUM(injured), 0) AS injured,
        COALESCE(SUM(deaths), 0) AS deaths,
        COALESCE(SUM(displaced), 0) AS displaced
      FROM reports r WHERE ${scope.sql}
    `).get(...scope.params);
  return { reports, stats: Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, value || 0])) };
}

function createReportRecord(data, user, storedEvidence) {
  const trackingToken = data.anonymous ? crypto.randomBytes(32).toString('hex') : null;
  const create = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO reports (
        organization_id, reporter_id, reporter_ref, anonymous, category_id, description,
        personal_observation, hearsay, incident_date, incident_time,
        time_certainty, county, sub_county, ward, neighborhood, landmark,
        latitude, longitude, severity, injured, deaths, displaced,
        houses_affected, businesses_affected, vehicles_affected
      ) VALUES (
        ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `).run(
      user?.organizationId || Number(process.env.PUBLIC_REPORT_ORGANIZATION_ID) || null,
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
    const reporterReference = trackingToken
      ? crypto.createHash('sha256').update(trackingToken).digest('hex')
      : publicId;
    db.prepare('UPDATE reports SET public_id = ?, reporter_ref = ? WHERE id = ?')
      .run(publicId, reporterReference, id);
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
  return { report: create(), trackingToken };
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
        maxIncidentDate: nairobiDateString(),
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
        maxIncidentDate: nairobiDateString(),
        error: 'Choose a valid incident category.'
      });
    }
    storedEvidence = await validateAndStoreUploads(req.files, uploadDir, maxUploadBytes);
    const { report, trackingToken } = createReportRecord(data, req.session.user, storedEvidence);
    if (asJson) return res.status(201).json({ report: reportSummary(report), ...(trackingToken ? { trackingToken } : {}) });
    return res.status(201).render('report-received', {
      title: 'Report received',
      reportId: report.public_id,
      anonymous: Boolean(report.anonymous),
      trackingToken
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
        maxIncidentDate: nairobiDateString(),
        error: error.message
      });
    }
    throw error;
  }
}

async function verificationAction(req, res, report) {
  const schema = z.object({
    status: z.enum(['under_verification', 'verified', 'partially_verified', 'unverified', 'rejected', 'duplicate']),
    observation: z.string().trim().min(10).max(5000).optional().or(z.literal('')),
    reporterMessage: z.string().trim().max(1000).optional().or(z.literal('')),
    notes: z.string().trim().min(10).max(5000)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A valid status and verification note of at least 10 characters are required.' });
  const { status, notes } = parsed.data;
  const observation = parsed.data.observation || notes;
  const reporterMessage = parsed.data.reporterMessage || '';
  if (status !== 'under_verification' && requiresSecondReview(report)) {
    const independentReviewExists = db.prepare(`
      SELECT 1 FROM verifications
      WHERE report_id = ? AND reviewer_id <> ? AND new_status = 'under_verification'
      LIMIT 1
    `).get(report.id, req.session.user.id);
    if (!independentReviewExists) {
      const message = 'This high-severity or violence-category report needs an under-verification review by a different reviewer before a final outcome can be recorded.';
      if (req.is('application/x-www-form-urlencoded')) {
        return res.status(409).render('error', { title: 'Independent review required', message });
      }
      return res.status(409).json({ error: message, requiredStatus: 'under_verification' });
    }
  }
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
      INSERT INTO verifications (report_id, reviewer_id, previous_status, new_status, reviewer_observation, reporter_message, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(report.id, req.session.user.id, report.status, status, observation, reporterMessage, notes);
    audit(req.session.user.id, 'report.status_changed', 'report', report.public_id, {
      from: report.status,
      to: status
    });
    return db.prepare('SELECT public_id FROM incidents WHERE id = ?').get(incidentId)?.public_id || null;
  });
  const incidentId = apply();
  if (report.reporter_id && report.status !== status) {
    const recipient = db.prepare('SELECT email, email_notifications, preferred_language FROM users WHERE id = ? AND is_active = 1')
      .get(report.reporter_id);
    if (recipient?.email_notifications) {
      try {
        await sendReporterStatusEmail(recipient, report.public_id, status, recipient.preferred_language);
      } catch (error) {
        console.error('Reporter status email delivery failed:', error.message);
      }
    }
  }
  if (req.is('application/x-www-form-urlencoded')) {
    req.session.notice = `Review decision saved: ${status.replaceAll('_', ' ')}.`;
    return res.redirect(`/review/${encodeURIComponent(report.public_id)}`);
  }
  return res.json({ ok: true, reportId: report.public_id, status, incidentId });
}

app.use((req, res, next) => {
  if (req.is('multipart/form-data')) return next();
  return csrfProtection(req, res, next);
});

app.get('/', (req, res) => {
  const summary = db.prepare(`
    SELECT COUNT(*) AS reports,
      SUM(status IN ('verified', 'partially_verified')) AS verified,
      SUM(status = 'pending_review') AS pending
    FROM reports
  `).get();
  res.render('home', {
    title: 'Public incident reporting',
    metaDescription: 'CivicWatch Kenya lets the public submit incident reports online, with or without a reporter account.',
    summary: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, value || 0]))
  });
});

app.get('/report', (req, res) => res.render('report-form', {
  title: 'Report an incident',
  categories: categoriesQuery.all(),
  maxIncidentDate: nairobiDateString(),
  error: null
}));
app.post('/report', reportLimiter, upload.array('evidence', 5), csrfProtection, (req, res) => submitReport(req, res, false));

app.get('/track-report', (req, res) => res.render('anonymous-report-lookup', {
  title: 'Track an anonymous report',
  error: null
}));
app.post('/track-report', reportLookupLimiter, (req, res) => {
  const parsed = z.object({
    reportId: z.string().trim().regex(/^RPT-[A-Z]{3}-\d{4}-\d{6}$/i),
    trackingToken: z.string().trim().regex(/^[a-f\d]{64}$/i)
  }).safeParse(req.body);
  const invalid = () => res.status(404).render('anonymous-report-lookup', {
    title: 'Track an anonymous report',
    error: 'The report reference or private tracking key is incorrect.'
  });
  if (!parsed.success) return invalid();
  const report = getReport(parsed.data.reportId.toUpperCase());
  if (!report?.anonymous || !/^[a-f\d]{64}$/i.test(report.reporter_ref)) return invalid();
  const submittedHash = crypto.createHash('sha256').update(parsed.data.trackingToken.toLowerCase()).digest();
  const storedHash = Buffer.from(report.reporter_ref, 'hex');
  if (submittedHash.length !== storedHash.length || !crypto.timingSafeEqual(submittedHash, storedHash)) return invalid();
  const history = db.prepare(`
    SELECT new_status, reporter_message, created_at
    FROM verifications WHERE report_id = ? ORDER BY created_at DESC
  `).all(report.id);
  return res.render('anonymous-report-status', {
    title: `Report ${report.public_id}`,
    report,
    history
  });
});

app.get('/register', (req, res) => res.render('register', { title: 'Create account', error: null }));
app.post('/register', authLimiter, async (req, res) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128),
    language: z.enum(['en', 'sw']).default('en'),
    emailNotifications: z.preprocess((value) => value === 'on', z.boolean()).default(false)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).render('register', {
    title: 'Create account',
    error: 'Enter a name, valid email, and password with at least 12 characters.'
  });
  const { name, email, password, language, emailNotifications } = parsed.data;
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const inserted = db.prepare('INSERT INTO users (name, email, password_hash, role, email_notifications, preferred_language) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, email, passwordHash, 'citizen', emailNotifications ? 1 : 0, language);
    const user = { id: Number(inserted.lastInsertRowid), name, email, role: 'citizen', language, dataSaver: false };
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

app.get('/login', (req, res) => req.session.user
  ? res.redirect(portalDashboardPath(req.session.user))
  : loginPage(res, 'user'));
app.post('/login', authLimiter, (req, res) => authenticatePortal(req, res, 'user'));
app.get('/admin', (req, res) => req.session.user?.role && STAFF_ROLES.has(req.session.user.role)
  ? res.redirect('/admin/dashboard')
  : res.redirect('/admin/login'));
app.get('/admin/login', (req, res) => req.session.user
  ? res.redirect(portalDashboardPath(req.session.user))
  : loginPage(res, 'admin'));
app.post('/admin/login', authLimiter, (req, res) => authenticatePortal(req, res, 'admin'));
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
  if (req.session.user.role !== 'citizen') return res.redirect('/admin/dashboard');
  return res.render('dashboard', {
    title: 'My reports',
    ...dashboardData(req.session.user),
    showIncidentMap: false,
    canReview: false,
    isSuperAdmin: false,
    isAdminPortal: false
  });
});

app.get('/reports/:publicId', requireRole(new Set(['citizen'])), (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report || report.reporter_id !== req.session.user.id || report.anonymous) {
    return res.status(404).render('error', { title: 'Report not found', message: 'This report could not be found in your account.' });
  }
  const evidence = db.prepare('SELECT public_id, original_name, media_type, size_bytes FROM evidence WHERE report_id = ?').all(report.id);
  const history = db.prepare(`
    SELECT v.previous_status, v.new_status, v.reporter_message, v.created_at
    FROM verifications v WHERE v.report_id = ? ORDER BY v.created_at DESC
  `).all(report.id);
  res.render('report-detail', { title: report.public_id, report, evidence, history });
});

app.get('/settings', requireAuth, (req, res) => {
  const settings = db.prepare('SELECT email_notifications, preferred_language, data_saver FROM users WHERE id = ?').get(req.session.user.id);
  res.render('settings', {
    title: 'Preferences',
    settings,
    emailReady: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    notice: req.session.notice || null
  });
  delete req.session.notice;
});
app.post('/preferences', (req, res) => {
  const parsed = z.object({
    language: z.enum(['en', 'sw']).default('en'),
    dataSaver: z.preprocess((value) => value === 'on' || value === true, z.boolean()).default(false),
    returnTo: z.string().max(500).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).render('error', { title: 'Invalid preferences', message: 'Choose a supported language and try again.' });
  const { language, dataSaver } = parsed.data;
  if (req.session.user) {
    db.prepare('UPDATE users SET preferred_language = ?, data_saver = ? WHERE id = ?').run(language, dataSaver ? 1 : 0, req.session.user.id);
    req.session.user.language = language;
    req.session.user.dataSaver = dataSaver;
  } else {
    req.session.language = language;
    req.session.dataSaver = dataSaver;
  }
  res.redirect(safeReturnTo(parsed.data.returnTo || '/'));
});
app.post('/settings', requireAuth, (req, res) => {
  const parsed = z.object({
    language: z.enum(['en', 'sw']),
    dataSaver: z.preprocess((value) => value === 'on' || value === true, z.boolean()),
    emailNotifications: z.preprocess((value) => value === 'on' || value === true, z.boolean())
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).render('error', { title: 'Invalid preferences', message: 'Choose a supported language and try again.' });
  db.prepare('UPDATE users SET preferred_language = ?, data_saver = ?, email_notifications = ? WHERE id = ?')
    .run(parsed.data.language, parsed.data.dataSaver ? 1 : 0, parsed.data.emailNotifications ? 1 : 0, req.session.user.id);
  req.session.user.language = parsed.data.language;
  req.session.user.dataSaver = parsed.data.dataSaver;
  req.session.notice = 'Your preferences were saved.';
  res.redirect('/settings');
});

app.get('/admin/staff', requireRole(ADMIN_ROLES), (req, res) => {
  const isSuperAdmin = req.session.user.role === 'super_admin';
  const organizationId = isSuperAdmin ? null : req.session.user.organizationId;
  const staff = db.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at, o.name AS organization_name
    FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
    WHERE u.role IN ('field_officer', 'analyst', 'org_admin') AND (? = 1 OR u.organization_id = ?)
    ORDER BY o.name, u.role, u.name
  `).all(isSuperAdmin ? 1 : 0, organizationId || -1);
  const organizations = isSuperAdmin ? db.prepare('SELECT id, name FROM organizations ORDER BY name').all() : [];
  const invites = db.prepare(`
    SELECT i.id, i.name, i.email, i.role, i.expires_at, o.name AS organization_name
    FROM staff_invites i LEFT JOIN organizations o ON o.id = i.organization_id
    WHERE i.accepted_at IS NULL AND i.expires_at > datetime('now') AND (? = 1 OR i.organization_id = ?)
    ORDER BY i.created_at DESC LIMIT 100
  `).all(isSuperAdmin ? 1 : 0, organizationId || -1);
  const inviteLink = req.session.staffInviteLink || null;
  delete req.session.staffInviteLink;
  const notice = req.session.notice || null;
  delete req.session.notice;
  res.render('staff', { title: 'Staff management', staff, organizations, invites, isSuperAdmin, inviteLink, notice, emailReady: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM) });
});

app.post('/admin/staff/invite', requireRole(ADMIN_ROLES), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    role: z.enum(['field_officer', 'analyst', 'org_admin']),
    organizationId: z.preprocess((value) => value === '' || value === undefined ? undefined : Number(value), z.number().int().positive().optional())
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).render('error', { title: 'Invalid invitation', message: 'Enter a name, valid email, and staff role.' });
  const isSuperAdmin = req.session.user.role === 'super_admin';
  if (parsed.data.role === 'org_admin' && !isSuperAdmin) {
    return res.status(403).render('error', { title: 'Access denied', message: 'Only a superadmin can invite organization admins.' });
  }
  const organizationId = isSuperAdmin ? parsed.data.organizationId : req.session.user.organizationId;
  const organization = organizationId ? db.prepare('SELECT id FROM organizations WHERE id = ?').get(organizationId) : null;
  if (!organization || (!isSuperAdmin && organizationId !== req.session.user.organizationId)) {
    return res.status(400).render('error', { title: 'Choose an organization', message: 'Select a valid organization for this staff invitation.' });
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(parsed.data.email)
    || db.prepare("SELECT 1 FROM staff_invites WHERE email = ? COLLATE NOCASE AND accepted_at IS NULL AND expires_at > datetime('now')").get(parsed.data.email)) {
    return res.status(409).render('error', { title: 'Email already in use', message: 'An account or active invitation already uses that email.' });
  }
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  db.prepare(`INSERT INTO staff_invites (organization_id, invited_by, name, email, role, token_hash, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now', '+48 hours'))`)
    .run(organizationId, req.session.user.id, parsed.data.name, parsed.data.email, parsed.data.role, tokenHash);
  audit(req.session.user.id, 'staff.invited', 'staff_invite', parsed.data.email, { role: parsed.data.role, organizationId });
  const origin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  req.session.staffInviteLink = `${origin}/staff/invite/${token}`;
  req.session.notice = 'Invitation created. The link expires in 48 hours.';
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    try {
      await sendEmail(parsed.data.email, 'CivicWatch staff invitation',
        `Hello ${parsed.data.name},\n\nYou have been invited to CivicWatch as ${parsed.data.role.replaceAll('_', ' ')}. Accept the invitation and set your password within 48 hours:\n\n${req.session.staffInviteLink}\n\nIf you were not expecting this invitation, you can ignore this message.`);
      req.session.notice = 'Invitation email sent. The one-time link is also available below.';
    } catch (error) {
      console.error('Staff invitation email delivery failed:', error.message);
    }
  }
  res.redirect('/admin/staff');
});

app.post('/admin/staff/:id/status', requireRole(ADMIN_ROLES), (req, res) => {
  const id = Number(req.params.id);
  const isSuperAdmin = req.session.user.role === 'super_admin';
  if (!['true', 'false'].includes(req.body.active)) {
    return res.status(400).render('error', { title: 'Invalid staff update', message: 'Choose whether to activate or deactivate this account.' });
  }
  const active = req.body.active === 'true' ? 1 : 0;
  if (!Number.isSafeInteger(id) || id === req.session.user.id) return res.status(400).render('error', { title: 'Invalid staff update', message: 'You cannot change your own account status here.' });
  const staff = db.prepare(`SELECT id, role, organization_id, is_active FROM users WHERE id = ? AND role IN ('field_officer', 'analyst', 'org_admin') AND (? = 1 OR organization_id = ?)`)
    .get(id, isSuperAdmin ? 1 : 0, req.session.user.organizationId || -1);
  if (!staff) return res.status(404).render('error', { title: 'Staff account not found', message: 'This staff account is outside your organization or unavailable.' });
  if (!isSuperAdmin && staff.role === 'org_admin') return res.status(403).render('error', { title: 'Access denied', message: 'Only a superadmin can deactivate an organization admin.' });
  if (!active && staff.role === 'org_admin') {
    const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE organization_id = ? AND role = 'org_admin' AND is_active = 1").get(staff.organization_id).count;
    if (activeAdmins <= 1) return res.status(409).render('error', { title: 'Keep an active administrator', message: 'Each organization must keep at least one active organization admin.' });
  }
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(active, id);
  audit(req.session.user.id, active ? 'staff.activated' : 'staff.deactivated', 'user', id, { role: staff.role });
  req.session.notice = active ? 'Staff account activated.' : 'Staff account deactivated.';
  res.redirect('/admin/staff');
});

app.get('/staff/invite/:token', (req, res) => {
  const tokenHash = crypto.createHash('sha256').update(req.params.token).digest('hex');
  const invite = db.prepare(`SELECT i.email, i.name, i.role, o.name AS organization_name FROM staff_invites i
    LEFT JOIN organizations o ON o.id = i.organization_id
    WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > datetime('now')`).get(tokenHash);
  if (!invite) return res.status(404).render('error', { title: 'Invitation unavailable', message: 'This invitation has expired or was already accepted.' });
  res.render('staff-invite', { title: 'Accept staff invitation', invite, token: req.params.token, error: null });
});
app.post('/staff/invite/:token', authLimiter, async (req, res) => {
  const tokenHash = crypto.createHash('sha256').update(req.params.token).digest('hex');
  const invite = db.prepare(`SELECT * FROM staff_invites WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > datetime('now')`).get(tokenHash);
  if (!invite) return res.status(404).render('error', { title: 'Invitation unavailable', message: 'This invitation has expired or was already accepted.' });
  const parsed = z.object({ password: z.string().min(12).max(128), confirmPassword: z.string().min(12).max(128) }).safeParse(req.body);
  if (!parsed.success || parsed.data.password !== parsed.data.confirmPassword) {
    return res.status(400).render('staff-invite', { title: 'Accept staff invitation', invite, token: req.params.token, error: 'Passwords must match and contain at least 12 characters.' });
  }
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const accept = db.transaction(() => {
    const current = db.prepare('SELECT accepted_at, expires_at FROM staff_invites WHERE id = ?').get(invite.id);
    if (!current || current.accepted_at || current.expires_at <= new Date().toISOString().replace('T', ' ').slice(0, 19)) return false;
    const inserted = db.prepare(`INSERT INTO users (organization_id, name, email, password_hash, role)
      VALUES (?, ?, ?, ?, ?)`)
      .run(invite.organization_id, invite.name, invite.email, passwordHash, invite.role);
    db.prepare("UPDATE staff_invites SET accepted_at = datetime('now') WHERE id = ?").run(invite.id);
    audit(Number(inserted.lastInsertRowid), 'staff.invitation_accepted', 'user', inserted.lastInsertRowid, {
      role: invite.role,
      invitedBy: invite.invited_by
    });
    return true;
  });
  try {
    if (!accept()) return res.status(410).render('error', { title: 'Invitation expired', message: 'Request a new invitation from your organization admin.' });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).render('error', { title: 'Email already in use', message: 'An account already uses this email.' });
    throw error;
  }
  res.redirect('/admin/login');
});

app.get('/admin/dashboard', requireRole(STAFF_ROLES), (req, res) => {
  const canReview = VERIFIER_ROLES.has(req.session.user.role);
  res.render('dashboard', {
    title: 'Admin console',
    ...dashboardData(req.session.user),
    showIncidentMap: canReview,
    canReview,
    isSuperAdmin: req.session.user.role === 'super_admin',
    canExportReports: ADMIN_ROLES.has(req.session.user.role),
    isAdminPortal: true
  });
});

app.get('/review', requireRole(VERIFIER_ROLES), (req, res) => {
  const scope = reportScope(req.session.user);
  const assignmentScope = ['org_admin', 'super_admin'].includes(req.session.user.role)
    ? { sql: '1 = 1', params: [] }
    : { sql: '(r.assigned_reviewer_id IS NULL OR r.assigned_reviewer_id = ?)', params: [req.session.user.id] };
  const filters = {
    county: typeof req.query.county === 'string' ? req.query.county.trim().slice(0, 100) : '',
    categoryId: /^\d+$/.test(req.query.categoryId || '') ? Number(req.query.categoryId) : null,
    status: ['pending_review', 'under_verification'].includes(req.query.status) ? req.query.status : '',
    from: isValidDateString(req.query.from) ? req.query.from : '',
    to: isValidDateString(req.query.to) ? req.query.to : ''
  };
  const filterParts = [];
  const filterParams = [];
  if (filters.county) { filterParts.push('r.county = ?'); filterParams.push(filters.county); }
  if (filters.categoryId) { filterParts.push('r.category_id = ?'); filterParams.push(filters.categoryId); }
  if (filters.status) { filterParts.push('r.status = ?'); filterParams.push(filters.status); }
  if (filters.from) { filterParts.push('r.incident_date >= ?'); filterParams.push(filters.from); }
  if (filters.to) { filterParts.push('r.incident_date <= ?'); filterParams.push(filters.to); }
  const filterSql = filterParts.length ? ` AND ${filterParts.join(' AND ')}` : '';
  const counties = db.prepare(`
    SELECT DISTINCT r.county FROM reports r
    WHERE r.status IN ('pending_review', 'under_verification') AND (${scope.sql})
    ORDER BY r.county
  `).all(...scope.params).map((row) => row.county);
  const reports = db.prepare(`
    SELECT r.public_id, r.county, r.incident_date, r.status, r.severity, r.created_at,
      r.assigned_reviewer_id, assignee.name AS assigned_reviewer,
      c.name AS category, COUNT(e.id) AS evidence_count
    FROM reports r JOIN categories c ON c.id = r.category_id
    LEFT JOIN evidence e ON e.report_id = r.id
    LEFT JOIN users assignee ON assignee.id = r.assigned_reviewer_id
    WHERE r.status IN ('pending_review', 'under_verification') AND (${scope.sql}) AND (${assignmentScope.sql})${filterSql}
    GROUP BY r.id ORDER BY r.created_at ASC LIMIT 100
  `).all(...scope.params, ...assignmentScope.params, ...filterParams);
  res.render('review', { title: 'Verification queue', reports, categories: categoriesQuery.all(), counties, filters });
});

app.get('/review/:publicId', requireRole(STAFF_ROLES), (req, res) => {
  const report = getReport(req.params.publicId);
  const canReview = VERIFIER_ROLES.has(req.session.user.role);
  const canView = report && (canReview
    ? canWorkOnReport(req.session.user, report)
    : canAccessReport(req.session.user, report));
  if (!canView) return res.status(404).render('error', { title: 'Report not found', message: 'This report could not be found.' });
  audit(req.session.user.id, 'report.viewed', 'report', report.public_id);
  const evidence = db.prepare('SELECT public_id, original_name, media_type, size_bytes FROM evidence WHERE report_id = ?').all(report.id);
  const verifications = db.prepare(`
    SELECT v.new_status, v.reviewer_observation, v.reporter_message, v.notes, v.created_at, u.name AS reviewer_name
    FROM verifications v JOIN users u ON u.id = v.reviewer_id
    WHERE v.report_id = ? ORDER BY v.created_at DESC
  `).all(report.id);
  const reviewers = ADMIN_ROLES.has(req.session.user.role)
    ? db.prepare(`
      SELECT u.id, u.name, u.role, o.name AS organization_name
      FROM users u JOIN organizations o ON o.id = u.organization_id
      WHERE u.is_active = 1 AND u.role IN ('field_officer', 'org_admin', 'super_admin')
        AND (? = 1 OR u.organization_id = ?)
      ORDER BY o.name, u.name
    `).all(req.session.user.role === 'super_admin' ? 1 : 0, report.organization_id || req.session.user.organizationId || -1)
    : [];
  const independentReviewExists = Boolean(db.prepare(`
    SELECT 1 FROM verifications
    WHERE report_id = ? AND reviewer_id <> ? AND new_status = 'under_verification'
    LIMIT 1
  `).get(report.id, req.session.user.id));
  const notice = req.session.notice;
  delete req.session.notice;
  res.render('review-detail', {
    title: report.public_id, report, evidence, verifications, notice, reviewers,
    canAssign: ADMIN_ROLES.has(req.session.user.role),
    canReview,
    needsSecondReview: requiresSecondReview(report), independentReviewExists
  });
});

app.get('/admin/reports/export.csv', requireRole(ADMIN_ROLES), (req, res) => {
  const scope = reportScope(req.session.user);
  const viewedReports = db.prepare(`
    SELECT r.id, r.public_id, r.incident_date, r.incident_time, r.time_certainty,
      r.county, r.sub_county, r.ward, r.neighborhood, r.landmark,
      r.description, r.personal_observation, r.hearsay, r.status, r.severity,
      r.injured, r.deaths, r.displaced, r.houses_affected, r.businesses_affected,
      r.vehicles_affected, r.latitude, r.longitude, r.created_at,
      r.anonymous, c.name AS category, u.name AS reporter_name
    FROM reports r
    JOIN categories c ON c.id = r.category_id
    LEFT JOIN users u ON u.id = r.reporter_id
    WHERE EXISTS (
      SELECT 1 FROM audit_logs a
      WHERE a.actor_id = ? AND a.action = 'report.viewed'
        AND a.object_type = 'report' AND a.object_id = r.public_id
    ) AND (${scope.sql})
    ORDER BY r.created_at DESC
  `).all(req.session.user.id, ...scope.params);
  const historyQuery = db.prepare(`
    SELECT v.new_status, v.reviewer_observation, v.reporter_message, v.notes, v.created_at,
      u.name AS reviewer_name
    FROM verifications v JOIN users u ON u.id = v.reviewer_id
    WHERE v.report_id = ? ORDER BY v.created_at ASC
  `);
  const columns = [
    'Report reference', 'Category', 'Status', 'Severity stated', 'Incident date', 'Incident time',
    'Time certainty', 'County', 'Sub-county', 'Ward', 'Neighborhood', 'Landmark',
    'Description', 'Personal observation', 'Information heard from others',
    'Reported injured', 'Reported deaths', 'Reported displaced', 'Houses affected',
    'Businesses affected', 'Vehicles affected', 'Latitude', 'Longitude', 'Submitted at (UTC)',
    'Anonymous', 'Reporter name', 'Review history'
  ];
  const csvRows = [columns.map(csvValue).join(',')];
  for (const report of viewedReports) {
    const reviewHistory = historyQuery.all(report.id).map((item) => ({
      status: item.new_status,
      reviewer: item.reviewer_name,
      date: item.created_at,
      observation: item.reviewer_observation,
      rationale: item.notes,
      messageToReporter: item.reporter_message
    }));
    csvRows.push([
      report.public_id, report.category, report.status, report.severity,
      report.incident_date, report.incident_time, report.time_certainty,
      report.county, report.sub_county, report.ward, report.neighborhood, report.landmark,
      report.description, report.personal_observation, report.hearsay,
      report.injured, report.deaths, report.displaced, report.houses_affected,
      report.businesses_affected, report.vehicles_affected, report.latitude, report.longitude,
      report.created_at, report.anonymous ? 'Yes' : 'No', report.anonymous ? '' : report.reporter_name,
      JSON.stringify(reviewHistory)
    ].map(csvValue).join(','));
  }
  audit(req.session.user.id, 'reports.exported', 'report_export', null, { reportCount: viewedReports.length });
  res.status(200)
    .type('text/csv; charset=utf-8')
    .set('Content-Disposition', 'attachment; filename="civicwatch-viewed-reports.csv"')
    .send(`\uFEFF${csvRows.join('\r\n')}\r\n`);
});

app.post('/review/:publicId/assign', requireRole(ADMIN_ROLES), (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report || !canAccessReport(req.session.user, report)) return res.status(404).render('error', { title: 'Report not found', message: 'This report could not be found.' });
  const reviewerId = req.body.reviewerId === '' ? null : Number(req.body.reviewerId);
  if (reviewerId !== null && !Number.isSafeInteger(reviewerId)) {
    return res.status(400).render('error', { title: 'Invalid assignment', message: 'Choose a valid reviewer.' });
  }
  const reviewer = reviewerId === null ? null : db.prepare(`
    SELECT id, name, role, organization_id FROM users
    WHERE id = ? AND is_active = 1 AND role IN ('field_officer', 'org_admin', 'super_admin')
  `).get(reviewerId);
  if (reviewerId !== null && (!reviewer || !reviewer.organization_id)) {
    return res.status(400).render('error', { title: 'Invalid assignment', message: 'Choose an active reviewer who belongs to an organization.' });
  }
  if (reviewer && report.organization_id && reviewer.organization_id !== report.organization_id) {
    return res.status(403).render('error', { title: 'Organization mismatch', message: 'The reviewer must belong to the report’s organization.' });
  }
  if (reviewer && req.session.user.role !== 'super_admin' && reviewer.organization_id !== req.session.user.organizationId) {
    return res.status(403).render('error', { title: 'Access denied', message: 'You can only assign reports to reviewers in your organization.' });
  }
  const organizationId = report.organization_id || reviewer?.organization_id || null;
  db.prepare('UPDATE reports SET assigned_reviewer_id = ?, organization_id = ? WHERE id = ?')
    .run(reviewer?.id || null, organizationId, report.id);
  audit(req.session.user.id, 'report.assigned', 'report', report.public_id, {
    reviewerId: reviewer?.id || null,
    organizationId
  });
  req.session.notice = reviewer ? `Assigned to ${reviewer.name}.` : 'Report assignment cleared.';
  res.redirect(`/review/${encodeURIComponent(report.public_id)}`);
});

app.post('/review/:publicId/verify', requireRole(VERIFIER_ROLES), async (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report || !canWorkOnReport(req.session.user, report)) return res.status(404).json({ error: 'Report not found.' });
  return verificationAction(req, res, report);
});

app.get('/evidence/:publicId', requireAuth, (req, res) => {
  const item = db.prepare(`
    SELECT e.*, r.public_id AS report_public_id, r.reporter_id, r.organization_id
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

app.get('/privacy', (req, res) => res.render('privacy', { title: 'Privacy and data use' }));
app.get('/privacy/requests', requireAuth, (req, res) => {
  const requests = db.prepare(`
    SELECT request_type, details, status, response, created_at, updated_at
    FROM privacy_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50
  `).all(req.session.user.id);
  const notice = req.session.notice;
  delete req.session.notice;
  res.render('privacy-requests', { title: 'My privacy requests', requests, notice });
});
app.get('/privacy/request', requireAuth, (req, res) => {
  res.render('privacy-request', { title: 'Make a privacy request', error: null });
});
app.post('/privacy/request', requireAuth, privacyRequestLimiter, (req, res) => {
  const parsed = z.object({
    requestType: z.enum(['access', 'correction', 'deletion']),
    details: z.string().trim().min(10).max(3000)
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).render('privacy-request', {
      title: 'Make a privacy request', error: 'Choose a request type and provide at least 10 characters of detail.'
    });
  }
  const created = db.prepare('INSERT INTO privacy_requests (user_id, request_type, details) VALUES (?, ?, ?)')
    .run(req.session.user.id, parsed.data.requestType, parsed.data.details);
  audit(req.session.user.id, 'privacy.requested', 'privacy_request', created.lastInsertRowid, { requestType: parsed.data.requestType });
  req.session.notice = 'Your request was submitted to an administrator for review.';
  res.redirect('/privacy/requests');
});
app.get('/admin/privacy-requests', requireRole(ADMIN_ROLES), (req, res) => {
  const scope = req.session.user.role === 'super_admin'
    ? { sql: '1 = 1', params: [] }
    : { sql: 'u.organization_id = ?', params: [req.session.user.organizationId || -1] };
  const requests = db.prepare(`
    SELECT p.id, p.request_type, p.details, p.status, p.response, p.created_at,
      p.updated_at, u.name AS requester_name, u.email AS requester_email
    FROM privacy_requests p JOIN users u ON u.id = p.user_id
    WHERE ${scope.sql}
    ORDER BY CASE p.status WHEN 'pending' THEN 0 ELSE 1 END, p.created_at ASC LIMIT 200
  `).all(...scope.params);
  res.render('privacy-admin', { title: 'Privacy request review', requests });
});
app.post('/admin/privacy-requests/:id', requireRole(ADMIN_ROLES), (req, res) => {
  const parsed = z.object({
    status: z.enum(['completed', 'declined']),
    response: z.string().trim().min(10).max(3000)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).render('error', { title: 'Invalid response', message: 'Add a response of at least 10 characters and choose completed or declined.' });
  const scopeSql = req.session.user.role === 'super_admin' ? '1 = 1' : 'u.organization_id = ?';
  const request = db.prepare(`
    SELECT p.id, p.user_id FROM privacy_requests p JOIN users u ON u.id = p.user_id
    WHERE p.id = ? AND ${scopeSql}
  `).get(...[Number(req.params.id), ...(req.session.user.role === 'super_admin' ? [] : [req.session.user.organizationId || -1])]);
  if (!request) return res.status(404).render('error', { title: 'Request not found', message: 'This request could not be found.' });
  db.prepare(`UPDATE privacy_requests SET status = ?, response = ?, handled_by = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(parsed.data.status, parsed.data.response, req.session.user.id, request.id);
  audit(req.session.user.id, 'privacy.request_handled', 'privacy_request', request.id, { status: parsed.data.status });
  res.redirect('/admin/privacy-requests');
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
  if (!user || !user.is_active || password.length > 128 || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  req.session.regenerate((error) => {
    if (error) return res.status(500).json({ error: 'Unable to start a secure session.' });
    req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role, organizationId: user.organization_id, language: user.preferred_language, dataSaver: Boolean(user.data_saver) };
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
app.post('/api/v1/reports', reportLimiter, upload.array('evidence', 5), csrfProtection, (req, res) => submitReport(req, res, true));
app.get('/api/v1/reports', requireAuth, (req, res) => {
  const reports = dashboardData(req.session.user).reports;
  res.json({ reports });
});
app.get('/api/v1/reports/:publicId', requireAuth, (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  if (!canAccessReport(req.session.user, report)) return res.status(403).json({ error: 'You are not authorized to view this report.' });
  const evidence = db.prepare('SELECT public_id, original_name, media_type, size_bytes, sha256, created_at FROM evidence WHERE report_id = ?').all(report.id);
  const verifications = req.session.user.role === 'citizen'
    ? db.prepare('SELECT new_status, reporter_message, created_at FROM verifications WHERE report_id = ? ORDER BY created_at DESC').all(report.id)
    : db.prepare('SELECT new_status, reviewer_observation, reporter_message, notes, created_at FROM verifications WHERE report_id = ? ORDER BY created_at DESC').all(report.id);
  res.json({ report: reportSummary(report), evidence, verifications });
});
app.get('/api/v1/dashboard/statistics', requireAuth, (req, res) => {
  const { stats } = dashboardData(req.session.user);
  res.json({ statistics: stats });
});
app.get('/api/v1/dashboard/map', requireRole(VERIFIER_ROLES), (req, res) => {
  const scope = reportScope(req.session.user);
  const markers = db.prepare(`
    SELECT r.public_id AS incidentId, r.county, r.neighborhood, r.incident_date, r.status, r.severity,
      c.name AS category,
      round(latitude, 2) AS latitude, round(longitude, 2) AS longitude
    FROM reports r JOIN categories c ON c.id = r.category_id
    WHERE r.status IN ('verified', 'partially_verified') AND r.latitude IS NOT NULL AND (${scope.sql})
    ORDER BY r.incident_date DESC LIMIT 500
  `).all(...scope.params);
  const counties = db.prepare(`
    SELECT county, COUNT(*) AS incidents,
      SUM(r.severity IN ('high', 'critical')) AS highSeverity,
      SUM(c.name IN ('Physical assault', 'Fighting', 'Mob violence', 'Armed attack')) AS violenceRelated
    FROM reports r JOIN categories c ON c.id = r.category_id
    WHERE r.status IN ('verified', 'partially_verified') AND (${scope.sql})
    GROUP BY r.county HAVING COUNT(*) >= 3 ORDER BY incidents DESC, r.county ASC LIMIT 10
  `).all(...scope.params).map((row) => ({ ...row, highSeverity: row.highSeverity || 0, violenceRelated: row.violenceRelated || 0 }));
  const summary = db.prepare(`
    SELECT COUNT(*) AS incidents,
      SUM(r.severity IN ('high', 'critical')) AS highSeverity,
      SUM(c.name IN ('Physical assault', 'Fighting', 'Mob violence', 'Armed attack')) AS violenceRelated,
      SUM(r.latitude IS NOT NULL) AS mapped
    FROM reports r JOIN categories c ON c.id = r.category_id
    WHERE r.status IN ('verified', 'partially_verified') AND (${scope.sql})
  `).get(...scope.params);
  res.json({ markers, counties, summary: {
    incidents: summary.incidents || 0,
    highSeverity: summary.highSeverity || 0,
    violenceRelated: summary.violenceRelated || 0,
    mapped: summary.mapped || 0
  } });
});
app.post('/api/v1/reports/:publicId/verify', requireRole(VERIFIER_ROLES), (req, res) => {
  const report = getReport(req.params.publicId);
  if (!report || !canWorkOnReport(req.session.user, report)) return res.status(404).json({ error: 'Report not found.' });
  return verificationAction(req, res, report);
});
app.get('/api/v1/audit-logs', requireRole(new Set(['org_admin', 'super_admin'])), (req, res) => {
  const auditScope = req.session.user.role === 'super_admin'
    ? { sql: '1 = 1', params: [] }
    : { sql: 'a.organization_id = ?', params: [req.session.user.organizationId || -1] };
  const rows = db.prepare(`
    SELECT a.action, a.object_type, a.object_id, a.details, a.created_at, u.name AS actor_name
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE ${auditScope.sql}
    ORDER BY a.created_at DESC LIMIT 100
  `).all(...auditScope.params);
  res.json({ auditLogs: rows });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  res.status(404).render('error', { title: 'Page not found', message: 'The page you requested could not be found.' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const reportedStatus = Number(error.statusCode || error.status);
  const status = error instanceof multer.MulterError
    ? 400
    : Number.isInteger(reportedStatus) && reportedStatus >= 400 && reportedStatus < 500
      ? reportedStatus
      : 500;
  if (status === 500) console.error('Request failed:', error.message);
  const message = status < 500 || process.env.NODE_ENV === 'development'
    ? error.message
    : 'Something went wrong. Please try again.';
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
  return res.status(status).render('error', { title: status < 500 ? 'Invalid request' : 'Server error', message });
});

module.exports = { app, db, nairobiDateString };
