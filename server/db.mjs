import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.mjs';

const dbDir = path.dirname(config.databasePath);
fs.mkdirSync(dbDir, { recursive: true });

export const db = new DatabaseSync(config.databasePath);

// Security & durability pragmas
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

// Schema definition
db.exec(`
  CREATE TABLE IF NOT EXISTS eway_bills (
    id TEXT PRIMARY KEY,
    ewb_number TEXT NOT NULL UNIQUE,
    supplier_gstin TEXT NOT NULL,
    recipient_gstin TEXT NOT NULL,
    cargo_description TEXT NOT NULL,
    cargo_value_inr INTEGER NOT NULL,
    origin_city TEXT NOT NULL,
    destination_city TEXT NOT NULL,
    corridor TEXT NOT NULL,
    distance_km INTEGER NOT NULL,
    remaining_km INTEGER NOT NULL,
    vehicle_number TEXT NOT NULL,
    transporter_name TEXT NOT NULL,
    last_fastag_plaza TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'IN_TRANSIT',
    part_b_updates_count INTEGER NOT NULL DEFAULT 1,
    auto_pilot_enabled INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS part_b_events (
    id TEXT PRIMARY KEY,
    eway_bill_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    previous_vehicle TEXT,
    new_vehicle TEXT,
    reason_code TEXT NOT NULL,
    nic_ack_ref TEXT NOT NULL,
    triggered_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (eway_bill_id) REFERENCES eway_bills(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS waitlist_leads (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    fleet_size TEXT DEFAULT 'enterprise',
    source_section TEXT DEFAULT 'chapter-08',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    actor TEXT NOT NULL,
    payload_summary TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS multi_vehicle_splits (
    id TEXT PRIMARY KEY,
    eway_bill_id TEXT NOT NULL,
    vehicle_number TEXT NOT NULL,
    quantity_units INTEGER NOT NULL,
    hub_location TEXT NOT NULL,
    nic_sub_ack TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (eway_bill_id) REFERENCES eway_bills(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS cewb_manifests (
    id TEXT PRIMARY KEY,
    cewb_number TEXT NOT NULL UNIQUE,
    vehicle_number TEXT NOT NULL,
    included_ewb_json TEXT NOT NULL,
    quarantined_ewb_json TEXT NOT NULL,
    nic_ack_ref TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS nic_retry_queue (
    id TEXT PRIMARY KEY,
    eway_bill_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'QUEUED',
    attempt_count INTEGER NOT NULL DEFAULT 1,
    backoff_seconds INTEGER NOT NULL DEFAULT 4,
    last_error TEXT NOT NULL,
    nic_ack_ref TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS alert_rules (
    id TEXT PRIMARY KEY,
    threshold_hours INTEGER NOT NULL,
    channel TEXT NOT NULL,
    action_label TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id TEXT PRIMARY KEY,
    target_erp TEXT NOT NULL,
    event_type TEXT NOT NULL,
    signature_preview TEXT NOT NULL,
    payload_summary TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DELIVERED',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_ewb_status ON eway_bills(status);
  CREATE INDEX IF NOT EXISTS idx_ewb_expires ON eway_bills(expires_at);
  CREATE INDEX IF NOT EXISTS idx_partb_bill ON part_b_events(eway_bill_id);
  CREATE INDEX IF NOT EXISTS idx_splits_bill ON multi_vehicle_splits(eway_bill_id);
`);

// Safe idempotent column migrations for ODC (20 km/day) & 360-day extension cap
const existingCols = new Set(db.prepare('PRAGMA table_info(eway_bills)').all().map((c) => c.name));
if (!existingCols.has('cargo_type')) {
  db.exec("ALTER TABLE eway_bills ADD COLUMN cargo_type TEXT NOT NULL DEFAULT 'REGULAR'");
}
if (!existingCols.has('extension_days_used')) {
  db.exec('ALTER TABLE eway_bills ADD COLUMN extension_days_used INTEGER NOT NULL DEFAULT 0');
}

/**
 * Append a tamper-evident SHA-256 hash-chained audit entry.
 */
export function appendAuditLog({ action, entityId, actor, payloadSummary }) {
  const last = db.prepare('SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1').get();
  const prevHash = last ? last.entry_hash : 'GENESIS_EWAYPILOT_V1';
  const timestamp = new Date().toISOString();
  const canonical = `${prevHash}|${action}|${entityId}|${actor}|${payloadSummary}|${timestamp}`;
  const entryHash = crypto.createHash('sha256').update(canonical).digest('hex');

  db.prepare(
    `INSERT INTO audit_logs (action, entity_id, actor, payload_summary, prev_hash, entry_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(action, entityId, actor, payloadSummary, prevHash, entryHash, timestamp);

  return { entryHash, prevHash, timestamp };
}

/**
 * Verify the entire audit log SHA-256 hash chain for tamper detection.
 */
export function verifyAuditChain() {
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY id ASC').all();
  let expectedPrev = 'GENESIS_EWAYPILOT_V1';
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return { valid: false, checked: rows.length, brokenAtId: row.id };
    }
    const canonical = `${row.prev_hash}|${row.action}|${row.entity_id}|${row.actor}|${row.payload_summary}|${row.created_at}`;
    const recomputed = crypto.createHash('sha256').update(canonical).digest('hex');
    if (recomputed !== row.entry_hash) {
      return { valid: false, checked: rows.length, brokenAtId: row.id };
    }
    expectedPrev = row.entry_hash;
  }
  return { valid: true, checked: rows.length, headHash: expectedPrev.slice(0, 16) };
}

/**
 * Seed realistic Indian highway freight E-Way Bills if table is empty.
 */
export function seedDatabaseIfEmpty() {
  // Always ensure default alert rules exist
  const rulesCount = db.prepare('SELECT COUNT(*) AS cnt FROM alert_rules').get().cnt;
  if (rulesCount === 0) {
    const insertRule = db.prepare(
      'INSERT INTO alert_rules (id, threshold_hours, channel, action_label, enabled) VALUES (?, ?, ?, ?, ?)'
    );
    insertRule.run('rule_8h', 8, 'WhatsApp + SMS', 'Notify driver & open legal 8-hr extension window', 1);
    insertRule.run('rule_4h', 4, 'Autopilot + Slack', 'Arm zero-touch NIC auto-extension if ETA drifts', 1);
    insertRule.run('rule_2h', 2, 'Emergency GST Desk', 'Escalate to regional GST compliance lead & hold checkpost', 1);
  }

  // RBAC users. Passwords come from the environment; without one the account gets a random password nobody knows.
  // Applied on every start, so a database seeded with the old published passwords is reset.
  const upsertUser = db.prepare(
    `INSERT INTO users (id, email, full_name, role, salt, password_hash) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, password_hash = excluded.password_hash`
  );
  const seedUsers = [
    ['usr_admin', 'admin@ewaypilot.in', 'Aarav Menon', 'ADMIN', process.env.DEMO_ADMIN_PASSWORD],
    ['usr_ops', 'ops@ewaypilot.in', 'Priya Nair', 'DISPATCHER', process.env.DEMO_DISPATCHER_PASSWORD],
    ['usr_audit', 'audit@ewaypilot.in', 'Vikram Iyer', 'AUDITOR', process.env.DEMO_AUDITOR_PASSWORD],
  ];
  for (const [id, email, fullName, role, password] of seedUsers) {
    const salt = crypto.randomBytes(16).toString('hex');
    const pwd = password && password.length >= 12 ? password : crypto.randomBytes(24).toString('hex');
    upsertUser.run(id, email, fullName, role, salt, crypto.scryptSync(pwd, salt, 64).toString('hex'));
  }

  const count = db.prepare('SELECT COUNT(*) AS cnt FROM eway_bills').get().cnt;
  if (count > 0) return;

  const now = Date.now();
  const hoursFromNow = (h) => new Date(now + h * 3600 * 1000).toISOString();

  const seedBills = [
    {
      id: 'ewb_01',
      ewb_number: '381492760412',
      supplier_gstin: '27AAACR5055K1Z5',
      recipient_gstin: '07AABCU9603R1ZM',
      cargo_description: 'Precision CNC Automotive Shafts (42 Pallets)',
      cargo_value_inr: 4850000,
      origin_city: 'Pune, MH',
      destination_city: 'Gurugram, HR',
      corridor: 'NH-48 Delhi–Mumbai',
      distance_km: 1412,
      remaining_km: 248,
      vehicle_number: 'MH12TR8842',
      transporter_name: 'VRL Corridor Express',
      last_fastag_plaza: 'Shahjahanpur Toll (NH-48)',
      status: 'EXPIRING_SOON',
      part_b_updates_count: 2,
      expires_at: hoursFromNow(1.7),
    },
    {
      id: 'ewb_02',
      ewb_number: '741905382619',
      supplier_gstin: '33AAECS2148H1Z1',
      recipient_gstin: '29AADCB2230M1ZP',
      cargo_description: 'Cold-Chain Pharmaceutical Vials (Reefer)',
      cargo_value_inr: 9200000,
      origin_city: 'Chennai, TN',
      destination_city: 'Bengaluru, KA',
      corridor: 'NH-44 North–South',
      distance_km: 348,
      remaining_km: 112,
      vehicle_number: 'TN09CX4410',
      transporter_name: 'BlueLine Cold Freight',
      last_fastag_plaza: 'Krishnagiri Plaza (NH-44)',
      status: 'PART_B_REQUIRED',
      part_b_updates_count: 1,
      expires_at: hoursFromNow(4.4),
    },
    {
      id: 'ewb_03',
      ewb_number: '592841037528',
      supplier_gstin: '24AABCT3518Q1Z2',
      recipient_gstin: '19AAACG0182E1Z7',
      cargo_description: 'Industrial Polymer Granules (28 MT)',
      cargo_value_inr: 3420000,
      origin_city: 'Vadodara, GJ',
      destination_city: 'Kolkata, WB',
      corridor: 'NH-16 East Coast',
      distance_km: 1860,
      remaining_km: 690,
      vehicle_number: 'GJ06BT9104',
      transporter_name: 'TCI Freight Spine',
      last_fastag_plaza: 'Kharagpur West Toll (NH-16)',
      status: 'IN_TRANSIT',
      part_b_updates_count: 3,
      expires_at: hoursFromNow(14.2),
    },
    {
      id: 'ewb_04',
      ewb_number: '814029563104',
      supplier_gstin: '09AAACP4912F1Z9',
      recipient_gstin: '36AABCH7710L1Z4',
      cargo_description: 'Solar Photovoltaic Inverters & Switchgear',
      cargo_value_inr: 6150000,
      origin_city: 'Noida, UP',
      destination_city: 'Hyderabad, TS',
      corridor: 'NH-44 North–South',
      distance_km: 1540,
      remaining_km: 410,
      vehicle_number: 'UP16DT5521',
      transporter_name: 'Rivigo Relay Fleet',
      last_fastag_plaza: 'Adilabad Bypass Toll (NH-44)',
      status: 'AUTO_EXTENDED',
      part_b_updates_count: 2,
      expires_at: hoursFromNow(22.5),
    },
    {
      id: 'ewb_05',
      ewb_number: '663184920755',
      supplier_gstin: '27AADCF8019D1Z3',
      recipient_gstin: '32AAACV4420N1Z8',
      cargo_description: 'Marine-Grade Steel Valves & Flanges',
      cargo_value_inr: 2780000,
      origin_city: 'Navi Mumbai, MH',
      destination_city: 'Kochi, KL',
      corridor: 'NH-66 West Coast',
      distance_km: 1320,
      remaining_km: 185,
      vehicle_number: 'MH43AW7033',
      transporter_name: 'Konkan Heavy Haul',
      last_fastag_plaza: 'Mangaluru Surathkal (NH-66)',
      status: 'EXPIRING_SOON',
      part_b_updates_count: 1,
      expires_at: hoursFromNow(2.9),
    },
  ];

  const insertBill = db.prepare(`
    INSERT INTO eway_bills (
      id, ewb_number, supplier_gstin, recipient_gstin, cargo_description,
      cargo_value_inr, origin_city, destination_city, corridor,
      distance_km, remaining_km, vehicle_number, transporter_name,
      last_fastag_plaza, status, part_b_updates_count, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertEvent = db.prepare(`
    INSERT INTO part_b_events (
      id, eway_bill_id, event_type, previous_vehicle, new_vehicle,
      reason_code, nic_ack_ref, triggered_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const b of seedBills) {
    insertBill.run(
      b.id, b.ewb_number, b.supplier_gstin, b.recipient_gstin, b.cargo_description,
      b.cargo_value_inr, b.origin_city, b.destination_city, b.corridor,
      b.distance_km, b.remaining_km, b.vehicle_number, b.transporter_name,
      b.last_fastag_plaza, b.status, b.part_b_updates_count, b.expires_at
    );
  }

  insertEvent.run(
    'evt_seed_01',
    'ewb_04',
    'AUTO_EXTEND',
    'UP16DT5521',
    'UP16DT5521',
    'CONGESTION_ETA_DRIFT',
    'NIC-EXT-9941820',
    'ewaypilot-daemon'
  );
  insertEvent.run(
    'evt_seed_02',
    'ewb_01',
    'PART_B_SWAP',
    'MH12PQ1108',
    'MH12TR8842',
    'TRANSHIPMENT_BREAKDOWN',
    'NIC-PTB-8834219',
    'ewaypilot-daemon'
  );

  appendAuditLog({
    action: 'SYSTEM_BOOTSTRAP',
    entityId: 'ewaypilot_db',
    actor: 'system',
    payloadSummary: 'Seeded 5 active corridor E-Way Bills with WAL & hash-chain audit.',
  });
}
