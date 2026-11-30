const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

function resolvePath(value, fallback) {
  const resolved = path.resolve(value || fallback);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return resolved;
}

const durableDataDir = process.env.DURABLE_DATA_DIR ? path.resolve(process.env.DURABLE_DATA_DIR) : null;
if (process.env.NODE_ENV === 'production' && !durableDataDir) {
  throw new Error('DURABLE_DATA_DIR must point to a mounted persistent volume in production.');
}
const defaultDatabasePath = durableDataDir
  ? path.join(durableDataDir, 'civicwatch.sqlite')
  : './data/civicwatch.sqlite';
const databasePath = resolvePath(process.env.DATABASE_PATH, defaultDatabasePath);
if (process.env.NODE_ENV === 'production' && !databasePath.startsWith(`${durableDataDir}${path.sep}`)) {
  throw new Error('DATABASE_PATH must be located inside DURABLE_DATA_DIR in production.');
}
const db = new Database(databasePath);

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS organizations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    organization_id INTEGER REFERENCES organizations(id),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    email_notifications INTEGER NOT NULL DEFAULT 0 CHECK (email_notifications IN (0, 1)),
    preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'sw')),
    data_saver INTEGER NOT NULL DEFAULT 0 CHECK (data_saver IN (0, 1)),
    role TEXT NOT NULL DEFAULT 'citizen'
      CHECK (role IN ('citizen', 'field_officer', 'analyst', 'org_admin', 'super_admin')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
  );
  CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('verified', 'partially_verified')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY,
    public_id TEXT UNIQUE,
    organization_id INTEGER REFERENCES organizations(id),
    reporter_id INTEGER REFERENCES users(id),
    assigned_reviewer_id INTEGER REFERENCES users(id),
    reporter_ref TEXT NOT NULL,
    anonymous INTEGER NOT NULL DEFAULT 0 CHECK (anonymous IN (0, 1)),
    category_id INTEGER NOT NULL REFERENCES categories(id),
    incident_id INTEGER REFERENCES incidents(id),
    description TEXT NOT NULL,
    personal_observation TEXT NOT NULL DEFAULT '',
    hearsay TEXT NOT NULL DEFAULT '',
    incident_date TEXT NOT NULL,
    incident_time TEXT,
    time_certainty TEXT NOT NULL CHECK (time_certainty IN ('exact', 'approximate', 'unknown')),
    county TEXT NOT NULL,
    sub_county TEXT NOT NULL DEFAULT '',
    ward TEXT NOT NULL DEFAULT '',
    neighborhood TEXT NOT NULL DEFAULT '',
    landmark TEXT NOT NULL DEFAULT '',
    latitude REAL,
    longitude REAL,
    severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    injured INTEGER CHECK (injured IS NULL OR injured >= 0),
    deaths INTEGER CHECK (deaths IS NULL OR deaths >= 0),
    displaced INTEGER CHECK (displaced IS NULL OR displaced >= 0),
    houses_affected INTEGER CHECK (houses_affected IS NULL OR houses_affected >= 0),
    businesses_affected INTEGER CHECK (businesses_affected IS NULL OR businesses_affected >= 0),
    vehicles_affected INTEGER CHECK (vehicles_affected IS NULL OR vehicles_affected >= 0),
    status TEXT NOT NULL DEFAULT 'pending_review'
      CHECK (status IN ('pending_review', 'under_verification', 'verified', 'partially_verified', 'unverified', 'rejected', 'duplicate', 'archived')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK ((latitude IS NULL AND longitude IS NULL) OR
      (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))
  );
  CREATE TABLE IF NOT EXISTS evidence (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    uploaded_by INTEGER REFERENCES users(id),
    storage_name TEXT NOT NULL UNIQUE,
    original_name TEXT NOT NULL,
    media_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS verifications (
    id INTEGER PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    reviewer_id INTEGER NOT NULL REFERENCES users(id),
    previous_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    reviewer_observation TEXT NOT NULL DEFAULT '',
    reporter_message TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY,
    actor_id INTEGER REFERENCES users(id),
    organization_id INTEGER REFERENCES organizations(id),
    action TEXT NOT NULL,
    object_type TEXT NOT NULL,
    object_id TEXT,
    details TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    message TEXT NOT NULL,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS staff_invites (
    id INTEGER PRIMARY KEY,
    organization_id INTEGER REFERENCES organizations(id),
    invited_by INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('field_officer', 'analyst', 'org_admin')),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    accepted_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS web_sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS privacy_requests (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    request_type TEXT NOT NULL CHECK (request_type IN ('access', 'correction', 'deletion')),
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'declined')),
    response TEXT NOT NULL DEFAULT '',
    handled_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS reports_status_created_idx ON reports(status, created_at DESC);
  CREATE INDEX IF NOT EXISTS reports_category_date_idx ON reports(category_id, incident_date);
  CREATE INDEX IF NOT EXISTS reports_location_idx ON reports(county, sub_county, ward);
  CREATE INDEX IF NOT EXISTS reports_incident_idx ON reports(incident_id);
  CREATE INDEX IF NOT EXISTS evidence_report_idx ON evidence(report_id);
  CREATE INDEX IF NOT EXISTS audit_object_idx ON audit_logs(object_type, object_id, created_at);
`);

const verificationColumns = db.pragma('table_info(verifications)');
if (!verificationColumns.some((column) => column.name === 'reviewer_observation')) {
  db.exec("ALTER TABLE verifications ADD COLUMN reviewer_observation TEXT NOT NULL DEFAULT ''");
}
if (!verificationColumns.some((column) => column.name === 'reporter_message')) {
  db.exec("ALTER TABLE verifications ADD COLUMN reporter_message TEXT NOT NULL DEFAULT ''");
}
const userColumns = db.pragma('table_info(users)');
if (!userColumns.some((column) => column.name === 'is_active')) {
  db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))');
}
if (!userColumns.some((column) => column.name === 'email_notifications')) {
  db.exec('ALTER TABLE users ADD COLUMN email_notifications INTEGER NOT NULL DEFAULT 0 CHECK (email_notifications IN (0, 1))');
}
if (!userColumns.some((column) => column.name === 'preferred_language')) {
  db.exec("ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'sw'))");
}
if (!userColumns.some((column) => column.name === 'data_saver')) {
  db.exec('ALTER TABLE users ADD COLUMN data_saver INTEGER NOT NULL DEFAULT 0 CHECK (data_saver IN (0, 1))');
}
const reportColumns = db.pragma('table_info(reports)');
if (!reportColumns.some((column) => column.name === 'organization_id')) {
  db.exec('ALTER TABLE reports ADD COLUMN organization_id INTEGER REFERENCES organizations(id)');
}
if (!reportColumns.some((column) => column.name === 'assigned_reviewer_id')) {
  db.exec('ALTER TABLE reports ADD COLUMN assigned_reviewer_id INTEGER REFERENCES users(id)');
}
db.exec(`
  UPDATE reports SET organization_id = (
    SELECT organization_id FROM users WHERE users.id = reports.reporter_id
  ) WHERE organization_id IS NULL AND reporter_id IS NOT NULL
`);
const auditColumns = db.pragma('table_info(audit_logs)');
if (!auditColumns.some((column) => column.name === 'organization_id')) {
  db.exec('ALTER TABLE audit_logs ADD COLUMN organization_id INTEGER REFERENCES organizations(id)');
  db.exec(`UPDATE audit_logs SET organization_id = (
    SELECT organization_id FROM users WHERE users.id = audit_logs.actor_id
  ) WHERE actor_id IS NOT NULL`);
}
db.exec('CREATE INDEX IF NOT EXISTS audit_org_created_idx ON audit_logs(organization_id, created_at DESC)');
db.exec(`
  CREATE INDEX IF NOT EXISTS reports_org_queue_idx ON reports(organization_id, status, created_at);
  CREATE INDEX IF NOT EXISTS reports_assignee_idx ON reports(assigned_reviewer_id, status);
`);

const seedCategories = db.prepare('INSERT OR IGNORE INTO categories (name) VALUES (?)');
[
  'Physical assault',
  'Fighting',
  'Mob violence',
  'Armed attack',
  'Injury',
  'Reported death',
  'Property damage',
  'Theft or looting',
  'Political intimidation',
  'Political event disruption',
  'Displacement',
  'Community alert',
  'Other'
].forEach((name) => seedCategories.run(name));

module.exports = { db, resolvePath };
