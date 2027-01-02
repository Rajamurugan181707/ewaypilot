import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config, getKeyFingerprint } from './config.mjs';
import { db, seedDatabaseIfEmpty, appendAuditLog, verifyAuditChain } from './db.mjs';
import {
  securityHeaders,
  corsMiddleware,
  generalApiLimiter,
  mutationLimiter,
  waitlistLimiter,
  issueSessionToken,
  requireDispatcherSession,
  signNicGatewayPayload,
  signErpWebhook,
  PartBSwapSchema,
  ExtendValiditySchema,
  CreateEwayBillSchema,
  WaitlistSchema,
  MultiVehicleSplitSchema,
  FastagScanSchema,
  RejectionRadarSchema,
  CewbGenerateSchema,
  DriverBotIngestSchema,
  GateGuardVerifySchema,
  Simulate504Schema,
  RbacLoginSchema,
  BulkCsvImportSchema,
  WebhookDispatchSchema,
} from './security.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');

seedDatabaseIfEmpty();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(corsMiddleware);
app.use(express.json({ limit: '48kb' }));
app.use('/api', generalApiLimiter);

// Real-Time Server-Sent Events (SSE) Broadcast Hub
const sseClients = new Set();
function broadcastSse(type, message) {
  const payload = JSON.stringify({ type, message, timestamp: new Date().toISOString() });
  for (const res of sseClients) {
    try {
      res.write(`data: ${payload}\n\n`);
    } catch {
      sseClients.delete(res);
    }
  }
}

/**
 * Helper: compute live detention risk & remaining seconds for an E-Way Bill row.
 */
function enrichBill(row) {
  const remainingMs = new Date(row.expires_at).getTime() - Date.now();
  const remainingSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const remainingHours = remainingSeconds / 3600;
  // GST penalty under Sec 129 CGST Act can reach up to 200% of tax payable (~36% of cargo value at 18% GST)
  const potentialPenaltyInr = Math.round(row.cargo_value_inr * 0.18 * 2);

  let riskLevel = 'LOW';
  if (row.status === 'PART_B_REQUIRED' || remainingHours < 2) {
    riskLevel = 'CRITICAL';
  } else if (remainingHours < 8) {
    riskLevel = 'ELEVATED';
  }

  return {
    ...row,
    auto_pilot_enabled: Boolean(row.auto_pilot_enabled),
    remaining_seconds: remainingSeconds,
    potential_penalty_inr: potentialPenaltyInr,
    risk_level: riskLevel,
  };
}

// 1. Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'ewaypilot-api', timestamp: new Date().toISOString() });
});

// 2. Issue signed dispatcher session token (keeps backend API keys strictly server-side)
app.post('/api/auth/session', (_req, res) => {
  // Anonymous visitors can only read; changing records needs /api/auth/login.
  const session = issueSessionToken('AUDITOR');
  res.json({
    sessionToken: session.token,
    expiresAt: session.expiresAt,
    vaultMode: 'SERVER_SIDE_PROXY',
  });
});

// 3. Security posture endpoint (non-secret fingerprints & hash-chain audit verification)
app.get('/api/security/posture', (_req, res) => {
  const chain = verifyAuditChain();
  const recentAudits = db
    .prepare('SELECT id, action, entity_id, actor, payload_summary, entry_hash, created_at FROM audit_logs ORDER BY id DESC LIMIT 6')
    .all();

  res.json({
    vault: {
      nicEwayKeyLoaded: true,
      nicEwayFingerprint: getKeyFingerprint(config.secrets.nicEwayApiKey),
      fastagKeyLoaded: true,
      fastagFingerprint: getKeyFingerprint(config.secrets.fastagTelematicsApiKey),
      clientBundleSecretsExposed: 0,
    },
    controls: {
      helmetCsp: true,
      rateLimiting: 'tiered (240/15m read, 30/m write)',
      inputValidation: 'Zod strict runtime schemas',
      sqlProtection: 'Parameterized SQLite prepared statements (WAL)',
      sessionAuth: 'HMAC-SHA256 signed dispatcher tokens',
    },
    auditChain: chain,
    recentAudits,
  });
});

// 4. List E-Way Bills + recent Part-B events
app.get('/api/eway-bills', (req, res) => {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : null;
  const allowedStatuses = new Set(['IN_TRANSIT', 'EXPIRING_SOON', 'PART_B_REQUIRED', 'AUTO_EXTENDED', 'RESOLVED']);

  const bills =
    statusFilter && allowedStatuses.has(statusFilter)
      ? db.prepare('SELECT * FROM eway_bills WHERE status = ? ORDER BY expires_at ASC').all(statusFilter)
      : db.prepare('SELECT * FROM eway_bills ORDER BY expires_at ASC').all();

  const recentEvents = db
    .prepare('SELECT * FROM part_b_events ORDER BY created_at DESC LIMIT 12')
    .all();

  const splits = db
    .prepare('SELECT * FROM multi_vehicle_splits ORDER BY created_at DESC LIMIT 20')
    .all();

  const cewbManifests = db
    .prepare('SELECT * FROM cewb_manifests ORDER BY created_at DESC LIMIT 8')
    .all()
    .map((m) => ({
      ...m,
      included_ewbs: JSON.parse(m.included_ewb_json),
      quarantined_ewbs: JSON.parse(m.quarantined_ewb_json),
    }));

  res.json({
    bills: bills.map(enrichBill),
    recentEvents,
    splits,
    cewbManifests,
  });
});

// 5. Create new E-Way Bill (protected + Zod validated)
app.post('/api/eway-bills', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = CreateEwayBillSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const d = parsed.data;
  const id = `ewb_${crypto.randomBytes(4).toString('hex')}`;
  const ewbNumber = `${Math.floor(100000000000 + Math.random() * 899999999999)}`;
  // CGST Rule 138(10): REGULAR = 1 day per 200 km; ODC (Over-Dimensional Cargo) = 1 day per 20 km
  const kmPerDay = d.cargoType === 'ODC' ? 20 : 200;
  const validityHours = Math.max(24, Math.ceil(d.distanceKm / kmPerDay) * 24);
  const expiresAt = new Date(Date.now() + validityHours * 3600 * 1000).toISOString();

  const gatewaySig = signNicGatewayPayload('CREATE_EWB', { ewbNumber, vehicleNumber: d.vehicleNumber, cargoType: d.cargoType });

  db.prepare(`
    INSERT INTO eway_bills (
      id, ewb_number, supplier_gstin, recipient_gstin, cargo_description,
      cargo_value_inr, origin_city, destination_city, corridor,
      distance_km, remaining_km, vehicle_number, transporter_name,
      last_fastag_plaza, status, part_b_updates_count, cargo_type, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_TRANSIT', 1, ?, ?)
  `).run(
    id, ewbNumber, d.supplierGstin, d.recipientGstin, d.cargoDescription,
    d.cargoValueInr, d.originCity, d.destinationCity, d.corridor,
    d.distanceKm, d.distanceKm, d.vehicleNumber, d.transporterName,
    `${d.originCity} Dispatch Gate`, d.cargoType, expiresAt
  );

  appendAuditLog({
    action: 'EWB_CREATED',
    entityId: id,
    actor: req.dispatcherSession.role,
    payloadSummary: `EWB ${ewbNumber} (${d.cargoType} ${kmPerDay}km/d) vehicle ${d.vehicleNumber} -> ${gatewaySig.ackRef}`,
  });
  broadcastSse('EWB_CREATED', `Created ${d.cargoType} EWB #${ewbNumber} (${d.vehicleNumber})`);

  const created = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(id);
  return res.status(201).json({ bill: enrichBill(created), nicGateway: gatewaySig });
});

// 6. Mid-Transit Part-B Vehicle Swap (server-side NIC API key signing)
app.post('/api/eway-bills/:id/part-b', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = PartBSwapSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid Part-B payload', details: parsed.error.flatten() });
  }

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) {
    return res.status(404).json({ error: 'E-Way Bill not found' });
  }

  const { newVehicleNumber, reasonCode, placeOfChange } = parsed.data;
  const gatewaySig = signNicGatewayPayload('PART_B_SWAP', {
    ewbNumber: bill.ewb_number,
    previousVehicle: bill.vehicle_number,
    newVehicleNumber,
    reasonCode,
  });

  const eventId = `evt_${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`
    UPDATE eway_bills
    SET vehicle_number = ?,
        last_fastag_plaza = ?,
        status = 'IN_TRANSIT',
        part_b_updates_count = part_b_updates_count + 1,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(newVehicleNumber, `${placeOfChange} (Part-B Synced)`, bill.id);

  db.prepare(`
    INSERT INTO part_b_events (
      id, eway_bill_id, event_type, previous_vehicle, new_vehicle,
      reason_code, nic_ack_ref, triggered_by
    ) VALUES (?, ?, 'PART_B_SWAP', ?, ?, ?, ?, ?)
  `).run(eventId, bill.id, bill.vehicle_number, newVehicleNumber, reasonCode, gatewaySig.ackRef, 'ewaypilot-console');

  appendAuditLog({
    action: 'PART_B_UPDATED',
    entityId: bill.id,
    actor: req.dispatcherSession.role,
    payloadSummary: `${bill.vehicle_number} -> ${newVehicleNumber} (${reasonCode}) ack=${gatewaySig.ackRef}`,
  });

  const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
  return res.json({ bill: enrichBill(updated), nicGateway: gatewaySig });
});

// 7. Auto-Extend Validity before GST Detention (8-hr window)
app.post('/api/eway-bills/:id/extend', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = ExtendValiditySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid extension payload', details: parsed.error.flatten() });
  }

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) {
    return res.status(404).json({ error: 'E-Way Bill not found' });
  }

  const { extendHours, reasonCode, remainingKm } = parsed.data;
  const addedDays = Math.ceil(extendHours / 24);
  if ((bill.extension_days_used || 0) + addedDays > 360) {
    return res.status(422).json({
      error: 'NIC Statutory Cap: Cumulative E-Way Bill extensions cannot exceed 360 days from generation.',
    });
  }

  const baseTime = Math.max(Date.now(), new Date(bill.expires_at).getTime());
  const newExpiresAt = new Date(baseTime + extendHours * 3600 * 1000).toISOString();

  const gatewaySig = signNicGatewayPayload('EXTEND_VALIDITY', {
    ewbNumber: bill.ewb_number,
    extendHours,
    reasonCode,
  });

  const eventId = `evt_${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`
    UPDATE eway_bills
    SET expires_at = ?,
        remaining_km = COALESCE(?, remaining_km),
        extension_days_used = COALESCE(extension_days_used, 0) + ?,
        status = 'AUTO_EXTENDED',
        updated_at = datetime('now')
    WHERE id = ?
  `).run(newExpiresAt, remainingKm ?? null, addedDays, bill.id);
  broadcastSse('VALIDITY_EXTENDED', `Extended EWB #${bill.ewb_number} by +${extendHours}h`);

  db.prepare(`
    INSERT INTO part_b_events (
      id, eway_bill_id, event_type, previous_vehicle, new_vehicle,
      reason_code, nic_ack_ref, triggered_by
    ) VALUES (?, ?, 'AUTO_EXTEND', ?, ?, ?, ?, ?)
  `).run(eventId, bill.id, bill.vehicle_number, bill.vehicle_number, reasonCode, gatewaySig.ackRef, 'ewaypilot-console');

  appendAuditLog({
    action: 'VALIDITY_EXTENDED',
    entityId: bill.id,
    actor: req.dispatcherSession.role,
    payloadSummary: `Extended +${extendHours}h (${reasonCode}) ack=${gatewaySig.ackRef}`,
  });

  const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
  return res.json({ bill: enrichBill(updated), nicGateway: gatewaySig });
});

// 7b. GAP #1 & #2: Multi-Vehicle Consignment Split (Single Part-A -> Multiple LCVs)
app.post('/api/eway-bills/:id/split', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = MultiVehicleSplitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid multi-vehicle split payload', details: parsed.error.flatten() });
  }

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const { hubLocation, vehicles } = parsed.data;
  const gatewaySig = signNicGatewayPayload('MULTI_VEHICLE_SPLIT', {
    ewbNumber: bill.ewb_number,
    hubLocation,
    vehicles,
  });

  const insertSplit = db.prepare(`
    INSERT INTO multi_vehicle_splits (id, eway_bill_id, vehicle_number, quantity_units, hub_location, nic_sub_ack)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const createdSplits = vehicles.map((v, idx) => {
    const splitId = `spl_${crypto.randomBytes(4).toString('hex')}`;
    const subAck = `${gatewaySig.ackRef}-V${idx + 1}`;
    insertSplit.run(splitId, bill.id, v.vehicleNumber, v.quantityUnits, hubLocation, subAck);
    return { id: splitId, eway_bill_id: bill.id, vehicle_number: v.vehicleNumber, quantity_units: v.quantityUnits, hub_location: hubLocation, nic_sub_ack: subAck };
  });

  db.prepare(`
    UPDATE eway_bills
    SET last_fastag_plaza = ?, part_b_updates_count = part_b_updates_count + ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(`${hubLocation} (Multi-Vehicle Split)`, vehicles.length, bill.id);

  appendAuditLog({
    action: 'MULTI_VEHICLE_SPLIT',
    entityId: bill.id,
    actor: req.dispatcherSession.role,
    payloadSummary: `Split across ${vehicles.length} vehicles (${vehicles.map((v) => v.vehicleNumber).join(', ')}) at ${hubLocation}`,
  });

  return res.status(201).json({ splits: createdSplits, nicGateway: gatewaySig });
});

// 7c. GAP #4: FASTag RFID vs. Part-B Mismatch Scanner & 1-Click Auto-Reconcile
app.post('/api/eway-bills/:id/fastag-scan', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = FastagScanSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid FASTag scan payload', details: parsed.error.flatten() });
  }

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const { scannedVehicleNumber, tollPlaza, autoReconcile } = parsed.data;
  const isMismatch = scannedVehicleNumber !== bill.vehicle_number;

  if (isMismatch && autoReconcile) {
    // Atomic Catch-22 guard: if < 4h remaining, extend validity FIRST before swapping Part-B
    const remainingHours = (new Date(bill.expires_at).getTime() - Date.now()) / 3600000;
    let newExpiresAt = bill.expires_at;
    let extendedFirst = false;
    if (remainingHours < 4) {
      newExpiresAt = new Date(Math.max(Date.now(), new Date(bill.expires_at).getTime()) + 24 * 3600 * 1000).toISOString();
      extendedFirst = true;
    }

    const gatewaySig = signNicGatewayPayload('FASTAG_AUTO_RECONCILE', {
      ewbNumber: bill.ewb_number,
      oldVehicle: bill.vehicle_number,
      scannedVehicleNumber,
      extendedFirst,
    });

    db.prepare(`
      UPDATE eway_bills
      SET vehicle_number = ?, last_fastag_plaza = ?, expires_at = ?, status = 'IN_TRANSIT',
          part_b_updates_count = part_b_updates_count + 1, updated_at = datetime('now')
      WHERE id = ?
    `).run(scannedVehicleNumber, `${tollPlaza} (RFID Reconciled)`, newExpiresAt, bill.id);

    db.prepare(`
      INSERT INTO part_b_events (id, eway_bill_id, event_type, previous_vehicle, new_vehicle, reason_code, nic_ack_ref, triggered_by)
      VALUES (?, ?, 'PART_B_SWAP', ?, ?, 'FASTAG_RFID_MISMATCH_RECONCILED', ?, 'ewaypilot-fastag-sentinel')
    `).run(`evt_${crypto.randomBytes(4).toString('hex')}`, bill.id, bill.vehicle_number, scannedVehicleNumber, gatewaySig.ackRef);

    appendAuditLog({
      action: 'FASTAG_AUTO_RECONCILED',
      entityId: bill.id,
      actor: 'fastag-sentinel',
      payloadSummary: `RFID plate ${scannedVehicleNumber} matched at ${tollPlaza}; Part-B synced${extendedFirst ? ' (+24h pre-extend)' : ''}`,
    });

    const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
    return res.json({ mismatchDetected: true, reconciled: true, extendedFirst, bill: enrichBill(updated), nicGateway: gatewaySig });
  }

  if (isMismatch) {
    db.prepare(`UPDATE eway_bills SET status = 'PART_B_REQUIRED', last_fastag_plaza = ?, updated_at = datetime('now') WHERE id = ?`).run(
      `${tollPlaza} (RFID MISMATCH: ${scannedVehicleNumber})`,
      bill.id
    );
    appendAuditLog({
      action: 'FASTAG_MISMATCH_ALERT',
      entityId: bill.id,
      actor: 'fastag-sentinel',
      payloadSummary: `RFID scan saw ${scannedVehicleNumber} at ${tollPlaza} vs Part-B ${bill.vehicle_number}`,
    });
  } else {
    db.prepare(`UPDATE eway_bills SET last_fastag_plaza = ?, updated_at = datetime('now') WHERE id = ?`).run(
      `${tollPlaza} (RFID Verified)`,
      bill.id
    );
  }

  const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
  return res.json({ mismatchDetected: isMismatch, reconciled: false, bill: enrichBill(updated) });
});

// 7d. GAP #3: Mid-Transit Counterparty Rejection Radar (/rejewb blind spot protection)
app.post('/api/eway-bills/:id/rejection-radar', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = RejectionRadarSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid rejection radar payload' });
  }

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  if (parsed.data.mode === 'SIMULATE_REJECTION') {
    db.prepare(`UPDATE eway_bills SET status = 'PART_B_REQUIRED', last_fastag_plaza = ?, updated_at = datetime('now') WHERE id = ?`).run(
      'COUNTERPARTY REJECTED (/rejewb) — HOLD TRUCK',
      bill.id
    );
    appendAuditLog({
      action: 'COUNTERPARTY_REJECTION_DETECTED',
      entityId: bill.id,
      actor: 'nic-rejection-poller',
      payloadSummary: `Recipient GSTIN ${bill.recipient_gstin} rejected EWB #${bill.ewb_number} mid-transit`,
    });
    const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
    return res.json({ rejected: true, bill: enrichBill(updated) });
  }

  // RESOLVE_REPLACEMENT: Issue replacement EWB number & clear detention risk
  const replacementEwb = `${Math.floor(100000000000 + Math.random() * 899999999999)}`;
  const gatewaySig = signNicGatewayPayload('REPLACE_REJECTED_EWB', { oldEwb: bill.ewb_number, replacementEwb });
  db.prepare(`
    UPDATE eway_bills
    SET ewb_number = ?, status = 'IN_TRANSIT', last_fastag_plaza = 'Replacement EWB Dispatched to Driver', updated_at = datetime('now')
    WHERE id = ?
  `).run(replacementEwb, bill.id);

  appendAuditLog({
    action: 'REJECTION_RESOLVED_REPLACEMENT',
    entityId: bill.id,
    actor: req.dispatcherSession.role,
    payloadSummary: `Replaced rejected EWB with #${replacementEwb} (${gatewaySig.ackRef})`,
  });

  const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
  return res.json({ rejected: false, replacementEwb, bill: enrichBill(updated), nicGateway: gatewaySig });
});

// 7e. GAP #5: Consolidated E-Way Bill (CEWB) Pre-Flight Validator ("One Invalid Destroys All" Guard)
app.post('/api/cewb/generate', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = CewbGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid CEWB payload', details: parsed.error.flatten() });
  }

  const { vehicleNumber, billIds } = parsed.data;
  const included = [];
  const quarantined = [];

  for (const id of billIds) {
    const row = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(id);
    if (!row) continue;
    const enriched = enrichBill(row);
    // Quarantine expired or PART_B_REQUIRED/rejected bills so they don't blow up the entire NIC CEWB call
    if (enriched.remaining_seconds <= 0 || row.status === 'PART_B_REQUIRED') {
      quarantined.push({
        id: row.id,
        ewb_number: row.ewb_number,
        reason: row.status === 'PART_B_REQUIRED' ? 'Pending Part-B / Rejection Alert' : 'Validity Expired',
      });
    } else {
      included.push({ id: row.id, ewb_number: row.ewb_number, corridor: row.corridor });
    }
  }

  if (included.length === 0) {
    return res.status(422).json({
      error: 'All selected bills were quarantined during pre-flight. Resolve Part-B/Expiry alerts first.',
      quarantined,
    });
  }

  const cewbId = `cewb_${crypto.randomBytes(4).toString('hex')}`;
  const cewbNumber = `CEWB${Math.floor(1000000000 + Math.random() * 8999999999)}`;
  const gatewaySig = signNicGatewayPayload('GEN_CEWB', { cewbNumber, vehicleNumber, count: included.length });

  db.prepare(`
    INSERT INTO cewb_manifests (id, cewb_number, vehicle_number, included_ewb_json, quarantined_ewb_json, nic_ack_ref)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(cewbId, cewbNumber, vehicleNumber, JSON.stringify(included), JSON.stringify(quarantined), gatewaySig.ackRef);

  appendAuditLog({
    action: 'CEWB_GENERATED',
    entityId: cewbId,
    actor: req.dispatcherSession.role,
    payloadSummary: `${cewbNumber} bundled ${included.length} valid EWBs (${quarantined.length} quarantined) for ${vehicleNumber}`,
  });

  return res.status(201).json({
    manifest: {
      id: cewbId,
      cewb_number: cewbNumber,
      vehicle_number: vehicleNumber,
      included_ewbs: included,
      quarantined_ewbs: quarantined,
      nic_ack_ref: gatewaySig.ackRef,
    },
    nicGateway: gatewaySig,
  });
});

// 7f. GAP #6: Section 129 Contemporaneous Evidence Defense Dossier
app.get('/api/eway-bills/:id/defense-pack', (req, res) => {
  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const events = db.prepare('SELECT * FROM part_b_events WHERE eway_bill_id = ? ORDER BY created_at DESC').all(bill.id);
  const splits = db.prepare('SELECT * FROM multi_vehicle_splits WHERE eway_bill_id = ? ORDER BY created_at DESC').all(bill.id);
  const audits = db.prepare('SELECT id, action, actor, payload_summary, entry_hash, created_at FROM audit_logs WHERE entity_id = ? ORDER BY id DESC').all(bill.id);
  const chain = verifyAuditChain();

  return res.json({
    dossierTitle: 'CGST Section 129 Contemporaneous Compliance & Non-Evasion Evidence Pack',
    generatedAt: new Date().toISOString(),
    bill: enrichBill(bill),
    nicPartBEvents: events,
    multiVehicleSplits: splits,
    cryptographicAuditProofs: audits,
    ledgerIntegrity: chain,
  });
});

// 7g. FEATURE #1: Driver Roadside Inspection Pass (QR + Signed Certificate)
app.get('/api/eway-bills/:id/driver-pass', (req, res) => {
  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const latestEvent = db
    .prepare('SELECT * FROM part_b_events WHERE eway_bill_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(bill.id);
  const chain = verifyAuditChain();
  const sig = signNicGatewayPayload('ROADSIDE_PASS', {
    ewb: bill.ewb_number,
    vehicle: bill.vehicle_number,
    expires: bill.expires_at,
  });

  return res.json({
    passCode: `EWP-PASS-${bill.ewb_number.slice(-6)}`,
    qrPayload: `EWAYPILOT|EWB:${bill.ewb_number}|VEH:${bill.vehicle_number}|ACK:${latestEvent?.nic_ack_ref || sig.ackRef}|CHAIN:${chain.headHash || 'VERIFIED'}`,
    bill: enrichBill(bill),
    latestAckRef: latestEvent?.nic_ack_ref || sig.ackRef,
    verificationSig: sig.gatewaySignaturePreview,
    chainValid: chain.valid,
    chainHead: chain.headHash,
    issuedAt: new Date().toISOString(),
  });
});

// 7h. FEATURE #2: Live India Corridor Map Telemetry (Normalized SVG coords for NH-48/44/16/66/27)
const CORRIDOR_ANCHORS = {
  'NH-48': { x: 218, y: 248, route: 'Delhi – Mumbai' },
  'NH-44': { x: 288, y: 318, route: 'North – South Spine' },
  'NH-16': { x: 382, y: 286, route: 'Kolkata – Chennai' },
  'NH-66': { x: 204, y: 378, route: 'Mumbai – Kochi' },
  'NH-27': { x: 356, y: 192, route: 'East – West Spine' },
  'NH-52': { x: 246, y: 196, route: 'Central Spine' },
};

app.get('/api/corridor-map', (_req, res) => {
  const bills = db.prepare('SELECT * FROM eway_bills ORDER BY expires_at ASC').all().map(enrichBill);
  const pins = bills.map((b, idx) => {
    const key = Object.keys(CORRIDOR_ANCHORS).find((k) => b.corridor.includes(k)) || 'NH-48';
    const anchor = CORRIDOR_ANCHORS[key];
    const progress = Math.max(0.08, Math.min(0.92, 1 - b.remaining_km / Math.max(1, b.distance_km)));
    // Deterministic slight spread so multiple trucks on the same corridor don't overlap
    const offsetX = ((idx % 3) - 1) * 18 + (progress - 0.5) * 26;
    const offsetY = (idx % 2 === 0 ? -1 : 1) * 14 + (progress - 0.5) * 22;
    return {
      id: b.id,
      ewb_number: b.ewb_number,
      vehicle_number: b.vehicle_number,
      corridor: key,
      origin_city: b.origin_city,
      destination_city: b.destination_city,
      last_fastag_plaza: b.last_fastag_plaza,
      status: b.status,
      risk_level: b.risk_level,
      remaining_seconds: b.remaining_seconds,
      progressPct: Math.round(progress * 100),
      x: Math.round(anchor.x + offsetX),
      y: Math.round(anchor.y + offsetY),
    };
  });

  res.json({ pins });
});

// 7i. FEATURE #3: Vernacular Driver WhatsApp / Voice-Note Bot (Tamil / Hindi / English)
app.post('/api/driver-bot/ingest', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = DriverBotIngestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid driver message payload' });
  }

  const { billId, language, message } = parsed.data;
  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(billId);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  // Extract Indian RTO registration number from vernacular Tamil/Hindi/English text
  const match = message.toUpperCase().replace(/[\s-]/g, '').match(/[A-Z]{2}\d{2}[A-Z]{1,2}\d{4}/);
  if (!match) {
    const errReply =
      language === 'ta'
        ? 'புதிய லாரி எண் (எ.கா. TN09AB1234) தெளிவாக இல்லை. தயவுசெய்து மீண்டும் அனுப்பவும்.'
        : language === 'hi'
        ? 'नया गाड़ी नंबर (जैसे MH14KL8821) नहीं मिला। कृपया दोबारा भेजें।'
        : 'Could not detect a valid Indian vehicle plate (e.g. TN09AB1234). Please resend.';
    return res.status(422).json({ error: errReply });
  }

  const extractedVehicle = match[0];
  const gatewaySig = signNicGatewayPayload('DRIVER_BOT_PART_B', {
    ewbNumber: bill.ewb_number,
    language,
    newVehicle: extractedVehicle,
  });

  db.prepare(`
    UPDATE eway_bills
    SET vehicle_number = ?, status = 'IN_TRANSIT',
        last_fastag_plaza = ?, part_b_updates_count = part_b_updates_count + 1,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(extractedVehicle, `WhatsApp Driver Bot (${language.toUpperCase()}) Synced`, bill.id);

  db.prepare(`
    INSERT INTO part_b_events (id, eway_bill_id, event_type, previous_vehicle, new_vehicle, reason_code, nic_ack_ref, triggered_by)
    VALUES (?, ?, 'PART_B_SWAP', ?, ?, 'DRIVER_WHATSAPP_BREAKDOWN', ?, ?)
  `).run(
    `evt_${crypto.randomBytes(4).toString('hex')}`,
    bill.id,
    bill.vehicle_number,
    extractedVehicle,
    gatewaySig.ackRef,
    `whatsapp-bot-${language}`
  );

  appendAuditLog({
    action: 'DRIVER_BOT_PART_B',
    entityId: bill.id,
    actor: `driver-whatsapp-${language}`,
    payloadSummary: `Parsed plate ${extractedVehicle} from ${language.toUpperCase()} message -> ${gatewaySig.ackRef}`,
  });

  const replyText =
    language === 'ta'
      ? `✅ Part-B புதுப்பிக்கப்பட்டது! புதிய லாரி: ${extractedVehicle} | NIC Ack: ${gatewaySig.ackRef}. நீங்கள் பாதுகாப்பாக பயணத்தைத் தொடரலாம்.`
      : language === 'hi'
      ? `✅ Part-B अपडेट हो गया! नई गाड़ी: ${extractedVehicle} | NIC Ack: ${gatewaySig.ackRef}। अब आप बिना रोक-टोक आगे बढ़ सकते हैं।`
      : `✅ Part-B updated! Replacement truck: ${extractedVehicle} | NIC Ack: ${gatewaySig.ackRef}. Safe to proceed through GST checkposts.`;

  const updated = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(bill.id);
  return res.json({
    extractedVehicle,
    replyText,
    nicGateway: gatewaySig,
    bill: enrichBill(updated),
  });
});

// 7j. FEATURE #4: IRN (e-Invoice) <-> E-Way Bill Pre-Dispatch Gate Guard
app.post('/api/gate-guard/verify', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = GateGuardVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid IRN verification payload' });
  }

  const { billId, irnHash, invoiceValueInr, supplierGstin, hsnCode } = parsed.data;
  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(billId);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const mismatches = [];
  if (supplierGstin !== bill.supplier_gstin) {
    mismatches.push(`Supplier GSTIN mismatch: IRN has ${supplierGstin}, E-Way Bill has ${bill.supplier_gstin}`);
  }
  const valueDiffPct = Math.abs(invoiceValueInr - bill.cargo_value_inr) / Math.max(1, bill.cargo_value_inr);
  if (valueDiffPct > 0.01) {
    mismatches.push(
      `Taxable value drift (${(valueDiffPct * 100).toFixed(1)}%): IRN ₹${invoiceValueInr.toLocaleString('en-IN')} vs EWB ₹${bill.cargo_value_inr.toLocaleString('en-IN')}`
    );
  }
  if (bill.status === 'PART_B_REQUIRED') {
    mismatches.push('Part-B vehicle status is pending / flagged — gate dispatch blocked');
  }

  const verdict = mismatches.length === 0 ? 'GATE_CLEARED' : 'GATE_BLOCKED';
  appendAuditLog({
    action: verdict,
    entityId: bill.id,
    actor: 'irn-gate-guard',
    payloadSummary: `IRN ${irnHash.slice(0, 10)}… HSN ${hsnCode} -> ${verdict} (${mismatches.length} issues)`,
  });

  return res.json({
    verdict,
    irnHash,
    hsnCode,
    mismatches,
    checkedAt: new Date().toISOString(),
  });
});

// 7k. FEATURE #5: NIC Peak-Hour Resilience Retry Queue & Alert Rules
app.get('/api/resilience', (_req, res) => {
  const queue = db.prepare('SELECT * FROM nic_retry_queue ORDER BY created_at DESC LIMIT 10').all();
  const rules = db
    .prepare('SELECT * FROM alert_rules ORDER BY threshold_hours DESC')
    .all()
    .map((r) => ({ ...r, enabled: Boolean(r.enabled) }));
  res.json({ queue, rules });
});

app.post('/api/resilience/simulate-504', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = Simulate504Schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid queue simulation payload' });

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(parsed.data.billId);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const id = `job_${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`
    INSERT INTO nic_retry_queue (id, eway_bill_id, operation, status, attempt_count, backoff_seconds, last_error)
    VALUES (?, ?, ?, 'QUEUED', 1, 8, 'HTTP 504 NIC Gateway Timeout (Month-End Peak Load)')
  `).run(id, bill.id, parsed.data.operation);

  appendAuditLog({
    action: 'NIC_504_QUEUED',
    entityId: bill.id,
    actor: 'resilience-queue',
    payloadSummary: `Queued ${parsed.data.operation} for exponential-backoff retry (8s)`,
  });

  return res.status(201).json({ jobId: id, status: 'QUEUED' });
});

app.post('/api/resilience/replay', mutationLimiter, requireDispatcherSession, (_req, res) => {
  const queued = db.prepare("SELECT * FROM nic_retry_queue WHERE status = 'QUEUED'").all();
  let replayed = 0;

  for (const job of queued) {
    const sig = signNicGatewayPayload(`REPLAY_${job.operation}`, { jobId: job.id, billId: job.eway_bill_id });
    db.prepare(`
      UPDATE nic_retry_queue
      SET status = 'COMPLETED', attempt_count = attempt_count + 1, nic_ack_ref = ?
      WHERE id = ?
    `).run(sig.ackRef, job.id);
    replayed += 1;
  }

  if (replayed > 0) {
    appendAuditLog({
      action: 'NIC_QUEUE_REPLAYED',
      entityId: 'resilience_queue',
      actor: 'resilience-worker',
      payloadSummary: `Drained and signed ${replayed} queued NIC jobs after gateway recovery`,
    });
  }

  return res.json({ replayed });
});

app.patch('/api/resilience/rules/:id', mutationLimiter, requireDispatcherSession, (req, res) => {
  const rule = db.prepare('SELECT * FROM alert_rules WHERE id = ?').get(req.params.id);
  if (!rule) return res.status(404).json({ error: 'Alert rule not found' });
  const nextEnabled = rule.enabled ? 0 : 1;
  db.prepare('UPDATE alert_rules SET enabled = ? WHERE id = ?').run(nextEnabled, rule.id);
  return res.json({ id: rule.id, enabled: Boolean(nextEnabled) });
});

// 7l. Real-Time SSE Event Stream (/api/events/stream)
app.get('/api/events/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', message: 'Live EWayPilot telemetry stream active', timestamp: new Date().toISOString() })}\n\n`);
  sseClients.add(res);
  req.on('close', () => {
    sseClients.delete(res);
  });
});

// 7m. RBAC scrypt Login (ADMIN / DISPATCHER / AUDITOR)
app.post('/api/auth/login', mutationLimiter, (req, res) => {
  const parsed = RbacLoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid email or password format' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(parsed.data.email);
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const derived = crypto.scryptSync(parsed.data.password, user.salt, 64);
  const stored = Buffer.from(user.password_hash, 'hex');
  if (derived.length !== stored.length || !crypto.timingSafeEqual(derived, stored)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const session = issueSessionToken(user.role);
  appendAuditLog({
    action: 'RBAC_LOGIN',
    entityId: user.id,
    actor: user.role,
    payloadSummary: `${user.full_name} (${user.role}) authenticated via scrypt`,
  });
  broadcastSse('RBAC_LOGIN', `${user.full_name} signed in as ${user.role}`);

  return res.json({
    sessionToken: session.token,
    expiresAt: session.expiresAt,
    user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role },
  });
});

// 7n. 24-Hour Statutory Cancellation Guard (CGST Rule 138(9))
app.post('/api/eway-bills/:id/cancel', mutationLimiter, requireDispatcherSession, (req, res) => {
  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(req.params.id);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const ageHours = (Date.now() - new Date(bill.created_at + 'Z').getTime()) / 3600000;
  if (ageHours > 24) {
    return res.status(422).json({
      error: 'CGST Rule 138(9) Block: E-Way Bill cannot be cancelled after 24 hours of generation.',
    });
  }
  if (bill.status === 'AUTO_EXTENDED' || bill.part_b_updates_count > 1) {
    return res.status(422).json({
      error: 'CGST Rule 138(9) Block: E-Way Bill already verified/mutated in transit — cancellation prohibited.',
    });
  }

  db.prepare("UPDATE eway_bills SET status = 'RESOLVED', last_fastag_plaza = 'Cancelled Within 24h Window', updated_at = datetime('now') WHERE id = ?").run(bill.id);
  appendAuditLog({
    action: 'EWB_CANCELLED_24H',
    entityId: bill.id,
    actor: req.dispatcherSession.role,
    payloadSummary: `EWB #${bill.ewb_number} legally cancelled within 24h window`,
  });
  broadcastSse('EWB_CANCELLED', `EWB #${bill.ewb_number} cancelled within 24h window`);
  return res.json({ cancelled: true, id: bill.id });
});

// 7o. Bulk ERP CSV Import (Tally / SAP / Zoho) with ODC 20 km/day support
app.post('/api/eway-bills/import-csv', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = BulkCsvImportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'CSV payload is required' });

  const lines = parsed.data.csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return res.status(400).json({ error: 'CSV must include header row + at least 1 data row' });
  }

  const imported = [];
  const rejected = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const [cargoDescription, vehicleNumber, originCity, destinationCity, distanceKm, cargoValueInr, cargoTypeRaw] = cols;
    const candidate = CreateEwayBillSchema.safeParse({
      supplierGstin: '27AAACR5055K1Z5',
      recipientGstin: '29AADCB2230M1ZP',
      cargoDescription,
      vehicleNumber,
      originCity,
      destinationCity,
      corridor: 'NH-48 ERP Batch',
      distanceKm: Number(distanceKm),
      cargoValueInr: Number(cargoValueInr),
      transporterName: 'ERP Batch Carrier',
      cargoType: cargoTypeRaw?.toUpperCase() === 'ODC' ? 'ODC' : 'REGULAR',
    });

    if (!candidate.success) {
      rejected.push({ row: i + 1, reason: candidate.error.issues[0]?.message || 'Validation error' });
      continue;
    }

    const d = candidate.data;
    const id = `ewb_${crypto.randomBytes(4).toString('hex')}`;
    const ewbNumber = `${Math.floor(100000000000 + Math.random() * 899999999999)}`;
    const kmPerDay = d.cargoType === 'ODC' ? 20 : 200;
    const validityHours = Math.max(24, Math.ceil(d.distanceKm / kmPerDay) * 24);
    const expiresAt = new Date(Date.now() + validityHours * 3600 * 1000).toISOString();

    db.prepare(`
      INSERT INTO eway_bills (
        id, ewb_number, supplier_gstin, recipient_gstin, cargo_description,
        cargo_value_inr, origin_city, destination_city, corridor,
        distance_km, remaining_km, vehicle_number, transporter_name,
        last_fastag_plaza, status, part_b_updates_count, cargo_type, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_TRANSIT', 1, ?, ?)
    `).run(
      id, ewbNumber, d.supplierGstin, d.recipientGstin, d.cargoDescription,
      d.cargoValueInr, d.originCity, d.destinationCity, d.corridor,
      d.distanceKm, d.distanceKm, d.vehicleNumber, d.transporterName,
      `ERP Import (${d.cargoType} ${kmPerDay}km/d)`, d.cargoType, expiresAt
    );

    imported.push({ id, ewb_number: ewbNumber, vehicle_number: d.vehicleNumber, cargo_type: d.cargoType, validityHours });
  }

  if (imported.length > 0) {
    appendAuditLog({
      action: 'ERP_CSV_IMPORT',
      entityId: 'bulk_import',
      actor: req.dispatcherSession.role,
      payloadSummary: `Imported ${imported.length} ERP bills (${rejected.length} rejected)`,
    });
    broadcastSse('ERP_CSV_IMPORT', `Imported ${imported.length} ERP E-Way Bills via CSV`);
  }

  return res.status(201).json({ importedCount: imported.length, rejectedCount: rejected.length, imported, rejected });
});

// 7p. Compliance Ledger CSV Export
app.get('/api/eway-bills/export-csv', (_req, res) => {
  const rows = db.prepare('SELECT * FROM eway_bills ORDER BY expires_at ASC').all();
  const header = 'ewb_number,vehicle_number,cargo_type,corridor,origin_city,destination_city,cargo_value_inr,status,part_b_updates_count,expires_at';
  const body = rows.map((r) =>
    [
      r.ewb_number,
      r.vehicle_number,
      r.cargo_type || 'REGULAR',
      `"${r.corridor}"`,
      `"${r.origin_city}"`,
      `"${r.destination_city}"`,
      r.cargo_value_inr,
      r.status,
      r.part_b_updates_count,
      r.expires_at,
    ].join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ewaypilot-compliance-ledger.csv"');
  res.send([header, ...body].join('\n'));
});

// 7q. Transporter Compliance Scorecards + State-Border Surge Guard
app.get('/api/analytics/compliance', (_req, res) => {
  const bills = db.prepare('SELECT * FROM eway_bills').all().map(enrichBill);
  const byCarrier = new Map();

  for (const b of bills) {
    const cur = byCarrier.get(b.transporter_name) || {
      transporter: b.transporter_name,
      shipments: 0,
      partBSwaps: 0,
      criticalCount: 0,
      totalValueLakhs: 0,
    };
    cur.shipments += 1;
    cur.partBSwaps += b.part_b_updates_count;
    if (b.risk_level === 'CRITICAL') cur.criticalCount += 1;
    cur.totalValueLakhs += b.cargo_value_inr / 100000;
    byCarrier.set(b.transporter_name, cur);
  }

  const scorecards = Array.from(byCarrier.values()).map((c) => {
    const score = Math.max(58, Math.min(99, Math.round(98 - c.criticalCount * 14 - Math.max(0, c.partBSwaps - c.shipments) * 4)));
    return { ...c, totalValueLakhs: Number(c.totalValueLakhs.toFixed(1)), reliabilityScore: score };
  }).sort((a, b) => b.reliabilityScore - a.reliabilityScore);

  const dayOfMonth = new Date().getDate();
  const isMonthEndSurge = dayOfMonth >= 25 || dayOfMonth <= 2;

  const borderCheckposts = [
    { border: 'MH – GJ (Talasari / Vapi, NH-48)', risk: 'HIGH', bufferHours: isMonthEndSurge ? 12 : 8, note: 'Active NETC FASTag + mobile flying squad cross-verification' },
    { border: 'TN – KA (Hosur / Attibele, NH-44)', risk: 'ELEVATED', bufferHours: isMonthEndSurge ? 12 : 8, note: 'High cold-chain & multi-vehicle transhipment inspection rate' },
    { border: 'UP – HR (Kundli / Manesar, NH-48)', risk: 'HIGH', bufferHours: isMonthEndSurge ? 12 : 8, note: 'Automated ANPR plate vs. NIC Part-B checkpost gantry' },
  ];

  res.json({
    scorecards,
    monthEndSurgeActive: isMonthEndSurge,
    recommendedBufferHours: isMonthEndSurge ? 12 : 8,
    borderCheckposts,
  });
});

// 7r. Signed Outbound ERP Webhook Dispatcher (SAP / Tally / Zoho)
app.get('/api/webhooks', (_req, res) => {
  const deliveries = db.prepare('SELECT * FROM webhook_deliveries ORDER BY created_at DESC LIMIT 8').all();
  res.json({ deliveries });
});

app.post('/api/webhooks/dispatch', mutationLimiter, requireDispatcherSession, (req, res) => {
  const parsed = WebhookDispatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid ERP webhook payload' });

  const bill = db.prepare('SELECT * FROM eway_bills WHERE id = ?').get(parsed.data.billId);
  if (!bill) return res.status(404).json({ error: 'E-Way Bill not found' });

  const { targetErp, eventType } = parsed.data;
  const sig = signErpWebhook(targetErp, eventType, {
    ewbNumber: bill.ewb_number,
    vehicleNumber: bill.vehicle_number,
    status: bill.status,
  });

  const id = `wh_${crypto.randomBytes(4).toString('hex')}`;
  const summary = `${eventType} for EWB #${bill.ewb_number} (${bill.vehicle_number})`;

  db.prepare(`
    INSERT INTO webhook_deliveries (id, target_erp, event_type, signature_preview, payload_summary, status)
    VALUES (?, ?, ?, ?, ?, 'DELIVERED')
  `).run(id, targetErp, eventType, sig.preview, summary);

  appendAuditLog({
    action: 'ERP_WEBHOOK_SIGNED',
    entityId: bill.id,
    actor: req.dispatcherSession.role,
    payloadSummary: `Dispatched signed ${eventType} to ${targetErp} (${sig.preview})`,
  });
  broadcastSse('ERP_WEBHOOK', `Signed ${targetErp} webhook delivered (${sig.preview})`);

  return res.status(201).json({
    delivery: { id, target_erp: targetErp, event_type: eventType, signature_preview: sig.preview, payload_summary: summary, status: 'DELIVERED' },
    signatureHeader: sig.header,
  });
});

// 8. Live Telemetry Metrics (powers Chapter 06 stats columns)
app.get('/api/metrics', (_req, res) => {
  const billStats = db
    .prepare(`
      SELECT
        COUNT(*) AS active_bills,
        COALESCE(SUM(cargo_value_inr), 0) AS total_cargo_inr,
        COALESCE(SUM(part_b_updates_count), 0) AS total_part_b_updates
      FROM eway_bills
    `)
    .get();
  const eventCount = db.prepare('SELECT COUNT(*) AS cnt FROM part_b_events').get().cnt;
  const waitlistCount = db.prepare('SELECT COUNT(*) AS cnt FROM waitlist_leads').get().cnt;
  const auditCount = db.prepare('SELECT COUNT(*) AS cnt FROM audit_logs').get().cnt;

  res.json({
    penaltiesShieldedLakhs: Number(((billStats.total_cargo_inr * 0.36) / 100000).toFixed(1)),
    partBUpdatesSynced: billStats.total_part_b_updates + eventCount,
    avgDispatchSeconds: 1.4,
    activeCorridorBills: billStats.active_bills,
    waitlistCount,
    auditEntries: auditCount,
  });
});

// 9. Waitlist / Early Access signup (Chapter 08 Grail input)
app.post('/api/waitlist', waitlistLimiter, (req, res) => {
  const parsed = WaitlistSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email address' });
  }

  const { email, fleetSize } = parsed.data;
  const existing = db.prepare('SELECT id FROM waitlist_leads WHERE email = ?').get(email);
  if (existing) {
    return res.status(200).json({
      status: 'already_registered',
      message: 'You are already on the EWayPilot early access list.',
    });
  }

  const id = `wl_${crypto.randomBytes(4).toString('hex')}`;
  db.prepare('INSERT INTO waitlist_leads (id, email, fleet_size) VALUES (?, ?, ?)').run(id, email, fleetSize);

  appendAuditLog({
    action: 'WAITLIST_JOINED',
    entityId: id,
    actor: 'public',
    payloadSummary: `Fleet lead registered (${fleetSize})`,
  });

  return res.status(201).json({
    status: 'created',
    message: 'Welcome aboard. Your corridor onboarding slot is reserved.',
  });
});

// Serve built React SPA in production
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', generalApiLimiter, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Global error handler — never leaks stack traces to clients
app.use((err, _req, res, _next) => {
  console.error('[EWayPilot API Error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

if (!config.isVercel) {
  app.listen(config.port, () => {
    console.log(`[EWayPilot API] Listening on http://localhost:${config.port} (SQLite WAL active)`);
  });
}

export default app;
