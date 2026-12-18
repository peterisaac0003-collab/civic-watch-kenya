const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { db } = require('../backend/db');
const session = require('express-session');

const randomBytes = promisify(crypto.randomBytes);
const execFileAsync = promisify(execFile);
const STAFF_ROLES = new Set(['field_officer', 'analyst', 'org_admin', 'super_admin']);
const VERIFIER_ROLES = new Set(['field_officer', 'org_admin', 'super_admin']);
const ADMIN_ROLES = new Set(['org_admin', 'super_admin']);

class SQLiteSessionStore extends session.Store {
  constructor(database) {
    super();
    this.getStatement = database.prepare('SELECT sess, expires FROM web_sessions WHERE sid = ?');
    this.setStatement = database.prepare(`
      INSERT INTO web_sessions (sid, sess, expires) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires
    `);
    this.touchStatement = database.prepare('UPDATE web_sessions SET expires = ? WHERE sid = ?');
    this.destroyStatement = database.prepare('DELETE FROM web_sessions WHERE sid = ?');
    this.clearExpiredStatement = database.prepare('DELETE FROM web_sessions WHERE expires <= ?');
  }

  get(sid, callback) {
    try {
      const row = this.getStatement.get(sid);
      if (!row) return callback(null, null);
      if (row.expires <= Date.now()) {
        this.destroyStatement.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (error) {
      return callback(error);
    }
  }

  set(sid, value, callback = () => {}) {
    try {
      const expires = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + (value.cookie?.maxAge || 8 * 60 * 60 * 1000);
      this.setStatement.run(sid, JSON.stringify(value), expires);
      this.clearExpiredStatement.run(Date.now());
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  touch(sid, value, callback = () => {}) {
    try {
      const expires = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + (value.cookie?.maxAge || 8 * 60 * 60 * 1000);
      this.touchStatement.run(expires, sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.destroyStatement.run(sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }
}

function csrfTokenMiddleware(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  res.locals.csrfToken = req.session.csrfToken;
  next();
}

function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const supplied = req.get('x-csrf-token') || req.body?._csrf;
  const expected = req.session?.csrfToken;
  const reject = () => {
    if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'CSRF validation failed.' });
    return res.status(403).render('error', {
      title: 'Form expired',
      message: 'This form has expired. Return to the page, refresh it, and submit again.'
    });
  };
  if (typeof supplied !== 'string' || typeof expected !== 'string') {
    return reject();
  }
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return reject();
  }
  next();
}

function requireAuth(req, res, next) {
  if (req.session.user) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Authentication required.' });
  res.redirect('/login');
}

function requireRole(roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Authentication required.' });
      if (req.path.startsWith('/admin') || req.path.startsWith('/review')) return res.redirect('/admin/login');
      return res.redirect('/login');
    }
    if (!roles.has(req.session.user.role)) {
      if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'Your account does not have permission to perform this action.' });
      return res.status(403).render('error', {
        title: 'Access denied',
        message: 'Your account does not have permission to access this page.'
      });
    }
    next();
  };
}

function canAccessReport(user, report) {
  if (!user || !report) return false;
  if (user.id === report.reporter_id) return true;
  if (user.role === 'super_admin') return true;
  return STAFF_ROLES.has(user.role) && Boolean(user.organizationId) && user.organizationId === report.organization_id;
}

function audit(actorId, action, objectType, objectId, details = {}) {
  db.prepare(`
    INSERT INTO audit_logs (actor_id, organization_id, action, object_type, object_id, details)
    VALUES (?, (SELECT organization_id FROM users WHERE id = ?), ?, ?, ?, ?)
  `).run(actorId || null, actorId || null, action, objectType, objectId ? String(objectId) : null, JSON.stringify(details));
}

function safeOriginalName(name) {
  return path.basename(name).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 255) || 'evidence';
}

async function validateAndStoreUploads(files, destination, maxBytes) {
  const { fileTypeFromFile } = await import('file-type');
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'application/pdf']);
  const stored = [];
  try {
    for (const file of files || []) {
      const detected = await fileTypeFromFile(file.path);
      if (!detected || !allowed.has(detected.mime) || file.size > maxBytes) {
        throw new Error(`Unsupported or oversized evidence file: ${safeOriginalName(file.originalname)}`);
      }
      if (process.env.EVIDENCE_SCANNER === 'clamscan') {
        try {
          await execFileAsync('clamscan', ['--no-summary', file.path], { timeout: 30000, windowsHide: true });
        } catch (error) {
          if (error.code === 1) throw new Error(`Malware scan rejected evidence file: ${safeOriginalName(file.originalname)}`);
          throw new Error('The evidence malware scanner is unavailable. Please try again later.');
        }
      }
      const storageName = `${crypto.randomUUID()}.${detected.ext}`;
      const target = path.join(destination, storageName);
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(file.path);
      for await (const chunk of stream) hash.update(chunk);
      await fs.promises.rename(file.path, target);
      stored.push({
        storageName,
        originalName: safeOriginalName(file.originalname),
        mediaType: detected.mime,
        sizeBytes: file.size,
        sha256: hash.digest('hex')
      });
    }
    return stored;
  } catch (error) {
    await Promise.all((files || []).map((file) => fs.promises.rm(file.path, { force: true }).catch(() => {})));
    await Promise.all(stored.map((file) => fs.promises.rm(path.join(destination, file.storageName), { force: true })));
    throw error;
  }
}

function cleanupUploads(files) {
  return Promise.all((files || []).map((file) => fs.promises.rm(file.path, { force: true })));
}

module.exports = {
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
  safeOriginalName,
  validateAndStoreUploads
};
