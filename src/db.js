const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

function resolvePath(value, fallback) {
  const resolved = path.resolve(value || fallback);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return resolved;
}

const databasePath = resolvePath(process.env.DATABASE_PATH, './data/civicwatch.sqlite');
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
    reporter_id INTEGER REFERENCES users(id),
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
    notes TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY,
    actor_id INTEGER REFERENCES users(id),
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
  CREATE INDEX IF NOT EXISTS reports_status_created_idx ON reports(status, created_at DESC);
  CREATE INDEX IF NOT EXISTS reports_category_date_idx ON reports(category_id, incident_date);
  CREATE INDEX IF NOT EXISTS reports_location_idx ON reports(county, sub_county, ward);
  CREATE INDEX IF NOT EXISTS reports_incident_idx ON reports(incident_id);
  CREATE INDEX IF NOT EXISTS evidence_report_idx ON evidence(report_id);
  CREATE INDEX IF NOT EXISTS audit_object_idx ON audit_logs(object_type, object_id, created_at);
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
