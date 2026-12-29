export interface EwayBill {
  id: string;
  ewb_number: string;
  supplier_gstin: string;
  recipient_gstin: string;
  cargo_description: string;
  cargo_value_inr: number;
  origin_city: string;
  destination_city: string;
  corridor: string;
  distance_km: number;
  remaining_km: number;
  vehicle_number: string;
  transporter_name: string;
  last_fastag_plaza: string;
  status: 'IN_TRANSIT' | 'EXPIRING_SOON' | 'PART_B_REQUIRED' | 'AUTO_EXTENDED' | 'RESOLVED';
  part_b_updates_count: number;
  auto_pilot_enabled: boolean;
  expires_at: string;
  remaining_seconds: number;
  potential_penalty_inr: number;
  risk_level: 'LOW' | 'ELEVATED' | 'CRITICAL';
}

export interface PartBEvent {
  id: string;
  eway_bill_id: string;
  event_type: string;
  previous_vehicle: string;
  new_vehicle: string;
  reason_code: string;
  nic_ack_ref: string;
  triggered_by: string;
  created_at: string;
}

export interface TelemetryMetrics {
  penaltiesShieldedLakhs: number;
  partBUpdatesSynced: number;
  avgDispatchSeconds: number;
  activeCorridorBills: number;
  waitlistCount: number;
  auditEntries: number;
}

export interface SecurityPosture {
  vault: {
    nicEwayKeyLoaded: boolean;
    nicEwayFingerprint: string;
    fastagKeyLoaded: boolean;
    fastagFingerprint: string;
    clientBundleSecretsExposed: number;
  };
  controls: {
    helmetCsp: boolean;
    rateLimiting: string;
    inputValidation: string;
    sqlProtection: string;
    sessionAuth: string;
  };
  auditChain: {
    valid: boolean;
    checked: number;
    headHash?: string;
  };
  recentAudits: Array<{
    id: number;
    action: string;
    entity_id: string;
    actor: string;
    payload_summary: string;
    entry_hash: string;
    created_at: string;
  }>;
}

let cachedSessionToken: string | null = null;
let sessionExpiry = 0;

async function ensureSessionToken(): Promise<string> {
  if (cachedSessionToken && Date.now() < sessionExpiry - 60_000) {
    return cachedSessionToken;
  }
  const res = await fetch('/api/auth/session', { method: 'POST' });
  if (!res.ok) throw new Error('Unable to initialize secure dispatcher session');
  const data = await res.json();
  cachedSessionToken = data.sessionToken;
  sessionExpiry = data.expiresAt;
  return data.sessionToken;
}

export interface MultiVehicleSplit {
  id: string;
  eway_bill_id: string;
  vehicle_number: string;
  quantity_units: number;
  hub_location: string;
  nic_sub_ack: string;
  created_at?: string;
}

export interface CewbManifest {
  id: string;
  cewb_number: string;
  vehicle_number: string;
  included_ewbs: Array<{ id: string; ewb_number: string; corridor: string }>;
  quarantined_ewbs: Array<{ id: string; ewb_number: string; reason: string }>;
  nic_ack_ref: string;
  created_at?: string;
}

export interface DefensePack {
  dossierTitle: string;
  generatedAt: string;
  bill: EwayBill;
  nicPartBEvents: PartBEvent[];
  multiVehicleSplits: MultiVehicleSplit[];
  cryptographicAuditProofs: Array<{
    id: number;
    action: string;
    actor: string;
    payload_summary: string;
    entry_hash: string;
    created_at: string;
  }>;
  ledgerIntegrity: { valid: boolean; checked: number; headHash?: string };
}

export async function fetchEwayBills(): Promise<{
  bills: EwayBill[];
  recentEvents: PartBEvent[];
  splits: MultiVehicleSplit[];
  cewbManifests: CewbManifest[];
}> {
  const res = await fetch('/api/eway-bills');
  if (!res.ok) throw new Error('Failed to load E-Way Bills');
  return res.json();
}

export async function fetchMetrics(): Promise<TelemetryMetrics> {
  const res = await fetch('/api/metrics');
  if (!res.ok) throw new Error('Failed to load telemetry metrics');
  return res.json();
}

export async function fetchSecurityPosture(): Promise<SecurityPosture> {
  const res = await fetch('/api/security/posture');
  if (!res.ok) throw new Error('Failed to load security posture');
  return res.json();
}

export async function submitPartBSwap(
  billId: string,
  payload: { newVehicleNumber: string; reasonCode: string; placeOfChange: string }
) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/part-b`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-EWP-Session': token,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.details?.fieldErrors?.newVehicleNumber?.[0] || data.error || 'Part-B update failed');
  }
  return data as { bill: EwayBill; nicGateway: { ackRef: string; gatewaySignaturePreview: string } };
}

export async function submitExtendValidity(
  billId: string,
  payload: { extendHours: number; reasonCode: string }
) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/extend`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-EWP-Session': token,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Validity extension failed');
  return data as { bill: EwayBill; nicGateway: { ackRef: string; gatewaySignaturePreview: string } };
}

export async function createEwayBill(payload: {
  supplierGstin: string;
  recipientGstin: string;
  cargoDescription: string;
  cargoValueInr: number;
  originCity: string;
  destinationCity: string;
  corridor: string;
  distanceKm: number;
  vehicleNumber: string;
  transporterName: string;
}) {
  const token = await ensureSessionToken();
  const res = await fetch('/api/eway-bills', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-EWP-Session': token,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    const firstFieldErr = data.details?.fieldErrors
      ? Object.values(data.details.fieldErrors).flat()[0]
      : null;
    throw new Error((firstFieldErr as string) || data.error || 'Failed to create E-Way Bill');
  }
  return data as { bill: EwayBill; nicGateway: { ackRef: string } };
}

export async function joinWaitlist(email: string) {
  const res = await fetch('/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, fleetSize: 'enterprise' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not join waitlist');
  return data as { status: string; message: string };
}

export async function submitMultiVehicleSplit(
  billId: string,
  payload: { hubLocation: string; vehicles: Array<{ vehicleNumber: string; quantityUnits: number }> }
) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/split`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Multi-vehicle split failed');
  return data as { splits: MultiVehicleSplit[]; nicGateway: { ackRef: string } };
}

export async function submitFastagScan(
  billId: string,
  payload: { scannedVehicleNumber: string; tollPlaza: string; autoReconcile: boolean }
) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/fastag-scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'FASTag scan failed');
  return data as { mismatchDetected: boolean; reconciled: boolean; extendedFirst?: boolean; bill: EwayBill };
}

export async function triggerRejectionRadar(
  billId: string,
  mode: 'SIMULATE_REJECTION' | 'RESOLVE_REPLACEMENT'
) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/rejection-radar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify({ mode }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Rejection radar action failed');
  return data as { rejected: boolean; replacementEwb?: string; bill: EwayBill };
}

export async function generateCewbManifest(vehicleNumber: string, billIds: string[]) {
  const token = await ensureSessionToken();
  const res = await fetch('/api/cewb/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify({ vehicleNumber, billIds }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'CEWB generation failed');
  return data as { manifest: CewbManifest; nicGateway: { ackRef: string } };
}

export async function fetchDefensePack(billId: string): Promise<DefensePack> {
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/defense-pack`);
  if (!res.ok) throw new Error('Failed to generate Section 129 defense pack');
  return res.json();
}

export interface DriverPass {
  passCode: string;
  qrPayload: string;
  bill: EwayBill;
  latestAckRef: string;
  verificationSig: string;
  chainValid: boolean;
  chainHead?: string;
  issuedAt: string;
}

export interface MapPin {
  id: string;
  ewb_number: string;
  vehicle_number: string;
  corridor: string;
  origin_city: string;
  destination_city: string;
  last_fastag_plaza: string;
  status: string;
  risk_level: 'LOW' | 'ELEVATED' | 'CRITICAL';
  remaining_seconds: number;
  progressPct: number;
  x: number;
  y: number;
}

export interface RetryJob {
  id: string;
  eway_bill_id: string;
  operation: string;
  status: 'QUEUED' | 'COMPLETED';
  attempt_count: number;
  backoff_seconds: number;
  last_error: string;
  nic_ack_ref?: string;
  created_at: string;
}

export interface AlertRule {
  id: string;
  threshold_hours: number;
  channel: string;
  action_label: string;
  enabled: boolean;
}

export async function fetchDriverPass(billId: string): Promise<DriverPass> {
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/driver-pass`);
  if (!res.ok) throw new Error('Failed to load driver inspection pass');
  return res.json();
}

export async function fetchCorridorMap(): Promise<{ pins: MapPin[] }> {
  const res = await fetch('/api/corridor-map');
  if (!res.ok) throw new Error('Failed to load corridor map');
  return res.json();
}

export async function sendDriverBotMessage(payload: {
  billId: string;
  language: 'ta' | 'hi' | 'en';
  message: string;
}) {
  const token = await ensureSessionToken();
  const res = await fetch('/api/driver-bot/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Driver bot could not parse message');
  return data as { extractedVehicle: string; replyText: string; nicGateway: { ackRef: string }; bill: EwayBill };
}

export async function verifyGateGuard(payload: {
  billId: string;
  irnHash: string;
  invoiceValueInr: number;
  supplierGstin: string;
  hsnCode: string;
}) {
  const token = await ensureSessionToken();
  const res = await fetch('/api/gate-guard/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gate verification failed');
  return data as { verdict: 'GATE_CLEARED' | 'GATE_BLOCKED'; mismatches: string[]; checkedAt: string };
}

export async function fetchResilienceState(): Promise<{ queue: RetryJob[]; rules: AlertRule[] }> {
  const res = await fetch('/api/resilience');
  if (!res.ok) throw new Error('Failed to load resilience queue');
  return res.json();
}

export async function simulateNic504(billId: string, operation: 'PART_B_SWAP' | 'EXTEND_VALIDITY' | 'GEN_CEWB') {
  const token = await ensureSessionToken();
  const res = await fetch('/api/resilience/simulate-504', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify({ billId, operation }),
  });
  if (!res.ok) throw new Error('Failed to simulate NIC 504');
  return res.json();
}

export async function replayNicQueue() {
  const token = await ensureSessionToken();
  const res = await fetch('/api/resilience/replay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
  });
  if (!res.ok) throw new Error('Failed to replay queue');
  return res.json() as Promise<{ replayed: number }>;
}

export async function toggleAlertRule(ruleId: string) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/resilience/rules/${encodeURIComponent(ruleId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
  });
  if (!res.ok) throw new Error('Failed to toggle alert rule');
  return res.json() as Promise<{ id: string; enabled: boolean }>;
}

export interface RbacUser {
  id: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'DISPATCHER' | 'AUDITOR';
}

export interface ComplianceAnalytics {
  scorecards: Array<{
    transporter: string;
    shipments: number;
    partBSwaps: number;
    criticalCount: number;
    totalValueLakhs: number;
    reliabilityScore: number;
  }>;
  monthEndSurgeActive: boolean;
  recommendedBufferHours: number;
  borderCheckposts: Array<{
    border: string;
    risk: string;
    bufferHours: number;
    note: string;
  }>;
}

export interface WebhookDelivery {
  id: string;
  target_erp: string;
  event_type: string;
  signature_preview: string;
  payload_summary: string;
  status: string;
  created_at?: string;
}

export async function loginRbac(email: string, password: string): Promise<RbacUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Authentication failed');
  cachedSessionToken = data.sessionToken;
  sessionExpiry = data.expiresAt;
  return data.user as RbacUser;
}

export async function cancelEwayBill24h(billId: string) {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/eway-bills/${encodeURIComponent(billId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Cancellation blocked');
  return data;
}

export async function importBulkCsv(csvText: string) {
  const token = await ensureSessionToken();
  const res = await fetch('/api/eway-bills/import-csv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify({ csvText }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'CSV import failed');
  return data as { importedCount: number; rejectedCount: number };
}

export async function fetchComplianceAnalytics(): Promise<ComplianceAnalytics> {
  const res = await fetch('/api/analytics/compliance');
  if (!res.ok) throw new Error('Failed to load compliance analytics');
  return res.json();
}

export async function fetchWebhooks(): Promise<{ deliveries: WebhookDelivery[] }> {
  const res = await fetch('/api/webhooks');
  if (!res.ok) throw new Error('Failed to load webhook deliveries');
  return res.json();
}

export async function dispatchErpWebhook(payload: {
  targetErp: 'SAP_S4HANA' | 'TALLY_PRIME' | 'ZOHO_BOOKS';
  eventType: 'PART_B_UPDATED' | 'VALIDITY_EXTENDED' | 'CEWB_GENERATED';
  billId: string;
}) {
  const token = await ensureSessionToken();
  const res = await fetch('/api/webhooks/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': token },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Webhook dispatch failed');
  return data as { delivery: WebhookDelivery; signatureHeader: string };
}
